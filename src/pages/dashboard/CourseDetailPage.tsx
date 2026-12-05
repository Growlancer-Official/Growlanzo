import { Fragment, useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  GraduationCap,
  Layers,
  Loader2,
  PartyPopper,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import {
  courseService,
  totalLessons,
  totalMinutes,
  type CourseState,
  type SkillCourse,
} from '../../lib/courses';

/** Renders the small subset of Markdown the curated lessons use. */
function LessonBody({ text }: { text: string }) {
  const inline = (value: string) => {
    const parts = value.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean);
    return parts.map((part, index) => {
      if (part.startsWith('**') && part.endsWith('**')) {
        return <strong key={index} className="font-semibold text-slate-900">{part.slice(2, -2)}</strong>;
      }
      if (part.startsWith('`') && part.endsWith('`')) {
        return <code key={index} className="rounded bg-slate-100 px-1 py-0.5 text-[0.85em] text-slate-800">{part.slice(1, -1)}</code>;
      }
      return <Fragment key={index}>{part}</Fragment>;
    });
  };

  return (
    <div className="space-y-3">
      {text.split('\n\n').map((paragraph, index) => (
        <p key={index} className="text-sm leading-relaxed text-slate-700">{inline(paragraph)}</p>
      ))}
    </div>
  );
}

const EMPTY_STATE: CourseState = { enrollments: {}, completedLessonIds: new Set(), completedByCourse: {} };

export function CourseDetailPage() {
  const { slug } = useParams<{ slug: string }>();
  const { user } = useAuth();
  const [course, setCourse] = useState<SkillCourse | null>(null);
  const [state, setState] = useState<CourseState>(EMPTY_STATE);
  const [openLesson, setOpenLesson] = useState<string | null>(null);
  const [openModule, setOpenModule] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingLesson, setSavingLesson] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [justCompleted, setJustCompleted] = useState(false);

  const loadState = useCallback(async () => {
    if (!user?.id) return;
    const own = await courseService.getMyState(user.id);
    setState(own);
  }, [user?.id]);

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    const run = async () => {
      setLoading(true);
      const loaded = await courseService.getCourseBySlug(slug);
      if (cancelled) return;
      setCourse(loaded);
      setLoading(false);
      if (loaded) {
        const firstLesson = loaded.modules.flatMap((module) => module.lessons)[0];
        setOpenModule(loaded.modules[0]?.id ?? null);
        setOpenLesson(firstLesson?.id ?? null);
      }
      await loadState();
    };
    void run();
    return () => { cancelled = true; };
  }, [slug, loadState]);

  useEffect(() => {
    if (!user?.id) return;
    const channel = courseService.subscribeToProgress(user.id, () => { void loadState(); });
    return () => { void supabase.removeChannel(channel); };
  }, [user?.id, loadState]);

  async function completeLesson(lessonId: string) {
    if (savingLesson) return;
    setSavingLesson(lessonId);
    setError('');
    const result = await courseService.completeLesson(lessonId);
    setSavingLesson(null);
    if (!result.success) {
      setError(result.error || 'Could not save this lesson. Please try again.');
      return;
    }
    setState((current) => {
      const completedLessonIds = new Set(current.completedLessonIds);
      completedLessonIds.add(lessonId);
      return { ...current, completedLessonIds };
    });
    if (result.courseCompleted) setJustCompleted(true);
    await loadState();
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-slate-400">
        <Loader2 className="w-5 h-5 animate-spin" />
      </div>
    );
  }

  if (!course) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
        <BookOpen className="w-8 h-8 text-slate-300 mx-auto" />
        <h1 className="mt-3 font-display text-lg font-bold text-slate-900">Course not found</h1>
        <p className="mt-1 text-sm text-slate-500">This course may have been unpublished or the link is wrong.</p>
        <Link to="/dashboard/courses" className="mt-4 inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700">
          <ArrowLeft className="w-4 h-4" /> Back to courses
        </Link>
      </div>
    );
  }

  const lessons = totalLessons(course);
  const done = course.modules.reduce(
    (sum, module) => sum + module.lessons.filter((lesson) => state.completedLessonIds.has(lesson.id)).length,
    0,
  );
  const percent = lessons === 0 ? 0 : Math.round((done / lessons) * 100);
  const completed = state.enrollments[course.id]?.status === 'completed' || (lessons > 0 && done >= lessons);

  return (
    <div className="space-y-4">
      <Link to="/dashboard/courses" className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800">
        <ArrowLeft className="w-3.5 h-3.5" /> All courses
      </Link>

      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700 ring-1 ring-emerald-200">
            <GraduationCap className="w-3 h-3" /> {course.category}
          </span>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600">
            {course.level}
          </span>
          <span className="inline-flex items-center gap-1 text-[11px] text-slate-500"><Layers className="w-3.5 h-3.5" /> {course.modules.length} modules</span>
          <span className="inline-flex items-center gap-1 text-[11px] text-slate-500"><BookOpen className="w-3.5 h-3.5" /> {lessons} lessons</span>
          <span className="inline-flex items-center gap-1 text-[11px] text-slate-500"><Clock className="w-3.5 h-3.5" /> {totalMinutes(course)} min</span>
        </div>
        <h1 className="mt-2 font-display text-xl font-bold text-slate-900">{course.title}</h1>
        <p className="mt-1 text-sm text-slate-600 leading-relaxed">{course.description}</p>

        <div className="mt-4 rounded-xl bg-slate-50 p-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-700">{done} of {lessons} lessons complete</span>
            <span className="font-bold text-emerald-700">{percent}%</span>
          </div>
          <div className="mt-1.5 h-2 rounded-full bg-white ring-1 ring-slate-200">
            <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${percent}%` }} />
          </div>
          <p className="mt-2 inline-flex items-center gap-1.5 text-[11px] text-slate-500">
            <Sparkles className="w-3.5 h-3.5 text-emerald-500" />
            Completing every lesson automatically adds this course to your public profile — clients see it under
            completed courses.
          </p>
        </div>
      </div>

      {justCompleted && (
        <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
          <PartyPopper className="w-5 h-5 text-emerald-600 mt-0.5" />
          <div>
            <p className="font-display font-bold text-emerald-900">Course completed</p>
            <p className="text-sm text-emerald-800">
              {course.title} is now on your profile as a completed course. Clients see it on your public
              profile and beside your skills.
            </p>
            <Link to="/dashboard/profile" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 underline">
              View my profile <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>
      )}

      <div className="space-y-3">
        {course.modules.map((module, moduleIndex) => {
          const moduleDone = module.lessons.filter((lesson) => state.completedLessonIds.has(lesson.id)).length;
          const isOpen = openModule === module.id;
          return (
            <div key={module.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
              <button
                type="button"
                onClick={() => setOpenModule(isOpen ? null : module.id)}
                className="flex w-full items-center justify-between gap-3 p-4 text-left hover:bg-slate-50"
                aria-expanded={isOpen}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-xs font-bold text-emerald-700">
                    {moduleIndex + 1}
                  </span>
                  <div className="min-w-0">
                    <h2 className="font-display text-sm font-bold text-slate-900">{module.title}</h2>
                    <p className="text-[11px] text-slate-500">{module.summary}</p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className={`text-[11px] font-semibold ${moduleDone === module.lessons.length ? 'text-emerald-700' : 'text-slate-500'}`}>
                    {moduleDone}/{module.lessons.length}
                  </span>
                  {isOpen ? <ChevronDown className="w-4 h-4 text-slate-400" /> : <ChevronRight className="w-4 h-4 text-slate-400" />}
                </div>
              </button>

              {isOpen && (
                <div className="border-t border-slate-100">
                  {module.lessons.map((lesson) => {
                    const isDone = state.completedLessonIds.has(lesson.id);
                    const isLessonOpen = openLesson === lesson.id;
                    return (
                      <div key={lesson.id} className="border-b border-slate-100 last:border-b-0">
                        <button
                          type="button"
                          onClick={() => setOpenLesson(isLessonOpen ? null : lesson.id)}
                          className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-slate-50"
                          aria-expanded={isLessonOpen}
                        >
                          <span className="flex min-w-0 items-center gap-2.5">
                            {isDone
                              ? <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                              : <span className="h-4 w-4 shrink-0 rounded-full border-2 border-slate-300" />}
                            <span className="truncate text-sm text-slate-800">{lesson.title}</span>
                          </span>
                          <span className="flex shrink-0 items-center gap-2 text-[11px] text-slate-400">
                            <Clock className="w-3 h-3" /> {lesson.duration_minutes} min
                            {isLessonOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                          </span>
                        </button>

                        {isLessonOpen && (
                          <div className="px-4 pb-4 pl-11">
                            <LessonBody text={lesson.body_md} />
                            <div className="mt-4 flex flex-wrap items-center gap-2">
                              {isDone ? (
                                <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700">
                                  <CheckCircle2 className="w-3.5 h-3.5" /> Completed
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => void completeLesson(lesson.id)}
                                  disabled={savingLesson === lesson.id}
                                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                                >
                                  {savingLesson === lesson.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                                  {savingLesson === lesson.id ? 'Saving…' : 'Mark lesson complete'}
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {completed && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
          <span className="font-semibold text-slate-900">Completed.</span> This course counts as a verified
          learning outcome on your profile. Keep your skills current from{' '}
          <Link to="/dashboard/profile" className="font-semibold text-emerald-700 underline">your profile</Link>.
        </div>
      )}
    </div>
  );
}
