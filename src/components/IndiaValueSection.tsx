import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BadgeIndianRupee,
  Banknote,
  BriefcaseBusiness,
  CheckCircle2,
  Coins,
  Globe2,
  Handshake,
  Landmark,
  Receipt,
  ShieldCheck,
  Timer,
  Wallet,
  XCircle,
} from 'lucide-react';

/**
 * India-first value comparison.
 *
 * Global marketplaces price in USD and leave an Indian freelancer with a
 * conversion spread, a payout delay and an hourly-bidding race. Growlanzo prices
 * every engagement as one fixed project budget in rupees, so the number the
 * freelancer quotes is the number that lands in their bank, and the client pays
 * exactly the agreed amount.
 *
 * Every claim here is a product fact (5% flat commission withheld from the
 * payout, ₹0 client fee, no hourly billing, UPI/IMPS payout, GST-style invoice),
 * not a competitor statistic.
 */
const FREELANCER_POINTS = [
  {
    icon: BadgeIndianRupee,
    title: 'Quote once in ₹, get paid in ₹',
    body: 'One fixed project budget — no hourly timers, no bidding war, no surprise deductions. The price you agree is the price on the contract.',
  },
  {
    icon: Landmark,
    title: 'No USD → INR conversion loss',
    body: 'Global platforms pay in dollars and the bank takes the spread. Growlanzo settles in rupees straight to your bank account or UPI.',
  },
  {
    icon: Receipt,
    title: 'Branded invoice on every release',
    body: 'Each released milestone produces a real Growlanzo invoice with the 5% fee shown separately — download it as a PDF whenever you need it.',
  },
];

const CLIENT_POINTS = [
  {
    icon: Handshake,
    title: 'The agreed budget is the final bill',
    body: 'The 5% commission comes out of the freelancer payout, so nothing is added at checkout — no service fee. Razorpay’s gateway fee (2% + 18% GST, about 2.36%) is absorbed by Growlanzo, not billed to you.',
  },
  {
    icon: ShieldCheck,
    title: 'Escrow before work starts',
    body: 'Your money sits in escrow and is released only when you approve delivery. A dispute freezes the release instead of the conversation.',
  },
  {
    icon: Timer,
    title: 'Pay in minutes, not pay cycles',
    body: 'Wallet funding and INR settlement run in real time — no international card fees and no waiting on a foreign payout cycle.',
  },
];

const COMPARISON = [
  { label: 'Pricing model', global: 'Hourly bidding + USD rates', growlanzo: 'One fixed budget per project, in ₹' },
  { label: 'Currency', global: 'USD with a conversion spread', growlanzo: 'INR end to end' },
  { label: 'Freelancer payout', global: 'International transfer, multi-day', growlanzo: 'Bank / UPI, settled in India' },
  { label: 'Platform fee', global: 'Subscription + commission + FX', growlanzo: 'Flat 5%, withheld from payout only' },
  { label: 'Client checkout', global: 'Agreed price + platform fees', growlanzo: 'Exactly the agreed project budget' },
  { label: 'Invoices', global: 'Often unavailable for Indian entities', growlanzo: 'Invoice on every release' },
];

export function IndiaValueSection() {
  return (
    <section id="why-growlanzo" className="py-10 sm:py-14 lg:py-16 bg-slate-50">
      <div className="mx-auto max-w-[100rem] px-4 sm:px-6 lg:px-8 2xl:px-12">
        <div className="text-center max-w-3xl mx-auto mb-10">
          <p className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-emerald-700 dark:text-emerald-300 bg-emerald-50/70 px-3 py-1.5 rounded-full">
            <Globe2 className="w-3.5 h-3.5" />
            Built for India, not adapted for it
          </p>
          <h2 className="font-display text-3xl sm:text-4xl font-bold text-slate-900 mt-4">
            Dollars on other platforms. Rupees in your account on Growlanzo.
          </h2>
          <p className="text-slate-600 mt-3 leading-relaxed">
            India is the world's largest freelance talent pool, yet most marketplaces were designed for
            Western clients: USD pricing, hourly bids, foreign payouts. Growlanzo starts from the Indian
            side of the deal — one fixed project budget, INR settlement, and a flat 5% only when the
            freelancer is actually paid.
          </p>
        </div>

        <div className="grid gap-5 lg:grid-cols-2">
          <ValueCard
            tone="emerald"
            eyebrow="For freelancers"
            icon={BriefcaseBusiness}
            title="One fixed price. One clean payout."
            points={FREELANCER_POINTS}
            cta={{ to: '/signup?role=freelancer', label: 'Start earning in ₹' }}
          />
          <ValueCard
            tone="slate"
            eyebrow="For clients"
            icon={Wallet}
            title="Agree a budget. Pay exactly that."
            points={CLIENT_POINTS}
            cta={{ to: '/client/post', label: 'Post a fixed-budget project' }}
          />
        </div>

        {/* Comparison table */}
        <div className="mt-6 rounded-2xl bg-white ring-1 ring-slate-200/70 shadow-sm overflow-hidden">
          <div className="grid grid-cols-3 bg-slate-900 text-white text-xs sm:text-sm font-semibold">
            <div className="p-3 sm:p-4">What matters</div>
            <div className="p-3 sm:p-4 flex items-center gap-2 text-slate-300">
              <Globe2 className="w-4 h-4 shrink-0" /> Typical global platform
            </div>
            <div className="p-3 sm:p-4 flex items-center gap-2 text-emerald-300">
              <BadgeIndianRupee className="w-4 h-4 shrink-0" /> Growlanzo
            </div>
          </div>
          {COMPARISON.map((row, i) => (
            <div
              key={row.label}
              className={`grid grid-cols-3 text-xs sm:text-sm ${i % 2 === 0 ? 'bg-white' : 'bg-slate-50/70'}`}
            >
              <div className="p-3 sm:p-4 font-medium text-slate-700">{row.label}</div>
              <div className="p-3 sm:p-4 text-slate-500 flex items-start gap-2">
                <XCircle className="w-4 h-4 shrink-0 text-slate-300 mt-0.5" />
                {row.global}
              </div>
              <div className="p-3 sm:p-4 text-slate-800 flex items-start gap-2 font-medium">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-500 mt-0.5" />
                {row.growlanzo}
              </div>
            </div>
          ))}
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          <Fact label="Platform commission" value="Flat 5%" note="Withheld from the freelancer payout only" />
          <Fact label="Cost to post a project" value="₹0" note="AI matching included, no subscription needed" />
          <Fact label="Payout route" value="Bank / UPI" note="Settled in India, in rupees" />
        </div>

        {/* Currency roadmap — India-first today, global billing next. */}
        <div className="mt-3 rounded-xl bg-white ring-1 ring-slate-200/70 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-slate-500">
              <Coins className="w-4 h-4 text-emerald-600" /> Currency roadmap
            </p>
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 text-emerald-700 px-2.5 py-1">
                <CheckCircle2 className="w-3.5 h-3.5" /> INR — live
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 text-amber-700 px-2.5 py-1">
                <Globe2 className="w-3.5 h-3.5" /> USD — coming soon
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 text-slate-600 px-2.5 py-1">
                <Coins className="w-3.5 h-3.5" /> Multi-currency — next
              </span>
            </div>
          </div>
          <p className="text-xs text-slate-500 mt-2">
            Every contract, wallet, invoice and payout is in rupees today. USD billing is coming next,
            followed by multi-currency support — your existing INR history stays untouched.
          </p>
        </div>
      </div>
    </section>
  );
}

function ValueCard({
  tone,
  eyebrow,
  icon: Icon,
  title,
  points,
  cta,
}: {
  tone: 'emerald' | 'slate';
  eyebrow: string;
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  points: Array<{ icon: React.ComponentType<{ className?: string }>; title: string; body: string }>;
  cta: { to: string; label: string };
}) {
  const dark = tone === 'emerald';
  return (
    <div
      className={
        dark
          ? 'rounded-2xl bg-gradient-to-br from-emerald-900 via-emerald-800 to-teal-900 text-white p-6 sm:p-8 shadow-lg shadow-emerald-900/20'
          : 'rounded-2xl bg-white ring-1 ring-slate-200/70 p-6 sm:p-8 shadow-sm'
      }
    >
      <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest">
        <Icon className={dark ? 'w-4 h-4 text-emerald-300' : 'w-4 h-4 text-slate-400'} />
        <span className={dark ? 'text-emerald-300' : 'text-slate-500'}>{eyebrow}</span>
      </div>
      <h3 className={`font-display text-2xl font-bold mt-3 ${dark ? 'text-white' : 'text-slate-900'}`}>{title}</h3>
      <ul className="mt-5 space-y-4">
        {points.map((p) => (
          <li key={p.title} className="flex gap-3">
            <span
              className={
                dark
                  ? 'mt-0.5 w-8 h-8 shrink-0 rounded-lg bg-white/10 flex items-center justify-center'
                  : 'mt-0.5 w-8 h-8 shrink-0 rounded-lg bg-emerald-50 flex items-center justify-center'
              }
            >
              <p.icon className={dark ? 'w-4 h-4 text-emerald-300' : 'w-4 h-4 text-emerald-600'} />
            </span>
            <div>
              <p className={`text-sm font-semibold ${dark ? 'text-white' : 'text-slate-900'}`}>{p.title}</p>
              <p className={`text-sm mt-0.5 leading-relaxed ${dark ? 'text-emerald-100/80' : 'text-slate-600'}`}>{p.body}</p>
            </div>
          </li>
        ))}
      </ul>
      <Link
        to={cta.to}
        className={
          dark
            ? 'mt-6 inline-flex items-center justify-center gap-2 h-11 px-5 rounded-xl bg-white text-emerald-900 text-sm font-bold hover:bg-emerald-50 transition-colors'
            : 'mt-6 inline-flex items-center justify-center gap-2 h-11 px-5 rounded-xl bg-slate-900 text-white text-sm font-bold hover:bg-slate-800 transition-colors'
        }
      >
        {cta.label} <ArrowRight className="w-4 h-4" />
      </Link>
    </div>
  );
}

function Fact({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="rounded-xl bg-white ring-1 ring-slate-200/70 p-4 text-center">
      <p className="text-[11px] font-bold uppercase tracking-widest text-slate-400">{label}</p>
      <p className="font-display text-2xl font-bold text-slate-900 mt-1 flex items-center justify-center gap-1.5">
        {value === 'Bank / UPI' ? <Banknote className="w-5 h-5 text-emerald-600" /> : null}
        {value}
      </p>
      <p className="text-xs text-slate-500 mt-1">{note}</p>
    </div>
  );
}
