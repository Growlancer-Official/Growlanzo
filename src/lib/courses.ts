import { supabase, uniqueChannelName } from './supabase';

/**
 * Skill-matched courses.
 *
 * The catalog, modules and lessons are curated rows in Postgres. This module
 * reads them, matches a course to the freelancer's own skills, and talks to the
 * two SECURITY DEFINER RPCs that own progress and completion. Nothing here can
 * mark a course complete on its own — the database recounts the lessons.
 */

export type CourseLevel = 'beginner' | 'intermediate' | 'advanced';

export interface CourseLesson {
  id: string;
  module_id: string;
  position: number;
  title: string;
  body_md: string;
  duration_minutes: number;
}

export interface CourseModule {
  id: string;
  course_id: string;
  position: number;
  title: string;
  summary: string;
  lessons: CourseLesson[];
}

export interface SkillCourse {
  id: string;
  slug: string;
  title: string;
  summary: string;
  description: string;
  skill_keys: string[];
  category: string;
  level: CourseLevel;
  estimated_minutes: number;
  outcome: string;
  is_published: boolean;
  sort_order: number;
  modules: CourseModule[];
}

export interface CourseCompletion {
  id: string;
  user_id: string;
  course_id: string;
  lessons_completed: number;
  completed_at: string;
  course?: Pick<SkillCourse, 'title' | 'slug' | 'category' | 'outcome'> | null;
}

export interface CourseEnrollment {
  course_id: string;
  status: 'active' | 'completed';
  started_at: string;
  completed_at: string | null;
}

export interface CourseState {
  enrollments: Record<string, CourseEnrollment>;
  completedLessonIds: Set<string>;
  completedByCourse: Record<string, number>;
}

const db = supabase as unknown as {
  from: (table: string) => any;
  rpc: (fn: string, args?: Record<string, unknown>) => Promise<{ data: any; error: any }>;
  channel: (name: string) => any;
  removeChannel: (channel: any) => Promise<unknown>;
};

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/[._/]+/g, ' ').replace(/\s+/g, ' ');
}

/** True when the freelancer's skill list and the course's skill keys overlap. */
export function courseMatchesSkills(course: SkillCourse, skills: string[]): boolean {
  // No skills yet means no claimed match — the page still lists the full
  // catalog, but the "matched" count must not pretend all six are for you.
  if (!skills || skills.length === 0) return false;
  const mine = skills.map(normalize).filter(Boolean);
  return course.skill_keys.some((key) => {
    const k = normalize(key);
    return mine.some((skill) => skill === k || skill.includes(k) || k.includes(skill));
  });
}

/** Skill keys that matched the freelancer, for the "why this course" chips. */
export function matchedSkillKeys(course: SkillCourse, skills: string[]): string[] {
  if (!skills || skills.length === 0) return [];
  const mine = skills.map(normalize).filter(Boolean);
  return course.skill_keys.filter((key) => {
    const k = normalize(key);
    return mine.some((skill) => skill === k || skill.includes(k) || k.includes(skill));
  });
}

export function totalLessons(course: SkillCourse): number {
  return course.modules.reduce((sum, module) => sum + module.lessons.length, 0);
}

export function totalMinutes(course: SkillCourse): number {
  return course.modules.reduce(
    (sum, module) => sum + module.lessons.reduce((m, lesson) => m + lesson.duration_minutes, 0),
    0,
  );
}

function sortCourse(course: SkillCourse): SkillCourse {
  return {
    ...course,
    modules: [...(course.modules || [])]
      .sort((a, b) => a.position - b.position)
      .map((module) => ({
        ...module,
        lessons: [...(module.lessons || [])].sort((a, b) => a.position - b.position),
      })),
  };
}

export const courseService = {
  /** Full published catalog with modules and lessons, ordered for display. */
  async getCatalog(): Promise<SkillCourse[]> {
    const { data, error } = await db
      .from('skill_courses')
      // Alias the embedded relations to the shape this module consumes. Without
      // the alias PostgREST returns `skill_course_modules`, so `course.modules`
      // was undefined and every card rendered "0 modules · 0 lessons".
      .select('*, modules:skill_course_modules(*, lessons:skill_course_lessons(*))')
      .eq('is_published', true)
      .order('sort_order', { ascending: true });

    if (error) {
      console.warn('Could not load courses:', error.message);
      return [];
    }
    return ((data ?? []) as SkillCourse[]).map(sortCourse);
  },

  async getCourseBySlug(slug: string): Promise<SkillCourse | null> {
    const { data, error } = await db
      .from('skill_courses')
      .select('*, modules:skill_course_modules(*, lessons:skill_course_lessons(*))')
      .eq('slug', slug)
      .eq('is_published', true)
      .maybeSingle();

    if (error) {
      console.warn('Could not load course:', error.message);
      return null;
    }
    return data ? sortCourse(data as SkillCourse) : null;
  },

  /** The signed-in user's enrollments and completed lesson ids. */
  async getMyState(userId: string): Promise<CourseState> {
    const [enrollmentsResult, progressResult] = await Promise.all([
      db.from('skill_course_enrollments').select('course_id, status, started_at, completed_at').eq('user_id', userId),
      db.from('skill_course_lesson_progress').select('lesson_id, course_id').eq('user_id', userId),
    ]);

    const enrollments: Record<string, CourseEnrollment> = {};
    for (const row of (enrollmentsResult.data ?? []) as Array<CourseEnrollment & { course_id: string }>) {
      enrollments[row.course_id] = row;
    }

    const completedLessonIds = new Set<string>();
    const completedByCourse: Record<string, number> = {};
    for (const row of (progressResult.data ?? []) as Array<{ lesson_id: string; course_id: string }>) {
      completedLessonIds.add(row.lesson_id);
      completedByCourse[row.course_id] = (completedByCourse[row.course_id] || 0) + 1;
    }

    return { enrollments, completedLessonIds, completedByCourse };
  },

  async enroll(courseId: string): Promise<{ success: boolean; error?: string }> {
    const { error } = await db.rpc('enroll_in_skill_course', { p_course_id: courseId });
    if (error) return { success: false, error: error.message };
    return { success: true };
  },

  async completeLesson(lessonId: string): Promise<{
    success: boolean;
    error?: string;
    completedLessons?: number;
    totalLessons?: number;
    progressPercent?: number;
    courseCompleted?: boolean;
  }> {
    const { data, error } = await db.rpc('complete_course_lesson', { p_lesson_id: lessonId });
    if (error) return { success: false, error: error.message };
    return {
      success: true,
      completedLessons: Number(data?.completed_lessons ?? 0),
      totalLessons: Number(data?.total_lessons ?? 0),
      progressPercent: Number(data?.progress_percent ?? 0),
      courseCompleted: Boolean(data?.course_completed),
    };
  },

  /** Public achievements for a freelancer — read by clients on the profile. */
  async getCompletions(userId: string): Promise<CourseCompletion[]> {
    const { data, error } = await db
      .from('skill_course_completions')
      .select('id, user_id, course_id, lessons_completed, completed_at, course:skill_courses(title, slug, category, outcome)')
      .eq('user_id', userId)
      .order('completed_at', { ascending: false });

    if (error) {
      console.warn('Could not load completed courses:', error.message);
      return [];
    }
    return (data ?? []) as CourseCompletion[];
  },

  /**
   * Live updates for the signed-in learner. Lessons, enrollments and
   * completions all live in Postgres, so the page reflects a completion made in
   * another tab (or by the same account on another device) without a reload.
   */
  subscribeToProgress(userId: string, onChange: () => void) {
    return db
      .channel(uniqueChannelName('skill-course-progress', userId))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'skill_course_lesson_progress', filter: `user_id=eq.${userId}` }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'skill_course_enrollments', filter: `user_id=eq.${userId}` }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'skill_course_completions', filter: `user_id=eq.${userId}` }, onChange)
      .subscribe();
  },
};
