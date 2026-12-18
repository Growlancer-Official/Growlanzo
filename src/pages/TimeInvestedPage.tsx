import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BarChart3,
  BookOpen,
  Briefcase,
  CheckCircle2,
  Clock,
  Coins,
  FolderKanban,
  Handshake,
  Loader2,
  RefreshCw,
  Sparkles,
  Star,
  Timer,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { useToast } from '../components/Toast';
import { useGrowCoinBalance } from '../hooks/useGrowCoinBalance';
import {
  TIME_ACTIVITIES,
  encouragementFor,
  formatInvestedTime,
  nextTimeMilestone,
  type TimeActivityKey,
} from '../lib/growlanzoTime';

interface TimeLogRow {
  activity: string;
  seconds: number;
  logged_on: string;
}

interface Benefits {
  coinsEarned: number;
  primaryLabel: string;
  primaryValue: string;
  primaryHint: string;
  stats: Array<{ label: string; value: string; hint: string }>;
}

const EMPTY_BENEFITS: Benefits = {
  coinsEarned: 0,
  primaryLabel: 'Grow Coins earned',
  primaryValue: '0',
  primaryHint: 'Every completed project and verified referral pays Grow Coins.',
  stats: [],
};

/**
 * Time Invested on Growlanzo — shared page for BOTH roles.
 *
 * Same layout, same metrics, same activity breakdown for client and freelancer:
 *   • how much time you invested on Growlanzo
 *   • where that time went (what you did)
 *   • what you gained from it (benefits)
 *
 * Only real rows are shown: `platform_time_logs` (written by the layout
 * tracker through the log_time_invested RPC) and the user's own coins,
 * contracts, projects, courses and reviews. Nothing is estimated.
 */
export function TimeInvestedPage() {
  const { user } = useAuth();
  const toast = useToast();
  const { state: coinState } = useGrowCoinBalance(user?.id);
  const role = user?.role === 'client' ? 'client' : 'freelancer';
  const [logs, setLogs] = useState<TimeLogRow[]>([]);
  const [benefits, setBenefits] = useState<Benefits>(EMPTY_BENEFITS);
  const [loading, setLoading] = useState(true);

  const fetchTime = useCallback(async () => {
    if (!user?.id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const { data, error } = await (supabase as unknown as {
        from: (table: string) => {
          select: (columns: string) => {
            eq: (column: string, value: string) => Promise<{ data: unknown; error: unknown }>;
          };
        };
      })
        .from('platform_time_logs')
        .select('activity, seconds, logged_on')
        .eq('user_id', user.id);

      if (error) throw error;
      setLogs((data as TimeLogRow[]) || []);
    } catch (error) {
      console.error('Failed to load time invested:', error);
      toast.error('Error', 'Could not load your time invested. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [user?.id, toast]);

  const fetchBenefits = useCallback(async () => {
    if (!user?.id) return;
    try {
      if (role === 'client') {
        const [projectsRes, contractsRes, reviewsRes, completedRes] = await Promise.all([
          supabase.from('projects').select('id', { count: 'exact', head: true }).eq('client_id', user.id),
          supabase.from('contracts').select('id', { count: 'exact', head: true }).eq('client_id', user.id),
          supabase.from('reviews').select('id', { count: 'exact', head: true }).eq('reviewer_id', user.id),
          supabase
            .from('contracts')
            .select('id', { count: 'exact', head: true })
            .eq('client_id', user.id)
            .in('status', ['completed', 'approved', 'released', 'paid']),
        ]);
        setBenefits({
          coinsEarned: coinState.lifetimeEarned,
          primaryLabel: 'Projects posted',
          primaryValue: String(projectsRes.count ?? 0),
          primaryHint: 'Every project you post moves work forward.',
          stats: [
            { label: 'Hires made', value: String(contractsRes.count ?? 0), hint: 'Contracts started on your projects' },
            { label: 'Completed work', value: String(completedRes.count ?? 0), hint: 'Contracts finished and released' },
            { label: 'Reviews given', value: String(reviewsRes.count ?? 0), hint: 'Feedback that builds freelancer trust' },
          ],
        });
      } else {
        const [completedRes, coursesRes, approvedHoursRes, reviewsRes, proposalsRes] = await Promise.all([
          supabase
            .from('contracts')
            .select('id', { count: 'exact', head: true })
            .eq('freelancer_id', user.id)
            .in('status', ['completed', 'approved', 'released', 'paid']),
          (supabase as unknown as { from: (table: string) => { select: (columns: string, opts: { count: 'exact'; head: true }) => { eq: (column: string, value: string) => Promise<{ count: number | null }> } } })
            .from('skill_course_completions')
            .select('id', { count: 'exact', head: true })
            .eq('user_id', user.id),
          supabase
            .from('time_entries')
            .select('hours')
            .eq('freelancer_id', user.id)
            .eq('status', 'approved'),
          supabase.from('reviews').select('id', { count: 'exact', head: true }).eq('reviewee_id', user.id),
          supabase.from('proposals').select('id', { count: 'exact', head: true }).eq('freelancer_id', user.id),
        ]);
        const approvedHours = ((approvedHoursRes.data as { hours?: number }[] | null) || []).reduce(
          (sum, row) => sum + (Number(row.hours) || 0),
          0
        );
        setBenefits({
          coinsEarned: coinState.lifetimeEarned,
          primaryLabel: 'Contracts completed',
          primaryValue: String(completedRes.count ?? 0),
          primaryHint: 'Completed contracts build your seller level and trust.',
          stats: [
            { label: 'Approved work hours', value: `${approvedHours.toFixed(1)}h`, hint: 'Hours clients approved on your timesheets' },
            { label: 'Courses completed', value: String(coursesRes.count ?? 0), hint: 'Skill courses finished for your profile' },
            { label: 'Reviews received', value: String(reviewsRes.count ?? 0), hint: 'Client feedback on your work' },
            { label: 'Proposals sent', value: String(proposalsRes.count ?? 0), hint: 'Applications you submitted' },
          ],
        });
      }
    } catch (error) {
      console.error('Failed to load time benefits:', error);
    }
  }, [user?.id, role, coinState.lifetimeEarned]);

  useEffect(() => {
    void fetchTime();
    void fetchBenefits();
  }, [fetchTime, fetchBenefits]);

  // Live updates: the tracker writes every 30 seconds while the user is active.
  useEffect(() => {
    if (!user?.id) return;
    const channel = supabase
      .channel(`time-invested-${user.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'platform_time_logs', filter: `user_id=eq.${user.id}` },
        () => void fetchTime()
      )
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [user?.id, fetchTime]);

  const { totalSeconds, todaySeconds, monthSeconds, activeDays, breakdown } = useMemo(() => {
    const total = logs.reduce((sum, row) => sum + (Number(row.seconds) || 0), 0);
    const now = new Date();
    const todayKey = now.toISOString().slice(0, 10);
    const monthKey = todayKey.slice(0, 7);
    const today = logs
      .filter((row) => String(row.logged_on).slice(0, 10) === todayKey)
      .reduce((sum, row) => sum + (Number(row.seconds) || 0), 0);
    const month = logs
      .filter((row) => String(row.logged_on).slice(0, 7) === monthKey)
      .reduce((sum, row) => sum + (Number(row.seconds) || 0), 0);
    const days = new Set(logs.filter((row) => Number(row.seconds) > 0).map((row) => String(row.logged_on).slice(0, 10)));

    const byActivity = new Map<TimeActivityKey, number>();
    logs.forEach((row) => {
      const key = (row.activity as TimeActivityKey) || 'other';
      byActivity.set(key, (byActivity.get(key) || 0) + (Number(row.seconds) || 0));
    });
    const rows = TIME_ACTIVITIES.map((activity) => ({
      ...activity,
      seconds: byActivity.get(activity.key) || 0,
    }))
      .filter((row) => row.seconds > 0)
      .sort((a, b) => b.seconds - a.seconds);

    return {
      totalSeconds: total,
      todaySeconds: today,
      monthSeconds: month,
      activeDays: days.size,
      breakdown: rows,
    };
  }, [logs]);

  const milestone = nextTimeMilestone(totalSeconds);
  const totalHours = totalSeconds / 3600;
  const stats = [
    { label: 'Total time invested', value: formatInvestedTime(totalSeconds), icon: Timer },
    { label: 'This month', value: formatInvestedTime(monthSeconds), icon: BarChart3 },
    { label: 'Today', value: formatInvestedTime(todaySeconds), icon: Clock },
    { label: 'Active days', value: String(activeDays), icon: CheckCircle2 },
  ];

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-[#0B0F0C] rounded-xl flex items-center justify-center">
            <Timer className="w-4 h-4 text-white" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold text-[#0B0F0C]">Time Invested</h1>
            <p className="text-[#6A716B] mt-1">
              How much time you invested on Growlanzo, where it went, and what you gained.
            </p>
          </div>
        </div>
        <button
          onClick={() => { void fetchTime(); void fetchBenefits(); }}
          className="p-2 rounded-xl border border-[#E6E3DB] bg-white hover:bg-[#F7F6F2] transition-colors min-h-11 min-w-11 self-start"
          aria-label="Refresh time invested"
        >
          <RefreshCw className="w-4 h-4 text-[#6A716B]" />
        </button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="w-6 h-6 animate-spin text-[#14861F]" />
        </div>
      ) : (
        <>
          {/* Encouragement + milestone — the same for both roles */}
          <section className="bg-[#0B0F0C] rounded-xl p-5 text-white">
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 rounded-xl bg-[#14861F] flex items-center justify-center flex-shrink-0">
                <Sparkles className="w-5 h-5 text-white" />
              </div>
              <div className="flex-1">
                <p className="font-display font-bold">
                  {totalHours > 0
                    ? `You invested ${formatInvestedTime(totalSeconds)} on Growlanzo`
                    : 'Your time investment starts today'}
                </p>
                <p className="text-sm text-white/75 mt-1">{encouragementFor(role, totalSeconds)}</p>
                {milestone.nextHours !== null && (
                  <div className="mt-3">
                    <div className="flex items-center justify-between text-xs text-white/75 mb-1">
                      <span>Next milestone: {milestone.nextHours}h invested</span>
                      <span>{milestone.progressPct}%</span>
                    </div>
                    <div className="h-2 rounded-full bg-white/15 overflow-hidden">
                      <div
                        className="h-full bg-[#24BA35]"
                        style={{ width: `${Math.max(3, milestone.progressPct)}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Stats — same four cards for both roles */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {stats.map(({ label, value, icon: Icon }) => (
              <div key={label} className="bg-white rounded-xl border border-[#E6E3DB] p-4">
                <Icon className="w-4 h-4 text-[#14861F] mb-2" />
                <p className="text-xl font-bold text-[#0B0F0C]">{value}</p>
                <p className="text-xs text-[#6A716B]">{label}</p>
              </div>
            ))}
          </div>

          {/* Where the time went — same breakdown for both roles */}
          <section className="bg-white rounded-xl border border-[#E6E3DB] p-5">
            <h2 className="font-display font-bold text-[#0B0F0C] mb-1">Where your time went</h2>
            <p className="text-xs text-[#6A716B] mb-4">
              Time is counted only while your dashboard tab is open and active. Idle time is not counted.
            </p>
            {breakdown.length === 0 ? (
              <p className="text-sm text-[#6A716B]">
                No time recorded yet. Use your dashboard for a few minutes and this fills in automatically.
              </p>
            ) : (
              <div className="space-y-3">
                {breakdown.map((row) => {
                  const pct = totalSeconds > 0 ? Math.round((row.seconds / totalSeconds) * 100) : 0;
                  return (
                    <div key={row.key}>
                      <div className="flex items-center justify-between text-sm gap-3">
                        <span className="font-medium text-[#0B0F0C]">{row.label}</span>
                        <span className="text-[#6A716B] whitespace-nowrap">
                          {formatInvestedTime(row.seconds)} · {pct}%
                        </span>
                      </div>
                      <div className="mt-1 h-2 rounded-full bg-[#F7F6F2] overflow-hidden">
                        <div
                          className="h-full bg-[#14861F]"
                          style={{ width: `${Math.max(4, pct)}%` }}
                        />
                      </div>
                      <p className="text-[10px] text-[#6A716B] mt-1">{row.hint}</p>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Benefits — same layout, role-appropriate real numbers */}
          <section className="bg-white rounded-xl border border-[#E6E3DB] p-5">
            <h2 className="font-display font-bold text-[#0B0F0C] mb-1">What you gained</h2>
            <p className="text-xs text-[#6A716B] mb-4">
              Real numbers from your account — time well invested pays back in trust and rewards.
            </p>
            <div className="grid grid-cols-2 gap-3 mb-4">
              <div className="rounded-xl bg-[#EAF5EA] border border-[#C9E6CC] p-4">
                <Coins className="w-4 h-4 text-[#14861F] mb-2" />
                <p className="text-xl font-bold text-[#0B0F0C]">{benefits.coinsEarned}</p>
                <p className="text-xs text-[#6A716B]">Grow Coins earned</p>
              </div>
              <div className="rounded-xl bg-[#F7F6F2] border border-[#E6E3DB] p-4">
                {role === 'client' ? (
                  <FolderKanban className="w-4 h-4 text-[#14861F] mb-2" />
                ) : (
                  <Handshake className="w-4 h-4 text-[#14861F] mb-2" />
                )}
                <p className="text-xl font-bold text-[#0B0F0C]">{benefits.primaryValue}</p>
                <p className="text-xs text-[#6A716B]">{benefits.primaryLabel}</p>
              </div>
            </div>
            <p className="text-[11px] text-[#6A716B] mb-4">{benefits.primaryHint}</p>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {benefits.stats.map((item) => (
                <div key={item.label} className="rounded-xl bg-[#F7F6F2] p-3">
                  <p className="text-lg font-bold text-[#0B0F0C]">{item.value}</p>
                  <p className="text-xs text-[#6A716B]">{item.label}</p>
                  <p className="text-[10px] text-[#6A716B] mt-1">{item.hint}</p>
                </div>
              ))}
            </div>
            <div className="mt-4 flex flex-wrap gap-2 text-[11px] text-[#6A716B]">
              <span className="inline-flex items-center gap-1"><ArrowUpRight className="w-3 h-3 text-[#14861F]" />Private to you</span>
              <span className="inline-flex items-center gap-1"><Briefcase className="w-3 h-3 text-[#14861F]" />Same view for clients and freelancers</span>
              <span className="inline-flex items-center gap-1"><BookOpen className="w-3 h-3 text-[#14861F]" />Counts only active time</span>
              <span className="inline-flex items-center gap-1"><Star className="w-3 h-3 text-[#14861F]" />Real account data only</span>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

export default TimeInvestedPage;
