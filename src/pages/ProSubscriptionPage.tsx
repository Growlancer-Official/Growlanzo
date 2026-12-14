import { useState, useEffect } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle,
  ChevronDown,
  CreditCard,
  Crown,
  Gem,
  Headphones,
  Loader2,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { supabase, uniqueChannelName } from '../lib/supabase';
import { useAIWriterUsage } from '../hooks/useAIWriterUsage';
import { safeFormatDate } from '../utils/date';
import { formatCurrency } from '../lib/currency';
import { SubscriptionPayPalPayment } from '../components/SubscriptionPayPalPayment';
import { ProBadge } from '../components/ProBadge';
import { useToast } from '../components/Toast';
import { ConfirmModal } from '../components/ConfirmModal';
import { PageSkeleton } from '../components/PageSkeleton';
import { InfoTip } from '../components/InfoTip';
import { useGrowCoinBalance } from '../hooks/useGrowCoinBalance';
import { GROW_COIN, newCoinRequestKey, redeemGrowCoinsForPremium } from '../lib/growCoins';
import {
  isProSubscription,
  subscriptionService,
  type SubscriptionWithPlan,
  type AIPlan,
} from '../lib/subscriptionHelpers';

const FAQ_ITEMS = [
  {
    q: 'What does Premium include that Free does not?',
    a: 'Free gives you 10 AI assistant messages a month, 10 AI writings a month, the simple analytics dashboard and standard support. Premium (₹199/month, flat) adds only the gaps: 1,000 AI assistant messages a month, 1,000 AI writings a month, advanced analytics (earnings trends, the full proposal funnel, rating split and top categories) and priority support — plus the PRO badge. Your packages, proposals, visibility and matching score stay exactly the same.',
  },
  {
    q: 'Free and Premium look similar. Why pay ₹199?',
    a: 'Look at the caps. Free stops at 10 AI assistant messages a month and 10 AI writings a month (both reset monthly, never daily), has no advanced analytics and sits in the standard support queue. Premium raises both caps to 1,000 a month, unlocks advanced analytics and puts you in the priority queue with a faster AI lane — plus the PRO badge. If you never reach the Free caps, stay on Free. Pay only when you need more capacity.',
  },
  {
    q: 'Is there a second, higher tier?',
    a: 'No. ₹199/month is the only paid price in the product. There is no costlier tier to compare against and nothing is held back for a bigger plan — every paid feature ships in this one subscription.',
  },
  {
    q: 'Can I subscribe or cancel later?',
    a: 'Yes — subscribe from this page whenever you want and cancel just as easily, including in the middle of a trial. Nothing about your free freelancer account changes while you decide, and cancelling never deletes your work or profile.',
  },
  {
    q: 'What is the support difference between Free and Premium?',
    a: 'Support is included for every account: saved tickets, the in-app AI assistant, the Help Center and email. We acknowledge a request within 1 hour and target resolution within 24 hours. Premium adds priority support: the team is alerted the moment you open a ticket, it joins the priority queue and rides the faster AI lane. Every reply lands in your ticket, and you can also email support@growlanzo.com.',
  },
  {
    q: 'Does Premium boost my ranking or visibility?',
    a: 'No — never. Ranking, matching and visibility are 100% merit-based and identical for free and Premium freelancers. Premium only adds AI and analytics tools; it is never a pay-to-win boost.',
  },
  {
    q: 'Can I cancel anytime?',
    a: 'Yes — cancel from this page with one click. No contracts, no lock-in. You keep Premium access until the end of your current billing period, and you can renew whenever you like.',
  },
  {
    q: 'How does the 14-day free trial work?',
    a: 'Every new account gets one 14-day Premium trial with no credit card and no payment method on file. All Premium features are unlocked for the full 14 days. When the trial ends it simply stops — the account drops back to the free plan, nothing is charged, and no subscription is created behind your back. You can cancel the trial at any time from this page.',
  },
  {
    q: 'Are there any hidden fees?',
    a: 'No. Premium is a flat monthly price — what you see is what you pay. The 5% platform commission on contracts and the payout processing fee are separate, transparent costs that apply to everyone equally.',
  },
];

// Every card here must describe something the product actually does. Anything that
// is free for everyone (analytics, matching, packages) must NOT appear as an unlock.
const UNLOCKS = [
  {
    icon: Gem,
    title: 'Advanced Analytics',
    text: 'Earnings and profile-view trends against the previous period, the full proposal funnel, your rating split and your top paying categories — updated live. The simple dashboard stays free for every freelancer.',
  },
  {
    icon: MessageSquare,
    title: '1,000 AI assistant messages/month',
    text: '1,000 AI assistant messages a month — about 33 a day, well above normal use. Basic gets 10 a month, and standard fair-use rate limits protect the service for everyone.',
  },
  {
    icon: Sparkles,
    title: 'AI Writing — 1,000 generations/month',
    text: 'AI-generated titles, descriptions and cover letters, raised to 1,000 generations a month. Basic gets 10 a month.',
  },
  {
    icon: CheckCircle,
    title: 'PRO badge everywhere',
    text: 'The green PRO badge appears next to your name on your profile, in search results, proposals, contracts and reviews — so clients see the same credibility signal everywhere. It is never a ranking boost.',
  },
  {
    icon: Headphones,
    title: 'Priority support',
    text: 'The team is alerted the moment you open a ticket, your ticket joins the priority queue and uses the faster AI lane — and every reply lands inside the app. Support (tickets, AI, Help Center, 1-hour acknowledgement) stays free for everyone.',
  },
  {
    icon: RefreshCw,
    title: '14-day free trial',
    text: 'One 14-day trial per account, with no card and no payment method required. It ends on its own — nothing is charged.',
  },
];

const CLIENT_UNLOCKS = [
  {
    icon: Gem,
    title: 'Advanced hiring analytics',
    text: 'Spend and hiring trends against the previous period, your proposal-to-hire funnel, top categories and rating split — updated live. Basic analytics stays free for every client.',
  },
  {
    icon: MessageSquare,
    title: '1,000 AI assistant messages/month',
    text: '1,000 AI assistant messages a month for planning briefs and shortlisting talent. Basic gets 10 a month, and standard fair-use rate limits protect the service.',
  },
  {
    icon: Sparkles,
    title: 'AI writing — 1,000 generations/month',
    text: 'AI-written project titles and briefs, raised to 1,000 generations a month. Basic clients get 10 a month.',
  },
  {
    icon: CheckCircle,
    title: 'Custom projects included',
    text: 'Posting a custom project normally costs 100 Grow Coins. On Premium it is included — no coins are charged.',
  },
  {
    icon: CheckCircle,
    title: 'PRO badge everywhere',
    text: 'The green PRO badge appears next to your name on your account, project posts and conversations. It is never a ranking or matching boost.',
  },
  {
    icon: Headphones,
    title: 'Priority support',
    text: 'The team is alerted the moment you open a ticket, your ticket joins the priority queue and uses the faster AI lane — and every reply lands inside the app. Support (tickets, AI, Help Center, 1-hour acknowledgement) stays free for every client.',
  },
  {
    icon: RefreshCw,
    title: '14-day free trial',
    text: 'One 14-day trial per account, with no card and no payment method required. Cancel anytime; it ends by itself and nothing is charged.',
  },
];

const CLIENT_FAQ_ITEMS = [
  {
    q: 'What does Client Premium include that Free does not?',
    a: 'Free gives a client 10 AI assistant messages a month, 10 AI writings a month, the simple hiring dashboard, custom project posting for 100 Grow Coins and standard support. Client Premium (₹199/month, flat) adds only the gaps: 1,000 AI assistant messages a month, AI project writing at 1,000 generations a month, advanced hiring analytics, custom project posting included at 0 coins and priority support — plus the PRO badge. It never changes how freelancers see or rank your projects.',
  },
  {
    q: 'Free and Client Premium look similar. Why pay ₹199?',
    a: 'Check the caps. Free stops at 10 AI assistant messages a month, 10 AI writings a month, the simple dashboard, a 100-coin custom project and the standard support queue. Client Premium raises both caps to 1,000 a month, unlocks advanced hiring analytics, includes custom project posting at 0 coins and moves you to the priority queue. If the Free caps are enough for you, stay on Free.',
  },
  {
    q: 'How do I pay with Grow Coins?',
    a: 'One Grow Coin is worth ₹1, so one month costs 199 coins — exactly the ₹199 price with no extra charge. Redeem from the plan card (or the Refer & Hire page) and Premium activates the moment the coins leave your balance.',
  },
  {
    q: 'Is the custom-project fee extra on top?',
    a: 'No. A custom project normally needs a 100-coin credit. While your Client Premium is active, that credit is issued for 0 coins, so you pay nothing extra.',
  },
  {
    q: 'Does Premium boost my projects or hide freelancers from me?',
    a: 'No. Matching, ranking and visibility are 100% merit-based for freelancers and identical for every client. Premium only adds AI, analytics and the included custom project.',
  },
  {
    q: 'Can I cancel anytime?',
    a: 'Yes — one click, no lock-in, including during the free trial. You keep Premium until the end of the current period (or the end of the trial), then the account returns to the free plan automatically.',
  },
  {
    q: 'How does the 14-day free trial work?',
    a: 'Every new client account gets one 14-day Client Premium trial with no credit card. Everything paid — 1,000 AI assistant messages, 1,000 AI writings, advanced hiring analytics, priority support, the PRO badge and custom project posting included — is unlocked for the 14 days. When it ends, nothing is charged and the account drops back to the free plan.',
  },
  {
    q: 'What support do I get on the free plan?',
    a: 'Support is included for every account: saved tickets, the in-app AI assistant, the Help Center and email. We acknowledge a request within 1 hour and target resolution within 24 hours. Client Premium adds priority support: the team is alerted the moment you open a ticket and it joins the priority queue. You can also email support@growlanzo.com on either tier.',
  },
];

export function ProSubscriptionPage() {
  const { user } = useAuth();
  // The same page serves both roles: the plan row, the copy and the coin price
  // are chosen from the signed-in account's role, never from a URL parameter.
  const isClientRole = user?.role === 'client';
  const { state: coinState, refresh: refreshCoins } = useGrowCoinBalance(user?.id);
  const [redeemingCoins, setRedeemingCoins] = useState(false);
  const [subscription, setSubscription] = useState<SubscriptionWithPlan | null>(null);
  const [plans, setPlans] = useState<AIPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [showPayPal, setShowPayPal] = useState(false);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [upgrading, setUpgrading] = useState<string | null>(null);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  // One free trial per user — fresh freelancers see ONLY "Start Free Trial";
  // after the trial is used, the same CTA becomes "Upgrade" (wallet/Razorpay).
  const [trialUsed, setTrialUsed] = useState(false);
  // Live values, not labels: the server's own counters for this account, so a
  // client and a freelancer see the same truth about what is left on Free.
  const { usage: writerUsage } = useAIWriterUsage();
  const [aiUsage, setAiUsage] = useState<{ used: number; limit: number; unlimited: boolean } | null>(null);
  const toast = useToast();

  useEffect(() => {
    if (!user) return;

    const fetchData = async () => {
      try {
        const [plansResult, subResult] = await Promise.all([
          subscriptionService.getPlans(isClientRole ? 'client' : 'freelancer'),
          subscriptionService.getCurrentSubscription(user.id),
        ]);

        if (plansResult.success && plansResult.plans) {
          setPlans(plansResult.plans);
        }
        if (subResult.success) {
          setSubscription(subResult.subscription ?? null);
        }
        setTrialUsed(await subscriptionService.hasUsedFreeTrial(user.id));
        setLoading(false);
      } catch (error) {
        console.error('Error fetching data:', error);
        setLoading(false);
      }
    };

    void fetchData();

    const unsubscribe = subscriptionService.subscribeToChanges(user.id, () => {
      void fetchData();
    });

    return unsubscribe;
  }, [user, isClientRole]);

  // Live AI-assistant allowance. ai_support_entitlement() reads the same rows
  // consume_ai_message() writes, so the panel can never disagree with what a
  // send will be allowed. Realtime + focus keep it current while the page is open.
  useEffect(() => {
    if (!user?.id) {
      setAiUsage(null);
      return;
    }
    let cancelled = false;
    const load = async () => {
      const { data, error } = await supabase.rpc('ai_support_entitlement' as any);
      if (cancelled || error) return;
      const row = (data || {}) as Record<string, unknown>;
      setAiUsage({
        used: Number(row.used) || 0,
        limit: Number(row.limit) || 10,
        unlimited: row.unlimited === true,
      });
    };
    void load();
    const sync = () => {
      if (document.visibilityState === 'visible') void load();
    };
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', sync);
    const channel = supabase
      .channel(uniqueChannelName('plan-live-usage', user.id))
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'usage_logs', filter: `user_id=eq.${user.id}` },
        () => void load()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'subscriptions', filter: `user_id=eq.${user.id}` },
        () => void load()
      )
      .subscribe();
    return () => {
      cancelled = true;
      window.removeEventListener('focus', sync);
      document.removeEventListener('visibilitychange', sync);
      void supabase.removeChannel(channel);
    };
  }, [user?.id]);

  const isPro = isProSubscription(subscription);
  const trialDaysLeft =
    subscription?.status === 'trial' && subscription.trial_end_date
      ? Math.max(0, Math.ceil((new Date(subscription.trial_end_date).getTime() - Date.now()) / 86_400_000))
      : null;

  const handleUpgrade = (planId: string, startTrial = false) => {
    setSelectedPlanId(planId);
    if (startTrial) {
      // Fresh freelancer — start the free trial directly (no payment needed)
      void (async () => {
        if (!user) return;
        setUpgrading(planId);
        try {
          const result = await subscriptionService.subscribeToPlan(user.id, planId);
          if (result.success) {
            toast.success(
              `Trial started`,
              `Your 14-day Premium trial is active. Nothing will be charged — it ends on its own and you can cancel anytime.`
            );
            setSubscription(result.subscription ?? null);
            setTrialUsed(true);
          } else {
            toast.error('Failed', result.error || 'Failed to start free trial.');
          }
        } finally {
          setUpgrading(null);
        }
      })();
      return;
    }
    setShowPayPal(true);
  };

  const handleCancel = async () => {
    if (!subscription?.id || !user) return;
    setCancelling(true);

    const result = await subscriptionService.cancelSubscription(subscription.id, user.id);
    if (result.success) {
      toast.success('Subscription will be cancelled at the end of your billing period.');
      // Refresh
      const subResult = await subscriptionService.getCurrentSubscription(user.id);
      if (subResult.success) setSubscription(subResult.subscription ?? null);
    } else {
      toast.error(result.error || 'Failed to cancel subscription.');
    }

    setCancelling(false);
    setShowCancelConfirm(false);
  };

  const handleRenew = async () => {
    if (!subscription?.id || !user) return;
    setCancelling(true);

    const result = await subscriptionService.renewSubscription(subscription.id, user.id);
    if (result.success) {
      toast.success('Subscription renewed — auto-renewal re-enabled.');
      const subResult = await subscriptionService.getCurrentSubscription(user.id);
      if (subResult.success) setSubscription(subResult.subscription ?? null);
    } else {
      toast.error(result.error || 'Failed to renew subscription.');
    }

    setCancelling(false);
  };

  const refreshSubscription = async () => {
    if (!user) return;
    const result = await subscriptionService.getCurrentSubscription(user.id);
    if (result.success) setSubscription(result.subscription ?? null);
    setShowPayPal(false);
    setLoading(false);
  };

  /** Pay a month with Grow Coins — 1 coin = ₹1, so 199 coins, no extra charge. */
  const handleCoinRedeem = async () => {
    setRedeemingCoins(true);
    try {
      const result = await redeemGrowCoinsForPremium(newCoinRequestKey());
      toast.success(
        'Premium activated',
        `${result?.coins ?? GROW_COIN.premiumCost} Grow Coins paid for one month of Premium.`
      );
      await Promise.all([refreshSubscription(), refreshCoins()]);
    } catch (error) {
      toast.error('Could not redeem coins', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setRedeemingCoins(false);
    }
  };

  const unlocks = isClientRole ? CLIENT_UNLOCKS : UNLOCKS;
  const faqItems = isClientRole ? CLIENT_FAQ_ITEMS : FAQ_ITEMS;

  const selectedPlan = plans.find((p) => p.id === selectedPlanId);

  // ONE paid tier: premium_monthly (₹199/month) carries every paid feature —
  // advanced analytics included. There is no second tier, so there is no ladder
  // to render and nothing held back for a costlier plan. Explicit ID checks +
  // is_active guards so stray seed rows never leak into the UI.
  const TIER_IDS: readonly string[] = isClientRole ? ['client_premium_monthly'] : ['premium_monthly'];
  const tierPlans = TIER_IDS.map((id) => plans.find((p) => p.id === id && p.price > 0 && p.is_active)).filter(
    (p): p is AIPlan => Boolean(p),
  );
  // Defensive fallback: if the canonical row is missing (unreachable backend,
  // fresh environment) show the single active paid plan rather than nothing.
  const displayPlans = tierPlans.length > 0 ? tierPlans : plans.filter((p) => p.price > 0 && p.is_active).slice(0, 1);
  // For comparison table: Free vs Premium
  const freePlan = plans.find((p) => p.price === 0);

  // Comparison matrix, grouped by what the user is trying to decide.
  // RANKING/MATCHING/VISIBILITY ARE NEVER TIERED — merit-based for everyone.
  // Every cap is monthly (Pro 1,000/month vs Basic 10/month). No daily caps.
  // Basic analytics stays free for every account; advanced analytics is the
  // only analytics difference. Support has two real tiers (basic/priority).
  // ONLY the differences belong here. A row that says the same thing on both
  // sides is not a Pro benefit, so it would make the paid plan look like the
  // free one. Everything identical lives in the shared panel below the table.
  const comparisonGroups: Array<{
    group: string;
    hint: string;
    rows: Array<{ key: string; label: string; free: string; premium: string; freeOk?: boolean; premiumOk?: boolean }>;
  }> = [
    {
      group: 'AI capacity',
      hint: 'What you can send and write — this is exactly where Free stops.',
      rows: [
        {
          key: 'ai_messages',
          label: 'AI assistant messages',
          free: freePlan && freePlan.ai_messages_limit < 1000 ? `${freePlan.ai_messages_limit}/month` : '10/month',
          premium: '1,000 per month',
          freeOk: true,
          premiumOk: true,
        },
        {
          key: 'ai_writing',
          label: isClientRole ? 'AI project writing' : 'AI writing (titles, briefs, proposals)',
          free: '10 per month',
          premium: '1,000 per month',
          freeOk: true,
          premiumOk: true,
        },
        ...(isClientRole
          ? [
              {
                key: 'custom_project',
                label: 'Custom project posting',
                free: '100 Grow Coins',
                premium: 'Included — 0 coins',
                freeOk: true,
                premiumOk: true,
              },
            ]
          : []),
      ],
    },
    {
      group: 'Analytics',
      hint: 'The simple dashboard is free forever. Trends and funnels are paid.',
      rows: [
        {
          key: 'advanced_analytics',
          label: 'Advanced analytics',
          free: 'Not included — simple dashboard only',
          premium: isClientRole ? 'Spend trends, funnel, categories, ratings' : 'Earnings trends, funnel, categories, ratings',
          freeOk: false,
          premiumOk: true,
        },
      ],
    },
    {
      group: 'Speed & credibility',
      hint: 'Faster help and a visible badge. Never a ranking boost.',
      rows: [
        {
          key: 'support_priority',
          label: 'Support queue',
          free: 'Standard queue (1-hour acknowledgement target)',
          premium: 'Priority queue · faster AI lane',
          freeOk: false,
          premiumOk: true,
        },
        {
          key: 'badge',
          label: 'PRO badge next to your name',
          free: 'None',
          premium: 'Profile, search, proposals, contracts',
          freeOk: false,
          premiumOk: true,
        },
      ],
    },
  ];

  // On every plan, with or without Premium. Shown separately as facts — never
  // as a paid unlock, because paying does not change any of them.
  const sharedOnEveryPlan: Array<{ label: string; value: string }> = [
    { label: 'Escrow, disputes & contract workspace', value: 'Included' },
    { label: 'Platform commission', value: 'Flat 5% on release — unchanged' },
    { label: 'AI-powered matching & ranking', value: 'Merit-based — identical' },
    ...(isClientRole
      ? []
      : [{ label: '3-tier service packages', value: 'Included' }]),
    { label: 'Basic analytics dashboard', value: 'Included — free for everyone' },
    { label: 'Support — tickets, AI support, Help Center', value: 'Basic support included' },
  ];

  if (loading) {
    return <PageSkeleton />;
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 bg-gradient-to-br from-emerald-500 to-teal-600 rounded-xl flex items-center justify-center shadow-lg shadow-emerald-500/20 flex-shrink-0">
          <Crown className="w-4 h-4 text-white" />
        </div>
        <div className="min-w-0">
          <h1 className="font-display text-xl font-bold text-slate-900 flex items-center gap-2">
            Premium
            <InfoTip title="Growlanzo Premium" text="One plan, ₹199/month, everything included. Premium raises both AI allowances to 1,000 a month (assistant messages and writings), adds advanced analytics (earnings and view trends, the full proposal funnel, your rating split and your top paying categories) and a Premium badge. There is no higher tier. It never affects your packages, visibility, ranking or matching — those stay merit-based and free for everyone." />
          </h1>
          <p className="text-slate-500 mt-0.5 text-sm">
            {isClientRole
              ? 'One plan — ₹199/month for clients. Try everything free for 14 days, no card needed.'
              : 'One plan — ₹199/month. Try everything free for 14 days, no card needed.'}
          </p>
        </div>
      </div>

      {/* Subscription Status Banner */}
      {isPro && subscription && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex items-start sm:items-center gap-3">
          <CheckCircle className="text-emerald-600 w-6 h-6 flex-shrink-0 mt-0.5 sm:mt-0" />
          <div className="min-w-0">
            <p className="text-emerald-900 font-bold text-sm flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>You are on {subscription.subscription_plans?.name || 'Pro'} plan</span>
              <ProBadge size="xs" />
            </p>
            <p className="text-emerald-700 text-xs mt-0.5">
              {subscription.cancel_at_period_end
                ? 'Cancels at period end — renew below to keep Premium active.'
                : `Next renewal: ${
                    subscription.subscription_end_date
                      ? (safeFormatDate(subscription.subscription_end_date) || '—')
                      : subscription.trial_end_date
                      ? `Trial ends ${safeFormatDate(subscription.trial_end_date) || '—'}`
                      : 'N/A'
                  }`}
            </p>
          </div>
        </div>
      )}

      {/* Trial strip — the promise above the price, not hidden in the FAQ. */}
      <div className="rounded-xl border border-emerald-200 bg-gradient-to-r from-emerald-50 to-teal-50 px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
        <span className="inline-flex items-center gap-2 font-bold text-emerald-800 text-sm">
          <Sparkles className="w-4 h-4" />
          14 days free — no card required
        </span>
        <span className="text-xs text-emerald-700 sm:border-l sm:border-emerald-200 sm:pl-4">
          One trial per account for freelancers and clients. It ends by itself, nothing is charged, and you can
          cancel anytime.
        </span>
      </div>

      {/* Live usage — the real server counters for THIS account (client or
          freelancer). Real numbers are what make the upgrade decision honest. */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-sm font-bold text-slate-900">Your live usage</h2>
          <span className="text-[10.5px] text-slate-400">Updates automatically — no refresh needed</span>
        </div>
        <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
          {/* AI messages this month */}
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">AI messages this month</p>
            <p className="mt-1 text-lg font-extrabold text-slate-900">
              {aiUsage ? (aiUsage.unlimited ? 'Unlimited' : `${aiUsage.used}/${aiUsage.limit}`) : '—'}
            </p>
            {aiUsage && !aiUsage.unlimited && (
              <>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    className={`h-full rounded-full ${aiUsage.used >= aiUsage.limit ? 'bg-red-500' : 'bg-emerald-500'}`}
                    style={{ width: `${Math.min(100, Math.round((aiUsage.used / aiUsage.limit) * 100))}%` }}
                  />
                </div>
                <p className="mt-1 text-[10.5px] text-slate-500">
                  {Math.max(0, aiUsage.limit - aiUsage.used)} left · resets monthly
                </p>
              </>
            )}
            {aiUsage?.unlimited && <p className="mt-1 text-[10.5px] text-emerald-600 font-semibold">Pro plan</p>}
          </div>

          {/* AI writes today */}
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              {writerUsage?.isPro ? 'AI writes this month' : 'AI writes this month'}
            </p>
            <p className="mt-1 text-lg font-extrabold text-slate-900">
              {writerUsage ? `${writerUsage.used}/${writerUsage.limit}` : '—'}
            </p>
            {writerUsage && (
              <>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    className={`h-full rounded-full ${writerUsage.used >= writerUsage.limit ? 'bg-red-500' : 'bg-emerald-500'}`}
                    style={{ width: `${Math.min(100, Math.round((writerUsage.used / writerUsage.limit) * 100))}%` }}
                  />
                </div>
                <p className="mt-1 text-[10.5px] text-slate-500">
                  {writerUsage.isPro ? 'Pro plan · resets monthly' : 'Basic plan · resets monthly'}
                </p>
              </>
            )}
          </div>

          {/* Plan state */}
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Your plan</p>
            <p className="mt-1 text-lg font-extrabold text-slate-900">
              {isPro ? (trialDaysLeft !== null ? `Trial · ${trialDaysLeft} day${trialDaysLeft === 1 ? '' : 's'} left` : 'Pro active') : 'Free plan'}
            </p>
            <p className="mt-1 text-[10.5px] text-slate-500">
              {isPro
                ? trialDaysLeft !== null
                  ? 'Ends by itself · nothing is charged'
                  : subscription?.subscription_end_date
                    ? `Renews ${safeFormatDate(subscription.subscription_end_date) || '—'}`
                    : 'Active'
                : 'No card · no charge'}
            </p>
          </div>
        </div>
        {!isPro && (
          <p className="mt-3 text-[11px] text-slate-500">
            These are the real server values. Free stops at {aiUsage?.limit ?? 10} AI messages and 10 AI
            writes a month — every allowance resets monthly, never daily. Pro raises both to 1,000 a
            month.
          </p>
        )}
      </div>

      {/* Plan + Benefits: 2-col dashboard layout */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 items-start">
        {/* Plan Card */}
        <div className="lg:col-span-2 grid grid-cols-1 gap-4">
          {displayPlans.map((plan) => {
            const isCurrentPlan = subscription?.plan_id === plan.id;

            return (
              <div
                key={plan.id}
                className={`relative rounded-2xl p-6 border bg-white transition-all ${
                  isCurrentPlan ? 'border-emerald-300 ring-2 ring-emerald-100' : 'border-slate-200'
                }`}
              >
                {isCurrentPlan && (
                  <div className="absolute top-4 right-4 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-700 text-[11px] font-bold uppercase tracking-wider">
                    Current Plan
                  </div>
                )}

                <div className="p-2.5 rounded-xl w-fit mb-4 bg-emerald-100">
                  <Crown className="w-5 h-5 text-emerald-600" />
                </div>

                <h3 className="font-display text-lg font-bold text-slate-900 flex flex-wrap items-center gap-2">
                  {plan.name}
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700">
                    Everything included
                  </span>
                </h3>
                <p className="text-sm text-slate-500 mt-0.5">{plan.description}</p>

                <div className="flex items-baseline gap-1 mt-4">
                  <span className="font-display text-4xl font-extrabold text-slate-900">
                    {formatCurrency(plan.price)}
                  </span>
                  <span className="text-slate-400 font-semibold text-sm">/month</span>
                </div>
                {plan.trial_days > 0 && !isCurrentPlan && (
                  <p className="text-xs text-emerald-600 font-semibold mt-1.5">
                    {plan.trial_days}-day free trial · no card required
                  </p>
                )}

                {/* Action Button */}
                <div className="mt-6">
                  {isCurrentPlan ? (
                    subscription?.cancel_at_period_end ? (
                      <div className="space-y-2">
                        <button
                          onClick={() => void handleRenew()}
                          disabled={cancelling}
                          className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold transition-all text-sm disabled:opacity-50"
                        >
                          {cancelling ? 'Renewing...' : 'Renew Now'}
                        </button>
                        <p className="text-xs text-amber-600 text-center font-medium">
                          Your {plan.name} plan ends at period end — renew to keep it active.
                        </p>
                      </div>
                    ) : (
                      <button
                        onClick={() => setShowCancelConfirm(true)}
                        className="w-full py-2.5 rounded-xl font-bold transition-all text-sm bg-slate-100 text-slate-700 hover:bg-slate-200"
                      >
                        Cancel Subscription
                      </button>
                    )
                  ) : plan.trial_days > 0 && !trialUsed ? (
                    <button
                      onClick={() => handleUpgrade(plan.id, true)}
                      disabled={upgrading === plan.id}
                      className="w-full py-2.5 rounded-xl font-bold transition-all shadow-lg shadow-emerald-600/20 active:scale-[0.98] flex items-center justify-center gap-2 text-sm bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {upgrading === plan.id ? (
                        <>
                          <Loader2 className="animate-spin w-4 h-4" />
                          Processing...
                        </>
                      ) : (
                        <>
                          Start {plan.trial_days}-day free trial
                          <ArrowRight className="w-4 h-4" />
                        </>
                      )}
                    </button>
                  ) : (
                    <button
                      onClick={() => handleUpgrade(plan.id)}
                      disabled={upgrading === plan.id}
                      className="w-full py-2.5 rounded-xl font-bold transition-all shadow-lg shadow-emerald-600/20 active:scale-[0.98] flex items-center justify-center gap-2 text-sm bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {upgrading === plan.id ? (
                        <>
                          <Loader2 className="animate-spin w-4 h-4" />
                          Processing...
                        </>
                      ) : (
                        <>
                          Upgrade to {plan.name}
                          <ArrowRight className="w-4 h-4" />
                        </>
                      )}
                    </button>
                  )}
                </div>

                {/* Grow Coins — 1 coin = ₹1, so 199 coins for a month, no extra charge */}
                {!isCurrentPlan && (
                  <div className="mt-3">
                    <button
                      type="button"
                      onClick={() => void handleCoinRedeem()}
                      disabled={redeemingCoins || coinState.available < GROW_COIN.premiumCost}
                      className="w-full py-2.5 rounded-xl font-bold text-sm transition-all border-2 border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                    >
                      {redeemingCoins
                        ? 'Redeeming…'
                        : `Pay with ${GROW_COIN.premiumCost} Grow Coins`}
                    </button>
                    <p className="mt-1.5 text-[11px] text-slate-500 text-center">
                      {coinState.available} coins available · 1 coin = ₹1 · no extra charge
                      {coinState.available < GROW_COIN.premiumCost && ' · earn coins from referrals'}
                    </p>
                  </div>
                )}

                {/* Trust Badges */}
                <div className="mt-5 pt-4 border-t border-slate-100 flex flex-wrap items-center gap-x-4 gap-y-2">
                  <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-400 uppercase tracking-wide">
                    <ShieldCheck className="text-emerald-500 w-3.5 h-3.5" />
                    Secure Payment
                  </span>
                  <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-400 uppercase tracking-wide">
                    <RefreshCw className="text-emerald-500 w-3.5 h-3.5" />
                    Cancel Anytime
                  </span>
                  <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-400 uppercase tracking-wide">
                    <ShieldCheck className="text-emerald-500 w-3.5 h-3.5" />
                    No Card Needed
                  </span>
                  <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-400 uppercase tracking-wide">
                    <CreditCard className="text-emerald-500 w-3.5 h-3.5" />
                    UPI / Cards
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {/* What Premium Unlocks */}
        <div className="lg:col-span-3">
          <h2 className="font-display text-lg font-bold text-slate-900 mb-1">What the paid tiers unlock</h2>
          <p className="text-sm text-slate-500 mb-4">
            Honest and fair: paid tiers are purely AI + analytics tools. Your packages, proposals,
            visibility and matching score are <strong>identical</strong> with or without them — everything
            on this platform is merit-based.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {unlocks.map(({ icon: Icon, title, text }) => (
              <div key={title} className="p-4 rounded-xl bg-white border border-slate-200">
                <div className="h-9 w-9 rounded-lg bg-emerald-100 text-emerald-600 flex items-center justify-center mb-3">
                  <Icon className="w-4 h-4" />
                </div>
                <h3 className="font-bold text-sm text-slate-900 mb-1">{title}</h3>
                <p className="text-xs text-slate-500 leading-relaxed">{text}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Plan Comparison Matrix — grouped so the difference is readable. */}
      <section>
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2 mb-3">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">Free vs Premium — only what changes</h2>
            <p className="text-sm text-slate-500">
              Every row below is a real gap. If a feature is on Free, it is not sold again here.
            </p>
          </div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
            Premium = what Free does not have
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
          <div className="grid grid-cols-[1fr] sm:grid-cols-[1.4fr_1fr_1fr] bg-slate-50 border-b border-slate-200 px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-slate-400">
            <span>Feature</span>
            <span className="hidden sm:block">Free</span>
            <span className="hidden sm:block text-emerald-600">Premium</span>
          </div>

          {comparisonGroups.map((group) => (
            <div key={group.group}>
              <div className="px-4 pt-4 pb-2 bg-white">
                <h3 className="text-sm font-bold text-slate-900">{group.group}</h3>
                <p className="text-[11px] text-slate-500">{group.hint}</p>
              </div>
              {group.rows.map((row) => (
                <div
                  key={row.key}
                  className="grid grid-cols-1 sm:grid-cols-[1.4fr_1fr_1fr] gap-1 sm:gap-0 px-4 py-2.5 border-t border-slate-100 text-xs sm:text-sm"
                >
                  <span className="font-medium text-slate-700">{row.label}</span>
                  <span className="flex items-start gap-1.5 text-slate-500">
                    {row.freeOk === true && <Check className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />}
                    {row.freeOk === false && <X className="w-3.5 h-3.5 text-slate-300 shrink-0 mt-0.5" />}
                    <span className="sm:hidden font-semibold text-slate-400 not-italic">Free:</span>
                    {row.free}
                  </span>
                  <span className="flex items-start gap-1.5 font-semibold text-emerald-700">
                    {row.premiumOk === true && <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />}
                    {row.premiumOk === false && <X className="w-3.5 h-3.5 text-slate-300 shrink-0 mt-0.5" />}
                    <span className="sm:hidden font-semibold text-emerald-600">Premium:</span>
                    {row.premium}
                  </span>
                </div>
              ))}
            </div>
          ))}
        </div>
        <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Same on every plan — never part of Premium
          </p>
          <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5">
            {sharedOnEveryPlan.map((item) => (
              <div key={item.label} className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs">
                <span className="text-slate-600">{item.label}</span>
                <span className="font-semibold text-slate-500">{item.value}</span>
              </div>
            ))}
          </div>
        </div>
        <p className="mt-2 text-[11px] text-slate-400">
          Ranking, matching and visibility are merit-based for every account and never affected by a
          subscription. The PRO badge marks an active Premium subscription only — it is not a verification
          mark and never a ranking boost.
        </p>
      </section>

      {/* FAQ */}
      <section>
        <h2 className="font-display text-lg font-bold text-slate-900 mb-1">Common questions</h2>
        <p className="text-sm text-slate-500 mb-4">
          Everything you need to know about Growlanzo Premium — honest answers, no fine print.
        </p>
        <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
          {faqItems.map((item, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div key={item.q}>
                <button
                  type="button"
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                  className="w-full flex items-center justify-between gap-4 px-4 py-3.5 text-left hover:bg-slate-50 transition-colors"
                  aria-expanded={isOpen}
                >
                  <span className="font-semibold text-sm text-slate-900">{item.q}</span>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 flex-shrink-0 transition-transform duration-200 ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {isOpen && (
                  <p className="px-4 pb-4 text-sm text-slate-600 leading-relaxed">{item.a}</p>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Cancel Confirmation Modal */}
      <ConfirmModal
        isOpen={showCancelConfirm}
        onClose={() => setShowCancelConfirm(false)}
        onConfirm={handleCancel}
        title="Cancel Subscription"
        message={
          subscription?.status === 'trial'
            ? 'Cancel this Premium trial? You keep Premium until the trial ends, then the account returns to the free plan. Nothing is charged either way.'
            : 'Are you sure you want to cancel your subscription? You will lose access to Premium features at the end of your billing period.'
        }
        confirmLabel={cancelling ? 'Cancelling...' : 'Cancel Subscription'}
        variant="warning"
        loading={cancelling}
      />

      {/* PayPal Modal */}
      {showPayPal && selectedPlan && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4 overflow-y-auto">
          <div className="relative w-full max-w-lg my-auto">
            <button
              type="button"
              onClick={() => setShowPayPal(false)}
              className="absolute top-3 right-3 z-20 p-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 transition-colors"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
            <SubscriptionPayPalPayment
              planId={selectedPlan.id}
              planName={selectedPlan.name}
              planPrice={selectedPlan.price}
              role={isClientRole ? 'client' : 'freelancer'}
              onSuccess={() => void refreshSubscription()}
              onCancel={() => setShowPayPal(false)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
