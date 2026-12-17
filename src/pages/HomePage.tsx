import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ROUTES } from '../routes';
import {
  ArrowRight, Bot, CheckCircle2, Clock3, IndianRupee, Loader2, LockKeyhole, Package, Search,
  SlidersHorizontal, Sparkles, Star, Target, Trophy, Users,
} from 'lucide-react';
import { useCategories } from '../hooks/useCategories';
import { useCountries } from '../hooks/useCountries';
import { useAboutPageMetrics } from '../hooks/useAboutPageMetrics';
import { CategoriesSection as CategoriesSectionComponent } from '../components/CategoriesSection';
import { PlatformReviewsSection } from '../components/PlatformReviewsSection';
import { SupportTrustSection } from '../components/SupportTrustSection';
import { IndiaValueSection } from '../components/IndiaValueSection';
import { HomeContestsSection } from '../components/HomeContestsSection';
import { ProBadge } from '../components/ProBadge';
import { supabase } from '../lib/supabase';
import { serviceFromPrice } from '../lib/servicePricing';
import { validateEmail } from '../utils/validation';

// ═══════════════════════════════════════════════════════════════
// Console design tokens (Option C) — flat warm canvas, hairlines,
// near-black ink, small radii, one green accent.
// ═══════════════════════════════════════════════════════════════
const SECTION_PADDING = 'py-6 sm:py-8 lg:py-10';
const CONTAINER = 'mx-auto max-w-[1180px] px-4 sm:px-6 lg:px-8';
const CARD = 'rounded-xl border border-[#E6E3DB] bg-white';

type SignupHandler = (role?: 'freelancer' | 'client') => void;

// Shared section heading: mono kicker, display title, muted subtitle, optional action.
function SectionHeading({
  eyebrow,
  title,
  subtitle,
  center = false,
  action,
}: {
  eyebrow: string;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  center?: boolean;
  action?: React.ReactNode;
}) {
  return (
    <div
      className={`mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between ${
        center ? 'items-center text-center sm:flex-col sm:items-center' : ''
      }`}
    >
      <div className={center ? 'mx-auto max-w-2xl' : 'max-w-2xl'}>
        <div className="gz-eyebrow mb-3.5">{eyebrow}</div>
        <h2 className="font-display text-2xl sm:text-3xl lg:text-[40px] font-bold leading-[1.08] tracking-[-0.032em] text-[#0B0F0C]">
          {title}
        </h2>
        {subtitle && (
          <p className={`mt-3 text-sm sm:text-[15px] leading-relaxed text-[#6A716B] ${center ? 'mx-auto max-w-xl' : 'max-w-xl'}`}>
            {subtitle}
          </p>
        )}
      </div>
      {action}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════
// Hero — what we are, how it works, why it is different
// ═══════════════════════════════════════════════════════════════
function HeroSection({
  onOpenSignup,
  members,
  countries,
}: {
  onOpenSignup: SignupHandler;
  // Supplied by HomePage from its single live-metrics instance: the hero trust
  // line shows the real member/country counts, never a hardcoded number.
  members: number | null;
  countries: number | null;
}) {
  const { isAuthenticated, role } = useAuth();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');

  const handleStartHiring = () => {
    if (isAuthenticated && role === 'client') {
      navigate('/client/post');
    } else if (isAuthenticated && role === 'freelancer') {
      navigate('/dashboard/feed');
    } else {
      onOpenSignup('client');
    }
  };

  const handleStartFreelancing = () => {
    if (isAuthenticated && role === 'freelancer') {
      navigate('/dashboard/feed');
    } else if (isAuthenticated && role === 'client') {
      navigate('/client/post');
    } else {
      onOpenSignup('freelancer');
    }
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    navigate(q ? `/services?q=${encodeURIComponent(q)}` : '/services');
  };

  return (
    <section className="relative overflow-hidden pb-10 pt-14 sm:pb-12 sm:pt-20 lg:pt-24">
      {/* Hero background video — plays muted/looped; light overlay keeps text readable while video stays visible */}
      <video
        autoPlay
        muted
        loop
        playsInline
        preload="metadata"
        aria-hidden="true"
        tabIndex={-1}
        className="pointer-events-none absolute inset-0 h-full w-full object-cover"
      >
        <source src="/videos/lv_0_20261217160535.mp4" type="video/mp4" />
      </video>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-r from-white/65 via-white/40 to-white/20"
      />

      <div className={`${CONTAINER} relative`}>
        <div className="mx-auto max-w-3xl rounded-2xl bg-white/30 p-5 text-center backdrop-blur-[2px] ring-1 ring-white/30 sm:p-7">
                    <div className="inline-flex items-center gap-2 rounded-full border border-[#E6E3DB] bg-white/80 px-3 py-1.5 text-xs font-semibold text-[#0B0F0C]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#24BA35] ring-[3px] ring-[#24BA35]" />
            Escrow-protected payments on every project
          </div>

          <h1 className="mt-7 font-display text-[36px] leading-[1.02] tracking-[-0.04em] text-[#0B0F0C] sm:text-5xl lg:text-[70px] font-bold">
            The workspace where freelance work gets paid.
          </h1>

          <p className="mx-auto mt-6 max-w-2xl text-base font-medium leading-relaxed text-[#0B0F0C] sm:text-lg">
            Post a project, fund it once, and approve milestones as they land. Growlanzo holds the
            money in between. Clients pay ₹0 in platform fees. Freelancers pay 5% only when they get paid.
          </p>

          <div className="mt-8 flex flex-col justify-center gap-2.5 sm:flex-row">
            <button onClick={handleStartHiring} className="gz-btn-primary h-12 px-6 text-sm">
              {isAuthenticated ? (role === 'client' ? 'Post a Project' : 'Browse Projects') : 'Start Hiring'}
              <ArrowRight className="ml-1.5 h-4 w-4" />
            </button>
            <button onClick={handleStartFreelancing} className="gz-btn-ghost h-12 px-6 text-sm">
              {isAuthenticated ? (role === 'freelancer' ? 'Browse Projects' : 'Post a Project') : 'Start Freelancing'}
              <ArrowRight className="ml-1.5 h-4 w-4" />
            </button>
          </div>

          <div className="mt-4 font-mono text-[11px] font-semibold tracking-[0.02em] text-[#0B0F0C]">
            Free to start · 14-day Pro trial · No card required
          </div>

          {/* Search bar — searches the real services catalogue */}
          <form
            onSubmit={handleSearch}
            role="search"
            className="mx-auto mt-8 flex max-w-xl items-center gap-2 rounded-xl border border-[#E6E3DB] bg-white p-1.5 pl-4"
          >
            <Search className="h-4 w-4 shrink-0 text-[#6A716B]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search 'logo design', 'React developer'..."
              aria-label="Search services"
              className="min-w-0 flex-1 border-0 bg-transparent py-2 text-sm text-[#0B0F0C] placeholder:text-[#6A716B] focus:outline-none"
            />
            <button type="submit" className="gz-btn-primary h-10 shrink-0 px-4 text-sm">
              Search
            </button>
          </form>

          {/* Trusted by — DB-backed count from get_public_platform_metrics()
              (same source as the About page). Renders nothing until the real
              number arrives, so no visitor ever sees an inflated claim. */}
          {members !== null && (
            <div className="mt-5 text-xs sm:text-sm font-medium text-[#6A716B]">
              Trusted by <span className="font-semibold text-[#0B0F0C]">{members.toLocaleString('en-US')}</span>{' '}
              member{members === 1 ? '' : 's'}
              {countries !== null && countries > 0
                ? <> across {countries.toLocaleString('en-US')} {countries === 1 ? 'country' : 'countries'}</>
                : null}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

// ═══════════════════════════════════════════════════════════════
// Product window — illustrative workspace preview (app UI mock)
// ═══════════════════════════════════════════════════════════════
function ProductWindowSection() {
  const sideNav = ['Overview', 'Projects', 'Milestones', 'Wallet', 'Messages'];
  const rows = [
    { n: '01', name: 'Discovery & wireframes', meta: 'Approved · 12 Feb', amt: '₹12,000', state: 'Released', tone: 'bg-[#F7F6F2] text-[#6A716B]' },
    { n: '02', name: 'Visual design', meta: 'In progress · due 20 Feb', amt: '₹28,000', state: 'In escrow', tone: 'bg-[#EAF5EA] text-[#14861F]' },
    { n: '03', name: 'Front-end build', meta: 'Starts after approval', amt: '₹25,000', state: 'Pending', tone: 'bg-orange-50 text-orange-700' },
  ];
  const feed = [
    { t: 'Milestone 01 approved', d: '₹12,000 released to Meera K.', at: '12 FEB · 4:12 PM', ok: true },
    { t: 'Milestone 02 funded', d: '₹28,000 moved into escrow via UPI.', at: '13 FEB · 10:05 AM', ok: false },
    { t: 'Draft submitted', d: 'Visual design, v2 with 3 concepts.', at: '17 FEB · 6:48 PM', ok: false },
    { t: 'Awaiting your approval', d: 'Review the files to trigger release.', at: 'TODAY', ok: false },
  ];

  return (
    <section className={SECTION_PADDING}>
      <div className={CONTAINER}>
        <div
          role="img"
          aria-label="Preview of a Growlanzo project workspace: milestones held in escrow, released on approval, with an activity feed and Razorpay payment method."
          className="overflow-hidden rounded-xl border border-[#E6E3DB] bg-white"
        >
          {/* Window chrome */}
          <div className="relative flex h-11 items-center border-b border-[#E6E3DB] bg-[#F7F6F2] px-4">
            <div className="flex gap-1.5">
              <i className="block h-2.5 w-2.5 rounded-full bg-[#E6E3DB]" />
              <i className="block h-2.5 w-2.5 rounded-full bg-[#E6E3DB]" />
              <i className="block h-2.5 w-2.5 rounded-full bg-[#E6E3DB]" />
            </div>
            <div className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-1.5 rounded-md border border-[#E6E3DB] bg-white px-3.5 py-1 font-mono text-[10px] text-[#6A716B] sm:flex">
              <span className="h-2 w-2 rounded-[2px] border border-[#6A716B]" />
              www.growlanzo.com/dashboard
            </div>
            <span className="ml-auto rounded-md border border-[#E6E3DB] bg-white px-2 py-0.5 font-mono text-[9.5px] uppercase tracking-[0.06em] font-bold text-[#0B0F0C]">
              Sample preview
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[190px_1fr_230px]">
            {/* Sidebar */}
            <div className="hidden flex-col border-r border-[#E6E3DB] bg-[#F7F6F2] p-3 lg:flex">
              <div className="px-2 pb-4 pt-1.5 font-display text-sm font-bold tracking-tight text-[#0B0F0C]">
                Growlanzo<span className="text-[#14861F]">.</span>
              </div>
              <div className="flex flex-col gap-0.5">
                {sideNav.map((item, i) => (
                  <div
                    key={item}
                    className={`flex h-8 items-center gap-2 rounded-md px-2.5 text-[12.5px] ${
                      i === 0 ? 'bg-[#F7F6F2] font-bold text-[#0B0F0C]' : 'font-medium text-[#6A716B]'
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${i === 0 ? 'bg-[#24BA35]' : 'bg-[#E6E3DB]'}`} />
                    {item}
                  </div>
                ))}
              </div>
              <div className="mt-8 rounded-lg border border-[#E6E3DB] bg-white p-3">
                <div className="flex items-center justify-between text-xs font-bold text-[#0B0F0C]">
                  Growlanzo Pro
                  <span className="rounded bg-[#EAF5EA] px-1.5 py-0.5 font-mono text-[8px] font-medium tracking-wide text-[#14861F]">ACTIVE</span>
                </div>
                <p className="mt-1 text-[10.5px] leading-snug text-[#6A716B]">
                  ₹199 / month after your 14-day trial. Cancel anytime.
                </p>
              </div>
            </div>

            {/* Main panel */}
            <div className="min-w-0 p-5 sm:p-6">
              <div className="mb-5 flex items-start justify-between gap-4">
                <div>
                  <div className="mb-2 font-mono text-[10px] text-[#6A716B]">Projects / Active</div>
                  <div className="flex flex-wrap items-center gap-2 font-display text-xl font-bold tracking-[-0.02em] text-[#0B0F0C] sm:text-2xl">
                    Landing page redesign
                    <span className="inline-flex h-5 items-center gap-1 rounded-md bg-[#EAF5EA] px-2 font-mono text-[9px] font-medium tracking-wide text-[#14861F]">
                      ● In escrow
                    </span>
                  </div>
                  <div className="mt-1 text-xs text-[#6A716B]">Aarav Studios · hired Meera K. · 3 milestones</div>
                </div>
                <div className="hidden sm:flex">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-[#EAF5EA] font-mono text-[8px] font-medium text-[#14861F]">AS</span>
                  <span className="-ml-1.5 flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-orange-50 font-mono text-[8px] font-medium text-orange-700">MK</span>
                </div>
              </div>

              <div className="mb-5 grid grid-cols-3 gap-2.5">
                {[
                  ['Held in escrow', '₹28,000', 'Milestone 02 funded'],
                  ['Released so far', '₹12,000', 'Milestone 01 · 12 Feb'],
                  ['Next auto-release', '24 hours', 'After approval'],
                ].map(([k, v, n]) => (
                  <div key={k} className="rounded-lg border border-[#E6E3DB] bg-white p-3">
                    <div className="text-[11px] text-[#6A716B]">{k}</div>
                    <div className="mt-1.5 font-display text-lg font-bold leading-none tracking-[-0.02em] text-[#0B0F0C] sm:text-[23px]">{v}</div>
                    <div className="mt-1.5 hidden text-[10.5px] text-[#6A716B] sm:block">{n}</div>
                  </div>
                ))}
              </div>

              <div className="overflow-hidden rounded-lg border border-[#E6E3DB]">
                <div className="grid grid-cols-[1fr_84px_84px] gap-2 border-b border-[#E6E3DB] bg-[#F7F6F2] px-3.5 py-2 font-mono text-[9px] uppercase tracking-[0.08em] text-[#6A716B]">
                  <span>Milestone</span><span className="text-right">Amount</span><span className="text-right">Status</span>
                </div>
                {rows.map((r) => (
                  <div key={r.n} className="grid grid-cols-[1fr_84px_84px] items-center gap-2 border-b border-[#F7F6F2] px-3.5 py-3 last:border-b-0">
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-bold text-[#0B0F0C]">{r.name}</div>
                      <div className="truncate text-[11px] text-[#6A716B]">{r.meta}</div>
                    </div>
                    <div className="text-right font-mono text-[11px] text-[#0B0F0C]">{r.amt}</div>
                    <div className="text-right">
                      <span className={`inline-flex rounded px-1.5 py-1 font-mono text-[8.5px] font-medium tracking-wide ${r.tone}`}>{r.state}</span>
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-3 text-[11.5px] text-[#6A716B]">
                Funds release 24 hours after approval, or automatically if no dispute is raised.
              </div>
            </div>

            {/* Activity panel */}
            <div className="hidden border-l border-[#E6E3DB] bg-white p-5 xl:block">
              <div className="mb-4 flex items-center justify-between text-xs font-bold text-[#0B0F0C]">
                Activity <span className="font-mono text-[9px] font-normal text-[#6A716B]">LIVE</span>
              </div>
              <div>
                {feed.map((f, i) => (
                  <div key={f.t} className={`relative ml-1 border-l border-[#E6E3DB] pb-4 pl-5 last:pb-0 ${i === feed.length - 1 ? 'border-transparent' : ''}`}>
                    <span className={`absolute -left-[4.5px] top-1 block h-2 w-2 rounded-full border-2 ${f.ok ? 'border-[#24BA35] bg-[#24BA35]' : 'border-[#E6E3DB] bg-white'}`} />
                    <div className="text-[12px] font-bold leading-snug text-[#0B0F0C]">{f.t}</div>
                    <div className="mt-0.5 text-[11px] leading-snug text-[#6A716B]">{f.d}</div>
                    <div className="mt-1 font-mono text-[8.5px] text-[#6A716B]">{f.at}</div>
                  </div>
                ))}
              </div>
              <div className="mt-5 rounded-lg border border-[#E6E3DB] bg-white p-3">
                <div className="mb-1.5 font-mono text-[8.5px] uppercase tracking-[0.08em] text-[#6A716B]">Payment method</div>
                <div className="text-[12.5px] font-bold text-[#0B0F0C]">Razorpay · UPI</div>
                <p className="mt-0.5 text-[11px] leading-snug text-[#6A716B]">Cards and netbanking also supported. All amounts in INR.</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

// ═══════════════════════════════════════════════════════════════
// Inside the product — console bento of the real product facts
// ═══════════════════════════════════════════════════════════════
function ProductBentoSection() {
  return (
    <section className={`${SECTION_PADDING} pt-4 sm:pt-6 lg:pt-8`}>
      <div className={CONTAINER}>
        <SectionHeading
          eyebrow="Inside the product"
          title="Everything the deal needs. Nothing it does not."
          subtitle="One workspace holds the brief, the milestones, the money and the record — so the status of a payment is never a phone call."
        />
        <p className="-mt-3 mb-8 text-center font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#6A716B]">
          Worked examples with sample amounts, not live platform data
        </p>

        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
          {/* Escrow stepper — wide */}
          <div className={`${CARD} flex min-h-[260px] flex-col p-6 md:col-span-2`}>
            <div className="mb-4 flex items-center justify-between">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E6E3DB] text-[#0B0F0C]">
                <LockKeyhole className="h-[15px] w-[15px]" />
              </span>
              <span className="font-mono text-[9.5px] tracking-[0.06em] text-[#6A716B]">01 / ESCROW</span>
            </div>
            <h3 className="font-display text-xl font-bold tracking-[-0.02em] text-[#0B0F0C]">Escrow, step by step</h3>
            <p className="mt-1.5 max-w-md text-[13.5px] leading-relaxed text-[#6A716B]">
              Each milestone has its own state and its own money. The freelancer starts only when the milestone is funded. The client releases only after the work is approved.
            </p>
            <div className="mt-auto grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-[#E6E3DB] bg-[#E6E3DB] pt-6 sm:grid-cols-4">
              {[
                ['01', 'Funded', '₹28,000', true],
                ['02', 'In progress', 'Due 20 Feb', true],
                ['03', 'Approved', 'Client review', false],
                ['04', 'Released', 'Within 24h', false],
              ].map(([n, t, s, on]) => (
                <div key={n as string} className={`px-3.5 py-3 ${on ? 'bg-[#EAF5EA]' : 'bg-[#F7F6F2]'}`}>
                  <div className="mb-1.5 flex items-center gap-1.5 font-mono text-[8.5px] text-[#6A716B]">
                    <span className={`h-1.5 w-1.5 rounded-full ${on ? 'bg-[#24BA35]' : 'bg-[#E6E3DB]'}`} />
                    {n}
                  </div>
                  <div className="text-xs font-bold text-[#0B0F0C]">{t}</div>
                  <div className="mt-0.5 font-mono text-[9.5px] text-[#6A716B]">{s}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Fee receipt */}
          <div className={`${CARD} flex min-h-[260px] flex-col p-6`}>
            <div className="mb-4 flex items-center justify-between">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E6E3DB] text-[#0B0F0C]">
                <SlidersHorizontal className="h-[15px] w-[15px]" />
              </span>
              <span className="font-mono text-[9.5px] tracking-[0.06em] text-[#6A716B]">02 / FEES</span>
            </div>
            <h3 className="font-display text-xl font-bold tracking-[-0.02em] text-[#0B0F0C]">Math you can do in your head</h3>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-[#6A716B]">
              One flat 5% on release. No listing fee, no bid fee, no withdrawal charge.
            </p>
            <div className="mt-auto pt-6 text-[12.5px]">
              <div className="flex justify-between border-b border-dashed border-[#E6E3DB] py-2">
                <span className="text-[#6A716B]">Example · project released</span><b className="font-mono text-[11.5px] font-medium text-[#0B0F0C]">₹10,000</b>
              </div>
              <div className="flex justify-between border-b border-dashed border-[#E6E3DB] py-2">
                <span className="text-[#6A716B]">Growlanzo fee · 5%</span><b className="font-mono text-[11.5px] font-medium text-[#0B0F0C]">− ₹500</b>
              </div>
              <div className="mt-1 flex items-baseline justify-between border-t border-[#E6E3DB] pt-3">
                <span className="text-[#6A716B]">You receive</span>
                <b className="font-display text-xl font-bold tracking-[-0.02em] text-[#14861F]">₹9,500</b>
              </div>
            </div>
          </div>

          {/* Contests */}
          <div className={`${CARD} flex min-h-[250px] flex-col p-6`}>
            <div className="mb-4 flex items-center justify-between">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E6E3DB] text-[#0B0F0C]">
                <Trophy className="h-[15px] w-[15px]" />
              </span>
              <span className="font-mono text-[9.5px] tracking-[0.06em] text-[#6A716B]">03 / CONTESTS</span>
            </div>
            <h3 className="font-display text-xl font-bold tracking-[-0.02em] text-[#0B0F0C]">Contests judged on the work</h3>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-[#6A716B]">
              Post a brief, collect entries, pick a winner. The winner keeps 95% of the prize.
            </p>
            <div className="mt-auto pt-6">
              <div className="mb-3 flex h-14 items-end gap-2">
                {[38, 58, 44, 100, 66, 30].map((h, i) => (
                  <i key={i} className={`block flex-1 rounded-t ${i === 3 ? 'bg-[#14861F]' : 'bg-[#E6E3DB]'}`} style={{ height: `${h}%` }} />
                ))}
              </div>
              <div className="flex items-baseline justify-between text-xs">
                <span className="text-[#6A716B]">Example · ₹20,000 prize</span>
                <b className="font-display text-lg font-bold tracking-[-0.02em] text-[#0B0F0C]">Winner gets ₹19,000</b>
              </div>
            </div>
          </div>

          {/* AI credits */}
          <div className={`${CARD} flex min-h-[250px] flex-col p-6`}>
            <div className="mb-4 flex items-center justify-between">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E6E3DB] text-[#0B0F0C]">
                <Sparkles className="h-[15px] w-[15px]" />
              </span>
              <span className="font-mono text-[9.5px] tracking-[0.06em] text-[#6A716B]">04 / AI CREDITS</span>
            </div>
            <h3 className="font-display text-xl font-bold tracking-[-0.02em] text-[#0B0F0C]">AI that drafts. You decide.</h3>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-[#6A716B]">
              Use Growlanzo AI to shape briefs, proposals and replies. Every free account gets credits on both sides.
            </p>
            <div className="mt-auto grid grid-cols-2 gap-2 pt-6">
              {[['Client side', '10'], ['Freelancer side', '10']].map(([c, v]) => (
                <div key={c} className="rounded-lg border border-[#E6E3DB] bg-[#F7F6F2] px-3 py-2.5">
                  <div className="font-mono text-[9px] uppercase tracking-[0.06em] text-[#6A716B]">{c}</div>
                  <div className="mt-1 font-display text-[22px] font-bold leading-none tracking-[-0.02em] text-[#0B0F0C]">
                    {v}<span className="ml-1 font-sans text-[10.5px] font-normal text-[#6A716B]">credits / month</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Pro */}
          <div className={`${CARD} flex min-h-[250px] flex-col p-6`}>
            <div className="mb-4 flex items-center justify-between">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E6E3DB] text-[#0B0F0C]">
                <Star className="h-[15px] w-[15px]" />
              </span>
              <span className="font-mono text-[9.5px] tracking-[0.06em] text-[#6A716B]">05 / GROWLANZO PRO</span>
            </div>
            <h3 className="font-display text-xl font-bold tracking-[-0.02em] text-[#0B0F0C]">Pro, only if you need it</h3>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-[#6A716B]">
              Extra AI credits and priority tools for people who use the platform every day.
            </p>
            <div className="mt-auto pt-6">
              <div className="flex items-center justify-between gap-3 rounded-lg border border-[#E6E3DB] bg-[#F7F6F2] px-3.5 py-3">
                <span className="font-mono text-[9px] uppercase tracking-[0.08em] text-[#6A716B]">After trial</span>
                <span className="flex items-center gap-2">
                  <b className="font-display text-xl font-bold tracking-[-0.02em] text-[#0B0F0C]">₹199<span className="font-sans text-[11px] font-normal text-[#6A716B]"> / month</span></b>
                  <span className="rounded bg-[#EAF5EA] px-1.5 py-0.5 font-mono text-[8px] font-medium tracking-wide text-[#14861F]">14-DAY TRIAL</span>
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

// ═══════════════════════════════════════════════════════════════
// Unique to Growlanzo — sample previews of features other markets lack
// ═══════════════════════════════════════════════════════════════
function UniqueFeaturesSection() {
  const aiMatches = [
    { name: 'Meera K.', role: 'UI/UX Designer', score: '94', why: 'Past work in SaaS landing pages; available this week', pro: false },
    { name: 'Aarav S.', role: 'Full-stack Developer', score: '88', why: 'React + Node shipping history; 4 similar projects', pro: false },
    { name: 'Priya R.', role: 'Copywriter', score: '82', why: 'B2B SaaS tone; 12 case studies on file', pro: false },
  ];

  const teamRoles = [
    { role: 'Product Designer', name: 'Meera K.', status: 'Funded', amt: '₹28,000', tone: 'bg-[#EAF5EA] text-[#14861F]' },
    { role: 'Front-end Dev', name: 'Aarav S.', status: 'In escrow', amt: '₹40,000', tone: 'bg-[#EAF5EA] text-[#14861F]' },
    { role: 'QA Engineer', name: 'Rohan V.', status: 'Pending', amt: '₹12,000', tone: 'bg-orange-50 text-orange-700' },
  ];

  return (
    <section className={SECTION_PADDING}>
      <div className={CONTAINER}>
        <SectionHeading
          eyebrow="Only on Growlanzo"
          title="Features you will not find on other marketplaces"
          subtitle="AI matching on both sides and per-role team contracts are built into the product — not bolted on. Every preview below uses sample data."
        />

        <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
          {/* AI matching — sample preview */}
          <div className={`${CARD} flex flex-col overflow-hidden`}>
            <div className="flex items-center justify-between border-b border-[#E6E3DB] bg-[#F7F6F2] px-5 py-3">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#E6E3DB] bg-white text-[#0B0F0C]">
                  <Bot className="h-[14px] w-[14px]" />
                </span>
                <div>
                  <div className="text-sm font-bold text-[#0B0F0C]">AI matching, both sides</div>
                  <div className="font-mono text-[9px] uppercase tracking-[0.08em] font-bold text-[#0B0F0C]">Sample preview</div>
                </div>
              </div>
              <span className="rounded-md border border-[#E6E3DB] bg-white px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.06em] text-[#6A716B]">
                Worked example
              </span>
            </div>

            <div className="flex-1 p-5">
              <div className="mb-4 rounded-lg border border-[#E6E3DB] bg-[#F7F6F2] p-3.5">
                <div className="font-mono text-[9px] uppercase tracking-[0.08em] text-[#6A716B]">Client brief</div>
                <div className="mt-1 text-sm font-semibold text-[#0B0F0C]">Landing page redesign for a SaaS startup</div>
                <div className="mt-1 text-[12px] text-[#6A716B]">Budget ₹65,000 · 3 milestones · Due in 4 weeks</div>
              </div>

              <div className="mb-2 flex items-center justify-between">
                <div className="text-xs font-bold text-[#0B0F0C]">Ranked shortlist</div>
                <div className="font-mono text-[9px] text-[#6A716B]">Score · reason shown</div>
              </div>

              <div className="space-y-2">
                {aiMatches.map((m) => (
                  <div key={m.name} className="flex items-start gap-3 rounded-lg border border-[#E6E3DB] bg-white p-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#F7F6F2] text-[11px] font-bold text-[#0B0F0C]">
                      {m.name.split(' ').map((p) => p[0]).join('')}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-[#0B0F0C]">{m.name}</span>
                        {m.pro && <span className="rounded bg-[#EAF5EA] px-1.5 py-0.5 font-mono text-[8px] font-medium text-[#14861F]">PRO</span>}
                        <span className="ml-auto font-mono text-[11px] font-bold text-[#14861F]">{m.score}</span>
                      </div>
                      <div className="text-[11px] text-[#6A716B]">{m.role}</div>
                      <div className="mt-1 text-[11.5px] leading-snug text-[#6A716B]">{m.why}</div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-4 flex items-center gap-2 rounded-lg border border-[#E6E3DB] bg-[#EAF5EA] px-3.5 py-2.5 text-[12px] text-[#14861F]">
                <Target className="h-3.5 w-3.5 shrink-0" />
                <span>
                  Freelancers see the same matching in reverse — relevant briefs reach them without bidding.
                </span>
              </div>
            </div>

            <div className="border-t border-[#E6E3DB] bg-[#F7F6F2] px-5 py-3 text-[11.5px] text-[#6A716B]">
              Ranking is based on skills, availability and past work. Payment never changes it.
            </div>
          </div>

          {/* Team projects — sample preview */}
          <div className={`${CARD} flex flex-col overflow-hidden`}>
            <div className="flex items-center justify-between border-b border-[#E6E3DB] bg-[#F7F6F2] px-5 py-3">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#E6E3DB] bg-white text-[#0B0F0C]">
                  <Users className="h-[14px] w-[14px]" />
                </span>
                <div>
                  <div className="text-sm font-bold text-[#0B0F0C]">Team project, per role</div>
                  <div className="font-mono text-[9px] uppercase tracking-[0.08em] font-bold text-[#0B0F0C]">Sample preview</div>
                </div>
              </div>
              <span className="rounded-md border border-[#E6E3DB] bg-white px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.06em] text-[#6A716B]">
                Worked example
              </span>
            </div>

            <div className="flex-1 p-5">
              <div className="mb-4 rounded-lg border border-[#E6E3DB] bg-[#F7F6F2] p-3.5">
                <div className="font-mono text-[9px] uppercase tracking-[0.08em] text-[#6A716B]">One project, three roles</div>
                <div className="mt-1 text-sm font-semibold text-[#0B0F0C]">E-commerce rebuild</div>
                <div className="mt-1 text-[12px] text-[#6A716B]">One client · three freelancers · three contracts</div>
              </div>

              <div className="mb-2 flex items-center justify-between">
                <div className="text-xs font-bold text-[#0B0F0C]">Per-role escrow</div>
                <div className="font-mono text-[9px] text-[#6A716B]">Funded · released on its own</div>
              </div>

              <div className="overflow-hidden rounded-lg border border-[#E6E3DB]">
                <div className="grid grid-cols-[1fr_92px_88px] gap-2 border-b border-[#E6E3DB] bg-[#F7F6F2] px-3.5 py-2 font-mono text-[9px] uppercase tracking-[0.08em] text-[#6A716B]">
                  <span>Role</span><span className="text-right">Amount</span><span className="text-right">Status</span>
                </div>
                {teamRoles.map((r) => (
                  <div key={r.role} className="grid grid-cols-[1fr_92px_88px] items-center gap-2 border-b border-[#F7F6F2] px-3.5 py-3 last:border-b-0">
                    <div className="min-w-0">
                      <div className="truncate text-[12.5px] font-bold text-[#0B0F0C]">{r.role}</div>
                      <div className="truncate text-[10.5px] text-[#6A716B]">{r.name}</div>
                    </div>
                    <div className="text-right font-mono text-[11px] text-[#0B0F0C]">{r.amt}</div>
                    <div className="text-right">
                      <span className={`inline-flex rounded px-1.5 py-1 font-mono text-[8.5px] font-medium tracking-wide ${r.tone}`}>{r.status}</span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2 text-[11.5px]">
                {[
                  ['Independent contracts', 'One per role, never a mega-contract.'],
                  ['Per-role escrow', 'Each role funds and releases on its own.'],
                  ['Same 5%', 'Per contract — no separate team fee.'],
                  ['Shared workspace', 'Client sees every role in one project.'],
                ].map(([t, d]) => (
                  <div key={t} className="rounded-lg border border-[#E6E3DB] bg-[#F7F6F2] p-3">
                    <div className="text-xs font-semibold text-[#0B0F0C]">{t}</div>
                    <div className="mt-0.5 text-[11px] leading-snug text-[#6A716B]">{d}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="border-t border-[#E6E3DB] bg-[#F7F6F2] px-5 py-3 text-[11.5px] text-[#6A716B]">
              One delayed member never freezes the rest of the team.
            </div>
          </div>
        </div>

        <p className="mt-6 text-center font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#6A716B]">
          Sample previews with worked examples — not live platform data
        </p>
      </div>
    </section>
  );
}

// ═══════════════════════════════════════════════════════════════
// How it works — crystal-clear looping video walkthrough
// ═══════════════════════════════════════════════════════════════
function HowItWorksVideoSection() {
  return (
    <section className={SECTION_PADDING}>
      <div className={CONTAINER}>
        <SectionHeading
          center
          eyebrow="How it works"
          title="See Growlanzo in action"
          subtitle="A quick walkthrough of how clients and freelancers work together on Growlanzo."
        />

        <div className="mx-auto max-w-5xl rounded-xl border border-[#E6E3DB] bg-white p-2 sm:p-2.5">
          <div className="overflow-hidden rounded-xl bg-slate-950">
            <video
              autoPlay
              muted
              loop
              playsInline
              preload="auto"
              controls={false}
              aria-label="Growlanzo how it works walkthrough"
              className="block w-full h-auto"
            >
              <source src="/videos/how-it-works.mp4" type="video/mp4" />
            </video>
          </div>
        </div>
      </div>
    </section>
  );
}

// ═══════════════════════════════════════════════════════════════
// Live Services — real supply, updated in real time
// ═══════════════════════════════════════════════════════════════
interface LiveService {
  id: string;
  title: string;
  category: string | null;
  image_url: string | null;
  price: number;
  packages?: unknown;
  created_at: string;
  freelancer?: { name: string | null; avatar: string | null; is_pro: boolean | null } | null;
}

function timeAgo(iso: string): string {
  const s = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'just now';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} hr${h > 1 ? 's' : ''} ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d} day${d > 1 ? 's' : ''} ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function LiveServicesSection() {
  const [services, setServices] = useState<LiveService[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;

    const load = async () => {
      try {
        const { data } = await supabase
          .from('services')
          .select('id, title, category, image_url, price, packages, created_at, freelancer:profiles!services_freelancer_id_fkey(name, avatar, is_pro)')
          // `status` is the source of truth (matches ServiceDetailPage) — the
          // old `active`-only filter listed services the freelancer had
          // deactivated, because the dashboard toggle writes only `status`.
          .eq('status', 'active')
          .order('created_at', { ascending: false })
          .limit(8);
        if (mounted && data) setServices(data as unknown as LiveService[]);
      } catch {
        // keep last data
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void load();

    // Real-time: a published service appears immediately, and a deactivated
    // one drops off instead of lingering until the next refresh.
    const channel = supabase
      .channel('homepage-live-services')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'services', filter: 'status=eq.active' },
        () => void load()
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'services' },
        () => void load()
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'services' },
        () => void load()
      )
      .subscribe();

    return () => {
      mounted = false;
      void channel.unsubscribe();
    };
  }, []);

  return (
    <section className={SECTION_PADDING}>
      <div className={CONTAINER}>
        <SectionHeading
          eyebrow="Live marketplace"
          title="What freelancers are offering right now"
          subtitle="Published packages, real prices, updated the moment a freelancer goes live."
          action={
            <Link to={ROUTES.SERVICES} className="gz-btn-ghost h-10 w-fit shrink-0 px-4 text-sm">
              Browse All Services
              <ArrowRight className="ml-1.5 w-4 h-4" />
            </Link>
          }
        />

        {loading ? (
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className={`${CARD} overflow-hidden`}>
                <div className="aspect-video animate-pulse bg-[#F7F6F2]" />
                <div className="space-y-3 p-4">
                  <div className="h-3.5 w-3/4 animate-pulse rounded bg-[#F7F6F2]" />
                  <div className="h-3 w-1/2 animate-pulse rounded bg-[#F7F6F2]" />
                </div>
              </div>
            ))}
          </div>
        ) : services.length === 0 ? (
          <div className={`${CARD} p-10 text-center`}>
            <Package className="mx-auto mb-3 h-9 w-9 text-[#E6E3DB]" />
            <p className="text-sm text-[#6A716B]">No services published yet — be the first to list one.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            {services.map((service) => (
              <Link
                key={service.id}
                to={`/services/${service.id}`}
                className={`${CARD} group flex flex-col overflow-hidden transition-colors duration-200 hover:border-[#E6E3DB]`}
              >
                {service.image_url ? (
                  <div className="aspect-video overflow-hidden border-b border-[#F7F6F2] bg-[#F7F6F2]">
                    <img
                      src={service.image_url}
                      alt={service.title}
                      className="h-full w-full object-contain p-2 transition-transform duration-300 group-hover:scale-[1.03]"
                      loading="lazy"
                      onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
                    />
                  </div>
                ) : (
                  <div className="flex aspect-video items-center justify-center border-b border-[#F7F6F2] bg-[#F7F6F2]">
                    <Package className="h-7 w-7 text-[#E6E3DB]" />
                  </div>
                )}
                <div className="flex flex-1 flex-col p-4">
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="line-clamp-2 text-sm font-semibold leading-snug text-[#0B0F0C] transition-colors group-hover:text-[#14861F]">
                      {service.title}
                    </h3>
                    <span className="shrink-0 text-right">
                      <span className="mb-0.5 block font-mono text-[8.5px] font-medium uppercase leading-none tracking-[0.08em] text-[#6A716B]">From</span>
                      <span className="flex items-center gap-0.5 text-sm font-bold text-[#0B0F0C]">
                        <IndianRupee className="h-3.5 w-3.5" />
                        {serviceFromPrice(service).toLocaleString('en-IN')}
                      </span>
                    </span>
                  </div>
                  <div className="mt-auto flex items-center justify-between border-t border-[#F7F6F2] pt-3 [margin-top:1rem]">
                    <span className="flex min-w-0 items-center gap-1.5">
                      {service.freelancer?.avatar ? (
                        <img src={service.freelancer.avatar} alt="" className="h-5 w-5 rounded-full object-cover" />
                      ) : (
                        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#F7F6F2] text-[10px] font-bold text-[#6A716B]">
                          {(service.freelancer?.name || 'F')[0]}
                        </span>
                      )}
                      <span className="truncate text-xs font-medium text-[#6A716B]">
                        {service.freelancer?.name || 'Freelancer'}
                      </span>
                      {service.freelancer?.is_pro && <ProBadge size="xs" />}
                    </span>
                    <span className="flex shrink-0 items-center gap-1 text-[11px] text-[#6A716B]">
                      <Clock3 className="h-3 w-3" />
                      {timeAgo(service.created_at)}
                    </span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

// ═══════════════════════════════════════════════════════════════
// How it works — three steps, one contract
// ═══════════════════════════════════════════════════════════════
function HowItWorksSection() {
  const steps = [
    {
      number: '01',
      tag: 'Brief',
      title: 'Post a brief — or a profile',
      desc: 'Clients add scope, budget and timeline. Freelancers publish skills, packages and availability.',
    },
    {
      number: '02',
      tag: 'Match',
      title: 'Match on fit, not bids',
      desc: 'A shortlist ranked on skills, availability and past work — with the signals shown. Ranking can never be bought.',
    },
    {
      number: '03',
      tag: 'Release',
      title: 'Fund escrow, deliver, release',
      desc: 'Agree milestones, fund escrow before work starts, collaborate in one workspace and release on approval.',
    },
  ];

  return (
    <section className={SECTION_PADDING}>
      <div className={CONTAINER}>
        <SectionHeading
          eyebrow="How it works"
          title="One brief to one paid contract"
          subtitle="No proposal flood, no chasing invoices, no scattered tools."
        />

        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
          {steps.map((step) => (
            <div key={step.number} className={`${CARD} p-6`}>
              <div className="mb-6 flex items-center justify-between">
                <span className="font-mono text-[11px] font-medium tracking-[0.08em] text-[#14861F]">
                  {step.number} / {step.tag}
                </span>
                <span className="h-px w-10 bg-[#E6E3DB]" />
              </div>
              <h3 className="font-display text-xl font-bold tracking-[-0.02em] text-[#0B0F0C]">{step.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-[#6A716B]">{step.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

// ═══════════════════════════════════════════════════════════════
// Both sides — one contract that protects clients and freelancers
// ═══════════════════════════════════════════════════════════════
function BothSidesSection({ onOpenSignup }: { onOpenSignup: SignupHandler }) {
  const clientPoints = [
    { title: 'Shortlist in minutes', desc: 'Ranked on fit, with the reasons shown — not a wall of proposals.' },
    { title: 'Escrow before work', desc: 'You fund the agreed amount once. It releases only when you approve.' },
    { title: 'One workspace', desc: 'Milestones, files, feedback and approvals stay on the contract.' },
    { title: 'Nothing added at checkout', desc: 'No platform fee, no buyer premium, no surprise line items.' },
  ];

  const freelancerPoints = [
    { title: 'Work that fits', desc: 'Your profile is matched to relevant briefs instead of constant bidding.' },
    { title: 'Keep 95%', desc: 'One flat 5%, deducted when the payout is released. Nothing upfront.' },
    { title: 'Paid on delivery', desc: 'Approved work releases from escrow; a silent client cannot hold it forever.' },
    { title: 'Packages stay free', desc: 'Basic, Standard and Premium packages cost nothing to publish.' },
  ];

  return (
    <section className={SECTION_PADDING}>
      <div className={CONTAINER}>
        <SectionHeading
          eyebrow="Built for both sides"
          title="The same contract protects both of you"
          subtitle="One escrow, one scope, one set of milestones — so neither side has to trust the other's screenshots or inbox."
        />

        <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
          {/* Clients */}
          <div className={`${CARD} p-6 sm:p-8`}>
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[#6A716B]">For clients</div>
                <div className="mt-1.5 font-display text-[22px] font-bold tracking-[-0.02em] text-[#0B0F0C]">Hire without the guesswork</div>
              </div>
              <span className="hidden shrink-0 rounded-md border border-[#E6E3DB] px-2 py-1 font-mono text-[9px] uppercase tracking-[0.08em] text-[#6A716B] sm:inline-block">₹0 platform fee</span>
            </div>

            <ul className="mt-6">
              {clientPoints.map((p, i) => (
                <li key={p.title} className="flex gap-4 border-t border-[#F7F6F2] py-3.5 first:border-t-0 first:pt-0">
                  <span className="mt-0.5 font-mono text-[10px] text-[#6A716B]">0{i + 1}</span>
                  <div>
                    <div className="text-sm font-semibold text-[#0B0F0C]">{p.title}</div>
                    <div className="mt-0.5 text-sm leading-relaxed text-[#6A716B]">{p.desc}</div>
                  </div>
                </li>
              ))}
            </ul>

            <button onClick={() => onOpenSignup('client')} className="gz-btn-primary mt-7 h-11 px-5 text-sm">
              Post a project
              <ArrowRight className="ml-1.5 h-4 w-4" />
            </button>
          </div>

          {/* Freelancers — near-black console card */}
          <div className="rounded-xl bg-[#0B0F0C] p-6 text-[#F5F4EF] sm:p-8">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[#F5F4EF]/45">For freelancers</div>
                <div className="mt-1.5 font-display text-[22px] font-bold tracking-[-0.02em]">Get paid for the work</div>
              </div>
              <span className="hidden shrink-0 rounded-md border border-white/15 px-2 py-1 font-mono text-[9px] uppercase tracking-[0.08em] text-[#F5F4EF]/60 sm:inline-block">5% flat, on release</span>
            </div>

            <ul className="mt-6">
              {freelancerPoints.map((p, i) => (
                <li key={p.title} className="flex gap-4 border-t border-white/10 py-3.5 first:border-t-0 first:pt-0">
                  <span className="mt-0.5 font-mono text-[10px] text-[#24BA35]">0{i + 1}</span>
                  <div>
                    <div className="text-sm font-semibold text-white">{p.title}</div>
                    <div className="mt-0.5 text-sm leading-relaxed text-[#F5F4EF]/60">{p.desc}</div>
                  </div>
                </li>
              ))}
            </ul>

            <button
              onClick={() => onOpenSignup('freelancer')}
              className="mt-7 inline-flex h-11 items-center justify-center rounded-lg bg-white px-5 text-sm font-bold text-[#0B0F0C] transition-colors hover:bg-[#F7F6F2]"
            >
              Create a freelancer profile
              <ArrowRight className="ml-1.5 h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

// ═══════════════════════════════════════════════════════════════
// Categories
// ═══════════════════════════════════════════════════════════════
function CategoriesSection({ onOpenSignup }: { onOpenSignup: SignupHandler }) {
  const { categories, loading, error, refresh } = useCategories();

  return (
    <section className={SECTION_PADDING}>
      <div className={CONTAINER}>
        {error && !loading && (
          <div className="mb-4 flex items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800">
            <span>Could not load live category data.</span>
            <button onClick={refresh} className="ml-auto whitespace-nowrap text-xs font-medium text-amber-800 underline hover:text-amber-800">
              Retry
            </button>
          </div>
        )}

        <SectionHeading
          eyebrow="Categories"
          title="Browse by what you need done"
          subtitle={
            loading
              ? 'Loading categories...'
              : error
                ? 'Live category data is temporarily unavailable.'
                : `${categories.length} live categories — from development and design to marketing and operations.`
          }
          action={
            <div className="flex flex-wrap items-center gap-2.5">
              <Link to={ROUTES.CATEGORIES} className="gz-btn-ghost h-10 px-4 text-sm">
                View All
                <ArrowRight className="ml-1.5 w-4 h-4" />
              </Link>
              <button onClick={() => onOpenSignup('client')} className="gz-btn-primary h-10 px-4 text-sm">
                Hire talent
                <ArrowRight className="ml-1.5 w-4 h-4" />
              </button>
            </div>
          }
        />

        <CategoriesSectionComponent mode="browse" carousel maxInitial={12} />

        <div className="mt-8 text-center">
          <Link to={ROUTES.CATEGORIES} className="inline-flex items-center gap-2 text-sm font-semibold text-[#0B0F0C] hover:text-[#14861F]">
            {error || loading ? 'Browse all categories' : `Explore all ${categories.length} categories`}
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </div>
    </section>
  );
}

// ═══════════════════════════════════════════════════════════════
// Team projects — the one differentiator that needs explaining
// ═══════════════════════════════════════════════════════════════
function TeamProjectsSection({ onOpenSignup }: { onOpenSignup: SignupHandler }) {
  const perks = [
    ['Independent contracts', 'One per role, never a mega-contract.'],
    ['Per-role escrow', 'Each role is funded and released on its own.'],
    ['Same 5%', 'Per contract — there is no separate team fee.'],
    ['Shared workspace', 'The client sees every role in one project.'],
  ];

  return (
    <section className={SECTION_PADDING}>
      <div className={CONTAINER}>
        <div className={`${CARD} p-6 sm:p-8 lg:p-10`}>
          <div className="flex flex-col gap-8 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-2xl">
              <div className="gz-eyebrow">Team Projects</div>
              <h2 className="mt-3 font-display text-2xl font-bold leading-[1.08] tracking-[-0.03em] text-[#0B0F0C] sm:text-3xl lg:text-[36px]">
                Hire a whole team without one contract covering everyone
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-[#6A716B] sm:text-[15px]">
                Add each role once. Every freelancer gets their own contract, their own escrow and
                their own milestones — so one delayed member never freezes the rest of the team.
              </p>
              <button onClick={() => onOpenSignup('client')} className="gz-btn-primary mt-6 h-11 px-5 text-sm">
                Post a team project
                <ArrowRight className="ml-1.5 h-4 w-4" />
              </button>
            </div>

            <div className="grid w-full shrink-0 grid-cols-1 gap-2.5 sm:grid-cols-2 lg:w-[430px]">
              {perks.map(([title, desc], i) => (
                <div key={title} className="rounded-lg border border-[#E6E3DB] bg-[#F7F6F2] p-4">
                  <span className="mb-2 block font-mono text-[9px] tracking-[0.08em] text-[#14861F]">0{i + 1}</span>
                  <div className="text-sm font-semibold text-[#0B0F0C]">{title}</div>
                  <div className="mt-0.5 text-xs leading-relaxed text-[#6A716B]">{desc}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

// ═══════════════════════════════════════════════════════════════
// Pricing — the actual numbers, not "transparent pricing" fluff
// ═══════════════════════════════════════════════════════════════
function PricingSection() {
  const tiers = [
    {
      audience: 'Clients',
      price: '₹0',
      unit: 'platform fee, always',
      desc: 'You fund the agreed project amount. Growlanzo adds nothing at checkout.',
      points: ['Escrow included', 'AI matching included', 'Unlimited projects'],
    },
    {
      audience: 'Freelancers',
      price: '5%',
      unit: 'flat, on payout',
      desc: 'Deducted from the amount released to you. Nothing upfront, nothing monthly.',
      points: ['Free profile and packages', 'Merit-based ranking', 'Milestone payouts'],
    },
    {
      audience: 'Optional Premium',
      price: '₹199',
      unit: 'per month',
      desc: 'Extra AI capacity and tools for freelancers and for clients. Core hiring stays free.',
      points: ['Cancel anytime', 'No lock-in', 'Never affects ranking'],
    },
  ];

  return (
    <section className="border-y border-[#E6E3DB] bg-[#F7F6F2] py-16 sm:py-20">
      <div className={CONTAINER}>
        <SectionHeading
          eyebrow="Pricing"
          title="One fee. Charged once. On the payout."
          subtitle="No bidding fees, no buyer premium, no paid placement."
          action={
            <Link to={ROUTES.PRICING} className="gz-btn-ghost h-10 w-fit shrink-0 px-4 text-sm">
              Full pricing details
              <ArrowRight className="ml-1.5 w-4 h-4" />
            </Link>
          }
        />

        <div className="grid grid-cols-1 border-t border-[#0B0F0C] md:grid-cols-3">
          {tiers.map((tier, i) => (
            <div
              key={tier.audience}
              className={`border-[#E6E3DB] py-7 md:px-7 ${i > 0 ? 'border-t md:border-l md:border-t-0' : ''} ${i === 0 ? 'md:pl-0' : ''}`}
            >
              <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[#6A716B]">
                {tier.audience}
              </div>
              <div className="mt-4 font-display text-5xl font-bold leading-none tracking-[-0.04em] text-[#0B0F0C] sm:text-[56px]">
                {tier.price}
              </div>
              <div className="mt-2 text-sm text-[#6A716B]">{tier.unit}</div>
              <p className="mt-4 max-w-xs text-sm leading-relaxed text-[#6A716B]">{tier.desc}</p>
              <ul className="mt-5 space-y-2">
                {tier.points.map((point) => (
                  <li key={point} className="flex items-center gap-2 text-[13.5px] text-[#0B0F0C]">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#14861F]" />
                    {point}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <p className="mt-6 text-xs leading-relaxed text-[#6A716B]">
          Withdrawals carry the payment provider&apos;s actual transfer cost (shown before you
          confirm) — it is not a platform commission. 5% is charged per contract, including
          each role in a Team Project.
        </p>
      </div>
    </section>
  );
}

// ═══════════════════════════════════════════════════════════════
// Trust + final action. The waitlist form survives here instead of
// taking a whole section of its own.
// ═══════════════════════════════════════════════════════════════
function TrustAndActionSection({ onOpenSignup }: { onOpenSignup: SignupHandler }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [country, setCountry] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const { countries, loading: countriesLoading } = useCountries();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim() || !country) {
      setError('Please fill in your name, email, and country.');
      return;
    }
    // Disposable / temp emails are not acceptable anywhere on the platform.
    const emailValidation = validateEmail(email.trim().toLowerCase());
    if (!emailValidation.isValid) {
      setError(emailValidation.error || 'Please enter a valid email address.');
      return;
    }
    setIsLoading(true);
    setError('');

    try {
      const { data, error: fnError } = await supabase.functions.invoke('newsletter-subscribe', {
        method: 'POST',
        body: { name: name.trim(), email: email.trim(), country },
      });

      // Surface the real server error (e.g. disposable-email rejection).
      let serverMessage: string | null = null;
      if (fnError && (fnError as { context?: Response }).context) {
        try {
          const ctx = (fnError as { context?: Response }).context;
          if (ctx) {
            const body = (await ctx.json()) as { error?: string };
            serverMessage = body?.error ?? null;
          }
        } catch {
          /* ignore body parse errors */
        }
      }

      if (fnError || !data?.success) {
        setError(serverMessage || data?.error || 'Something went wrong. Try again.');
        setIsLoading(false);
        return;
      }

      setSubmitted(true);
      setIsLoading(false);
    } catch {
      setError('Network error. Please try again.');
      setIsLoading(false);
    }
  };

  const trustPoints = [
    { title: 'Merit-only ranking', desc: 'Subscription and payment never influence search, matching or placement.' },
    { title: 'Escrow, not promises', desc: 'Funds sit in escrow until you approve. Released money is final.' },
    { title: 'A real dispute process', desc: 'Evidence-based review, escrow frozen while a dispute is open.' },
  ];

  return (
    <section className="bg-[#0B0F0C] py-16 text-[#F5F4EF] sm:py-20">
      <div className={CONTAINER}>
        <div className="mb-12 grid grid-cols-1 gap-3.5 md:grid-cols-3">
          {trustPoints.map((p, i) => (
            <div key={p.title} className="rounded-xl border border-white/10 bg-white/[0.03] p-5">
              <span className="font-mono text-[10px] tracking-[0.08em] text-[#24BA35]">0{i + 1}</span>
              <div className="mt-3 text-base font-bold tracking-[-0.01em] text-white">{p.title}</div>
              <p className="mt-1.5 text-sm leading-relaxed text-[#F5F4EF]/60">{p.desc}</p>
            </div>
          ))}
        </div>

        <div className="border-t border-white/10 pt-12">
          <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <div className="mb-4 font-mono text-[11px] font-medium uppercase tracking-[0.1em] text-[#24BA35]">
                Start in minutes
              </div>
              <h2 className="font-display text-3xl font-bold leading-[1.02] tracking-[-0.035em] text-[#F5F4EF] sm:text-4xl lg:text-[52px]">
                Start with one brief.
              </h2>
              <p className="mt-4 max-w-xl text-sm leading-relaxed text-[#F5F4EF]/60 sm:text-base">
                Post a project for free, review a ranked shortlist, and fund escrow only when you
                decide to hire. Freelancers keep 95% of every payout.
              </p>
              <div className="mt-7 flex flex-col gap-2.5 sm:flex-row">
                <button
                  onClick={() => onOpenSignup('client')}
                  className="inline-flex h-12 items-center justify-center rounded-lg bg-white px-6 text-sm font-bold text-[#0B0F0C] transition-colors hover:bg-[#F7F6F2]"
                >
                  Start hiring
                  <ArrowRight className="ml-1.5 h-4 w-4" />
                </button>
                <button
                  onClick={() => onOpenSignup('freelancer')}
                  className="inline-flex h-12 items-center justify-center rounded-lg border border-white/20 px-6 text-sm font-semibold text-[#F5F4EF] transition-colors hover:bg-white/10"
                >
                  Start freelancing
                  <ArrowRight className="ml-1.5 h-4 w-4" />
                </button>
              </div>
              <div className="mt-5 font-mono text-[10.5px] tracking-[0.03em] text-[#F5F4EF]/40">
                ₹0 for clients · 5% flat for freelancers · 24-hour auto-release
              </div>
            </div>

            {/* Early-access updates — the same newsletter-subscribe backend,
                now one compact form instead of a full "launching soon" section. */}
            <div className="lg:col-span-5">
              {submitted ? (
                <div className="rounded-xl border border-white/10 bg-white/[0.04] p-6 text-center">
                  <CheckCircle2 className="mx-auto mb-2 h-9 w-9 text-[#24BA35]" />
                  <div className="text-base font-semibold text-white">You&apos;re on the list</div>
                  <p className="mt-1 text-xs text-[#F5F4EF]/55">
                    We&apos;ll email you when new categories and payment rails go live.
                  </p>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-3 rounded-xl border border-white/10 bg-white/[0.04] p-4 sm:p-5">
                  <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[#F5F4EF]/50">
                    Early access updates
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <input
                      type="text"
                      value={name}
                      onChange={e => setName(e.target.value)}
                      id="waitlist-name"
                      name="name"
                      aria-label="Your name"
                      placeholder="Your name"
                      required
                      autoComplete="name"
                      className="h-11 w-full rounded-lg border border-white/15 bg-white/[0.06] px-3 text-sm text-white placeholder-white/35 focus:border-[#24BA35] focus:outline-none focus:ring-2 focus:ring-[#24BA35]"
                    />
                    <input
                      type="email"
                      value={email}
                      onChange={e => setEmail(e.target.value)}
                      id="waitlist-email"
                      name="email"
                      aria-label="Email address"
                      placeholder="you@company.com"
                      required
                      autoComplete="email"
                      className="h-11 w-full rounded-lg border border-white/15 bg-white/[0.06] px-3 text-sm text-white placeholder-white/35 focus:border-[#24BA35] focus:outline-none focus:ring-2 focus:ring-[#24BA35]"
                    />
                  </div>
                  <div className="flex flex-col gap-2.5 sm:flex-row">
                    <select
                      value={country}
                      onChange={e => setCountry(e.target.value)}
                      id="waitlist-country"
                      name="country"
                      aria-label="Country"
                      required
                      className="h-11 w-full rounded-lg border border-white/15 bg-white/[0.06] px-3 text-sm text-white focus:border-[#24BA35] focus:outline-none focus:ring-2 focus:ring-[#24BA35] sm:flex-1"
                    >
                      <option value="">{countriesLoading ? 'Loading countries...' : 'Select your country'}</option>
                      {countries.map((c) => (
                        <option key={c.id} value={c.name}>{c.name}</option>
                      ))}
                    </select>
                    <button
                      type="submit"
                      disabled={isLoading}
                      className="inline-flex h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-white px-5 text-sm font-bold text-[#0B0F0C] transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <>Notify me <ArrowRight className="h-4 w-4" /></>}
                    </button>
                  </div>
                  {error && <p className="text-xs text-red-300">{error}</p>}
                  <p className="text-xs text-[#F5F4EF]/45">No spam. Unsubscribe anytime.</p>
                </form>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

// ═══════════════════════════════════════════════════════════════
// Main HomePage
// ═══════════════════════════════════════════════════════════════
function PreviewCarousel() {
  const slides = [ProductWindowSection, ProductBentoSection, UniqueFeaturesSection];
  const [idx, setIdx] = useState(0);
  const [height, setHeight] = useState<number | undefined>(undefined);
  const [offset, setOffset] = useState(0);
  const trackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const measure = () => {
      const children = Array.from(track.children) as HTMLElement[];
      const heights = children.map((c) => c.offsetHeight);
      const offsets: number[] = [0];
      for (let i = 1; i < heights.length; i++) offsets[i] = offsets[i - 1] + heights[i - 1];
      setHeight(heights[idx]);
      setOffset(offsets[idx]);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(track);
    return () => ro.disconnect();
  }, [idx]);

  const go = (n: number) => setIdx(((n % slides.length) + slides.length) % slides.length);

  return (
    <section className="relative py-4 sm:py-6">
      <div className={CONTAINER}>
        <div
          className="relative overflow-hidden rounded-xl transition-[height] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{ height: height ? `${height}px` : undefined }}
        >
          <div
            ref={trackRef}
            className="flex flex-col transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{ transform: `translateY(-${offset}px)` }}
          >
            {slides.map((Slide, i) => (
              <div key={i} className="w-full shrink-0" style={{ height: 'auto' }}>
                <Slide />
              </div>
            ))}
          </div>

          {/* Controls */}
          <button
            onClick={() => go(idx - 1)}
            aria-label="Previous preview"
            className="absolute left-3 top-1/2 z-10 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-[#E6E3DB] bg-white/90 text-[#0B0F0C] transition hover:bg-white"
          >
            ‹
          </button>
          <button
            onClick={() => go(idx + 1)}
            aria-label="Next preview"
            className="absolute right-3 top-1/2 z-10 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-[#E6E3DB] bg-white/90 text-[#0B0F0C] transition hover:bg-white"
          >
            ›
          </button>
        </div>

        {/* Dots */}
        <div className="mt-4 flex items-center justify-center gap-2">
          {slides.map((_, i) => (
            <button
              key={i}
              onClick={() => setIdx(i)}
              aria-label={`Go to preview ${i + 1}`}
              className={`h-1.5 rounded-full transition-all ${i === idx ? 'w-6 bg-[#0B0F0C]' : 'w-1.5 bg-[#E6E3DB] hover:bg-[#6A716B]'}`}
            />
          ))}
        </div>
      </div>
    </section>
  );
}

export function HomePage() {
  const navigate = useNavigate();
  // ONE live-metrics instance for the whole homepage: the hero trust line reads
  // it, so the RPC and realtime subscription are not duplicated per section.
  const { raw } = useAboutPageMetrics();

  const handleOpenSignup = (role?: 'freelancer' | 'client') => {
    navigate('/?modal=signup&role=' + (role || 'freelancer'));
  };

  return (
    <div id="top">
      <HeroSection onOpenSignup={handleOpenSignup} members={raw.members} countries={raw.countries} />
      <PreviewCarousel />
      <LiveServicesSection />
      <HomeContestsSection />
      <CategoriesSection onOpenSignup={handleOpenSignup} />
      <HowItWorksSection />
      <PricingSection />
      <TrustAndActionSection onOpenSignup={handleOpenSignup} />
    </div>
  );
}
