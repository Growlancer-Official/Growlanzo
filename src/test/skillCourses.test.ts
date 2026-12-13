import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { courseMatchesSkills, matchedSkillKeys, type SkillCourse } from '../lib/courses';

const ROOT = path.resolve(__dirname, '../..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');

const course: SkillCourse = {
  id: 'c1',
  slug: 'web-development-foundations',
  title: 'Web Development Foundations',
  summary: '',
  description: '',
  skill_keys: ['web development', 'react', 'typescript'],
  category: 'Development',
  level: 'intermediate',
  estimated_minutes: 150,
  outcome: '',
  is_published: true,
  sort_order: 10,
  modules: [],
};

describe('course matching is honest', () => {
  it('matches a skill the freelancer actually listed', () => {
    expect(courseMatchesSkills(course, ['React'])).toBe(true);
    expect(courseMatchesSkills(course, ['JavaScript'])).toBe(false);
    expect(matchedSkillKeys(course, ['react', 'Node.js'])).toEqual(['react']);
  });

  it('never claims a match when the freelancer has no skills yet', () => {
    // The page still lists the whole catalog, but the "matched" count must stay 0.
    expect(courseMatchesSkills(course, [])).toBe(false);
    expect(matchedSkillKeys(course, [])).toEqual([]);
  });
});

describe('catalog reads the relation names PostgREST actually returns', () => {
  it('aliases the embedded modules and lessons', () => {
    // Live production bug: the query selected `skill_course_modules` while the
    // mapper read `course.modules`, so every card showed 0 modules / 0 lessons.
    const src = read('src/lib/courses.ts');
    expect(src).toContain('modules:skill_course_modules(*, lessons:skill_course_lessons(*))');
    expect(src.match(/modules:skill_course_modules/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it('reads skills from freelancer_profiles, where the column exists', () => {
    const page = read('src/pages/dashboard/CoursesPage.tsx');
    expect(page).toContain("from('freelancer_profiles').select('skills')");
    expect(page).not.toContain("from('profiles').select('skills')");
  });
});

describe('course completion is server-owned', () => {
  const sql = read('supabase/migrations/20271206000000_skill_courses.sql');

  it('exposes no write policy on completions or progress', () => {
    // Only SELECT policies exist; every write goes through the SECURITY DEFINER RPCs.
    expect(sql).not.toMatch(/CREATE POLICY[^;]*ON public\.skill_course_completions FOR (INSERT|UPDATE|DELETE)/i);
    expect(sql).not.toMatch(/CREATE POLICY[^;]*ON public\.skill_course_lesson_progress FOR (INSERT|UPDATE|DELETE)/i);
    expect(sql).toContain('FUNCTION public.complete_course_lesson(p_lesson_id UUID)');
    expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.complete_course_lesson(UUID) TO authenticated;');
  });

  it('records a completion only after every lesson is done', () => {
    expect(sql).toContain('IF v_total > 0 AND v_done >= v_total AND v_status <> \'completed\'');
    expect(sql).toContain('INSERT INTO public.skill_course_completions');
  });
});

describe('course tests are graded on the server, not in the browser', () => {
  const sql = read('supabase/migrations/20271226000000_course_quizzes.sql');

  it('never exposes the answer key to clients', () => {
    // No SELECT policy at all on the questions table: direct reads return nothing.
    expect(sql).not.toMatch(/CREATE POLICY[^;]*ON public\.skill_course_questions/i);
    expect(sql).toContain('FUNCTION public.get_course_quiz(p_course_id UUID)');
    expect(sql).toContain("'options', q.options");
    // The read RPC must not carry the key; only the post-submission result does.
    const readRpc = sql.slice(
      sql.indexOf('FUNCTION public.get_course_quiz'),
      sql.indexOf('CREATE OR REPLACE FUNCTION public.submit_course_quiz'),
    );
    expect(readRpc).not.toContain('correct_index');
  });

  it('rejects a completion that skips the lessons or the test', () => {
    expect(sql).toContain("IF v_lessons_total = 0 OR v_lessons_done < v_lessons_total THEN");
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.submit_course_quiz(p_course_id UUID, p_answers JSONB)');
    expect(sql).toContain('IF v_passed THEN');
    expect(sql).toContain('INSERT INTO public.skill_course_completions');
  });

  it('limits retries and caps inflated study time', () => {
    expect(sql).toContain('IF v_attempts_24h >= 3 THEN');
    expect(sql).toContain("interval '10 minutes'");
    expect(sql).toContain('LEAST(GREATEST(COALESCE(p_seconds, 0), 0), 900)');
    expect(sql).toContain('LEAST(public.skill_course_study_time.seconds + v_to_add, 21600)');
  });

  it('ships a required safety course with a test', () => {
    const seed = read('supabase/migrations/20271226000100_course_quizzes_seed.sql');
    expect(seed).toContain("'marketplace-safety-and-scam-defence'");
    expect(seed).toContain('is_required = true');
    expect(seed).toContain('advance-fee scam');
    expect(seed).toMatch(/v_course, 8, 'Something looks wrong mid-contract/);
  });

  it('the course page asks the server for the quiz and the score', () => {
    const page = read('src/pages/dashboard/CourseDetailPage.tsx');
    expect(page).toContain('courseService.getQuiz(');
    expect(page).toContain('courseService.submitQuiz(');
    expect(page).toContain('courseService.logStudy(');
    expect(page).not.toContain('correct_index ===');
  });
});
