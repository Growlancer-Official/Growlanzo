import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  GraduationCap,
  Layers,
  Loader2,
  ShieldCheck,
  Sparkles,
  Target,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import {
  courseService,
  courseMatchesSkills,
  matchedSkillKeys,
  totalLessons,
  totalMinutes,
  type CourseState,
  type SkillCourse,
} from '../../lib/courses';

const LEVEL_STYLE: Record<string, string> = {
  beginner: 'bg-[#EAF5EA] text-[#14861F] ring-[#EAF5EA]',
  intermediate: 'bg-blue-50 text-blue-700 ring-blue-200',
  advanced: 'bg-amber-50 text-amber-700 ring-amber-200',
};

const EMPTY_STATE: CourseState = { enrollments: {}, completedLessonIds: new Set(), completedByCourse: {} };

export function CoursesPage() {
  const { user } = useAuth();
  const [courses, setCourses] = useState<SkillCourse[]>([]);
  const [state, setState] = useState<CourseState>(EMPTY_STATE);
  const [skills, setSkills] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    if (!user?.id) { setLoading(false); return; }
    try {
      setError(false);
      const [catalog, ownState, profile] = await Promise.all([
        courseService.getCatalog(),
        courseService.getMyState(user.id),
        // Skills are stored on freelancer_profiles, not profiles (profiles has no
        // `skills` column; selecting it returns 400 and silently emptied matching).
        supabase.from('freelancer_profiles').select('skills').eq('user_id', user.id).maybeSingle(),
      ]);
      setCourses(catalog);
      setState(ownState);
      const profileSkills = (profile.data as { skills?: string[] } | null)?.skills;
      setSkills(Array.isArray(profileSkills) ? profileSkills : []);
    } catch (err) {
      console.error('Error loading courses:', err);
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => { void load(); }, [load]);

  // Live: a lesson completed in another tab updates this list immediately.
  useEffect(() => {
    if (!user?.id) return;
    const channel = courseService.subscribeToProgress(user.id, () => { void load(); });
    return () => { void supabase.removeChannel(channel); };
  }, [user?.id, load]);

  // Live: skills changed on the profile (in another tab or after save) re-run matching.
  useEffect(() => {
    if (!user?.id) return;
    const channel = supabase
      .channel(`course-skills-${user.id}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'freelancer_profiles', filter: `user_id=eq.${user.id}` }, () => { void load(); })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [user?.id, load]);

  const ordered = useMemo(() => {
    return [...courses].sort((a, b) => {
      // The safety course is required for everyone, so it is always first.
      if (Boolean(a.is_required) !== Boolean(b.is_required)) return a.is_required ? -1 : 1;
      const aMatch = courseMatchesSkills(a, skills) ? 1 : 0;
      const bMatch = courseMatchesSkills(b, skills) ? 1 : 0;
      if (aMatch !== bMatch) return bMatch - aMatch;
      return a.sort_order - b.sort_order;
    });
  }, [courses, skills]);

  const matched = ordered.filter((course) => courseMatchesSkills(course, skills));
  const completedCount = courses.filter((course) => state.enrollments[course.id]?.status === 'completed').length;
  const inProgress = courses.filter((course) => {
    const enrollment = state.enrollments[course.id];
    return enrollment && enrollment.status !== 'completed' && (state.completedByCourse[course.id] || 0) > 0;
  }).length;
  const lessonsDone = state.completedLessonIds.size;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#0B0F0C] flex items-center justify-center shrink-0">
            <GraduationCap className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold text-[#0B0F0C]">Courses</h1>
            <p className="text-[#6A716B] text-xs mt-0.5 max-w-2xl">
              Curated, module-wise tracks matched to the skills on your profile. Finish a course and it
              appears on your public profile for clients to see.
            </p>
          </div>
        </div>
        <Link
          to="/dashboard/profile"
          className="inline-flex items-center gap-2 self-start rounded-xl border border-[#E6E3DB] bg-white px-3 py-2 text-xs font-semibold text-[#0B0F0C] hover:bg-[#F7F6F2]"
        >
          <Target className="w-3.5 h-3.5" /> Edit my skills
        </Link>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: 'Matched to your skills', value: matched.length },
          { label: 'In progress', value: inProgress },
          { label: 'Completed', value: completedCount },
          { label: 'Lessons done', value: lessonsDone },
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl border border-[#E6E3DB] bg-white p-3">
            <p className="text-xl font-bold text-[#0B0F0C]">{stat.value}</p>
            <p className="text-[11px] text-[#6A716B]">{stat.label}</p>
          </div>
        ))}
      </div>

      {skills.length === 0 && !loading && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-semibold">Add your skills to see your courses</p>
          <p className="mt-1 text-amber-800">
            Courses are matched to the skills on your profile. Add skills and the tracks for your work
            appear here — with the exact skills they cover.
          </p>
          <Link
            to="/dashboard/profile"
            className="mt-3 inline-flex items-center gap-2 rounded-xl bg-[#14861F] px-4 py-2 text-sm font-semibold text-white hover:bg-[#202722]"
          >
            <Target className="w-3.5 h-3.5" /> Add skills to my profile
          </Link>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-16 text-[#6A716B]">
          <Loader2 className="w-5 h-5 animate-spin" />
        </div>
      ) : skills.length === 0 ? (
        <div className="rounded-xl border border-[#E6E3DB] bg-white p-10 text-center">
          <BookOpen className="w-8 h-8 text-[#6A716B] mx-auto" />
          <h2 className="mt-3 font-display text-lg font-bold text-[#0B0F0C]">No courses yet</h2>
          <p className="mt-1 text-sm text-[#6A716B]">Add skills to your profile to see courses matched to your work.</p>
        </div>
      ) : ordered.length === 0 ? (
        <div className="rounded-xl border border-[#E6E3DB] bg-white p-10 text-center">
          <BookOpen className="w-8 h-8 text-[#6A716B] mx-auto" />
          <h2 className="mt-3 font-display text-lg font-bold text-[#0B0F0C]">{error ? 'Could not load courses' : 'Courses are being prepared'}</h2>
          <p className="mt-1 text-sm text-[#6A716B]">{error ? 'The catalog could not be loaded. Please try again.' : 'The catalog could not be loaded right now. Please try again shortly.'}</p>
          {error && (
            <button
              onClick={() => { setLoading(true); void load(); }}
              className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#14861F] px-4 py-2 text-sm font-semibold text-white hover:bg-[#202722]"
            >
              Retry
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          {ordered.map((course) => {
            const isMatched = courseMatchesSkills(course, skills);
            const matchKeys = matchedSkillKeys(course, skills);
            const lessons = totalLessons(course);
            const done = state.completedLessonIds.size > 0
              ? course.modules.reduce(
                  (sum, module) => sum + module.lessons.filter((lesson) => state.completedLessonIds.has(lesson.id)).length,
                  0,
                )
              : 0;
            const percent = lessons === 0 ? 0 : Math.round((done / lessons) * 100);
            const completed = state.enrollments[course.id]?.status === 'completed';
            const started = done > 0;

            return (
              <div
                key={course.id}
                className={`flex flex-col rounded-xl border bg-white p-4 transition-colors ${
                  completed ? 'border-[#C9E6CC]' : isMatched && skills.length > 0 ? 'border-[#C9E6CC]' : 'border-[#E6E3DB]'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {course.is_required && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                          <ShieldCheck className="w-2.5 h-2.5" /> Required
                        </span>
                      )}
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ring-1 ${LEVEL_STYLE[course.level]}`}>
                        {course.level}
                      </span>
                      <span className="rounded-full bg-[#F7F6F2] px-2 py-0.5 text-[10px] font-semibold text-[#0B0F0C]">
                        {course.category}
                      </span>
                      {isMatched && skills.length > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#14861F] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                          <Sparkles className="w-2.5 h-2.5" /> Match
                        </span>
                      )}
                    </div>
                    <h2 className="mt-2 font-display text-base font-bold text-[#0B0F0C] leading-snug">{course.title}</h2>
                    <p className="mt-1 text-xs text-[#6A716B] leading-relaxed">{course.summary}</p>
                  </div>
                  {completed && <CheckCircle2 className="w-6 h-6 text-[#14861F] shrink-0" />}
                </div>

                {matchKeys.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-[#6A716B]">For your</span>
                    {matchKeys.slice(0, 4).map((skill) => (
                      <span key={skill} className="rounded-md bg-[#EAF5EA] px-1.5 py-0.5 text-[10px] font-medium text-[#14861F]">
                        {skill}
                      </span>
                    ))}
                  </div>
                )}

                <div className="mt-3 flex flex-wrap items-center gap-3 text-[11px] text-[#6A716B]">
                  <span className="inline-flex items-center gap-1"><Layers className="w-3.5 h-3.5" /> {course.modules.length} modules</span>
                  <span className="inline-flex items-center gap-1"><BookOpen className="w-3.5 h-3.5" /> {lessons} lessons</span>
                  <span className="inline-flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> {totalMinutes(course)} min</span>
                  <span className="inline-flex items-center gap-1"><ShieldCheck className="w-3.5 h-3.5" /> Final test</span>
                </div>

                <p className="mt-3 rounded-lg bg-[#F7F6F2] px-3 py-2 text-[11px] text-[#0B0F0C]">
                  <span className="font-semibold text-[#0B0F0C]">Outcome: </span>{course.outcome}
                </p>

                <div className="mt-auto pt-3">
                  {started && !completed && (
                    <div className="mb-2">
                      <div className="flex items-center justify-between text-[11px] text-[#6A716B]">
                        <span>{done} of {lessons} lessons</span>
                        <span className="font-semibold text-[#14861F]">{percent}%</span>
                      </div>
                      <div className="mt-1 h-1.5 rounded-full bg-[#F7F6F2]">
                        <div className="h-full rounded-full bg-[#14861F] transition-all" style={{ width: `${percent}%` }} />
                      </div>
                    </div>
                  )}
                  <Link
                    to={`/dashboard/courses/${course.slug}`}
                    className={`inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
                      completed
                        ? 'border border-[#C9E6CC] bg-[#EAF5EA] text-[#14861F] hover:bg-[#EAF5EA]'
                        : 'bg-[#0B0F0C] text-white hover:bg-[#202722]'
                    }`}
                  >
                    {completed ? 'Review course' : started ? 'Continue course' : 'Start course'}
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
