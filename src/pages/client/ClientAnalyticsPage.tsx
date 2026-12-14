import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Briefcase,
  Crown,
  FileText,
  Loader2,
  RefreshCw,
  Target,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { useToast } from '../../components/Toast';
import { ProBadge } from '../../components/ProBadge';
import { formatCurrency } from '../../lib/currency';

type Timeframe = '7d' | '30d' | '90d' | '1y';

const TIMEFRAMES: { id: Timeframe; label: string; days: number }[] = [
  { id: '7d', label: '7 days', days: 7 },
  { id: '30d', label: '30 days', days: 30 },
  { id: '90d', label: '90 days', days: 90 },
  { id: '1y', label: '1 year', days: 365 },
];

interface ContractRow {
  id: string;
  status: string | null;
  created_at: string;
  project_id: string | null;
  escrow?: { amount: number | null; status: string | null }[] | null;
}

interface ProposalRow {
  id: string;
  status: string | null;
  proposed_rate: number | null;
  created_at: string;
}

interface ProjectRow {
  id: string;
  status: string | null;
  category: string | null;
  created_at: string;
}

interface BasicStats {
  spendReleased: number;
  activeContracts: number;
  contractsTotal: number;
  projectsPosted: number;
  proposalsReceived: number;
  hiresAccepted: number;
  averageHireValue: number;
  hireRate: number | null;
}

interface AdvancedStats {
  spendThisPeriod: number;
  spendPreviousPeriod: number;
  spendDeltaPct: number | null;
  hiresThisPeriod: number;
  hiresPreviousPeriod: number;
  funnel: { received: number; accepted: number; declined: number; pending: number };
  topCategories: { category: string; contracts: number; spend: number }[];
  averageRatingGiven: number | null;
  reviewsGiven: number;
}

const EMPTY_BASIC: BasicStats = {
  spendReleased: 0,
  activeContracts: 0,
  contractsTotal: 0,
  projectsPosted: 0,
  proposalsReceived: 0,
  hiresAccepted: 0,
  averageHireValue: 0,
  hireRate: null,
};

const EMPTY_ADVANCED: AdvancedStats = {
  spendThisPeriod: 0,
  spendPreviousPeriod: 0,
  spendDeltaPct: null,
  hiresThisPeriod: 0,
  hiresPreviousPeriod: 0,
  funnel: { received: 0, accepted: 0, declined: 0, pending: 0 },
  topCategories: [],
  averageRatingGiven: null,
  reviewsGiven: 0,
};

function releasedAmount(contract: ContractRow): number {
  const rows = Array.isArray(contract.escrow) ? contract.escrow : [];
  return rows
    .filter((row) => row.status === 'released')
    .reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
}

function deltaPct(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

/**
 * Client analytics.
 *
 * Basic numbers are free for every client: money actually released, active
 * contracts, projects posted, proposals received and the hire rate. Advanced
 * analytics (period-over-period spend, the full proposal funnel, category
 * breakdown and the rating you give) is the ₹199 Client Premium feature.
 *
 * Nothing here is estimated: every figure comes from rows the client owns and
 * the timeframe filter is applied to `created_at`, with the comparison window
 * being the equally long period immediately before it.
 */
export function ClientAnalyticsPage() {
  const { user } = useAuth();
  const toast = useToast();
  const [timeframe, setTimeframe] = useState<Timeframe>('30d');
  const [basic, setBasic] = useState<BasicStats>(EMPTY_BASIC);
  const [advanced, setAdvanced] = useState<AdvancedStats>(EMPTY_ADVANCED);
  const [isPro, setIsPro] = useState(false);
  const [loading, setLoading] = useState(true);

  const days = TIMEFRAMES.find((t) => t.id === timeframe)?.days ?? 30;

  const fetchAnalytics = useCallback(async () => {
    if (!user?.id) {
      setLoading(false);
      return;
    }
    try {
      const since = new Date(Date.now() - days * 86400000).toISOString();
      const previousSince = new Date(Date.now() - days * 2 * 86400000).toISOString();

      const [contractsRes, proposalsRes, projectsRes, reviewsRes, subRes] = await Promise.all([
        supabase
          .from('contracts')
          .select('id, status, created_at, project_id, escrow(amount, status)')
          .eq('client_id', user.id)
          .order('created_at', { ascending: false })
          .limit(1000),
        supabase
          .from('proposals')
          .select('id, status, proposed_rate, created_at, project:projects!inner(client_id)')
          .eq('project.client_id', user.id)
          .order('created_at', { ascending: false })
          .limit(1000),
        supabase
          .from('projects')
          .select('id, status, category, created_at')
          .eq('client_id', user.id)
          .order('created_at', { ascending: false })
          .limit(500),
        supabase
          .from('reviews')
          .select('rating')
          .eq('reviewer_id', user.id)
          .limit(500),
        supabase
          .from('subscriptions')
          .select('status, subscription_end_date, expiry_date, subscription_plans(price, name)')
          .eq('user_id', user.id)
          .in('status', ['active', 'trial'])
          .order('created_at', { ascending: false })
          .limit(1),
      ]);

      const contracts = (contractsRes.data || []) as unknown as ContractRow[];
      const proposals = (proposalsRes.data || []) as unknown as ProposalRow[];
      const projects = (projectsRes.data || []) as unknown as ProjectRow[];

      const inPeriod = (iso: string, from: string) => iso >= from;
      const acceptedStatuses = ['accepted', 'hired', 'completed'];

      // ── Basic (free) ──────────────────────────────────────────────────────
      const periodContracts = contracts.filter((c) => inPeriod(c.created_at, since));
      const releasedContracts = periodContracts.filter((c) => releasedAmount(c) > 0);
      const spendReleased = releasedContracts.reduce((sum, c) => sum + releasedAmount(c), 0);
      const acceptedProposals = proposals.filter((p) => acceptedStatuses.includes(String(p.status))).length;
      const proposalsReceived = proposals.length;

      setBasic({
        spendReleased,
        activeContracts: contracts.filter((c) => c.status === 'active' || c.status === 'in_progress').length,
        contractsTotal: contracts.length,
        projectsPosted: projects.filter((p) => inPeriod(p.created_at, since)).length,
        proposalsReceived,
        hiresAccepted: acceptedProposals,
        averageHireValue: releasedContracts.length > 0 ? Math.round(spendReleased / releasedContracts.length) : 0,
        hireRate: proposalsReceived > 0 ? Math.round((acceptedProposals / proposalsReceived) * 100) : null,
      });

      // ── Premium status (server-backed) ────────────────────────────────────
      const subRow = (subRes.data || [])[0] as
        | { status: string | null; subscription_end_date: string | null; expiry_date: string | null }
        | undefined;
      const plan = (subRes.data || [])[0] as { subscription_plans?: { price?: number } | null } | undefined;
      const end = subRow?.subscription_end_date || subRow?.expiry_date;
      const pro = Boolean(
        subRow &&
          (subRow.status === 'active' || subRow.status === 'trial') &&
          (!end || new Date(end).getTime() > Date.now()) &&
          (plan?.subscription_plans?.price ?? 0) > 0
      );
      setIsPro(pro);

      if (pro) {
        const thisPeriodContracts = contracts.filter((c) => inPeriod(c.created_at, since));
        const previousContracts = contracts.filter(
          (c) => inPeriod(c.created_at, previousSince) && !inPeriod(c.created_at, since)
        );
        const spendThisPeriod = thisPeriodContracts.reduce((sum, c) => sum + releasedAmount(c), 0);
        const spendPreviousPeriod = previousContracts.reduce((sum, c) => sum + releasedAmount(c), 0);

        const periodProposals = proposals.filter((p) => inPeriod(p.created_at, since));
        const funnel = {
          received: periodProposals.length,
          accepted: periodProposals.filter((p) => acceptedStatuses.includes(String(p.status))).length,
          declined: periodProposals.filter((p) => p.status === 'rejected' || p.status === 'declined').length,
          pending: periodProposals.filter((p) => !p.status || p.status === 'pending').length,
        };

        // Category breakdown: released money per project category in the period.
        const categoryByProject = new Map<string, string>();
        projects.forEach((p) => categoryByProject.set(p.id, p.category || 'Other'));
        const categoryTotals = new Map<string, { contracts: number; spend: number }>();
        periodContracts.forEach((c) => {
          const amount = releasedAmount(c);
          if (amount <= 0) return;
          const key = categoryByProject.get(String(c.project_id)) || 'Other';
          const current = categoryTotals.get(key) || { contracts: 0, spend: 0 };
          categoryTotals.set(key, { contracts: current.contracts + 1, spend: current.spend + amount });
        });
        const topCategories = [...categoryTotals.entries()]
          .map(([category, value]) => ({ category, ...value }))
          .sort((a, b) => b.spend - a.spend)
          .slice(0, 5);

        const reviews = (reviewsRes.data || []) as { rating: number | null }[];
        const rated = reviews.filter((r) => Number(r.rating) > 0);
        setAdvanced({
          spendThisPeriod,
          spendPreviousPeriod,
          spendDeltaPct: deltaPct(spendThisPeriod, spendPreviousPeriod),
          hiresThisPeriod: acceptedProposals,
          hiresPreviousPeriod: previousContracts.length,
          funnel,
          topCategories,
          averageRatingGiven:
            rated.length > 0
              ? Math.round((rated.reduce((sum, r) => sum + (Number(r.rating) || 0), 0) / rated.length) * 10) / 10
              : null,
          reviewsGiven: rated.length,
        });
      } else {
        setAdvanced(EMPTY_ADVANCED);
      }
    } catch (error) {
      console.error('Failed to load client analytics:', error);
      toast.error('Error', 'Could not load your analytics. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [user?.id, days, toast]);

  useEffect(() => {
    setLoading(true);
    void fetchAnalytics();
  }, [fetchAnalytics]);

  // Live: a release, a proposal or a project change updates the numbers.
  useEffect(() => {
    if (!user?.id) return;
    const channel = supabase
      .channel(`client-analytics-${user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'contracts', filter: `client_id=eq.${user.id}` }, () => void fetchAnalytics())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'proposals' }, () => void fetchAnalytics())
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [user?.id, fetchAnalytics]);

  const basicCards = useMemo(
    () => [
      { label: 'Released spend', value: formatCurrency(basic.spendReleased), icon: Wallet, hint: 'Escrow released to freelancers in this period' },
      { label: 'Active contracts', value: String(basic.activeContracts), icon: Briefcase, hint: 'Contracts you are currently running' },
      { label: 'Projects posted', value: String(basic.projectsPosted), icon: Target, hint: 'Projects created in this period' },
      { label: 'Proposals received', value: String(basic.proposalsReceived), icon: FileText, hint: 'All proposals on your projects' },
      { label: 'Hires', value: String(basic.hiresAccepted), icon: Users, hint: 'Proposals you accepted' },
      { label: 'Hire rate', value: basic.hireRate === null ? '—' : `${basic.hireRate}%`, icon: TrendingUp, hint: 'Hires ÷ proposals received' },
      { label: 'Avg hire value', value: formatCurrency(basic.averageHireValue), icon: BarChart3, hint: 'Released spend ÷ paid contracts' },
    ],
    [basic]
  );

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="w-8 h-8 animate-spin text-emerald-600" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 flex items-center gap-2 flex-wrap">
            Analytics
            {isPro && <ProBadge size="sm" />}
          </h1>
          <p className="text-sm text-slate-500">How your hiring is going — basic numbers free for every client.</p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={timeframe}
            onChange={(e) => setTimeframe(e.target.value as Timeframe)}
            className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
            aria-label="Analytics timeframe"
          >
            {TIMEFRAMES.map((t) => (
              <option key={t.id} value={t.id}>{t.label}</option>
            ))}
          </select>
          <button
            onClick={() => void fetchAnalytics()}
            className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 transition-colors min-h-11 min-w-11"
            aria-label="Refresh analytics"
          >
            <RefreshCw className="w-4 h-4 text-slate-500" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {basicCards.slice(0, 4).map(({ label, value, icon: Icon }) => (
          <div key={label} className="bg-white rounded-xl border border-slate-100 p-4 shadow-sm">
            <Icon className="w-4 h-4 text-emerald-600 mb-2" />
            <p className="text-xl font-bold text-slate-900">{value}</p>
            <p className="text-xs text-slate-500">{label}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
        {basicCards.slice(4).map(({ label, value, icon: Icon, hint }) => (
          <div key={label} className="bg-white rounded-xl border border-slate-100 p-4 shadow-sm">
            <Icon className="w-4 h-4 text-emerald-600 mb-2" />
            <p className="text-xl font-bold text-slate-900">{value}</p>
            <p className="text-xs text-slate-500">{label}</p>
            <p className="text-[10px] text-slate-400 mt-1">{hint}</p>
          </div>
        ))}
      </div>

      {isPro ? (
        <div className="space-y-4">
          <section className="bg-white rounded-xl border border-slate-100 p-5 shadow-sm">
            <h2 className="font-display font-bold text-slate-900 mb-3">Spend trend</h2>
            <div className="flex flex-wrap items-end gap-6">
              <div>
                <p className="text-xs text-slate-500">This period</p>
                <p className="text-2xl font-bold text-slate-900">{formatCurrency(advanced.spendThisPeriod)}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Previous period</p>
                <p className="text-xl font-semibold text-slate-600">{formatCurrency(advanced.spendPreviousPeriod)}</p>
              </div>
              <div className={`flex items-center gap-1 text-sm font-bold ${advanced.spendDeltaPct === null ? 'text-slate-400' : advanced.spendDeltaPct >= 0 ? 'text-emerald-600' : 'text-red-500'}`}>
                {advanced.spendDeltaPct === null ? (
                  'No previous period to compare'
                ) : (
                  <>
                    {advanced.spendDeltaPct >= 0 ? <ArrowUpRight className="w-4 h-4" /> : <ArrowDownRight className="w-4 h-4" />}
                    {Math.abs(advanced.spendDeltaPct)}% vs previous
                  </>
                )}
              </div>
            </div>
            <p className="text-[11px] text-slate-400 mt-2">
              Hires in this period: {advanced.hiresThisPeriod} · previous: {advanced.hiresPreviousPeriod}
            </p>
          </section>

          <section className="bg-white rounded-xl border border-slate-100 p-5 shadow-sm">
            <h2 className="font-display font-bold text-slate-900 mb-3">Proposal funnel</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { label: 'Received', value: advanced.funnel.received },
                { label: 'Accepted', value: advanced.funnel.accepted },
                { label: 'Declined', value: advanced.funnel.declined },
                { label: 'Pending', value: advanced.funnel.pending },
              ].map((item) => (
                <div key={item.label} className="rounded-xl bg-slate-50 p-3">
                  <p className="text-lg font-bold text-slate-900">{item.value}</p>
                  <p className="text-xs text-slate-500">{item.label}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="bg-white rounded-xl border border-slate-100 p-5 shadow-sm">
            <h2 className="font-display font-bold text-slate-900 mb-3">Top categories by spend</h2>
            {advanced.topCategories.length === 0 ? (
              <p className="text-sm text-slate-500">No released payments in this period yet.</p>
            ) : (
              <div className="space-y-2">
                {advanced.topCategories.map((row) => {
                  const max = advanced.topCategories[0].spend || 1;
                  return (
                    <div key={row.category}>
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-medium text-slate-700">{row.category}</span>
                        <span className="text-slate-500">{formatCurrency(row.spend)} · {row.contracts} hire{row.contracts === 1 ? '' : 's'}</span>
                      </div>
                      <div className="mt-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div className="h-full bg-emerald-500" style={{ width: `${Math.max(4, Math.round((row.spend / max) * 100))}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            <p className="text-[11px] text-slate-400 mt-3">
              Ratings you gave: {advanced.averageRatingGiven === null ? '—' : `${advanced.averageRatingGiven}/5`} ({advanced.reviewsGiven} review{advanced.reviewsGiven === 1 ? '' : 's'})
            </p>
          </section>
        </div>
      ) : (
        <section className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-5">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center flex-shrink-0">
              <Crown className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display font-bold text-slate-900">Advanced analytics is a Premium feature</h2>
              <p className="text-sm text-slate-600 mt-1">
                Spend trends against the previous period, the full proposal funnel, your top categories and the ratings you give — included in Client Premium at ₹199/month, payable with 199 Grow Coins at no extra charge.
              </p>
              <Link
                to="/client/premium"
                className="inline-flex items-center gap-2 mt-3 px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-700 transition-colors"
              >
                See Client Premium
              </Link>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

export default ClientAnalyticsPage;
