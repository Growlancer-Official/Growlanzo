import { Link } from 'react-router-dom';
import { ArrowRight, Clock, LifeBuoy, Lock, RefreshCcw, Scale, ShieldCheck, Wrench, } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';

export function RefundPolicyPage() {
  const scenarios = [
    {
      icon: Lock,
      title: 'Escrow Not Yet Funded',
      description:
        'If you cancel a project before funding the escrow, no money has moved. Nothing is charged, nothing needs to be refunded — the project is simply closed.',
    },
    {
      icon: ShieldCheck,
      title: 'Released Milestone / Completed Work',
      description:
        'Once escrow funds are released to the freelancer (by your approval or by automatic release after the fixed 24-hour review window from delivery), the payment is final and is not refundable, except in cases of verified fraud or clear violation of our Terms of Service. Delivered or approved-but-not-yet-released work stays held in escrow and can still go through the dispute process.',
    },
    {
      icon: Clock,
      title: 'Project Canceled with Funded Escrow',
      description:
        'If the project is canceled after escrow is funded but before work begins, the full funded amount is returned to you — Growlanzo charges no commission on a cancelled contract, because commission only applies when released work is paid. If you funded with your wallet balance, the money is credited back to your wallet instantly. If you paid by card/UPI, the refund is processed by Razorpay back to your original payment method, typically within 5–7 business days depending on your bank; the payment gateway’s own processing charge, where already incurred, may not be reversible.',
    },
    {
      icon: Scale,
      title: 'Dispute Resolved in Your Favor',
      description:
        'If a dispute is raised and resolved in your favor, the disputed escrow portion is refunded to your wallet. Our dispute resolution team reviews the available evidence before releasing any funds.',
    },
    {
      icon: Wrench,
      title: 'Revisions & Extra Work',
      description:
        'Services include a stated number of free revisions (shown on the service page before ordering). If you request more revisions than included, the freelancer may charge their published extra-revision rate or a mutually agreed price — never without your consent. Revisions are not refundable once delivered and accepted; disputed revision work follows our standard dispute process.',
    },
    {
      icon: LifeBuoy,
      title: 'Contests — Prize Pool & 5% Fee',
      description:
        'The client funds the full prize pool only; no fee is added on top. When a contest is awarded, a flat 5% platform fee is deducted from the prize, so each winner receives 95% of their prize. If a contest is cancelled before any prize is awarded, the unfunded or held prize pool is returned to the client\'s wallet.',
    },
    {
      icon: RefreshCcw,
      title: 'Duplicate or Erroneous Payment',
      description:
        'If you are charged twice for the same milestone or your payment was processed in error, we will refund the duplicate amount in full to your original payment method within 5–7 business days of confirmation.',
    },
    {
      icon: LifeBuoy,
      title: 'Premium Subscription & 14-Day Trial',
      description:
        'Every new account gets one 14-day Premium trial with no credit card and no payment method on file — nothing can be charged during or after it. When the trial ends, the account simply returns to the free plan. Paid Premium plans can be cancelled anytime; you keep Premium until the end of the paid period. Refunds for paid periods are issued only if the service is unavailable due to a Growlanzo fault.',
    },
  ];

  return (
    <div className="min-h-screen bg-cream font-sans pb-24 text-slate-800">
      {/* Symmetrical Header */}
      <header className="bg-white/80 backdrop-blur-md sticky top-0 z-40 border-b border-slate-200/50">
        <div className="mx-auto max-w-[100rem] px-4 sm:px-6 lg:px-8 2xl:px-12 h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-3 group">
            <BrandLogo variant="wordmark" className="h-8 sm:h-9 transition-transform group-hover:scale-105 w-auto" />
          </Link>
          <Link
            to="/"
            className="flex items-center gap-1.5 py-1 text-sm font-bold text-slate-600 hover:text-emerald-600 transition-colors"
          >
            Back to Home
          </Link>
        </div>
      </header>

      {/* Hero section */}
      <section className="gz-hero relative py-20 overflow-hidden bg-gradient-to-r from-emerald-950 via-slate-900 to-emerald-900 text-white border-b border-emerald-900/30">
        <div className="absolute top-0 right-0 w-[500px] h-[500px] bg-emerald-500/10 rounded-full blur-3xl -mr-40 -mt-40"></div>
        <div className="absolute bottom-0 left-0 w-96 h-96 bg-emerald-500/5 rounded-full blur-3xl -ml-40 -mb-20"></div>

        <div className="relative mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 2xl:px-12 text-center space-y-3">
          <span className="inline-flex items-center gap-3 px-3.5 py-1 bg-emerald-500/20 text-emerald-300 font-bold rounded-full border border-emerald-500/30 text-xs uppercase tracking-wider">
            <RefreshCcw className="w-4 h-4" />
            Growlanzo Refund Policy
          </span>
          <h1 className="font-display text-4xl sm:text-6xl font-black tracking-tight leading-none">
            Fair, transparent <span className="bg-gradient-to-r from-emerald-400 to-teal-300 bg-clip-text text-transparent">refunds</span>
          </h1>
          <p className="text-slate-300 text-sm sm:text-base max-w-xl mx-auto font-medium">
            Every payment on Growlanzo is protected by escrow. This policy explains when funds are returned, how long it
            takes, and the steps you can take if you believe a refund is due.
          </p>
        </div>
      </section>

      {/* General Principles */}
      <section className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 2xl:px-12 mt-16">
        <div className="bg-white rounded-xl p-4 border border-slate-200/50 shadow-sm space-y-4">
          <h2 className="font-display text-2xl font-black text-slate-900">General Principles</h2>
          <p className="text-sm text-slate-600 leading-relaxed font-medium">
            Because Growlanzo uses an escrow system, client funds never go directly to a freelancer. Money is held
            securely and only released when work is approved or a dispute is resolved. This structure means most refund
            questions are answered by the escrow status of the project:
          </p>
          <ul className="space-y-3">
            {[
              'Funds held in escrow have not been paid to the freelancer and can be returned to the client.',
              'Funds released after approval are considered payment for completed work and are generally non-refundable.',
              'Refunds are processed to the original payment method or to the Growlanzo wallet, depending on how the funds were paid and whether the escrow pool is still open.',
            ].map((point, i) => (
              <li key={i} className="flex items-start gap-3 text-sm text-slate-600 font-medium">
                <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                <span>{point}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Refund Scenarios */}
      <section className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 2xl:px-12 mt-12 space-y-8">
        <h2 className="font-display text-2xl font-black text-slate-900 mb-8 text-center">When Refunds Apply</h2>
        <div className="space-y-4">
          {scenarios.map((s, i) => (
            <div key={i} className="bg-white rounded-xl p-3 border border-slate-200/50 shadow-sm flex flex-col sm:flex-row items-start gap-3 hover:border-emerald-500/20 transition-colors group">
              <div className={`w-14 h-14 rounded-xl bg-gradient-to-br from-emerald-500 to-emerald-700 text-white flex items-center justify-center shrink-0 shadow-md group-hover:scale-105 transition-transform`}>
                <s.icon className="w-7 h-7" />
              </div>
              <div className="space-y-1">
                <h3 className="font-display text-lg font-bold text-slate-900">{s.title}</h3>
                <p className="text-xs text-slate-600 leading-relaxed font-medium">{s.description}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* How We Prevent Refunds — mature platform promise */}
      <section className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 2xl:px-12 mt-16">
        <div className="bg-gradient-to-br from-emerald-950 via-slate-900 to-emerald-900 rounded-[2.5rem] p-4 sm:p-10 text-white relative overflow-hidden shadow-xl">
          <div className="absolute top-0 right-0 w-64 h-64 bg-emerald-500/10 rounded-full blur-2xl -mr-20 -mt-20"></div>

          <div className="relative space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-300 flex items-center justify-center border border-emerald-500/30">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <h3 className="font-display text-2xl font-bold tracking-tight">How Growlanzo prevents refunds before they happen</h3>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed font-medium">
              Our goal is simple: <strong className="text-white">fair work, verified skills, and payments that land first time</strong>.
              Refunds are a safety net — not a feature. We keep them rare by building trust into every step:
            </p>

            <div className="grid gap-3 sm:grid-cols-2">
              {[
                {
                  icon: ShieldCheck,
                  title: 'Escrow holds every payment',
                  text: 'Money never goes directly to a freelancer. It is released only when you approve work, or by auto-release after the review window — so there is nothing to chase after a dispute.',
                },
                {
                  icon: RefreshCcw,
                  title: 'Free revisions first',
                  text: 'Most issues are fixed in a revision, not a refund. Every service includes free revisions, and extra revisions are charged only with your consent.',
                },
                {
                  icon: Wrench,
                  title: 'Skill-checked freelancers',
                  text: 'Freelancers can earn skill badges through our assessments and profile checks. Full identity verification (KYC) is Coming Soon; until then, basic account checks and the PRO badge rules shown on each profile apply.',
                },
                {
                  icon: Lock,
                  title: 'Fraud checks on delivery',
                  text: 'If work evidence exists, a refund is never auto-approved. Accusations freeze the escrow instantly and our resolution team reviews every piece of evidence before any money moves.',
                },
              ].map((item, i) => (
                <div key={i} className="bg-white/5 border border-white/10 rounded-xl p-3 space-y-4">
                  <item.icon className="w-5 h-5 text-emerald-400" />
                  <p className="font-bold text-sm text-white">{item.title}</p>
                  <p className="text-xs text-slate-300 leading-relaxed font-medium">{item.text}</p>
                </div>
              ))}
            </div>

            <p className="text-xs text-slate-300 leading-relaxed font-medium">
              And when a refund <strong className="text-white">is</strong> genuinely due — before work, after mutual agreement, or
              after a fair admin decision — it is processed promptly to your wallet or original payment method. Genuine clients
              are always protected; only fraud and abuse are not.
            </p>
          </div>
        </div>
      </section>

      {/* Timing & Process */}
      <section className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 2xl:px-12 mt-16">
        <div className="bg-gradient-to-br from-emerald-950 via-slate-900 to-emerald-900 rounded-[2.5rem] p-4 sm:p-10 text-white relative overflow-hidden shadow-xl">
          <div className="absolute top-0 right-0 w-64 h-64 bg-emerald-500/10 rounded-full blur-2xl -mr-20 -mt-20"></div>

          <div className="relative space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-300 flex items-center justify-center border border-emerald-500/30">
                <Clock className="w-5 h-5" />
              </div>
              <h3 className="font-display text-2xl font-bold tracking-tight">Processing Timeline & How to Request</h3>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed font-medium">
              Approved escrow refunds are typically processed within <strong className="text-white">3–5 business days</strong>.
              Refunds to a card or bank via Razorpay may take <strong className="text-white">5–7 business days</strong> depending on
              your bank. Wallet refunds are instant. During dispute review, funds remain frozen until a decision is made — no
              refund or release happens without a resolution.
            </p>

            <p className="text-xs text-slate-300 leading-relaxed font-medium">
              To request a refund: open the project workspace, raise a <strong className="text-white">refund request</strong> on the
              escrow, or contact our resolution desk with the project details. We review every request with the available evidence —
              workspace logs, chat archives, milestone history and payment records — before any funds move.
            </p>

            <div className="pt-4 flex flex-wrap gap-3">
              <Link
                to="/escrow-policy"
                className="inline-flex h-11 px-5 items-center justify-center font-bold bg-white text-emerald-950 rounded-xl hover:bg-slate-50 transition-colors text-xs shadow-md"
              >
                Read Escrow Policy
              </Link>
              <Link
                to="/contact"
                className="inline-flex h-11 px-5 items-center justify-center font-bold bg-emerald-800 text-white border border-emerald-500/30 rounded-xl hover:bg-emerald-900 transition-colors text-xs"
              >
                Contact Resolution Desk
                <ArrowRight className="w-4 h-4 ml-1.5" />
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
