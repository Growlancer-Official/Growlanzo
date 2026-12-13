import { Fragment, useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  GraduationCap,
  Layers,
  Loader2,
  Lock,
  PartyPopper,
  ShieldCheck,
  Sparkles,
  Timer,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import {
  courseService,
  totalLessons,
  totalMinutes,
  type CourseState,
  type QuizResult,
  type QuizState,
  type SkillCourse,
} from '../../lib/courses';

function formatDuration(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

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
  const [quiz, setQuiz] = useState<QuizState | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [submittingQuiz, setSubmittingQuiz] = useState(false);
  const [quizResult, setQuizResult] = useState<QuizResult | null>(null);
  const [studySeconds, setStudySeconds] = useState(0);
  const [quizError, setQuizError] = useState(false);

  const loadQuiz = useCallback(async (courseId: string) => {
    setQuizError(false);
    const next = await courseService.getQuiz(courseId);
    setQuiz(next);
    if (!next) setQuizError(true);
  }, []);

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
      if (loaded && !cancelled) await loadQuiz(loaded.id);
    };
    void run();
    return () => { cancelled = true; };
  }, [slug, loadState, loadQuiz]);

  // A hard reload can resolve the session after the first load; retry the quiz
  // once the signed-in user is known so the card never stays empty.
  useEffect(() => {
    if (!course || !user?.id || quiz || quizError) return;
    void loadQuiz(course.id);
  }, [course, user?.id, quiz, quizError, loadQuiz]);

  // Study time: one minute per open lesson minute, written by the database with
  // per-call and per-day caps. The tab must be visible, so idle tabs do not count.
  useEffect(() => {
    if (!course || !user?.id || !openLesson) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void courseService.logStudy(course.id, 60).then((total) => setStudySeconds(total));
    }, 60_000);
    return () => { window.clearInterval(timer); };
  }, [course, user?.id, openLesson]);

  useEffect(() => {
    if (!course || !user?.id) return;
    let cancelled = false;
    void courseService.getStudyTime(user.id).then((totals) => {
      if (!cancelled) setStudySeconds(totals[course.id] ?? 0);
    });
    return () => { cancelled = true; };
  }, [course, user?.id]);

  async function submitQuiz() {
    if (!course || !quiz || submittingQuiz) return;
    if (Object.keys(answers).length < quiz.questions.length) {
      setError('Answer every question before submitting.');
      return;
    }
    setSubmittingQuiz(true);
    setError('');
    const response = await courseService.submitQuiz(
      course.id,
      quiz.questions.map((question) => ({ question_id: question.id, index: answers[question.id] ?? -1 })),
    );
    setSubmittingQuiz(false);
    if (!response.success || !response.result) {
      setError(response.error || 'Could not submit the test. Please try again.');
      await loadQuiz(course.id);
      return;
    }
    setQuizResult(response.result);
    await loadQuiz(course.id);
    if (response.result.passed) {
      setJustCompleted(true);
      await loadState();
    }
  }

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
  // A course is complete only when the test is passed: lessons alone are not a
  // verified outcome, and the database will not write a completion without it.
  const completed = Boolean(quiz?.passed) || state.enrollments[course.id]?.status === 'completed';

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
            Finish every lesson, then pass the final test. Only then does the course appear on your public profile
            with your score and study time.
          </p>
          <p className="mt-1 inline-flex items-center gap-1.5 text-[11px] text-slate-500">
            <Timer className="w-3.5 h-3.5 text-slate-400" />
            {studySeconds > 0 ? `${formatDuration(studySeconds)} invested so far` : 'Study time starts when you open a lesson'}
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

      {/* ── Final test ─────────────────────────────────────────────────── */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-600" />
            <div>
              <h2 className="font-display text-sm font-bold text-slate-900">Final test</h2>
              <p className="text-[11px] text-slate-500">
                80% to pass. Graded on the server, 3 attempts per day, 10 minutes between attempts.
              </p>
            </div>
          </div>
          {quiz && (
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-600">
              {quiz.attempts_left} of 3 attempts left today
            </span>
          )}
        </div>

        {!quiz && quizError ? (
          <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
            <span>The test could not be loaded.</span>
            <button
              type="button"
              onClick={() => { if (course) void loadQuiz(course.id); }}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-100"
            >
              Try again
            </button>
          </div>
        ) : !quiz ? (
          <p className="mt-3 text-xs text-slate-500">Loading the test…</p>
        ) : quiz.passed ? (
          <div className="mt-3 flex items-start gap-2 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">
            <CheckCircle2 className="mt-0.5 w-4 h-4 shrink-0" />
            <span>
              Passed. Your score and study time are on your public profile as a verified outcome.
            </span>
          </div>
        ) : !quiz.unlocked ? (
          <div className="mt-3 flex items-start gap-2 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
            <Lock className="mt-0.5 w-4 h-4 shrink-0 text-slate-400" />
            <span>
              Unlocks after every lesson is complete ({quiz.lessons_done} of {quiz.lessons_total} done).
              The test checks what you practised, so it opens last.
            </span>
          </div>
        ) : (
          <div className="mt-3 space-y-4">
            {quiz.cooldown_until && new Date(quiz.cooldown_until) > new Date() && (
              <div className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
                <AlertTriangle className="mt-0.5 w-3.5 h-3.5 shrink-0" />
                <span>
                  Next attempt opens at {new Date(quiz.cooldown_until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.
                  Use the time to reread the lesson you were least sure about.
                </span>
              </div>
            )}

            {quiz.questions.map((question, index) => {
              const chosen = answers[question.id];
              return (
                <fieldset key={question.id} className="rounded-lg border border-slate-200 p-3">
                  <legend className="px-1 text-xs font-semibold text-slate-500">Question {index + 1}</legend>
                  <p className="text-sm font-medium text-slate-900">{question.prompt}</p>
                  <div className="mt-2 space-y-1.5">
                    {question.options.map((option, optionIndex) => (
                      <label
                        key={optionIndex}
                        className={`flex cursor-pointer items-start gap-2 rounded-lg border px-2.5 py-2 text-xs ${
                          chosen === optionIndex
                            ? 'border-emerald-400 bg-emerald-50 text-emerald-900'
                            : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="radio"
                          name={question.id}
                          className="mt-0.5"
                          checked={chosen === optionIndex}
                          onChange={() => setAnswers((current) => ({ ...current, [question.id]: optionIndex }))}
                        />
                        <span>{option}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              );
            })}

            <button
              type="button"
              onClick={() => void submitQuiz()}
              disabled={submittingQuiz}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {submittingQuiz ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
              {submittingQuiz ? 'Checking…' : `Submit ${quiz.questions.length} answers`}
            </button>
          </div>
        )}

        {quizResult && (
          <div className={`mt-4 rounded-lg border p-3 ${quizResult.passed ? 'border-emerald-200 bg-emerald-50' : 'border-amber-200 bg-amber-50'}`}>
            <p className={`flex items-center gap-2 text-sm font-bold ${quizResult.passed ? 'text-emerald-900' : 'text-amber-900'}`}>
              {quizResult.passed ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
              {quizResult.score_percent}% — {quizResult.correct_count} of {quizResult.total_count} correct
              {quizResult.passed ? ' · passed' : ' · 80% needed'}
            </p>
            <ul className="mt-2 space-y-2">
              {quizResult.results.map((item, index) => {
                const question = quiz?.questions.find((entry) => entry.id === item.question_id);
                return (
                  <li key={item.question_id} className="text-xs leading-relaxed text-slate-700">
                    <span className={`font-semibold ${item.correct ? 'text-emerald-700' : 'text-amber-800'}`}>
                      {item.correct ? 'Correct' : 'Review'} · Q{index + 1}:
                    </span>{' '}
                    {item.explanation}
                    {!item.correct && question && (
                      <span className="mt-0.5 block text-slate-500">Answer: {question.options[item.correct_index]}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>

      {completed && (
        <div className="rounded-xl border border-emerald-200 bg-white p-4 text-sm text-slate-600">
          <span className="font-semibold text-slate-900">Verified.</span> This course is on your public profile
          with your test score and study time. Keep your skills current from{' '}
          <Link to="/dashboard/profile" className="font-semibold text-emerald-700 underline">your profile</Link>.
        </div>
      )}
    </div>
  );
}
