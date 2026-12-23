import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, Crown, ShieldCheck, Users, Zap } from 'lucide-react';
import { TipNote } from '../components/TipNote';
import { subscriptionService, type AIPlan } from '../lib/subscriptionHelpers';
import { formatCurrency } from '../lib/currency';
import { BrandLogo } from '../components/BrandLogo';

export function PricingPage() {
  const [plans, setPlans] = useState<AIPlan[]>([]);
  const [loadingPlans, setLoadingPlans] = useState(true);

  useEffect(() => {
    let mounted = true;
    const fetchPlans = async () => {
      const result = await subscriptionService.getPlans('freelancer');
      if (mounted) {
        if (result.success && result.plans) setPlans(result.plans);
        setLoadingPlans(false);
      }
    };
    void fetchPlans();
    return () => {
      mounted = false;
    };
  }, []);

  const clientFeatures = [
    '5% flat commission, deducted from the freelancer’s payout — never added to the client’s invoice',
    'Your money sits in Growlanzo Escrow until you approve the work',
    'AI-powered freelancer matching, tailored to your project',
    'AI writing for project titles & descriptions — 10 free AI writings every month',
    'Milestone-based payments — pay as the work progresses',
    'Free cancellation & full refund before escrow-funded work begins',
    'Fair dispute resolution with a neutral admin review',
  ];

  return (
    <div className="min-h-screen bg-cream">
      {/* Premium Header */}
      <header className="bg-white/95  sticky top-0 z-40 border-b border-[#E6E3DB]">
        <div className="mx-auto max-w-[100rem] px-4 sm:px-6 lg:px-8 2xl:px-12 h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-3 group">
            <BrandLogo variant="wordmark" className="h-8 sm:h-9 transition-transform group-hover:scale-105 w-auto" />
          </Link>
          <Link to="/" className="inline-block py-1 text-sm font-medium text-[#6A716B] hover:text-[#0B0F0C] transition-colors">
            Back to Home
          </Link>
        </div>
      </header>

      {/* Hero */}
      <section className="py-5 sm:py-14">
        <div className="mx-auto max-w-[100rem] px-4 sm:px-6 lg:px-8 2xl:px-12 text-center">
          <h1 className="font-display text-4xl sm:text-5xl font-bold text-[#0B0F0C] mb-3">
            Simple, Transparent Pricing
          </h1>
          <p className="text-lg text-[#6A716B] max-w-2xl mx-auto">
            One flat 5% commission, deducted from each freelancer payout. Nothing is added to what clients pay, and one optional
            Premium plan ({formatCurrency(199)}/month) that adds what Free does not have: 1,000 AI assistant messages
            a month (Free: 10 a month), AI writing at 1,000 generations a month (Basic: 10 a month), advanced analytics and
            priority support. Every allowance resets monthly.
            Every new account — freelancer or client — starts with a <strong>14-day Premium trial, no card required</strong>.
            No hidden fees, no pay-to-win.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-2xl mx-auto mt-8">
            <div className="bg-[#EAF5EA] border border-[#E6E3DB] rounded-xl p-3 text-left">
              <p className="text-xs font-bold uppercase tracking-widest text-[#14861F] mb-1">
                For Clients
              </p>
              <p className="text-sm text-[#0B0F0C]">
                <strong className="text-[#14861F]">₹0 platform fee</strong> — you pay exactly the
                agreed project amount. Our 5% commission comes out of the freelancer’s payout,
                never out of your invoice.
              </p>
            </div>
            <div className="bg-[#0B0F0C] border border-[#0B0F0C] rounded-xl p-3 text-left">
              <p className="text-xs font-bold uppercase tracking-widest text-[#6A716B] mb-1">
                For Freelancers
              </p>
              <p className="text-sm text-[#E6E3DB]">
                <strong className="text-white">{formatCurrency(0)} to start</strong> — no upfront fees. A flat
                5% commission is deducted only when your work is paid out, never before. 3-tier service packages are free for everyone. Optional Premium
                ({formatCurrency(199)}/month) adds extra AI capacity and a Premium badge — never ranking or visibility.
              </p>
            </div>
          </div>

          <TipNote tone="protection" className="mt-8 max-w-3xl mx-auto text-left">
            <strong>How the platform fee works:</strong> the 5% commission is deducted from the freelancer’s payout{' '}
            <em>only</em> when a payment succeeds — never upfront. Your money is held in
            Growlanzo Escrow until the work is delivered and approved, and it is auto-released to
            the freelancer only after that approval (or after the review window passes). Refunds on
            unapproved work are processed through our fair dispute process. The payment gateway is
            not free either: Razorpay charges a standard domestic fee of 2% + 18% GST (about 2.36%),
            and <strong>Growlanzo pays that out of its 5%</strong> — it is never added to the client&apos;s
            amount and never taken from the freelancer&apos;s payout.
          </TipNote>

          {/* Currency roadmap — India-first pricing today, global billing next. */}
          <div className="mt-4 max-w-3xl mx-auto rounded-xl bg-white ring-1 ring-[#E6E3DB] px-4 py-3 text-left">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EAF5EA] text-[#14861F] px-2.5 py-1">
                <span className="w-1.5 h-1.5 rounded-full bg-[#24BA35]" /> INR — live
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 text-amber-700 px-2.5 py-1">
                USD — coming soon
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F7F6F2] text-[#6A716B] px-2.5 py-1">
                Multi-currency — next
              </span>
            </div>
            <p className="text-xs text-[#6A716B] mt-2">
              All plans, contracts and invoices are billed in INR today. USD billing is coming soon,
              with multi-currency after it — the flat 5% stays the same in every currency.
            </p>
          </div>
        </div>
      </section>

      {/* For Clients — Platform Fee */}
      <section className="pb-14 sm:pb-20">
        <div className="mx-auto max-w-[100rem] px-4 sm:px-6 lg:px-8 2xl:px-12">
          <div className="text-center mb-2">
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0B0F0C] mb-2">
              For Clients — ₹0 Platform Fee
            </h2>
            <p className="text-[#6A716B] max-w-xl mx-auto text-sm sm:text-base">
              No tiers, no surprises. You fund the agreed project amount and nothing else — the
              freelancer&apos;s flat 5% commission is withheld from their payout.
            </p>
          </div>

          <div className="max-w-md mx-auto">
            <div className="rounded-xl p-4 bg-[#0B0F0C] text-white ">
              <div className="inline-flex items-center gap-1 text-xs font-bold bg-[#24BA35] text-[#0B0F0C] px-3 py-1 rounded-full mb-2">
                <ShieldCheck className="w-3.5 h-3.5" />
                NO CLIENT FEE
              </div>
              <h3 className="font-display text-2xl font-bold mb-2">You Pay</h3>
              <p className="text-sm text-[#6A716B] mb-3">
                The agreed project amount — nothing added at checkout
              </p>
              <div className="mb-3">
                <span className="font-display text-4xl sm:text-5xl font-bold">₹0</span>
                <p className="text-sm mt-1 text-[#6A716B]">platform fee, on every payment</p>
              </div>
              <ul className="space-y-3 mb-2">
                {clientFeatures.map((feature, fIndex) => (
                  <li key={fIndex} className="flex items-start gap-3">
                    <Check className="w-5 h-5 flex-shrink-0 text-[#24BA35]" />
                    <span className="text-sm text-[#E6E3DB]">{feature}</span>
                  </li>
                ))}
              </ul>
              <Link
                to="/signup"
                className="block w-full py-3 rounded-xl font-bold text-center transition-colors bg-[#24BA35] text-[#0B0F0C] hover:bg-[#24BA35]"
              >
                Post a Project — It's Free
              </Link>
              <p className="text-xs text-[#6A716B] text-center mt-3">
                Posting a project and inviting freelancers costs {formatCurrency(0)}. You only pay when you hire.
              </p>
            </div>

            {/* Optional Client Premium — the same ₹199 price, worded for hiring. */}
            <div className="mt-4 rounded-xl p-4 bg-white border border-[#E6E3DB] ">
              <div className="flex items-center gap-2 mb-1">
                <Crown className="w-4 h-4 text-[#14861F]" />
                <h3 className="font-display text-lg font-bold text-[#0B0F0C]">Client Premium — optional</h3>
              </div>
              <p className="text-xs text-[#6A716B] mb-3">
                Everything a free client does not get, in one plan at <strong>{formatCurrency(199)}/month</strong>,
                after a <strong>14-day free trial with no card</strong>. Cancel anytime.
              </p>
              <ul className="space-y-2">
                {[
                  '1,000 AI assistant messages per month (Basic: 10 per month)',
                  'AI writing for project posts — 1,000 generations per month (Basic: 10 a month)',
                  'Advanced hiring analytics — spend trends, proposal funnel, categories, ratings',
                  'Custom project posting included — no 100-coin credit needed',
                  'Priority support — the team is alerted instantly and your ticket joins the priority queue',
                  'PRO badge on your account — a support seal, never a ranking boost',
                ].map((line) => (
                  <li key={line} className="flex items-start gap-2 text-xs text-[#6A716B]">
                    <Check className="w-3.5 h-3.5 text-[#24BA35] flex-shrink-0 mt-0.5" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-[11px] text-[#6A716B]">
                Nothing in the Premium list above is free: 1,000 AI assistant messages a month (Basic: 10 a month),
                AI writing at 1,000 generations a month (Basic: 10), advanced hiring analytics (Basic: simple dashboard),
                custom project posting included (Basic: 100 Grow Coins), priority support and the PRO badge.
                Both roles get the same paid value for the same {formatCurrency(199)}.
              </p>
              <Link
                to="/client/premium"
                className="mt-3 block w-full py-2.5 rounded-xl font-bold text-center text-sm bg-[#14861F] text-white hover:bg-[#14861F] transition-colors"
              >
                Start 14-day free trial
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* For Freelancers — Pro Subscription */}
      <section className="pb-14 sm:pb-20">
        <div className="mx-auto max-w-[100rem] px-4 sm:px-6 lg:px-8 2xl:px-12">
          <div className="text-center mb-2">
            <div className="inline-flex items-center gap-3 px-3 py-1 rounded-full bg-[#EAF5EA] text-[#14861F] text-xs font-bold uppercase tracking-wider mb-2">
              <Users className="w-4 h-4" />
              FOR FREELANCERS
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0B0F0C] mb-2">
              Growlanzo Premium — Optional Upgrade
            </h2>
            <p className="text-[#6A716B] max-w-xl mx-auto text-sm sm:text-base">
              Join free, keep 95% of every payment, and build services with <strong>3 package
              tiers (Basic / Standard / Premium)</strong> — completely free for every freelancer.
              Free includes 10 AI assistant messages a month and 10 AI writings a month. Upgrade to
              <strong> Premium ({formatCurrency(199)}/month, optional)</strong> to raise those caps and add
              what Free does not have: 1,000 AI assistant messages a month, 1,000 AI writings a month, advanced
              analytics and priority support, plus the PRO badge — after a
              <strong> 14-day free trial with no card</strong>. Packages, visibility and matching stay
              <strong> merit-based and identical</strong> — never a commission on your earnings.
            </p>
          </div>

          {loadingPlans ? (
            <div className="flex justify-center py-6">
              <div className="h-7 w-7 border-3 border-[#E6E3DB] border-t-[#14861F] rounded-full animate-spin" />
            </div>
          ) : plans.length === 0 ? (
          /* Fallback: show hardcoded plans when DB has none */
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-w-3xl mx-auto">
              {/* Free Plan */}
              <div className="flex flex-col rounded-xl p-4 bg-white border border-[#E6E3DB] ">
                <div className="inline-flex items-center gap-1 text-xs font-bold bg-[#F7F6F2] text-[#6A716B] px-3 py-1 rounded-full mb-2 w-fit">
                  <Zap className="w-3.5 h-3.5" />
                  START FREE
                </div>
                <h3 className="font-display text-2xl font-bold mb-2">Free</h3>
                <p className="text-sm text-[#6A716B] mb-3">Essential AI tools to get started</p>
                <div className="mb-3">
                  <div className="flex items-baseline gap-1">
                    <span className="font-display text-4xl font-bold">{formatCurrency(0)}</span>
                    <span className="text-sm font-bold text-[#6A716B]">/month</span>
                  </div>
                  <p className="text-sm text-[#14861F] font-medium mt-1">No card required</p>
                </div>
                <ul className="space-y-2 mb-3 flex-1">
                  <li className="flex items-start gap-2"><Check className="w-4 h-4 text-[#24BA35] flex-shrink-0 mt-0.5" /><span className="text-sm text-[#6A716B]">10 AI messages/month</span></li>
                  <li className="flex items-start gap-2"><Check className="w-4 h-4 text-[#24BA35] flex-shrink-0 mt-0.5" /><span className="text-sm text-[#6A716B]">AI writing — 10 per month</span></li>
                  <li className="flex items-start gap-2"><Check className="w-4 h-4 text-[#24BA35] flex-shrink-0 mt-0.5" /><span className="text-sm text-[#6A716B]">AI-powered project matching</span></li>
                  <li className="flex items-start gap-2"><Check className="w-4 h-4 text-[#24BA35] flex-shrink-0 mt-0.5" /><span className="text-sm text-[#6A716B]">Personalized AI assistant</span></li>
                  <li className="flex items-start gap-2"><Check className="w-4 h-4 text-[#24BA35] flex-shrink-0 mt-0.5" /><span className="text-sm text-[#6A716B]">Basic support — standard queue</span></li>
                </ul>
                <Link to="/dashboard" className="block w-full py-3 rounded-xl font-bold text-center bg-[#0B0F0C] text-white hover:bg-[#0B0F0C] transition-colors">Get Started Free</Link>
              </div>
              {/* Premium Plan */}
              <div className="flex flex-col rounded-xl p-4 bg-[#0B0F0C] text-white  md:scale-105">
                <div className="inline-flex items-center gap-1 text-xs font-bold bg-[#24BA35] text-[#0B0F0C] px-3 py-1 rounded-full mb-2 w-fit">
                  <Crown className="w-3.5 h-3.5" />
                  MOST POPULAR
                </div>
                <h3 className="font-display text-2xl font-bold mb-2">Premium</h3>
                <p className="text-sm text-[#6A716B] mb-3">1,000 AI messages + 1,000 AI writings a month & a Premium badge</p>
                <div className="mb-3">
                  <div className="flex items-baseline gap-1">
                    <span className="font-display text-4xl font-bold">{formatCurrency(199)}</span>
                    <span className="text-sm font-bold text-[#6A716B]">/month</span>
                  </div>
                  <p className="text-sm text-[#14861F] font-medium mt-1">14-day free trial · no card required</p>
                </div>
                <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-[#24BA35]">
                  Only in Premium — not in Free
                </p>
                <ul className="space-y-2 mb-3 flex-1">
                  <li className="flex items-start gap-2"><Check className="w-4 h-4 text-[#24BA35] flex-shrink-0 mt-0.5" /><span className="text-sm text-[#E6E3DB]">1,000 AI assistant messages per month (Free: 10/month)</span></li>
                  <li className="flex items-start gap-2"><Check className="w-4 h-4 text-[#24BA35] flex-shrink-0 mt-0.5" /><span className="text-sm text-[#E6E3DB]">AI writing — 1,000 generations per month (Basic: 10 a month)</span></li>
                  <li className="flex items-start gap-2"><Check className="w-4 h-4 text-[#24BA35] flex-shrink-0 mt-0.5" /><span className="text-sm text-[#E6E3DB]">Advanced analytics — earnings trends, proposal funnel, ratings</span></li>
                  <li className="flex items-start gap-2"><Check className="w-4 h-4 text-[#24BA35] flex-shrink-0 mt-0.5" /><span className="text-sm text-[#E6E3DB]">Priority support — priority queue and faster AI lane (Free: standard queue)</span></li>
                  <li className="flex items-start gap-2"><Check className="w-4 h-4 text-[#24BA35] flex-shrink-0 mt-0.5" /><span className="text-sm text-[#E6E3DB]">PRO badge next to your name everywhere (Free: none)</span></li>
                </ul>
                <Link to="/dashboard/pro" className="block w-full py-3 rounded-xl font-bold text-center bg-[#24BA35] text-[#0B0F0C] hover:bg-[#24BA35] transition-colors">Start 14-day free trial</Link>
              </div>
            </div>
          </>
          ) : (
          <>
            <div className={`grid grid-cols-1 md:grid-cols-2 gap-3 mx-auto ${plans.length > 2 ? 'lg:grid-cols-3 max-w-5xl' : 'max-w-3xl'}`}>
              {plans.map((plan) => {
                const isFree = plan.price === 0;
                const isPopular = plan.ai_priority && !isFree;
                return (
                  <div
                    key={plan.id}
                    className={`relative flex flex-col rounded-xl p-4 ${
                      isPopular
                        ? 'bg-[#0B0F0C] text-white  md:scale-105'
                        : 'bg-white border border-[#E6E3DB] '
                    }`}
                  >
                    {isPopular && (
                      <div className="inline-flex items-center gap-1 text-xs font-bold bg-[#24BA35] text-[#0B0F0C] px-3 py-1 rounded-full mb-2 w-fit">
                        <Crown className="w-3.5 h-3.5" />
                        MOST POPULAR
                      </div>
                    )}
                    {isFree && (
                      <div className="inline-flex items-center gap-1 text-xs font-bold bg-[#F7F6F2] text-[#6A716B] px-3 py-1 rounded-full mb-2 w-fit">
                        <Zap className="w-3.5 h-3.5" />
                        START FREE
                      </div>
                    )}
                    <h3 className="font-display text-2xl font-bold mb-2">{plan.name}</h3>
                    <p className={`text-sm mb-3 ${isPopular ? 'text-[#6A716B]' : 'text-[#6A716B]'}`}>
                      {plan.description}
                    </p>
                    <div className="mb-3">
                      <div className="flex items-baseline gap-1">
                        <span className="font-display text-4xl font-bold">
                          {formatCurrency(plan.price)}
                        </span>
                        <span className={`text-sm font-bold ${isPopular ? 'text-[#6A716B]' : 'text-[#6A716B]'}`}>
                          /{plan.interval}
                        </span>
                      </div>
                      {plan.trial_days > 0 && (
                        <p className="text-sm text-[#14861F] font-medium mt-1">
                          {plan.trial_days}-day free trial · no card required
                        </p>
                      )}
                      {isFree && (
                        <p className="text-sm text-[#14861F] font-medium mt-1">
                          No card required
                        </p>
                      )}
                    </div>
                    <ul className="space-y-3 mb-2 flex-1">
                      {isFree ? (
                        <>
                          <li className="flex items-start gap-3">
                            <Check className="w-5 h-5 flex-shrink-0 text-[#24BA35]" />
                            <span className="text-sm text-[#6A716B]">
                              {plan.ai_messages_limit} AI messages/month
                            </span>
                          </li>
                          <li className="flex items-start gap-3">
                            <Check className="w-5 h-5 flex-shrink-0 text-[#24BA35]" />
                            <span className="text-sm text-[#6A716B]">AI writing — 10 per month</span>
                          </li>
                          <li className="flex items-start gap-3">
                            <Check className="w-5 h-5 flex-shrink-0 text-[#24BA35]" />
                            <span className="text-sm text-[#6A716B]">AI-powered project matching</span>
                          </li>
                          <li className="flex items-start gap-3">
                            <Check className="w-5 h-5 flex-shrink-0 text-[#24BA35]" />
                            <span className="text-sm text-[#6A716B]">Personalized AI assistant</span>
                          </li>
                          <li className="flex items-start gap-3">
                            <Check className="w-5 h-5 flex-shrink-0 text-[#24BA35]" />
                            <span className="text-sm text-[#6A716B]">Basic support — standard queue</span>
                          </li>
                        </>
                      ) : (
                        <>
                          <li className="flex items-start gap-3">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-[#24BA35]">
                              Only in Premium — not in Free
                            </span>
                          </li>
                          <li className="flex items-start gap-3">
                            <Check className="w-5 h-5 flex-shrink-0 text-[#24BA35]" />
                            <span className="text-sm text-[#E6E3DB]">1,000 AI assistant messages per month (Free: 10/month)</span>
                          </li>
                          <li className="flex items-start gap-3">
                            <Check className="w-5 h-5 flex-shrink-0 text-[#24BA35]" />
                            <span className="text-sm text-[#E6E3DB]">AI writing — 1,000 generations per month (Basic: 10 a month)</span>
                          </li>
                          <li className="flex items-start gap-3">
                            <Check className="w-5 h-5 flex-shrink-0 text-[#24BA35]" />
                            <span className="text-sm text-[#E6E3DB]">Advanced analytics — earnings trends, proposal funnel, ratings</span>
                          </li>
                          <li className="flex items-start gap-3">
                            <Check className="w-5 h-5 flex-shrink-0 text-[#24BA35]" />
                            <span className="text-sm text-[#E6E3DB]">Priority support — priority queue and faster AI lane (Free: standard queue)</span>
                          </li>
                          <li className="flex items-start gap-3">
                            <Check className="w-5 h-5 flex-shrink-0 text-[#24BA35]" />
                            <span className="text-sm text-[#E6E3DB]">PRO badge next to your name everywhere (Free: none)</span>
                          </li>
                        </>
                      )}
                    </ul>
                    <Link
                      to="/dashboard/pro"
                      className={`block w-full py-3 rounded-xl font-bold text-center transition-colors ${
                        isPopular
                          ? 'bg-[#24BA35] text-[#0B0F0C] hover:bg-[#24BA35]'
                          : 'bg-[#0B0F0C] text-white hover:bg-[#0B0F0C]'
                      }`}
                    >
                      {isFree ? 'Start Free — No Card' : `Start ${plan.trial_days > 0 ? `${plan.trial_days}-day ` : ''}free trial`}
                    </Link>
                  </div>
                );
              })}
            </div>
          </>
          )}

          <div className="text-center mt-8">
            <Link
              to="/dashboard/pro"
              className="inline-flex items-center gap-3 py-1 text-sm font-bold text-[#14861F] hover:text-[#14861F] transition-colors"
            >
              See full Premium plan details
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </section>

      {/* FAQ — removes the fee confusion */}
      <section className="pb-16 sm:pb-20 pt-8 border-t border-[#F7F6F2]">
        <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8 2xl:px-12">
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0B0F0C] text-center mb-10">
            Pricing Questions, Answered
          </h2>
          <div className="space-y-4">
            <div className="bg-white rounded-xl p-3 border border-[#E6E3DB]">
              <h3 className="font-bold text-[#0B0F0C] mb-1">Who pays the platform fee?</h3>
              <p className="text-sm text-[#6A716B]">
                The <strong>freelancer</strong>. A flat 5% commission is deducted from the amount released
                to them. Nothing is added to the client’s invoice — the client pays the agreed
                project amount.
              </p>
            </div>
            <div className="bg-white rounded-xl p-3 border border-[#E6E3DB]">
              <h3 className="font-bold text-[#0B0F0C] mb-1">Do freelancers pay anything to use Growlanzo?</h3>
              <p className="text-sm text-[#6A716B]">
                No. Creating a profile, building 3-tier packages, applying to projects, and
                getting paid carries one flat 5% commission — and includes <strong>10 free AI writings
                every month</strong> (titles, descriptions and cover messages). The optional{' '}
                <strong>Premium plan ({formatCurrency(199)}/month, flat)</strong> raises AI writing to{' '}
                <strong>1,000 generations per month</strong> and raises AI assistant messages to{' '}
                <strong>1,000 per month</strong>. Every allowance resets monthly. It is{' '}
                <strong>not</strong> a commission, never touches your earnings, and never affects
                your ranking, visibility or matching.
              </p>
            </div>
            <div className="bg-white rounded-xl p-3 border border-[#E6E3DB]">
              <h3 className="font-bold text-[#0B0F0C] mb-1">How does pricing work for Team Projects (multiple freelancers)?</h3>
              <p className="text-sm text-[#6A716B]">
                In a Team Project, every freelancer has their own <strong>independent contract</strong> —
                with their own escrow, milestones and dispute. The flat <strong>5% commission applies
                per contract</strong> (deducted from each freelancer’s payout, same as a single hire). There is no separate "team fee"
                — and one member's dispute or cancellation never affects the other contracts in
                the project.
              </p>
            </div>
            <div className="bg-white rounded-xl p-3 border border-[#E6E3DB]">
              <h3 className="font-bold text-[#0B0F0C] mb-1">What does the 5% fee include?</h3>
              <p className="text-sm text-[#6A716B]">
                Escrow protection, secure payments via Razorpay (PayPal is Coming Soon), AI-powered matching,
                milestone management, dispute resolution, and customer support. The fee is only
                charged when a payment succeeds — posting, inviting, and browsing are free. There
                is no listing fee and no hidden charge anywhere.
              </p>
            </div>
            <div className="bg-white rounded-xl p-3 border border-[#E6E3DB]">
              <h3 className="font-bold text-[#0B0F0C] mb-1">Who pays Razorpay&apos;s transaction fee?</h3>
              <p className="text-sm text-[#6A716B]">
                <strong>Growlanzo does.</strong> Razorpay charges a standard domestic platform fee of
                <strong> 2% + 18% GST</strong> on each successful payment (about 2.36% of the amount).
                That is a real cost of collecting money, and it comes out of our 5% commission — it is
                never added to the client&apos;s agreed budget and never deducted from the freelancer&apos;s
                payout. Premium instruments (corporate cards, international cards) can carry a higher
                Razorpay rate; Growlanzo still absorbs it.
              </p>
            </div>
            <div className="bg-white rounded-xl p-3 border border-[#E6E3DB]">
              <h3 className="font-bold text-[#0B0F0C] mb-1">Is the Premium plan worth it for me?</h3>
              <p className="text-sm text-[#6A716B]">
                Free gives you 10 AI assistant messages a month and 10 AI writings a month.{' '}
                {formatCurrency(199)}/month buys the gaps: 1,000 assistant messages a month, 1,000 AI
                writings a month, advanced analytics (Free only has the simple dashboard), priority support and the
                PRO badge. Every allowance resets monthly. If you never reach the Free caps in a month, Free is enough — pay only when
                you need more. It does <strong>not</strong> boost your ranking or visibility — matches are
                merit-based for everyone. Cancel anytime, no lock-in.
              </p>
            </div>
            <div className="bg-white rounded-xl p-3 border border-[#E6E3DB]">
              <h3 className="font-bold text-[#0B0F0C] mb-1">How does the 14-day free trial work?</h3>
              <p className="text-sm text-[#6A716B]">
                Every new account — freelancer or client — gets one 14-day Premium trial with
                <strong> no credit card and no payment method on file</strong>. All Premium features are unlocked for the
                full 14 days. When it ends, nothing is charged: the account simply returns to the free plan. You can cancel
                during the trial at any time.
              </p>
            </div>
            <div className="bg-white rounded-xl p-3 border border-[#E6E3DB]">
              <h3 className="font-bold text-[#0B0F0C] mb-1">What is the difference between basic and priority support?</h3>
              <p className="text-sm text-[#6A716B]">
                <strong>Support is included for every account</strong>: support tickets, the in-app AI assistant,
                the Help Center and email. We acknowledge a request within <strong>1 hour</strong> and target resolution within{' '}
                <strong>24 hours</strong>. If a complex issue needs more time, we explain why and give a revised time.{' '}
                <strong>Priority support</strong> is part of Premium: your ticket joins the priority queue and uses the faster
                AI lane. Priority changes speed, not whether you get help.
              </p>
            </div>
            <div className="bg-white rounded-xl p-3 border border-[#E6E3DB]">
              <h3 className="font-bold text-[#0B0F0C] mb-1">What is the 2% payout processing fee?</h3>
              <p className="text-sm text-[#6A716B]">
                When a freelancer withdraws wallet funds in INR, the payment processor (RazorpayX)
                charges a <strong>2% pass-through transfer fee</strong>. This is the processor's actual cost,
                passed through at cost — it is <strong>not</strong> Growlanzo revenue and is shown
                separately from the 5% commission. PayPal payouts are Coming Soon. Withdrawal limits and the exact fee are always
                displayed before you confirm.
              </p>
            </div>
            <div className="bg-white rounded-xl p-3 border border-[#E6E3DB]">
              <h3 className="font-bold text-[#0B0F0C] mb-1">Do clients pay a subscription?</h3>
              <p className="text-sm text-[#6A716B]">
                <strong>Yes, if you want Pro.</strong> Basic is free and is the same for both roles: post
                projects, receive proposals, use escrow, 10 AI assistant messages a month and 10 AI
                writings a month. The paid <strong>Pro plan ({formatCurrency(199)}/month)</strong> is also the
                same for both roles: 1,000 AI assistant messages a month, 1,000 AI writings a month, advanced
                analytics, priority support and the PRO badge. For clients it also includes custom
                project posting. It starts with a <strong>14-day free trial that needs no card</strong>, and
                you can cancel at any time. Clients are not on a free-forever AI plan.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* How we make money — full transparency */}
      <section className="pb-16 sm:pb-20 pt-8 border-t border-[#F7F6F2]">
        <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8 2xl:px-12">
          <div className="text-center mb-2">
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0B0F0C]">
              How We Make Money
            </h2>
            <p className="text-[#6A716B] mt-2 text-sm sm:text-base max-w-xl mx-auto">
              Short and honest: we earn only when work is paid or a contest prize is awarded.
            </p>
          </div>
          <div className="bg-white rounded-xl border border-[#E6E3DB] p-4 ">
            <ul className="space-y-4">
              <li className="flex items-start gap-3">
                <Check className="w-5 h-5 flex-shrink-0 text-[#24BA35]" />
                <p className="text-sm text-[#6A716B]">
                  <strong className="text-[#0B0F0C]">5% project commission</strong> — deducted from the
                  freelancer&apos;s payout, charged only when released work is paid. Nothing is added
                  to the client&apos;s invoice.
                </p>
              </li>
              <li className="flex items-start gap-3">
                <Check className="w-5 h-5 flex-shrink-0 text-[#24BA35]" />
                <p className="text-sm text-[#6A716B]">
                  <strong className="text-[#0B0F0C]">5% contest fee</strong> — the client funds only the
                  prize pool, with nothing added on top. When a contest is awarded, 5% is deducted
                  from each prize, so the winner receives 95% of it.
                </p>
              </li>
              <li className="flex items-start gap-3">
                <Check className="w-5 h-5 flex-shrink-0 text-[#24BA35]" />
                <p className="text-sm text-[#6A716B]">
                  <strong className="text-[#0B0F0C]">Optional Premium {formatCurrency(199)}/month</strong> —
                  freelancers and clients who want extra AI capacity, advanced analytics and priority support.
                  Purely optional, 14-day free trial with no card, no lock-in.
                </p>
              </li>
              <li className="flex items-start gap-3">
                <Check className="w-5 h-5 flex-shrink-0 text-[#24BA35]" />
                <p className="text-sm text-[#6A716B]">
                  <strong className="text-[#0B0F0C]">No listing fees, no hidden charges, no forced
                  subscriptions.</strong> The 2% payout processing fee is the payment processor's
                  actual cost, passed through at cost.
                </p>
              </li>
            </ul>
          </div>
        </div>
      </section>

      {/* Trust Badges */}
      <section className="pb-16 sm:pb-20">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 2xl:px-12">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="flex items-center gap-3 bg-white rounded-xl p-3 border border-[#E6E3DB]">
              <ShieldCheck className="w-8 h-8 text-[#24BA35]" />
              <div>
                <p className="font-bold text-[#0B0F0C]">Escrow Protected</p>
                <p className="text-sm text-[#6A716B]">Funds held until you approve</p>
              </div>
            </div>
            <div className="flex items-center gap-3 bg-white rounded-xl p-3 border border-[#E6E3DB]">
              <Zap className="w-8 h-8 text-orange-500" />
              <div>
                <p className="font-bold text-[#0B0F0C]">AI Matching</p>
                <p className="text-sm text-[#6A716B]">Merit-based for everyone</p>
              </div>
            </div>
            <div className="flex items-center gap-3 bg-white rounded-xl p-3 border border-[#E6E3DB]">
              <Check className="w-8 h-8 text-[#24BA35]" />
              <div>
                <p className="font-bold text-[#0B0F0C]">No Hidden Fees</p>
                <p className="text-sm text-[#6A716B]">Transparent pricing</p>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
