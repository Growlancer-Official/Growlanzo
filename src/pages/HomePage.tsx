import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ROUTES } from '../routes';
import {
  AlertCircle, ArrowRight, BriefcaseBusiness, CheckCircle2,
  ClipboardCheck, ClipboardList, Clock3, Eye, FolderKanban, Handshake,
  IndianRupee, Layers, Loader2, LockKeyhole, MessagesSquare, Package,
  Receipt, Search, ShieldCheck, Sparkles, Timer, Users, Wallet, Wand2, Zap,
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
// Design tokens — glass gradient system
// ═══════════════════════════════════════════════════════════════
const SECTION_PADDING = 'py-10 sm:py-12 lg:py-16';
const CONTAINER = 'mx-auto max-w-[100rem] px-4 sm:px-6 lg:px-8 2xl:px-12';
const GLASS_CARD = 'gz-glass rounded-2xl';
const GLASS_CARD_LG = 'gz-glass rounded-[28px]';

type SignupHandler = (role?: 'freelancer' | 'client') => void;

// Shared section heading: glass eyebrow pill, display title, optional action.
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
      className={`mb-6 lg:mb-8 flex flex-col gap-4 ${
        center ? 'items-center text-center' : 'sm:flex-row sm:items-end sm:justify-between'
      }`}
    >
      <div className={center ? 'max-w-2xl mx-auto' : 'max-w-2xl'}>
        <div className="gz-eyebrow mb-3">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          {eyebrow}
        </div>
        <h2 className="font-display text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight text-slate-900">
          {title}
        </h2>
        {subtitle && (
          <p className={`mt-2.5 text-sm sm:text-base text-slate-600 leading-relaxed ${center ? 'mx-auto max-w-xl' : 'max-w-xl'}`}>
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

  // The four facts that define the product — no inflated claims.
  const facts = [
    { icon: Wallet, title: '₹0 for clients', desc: 'No platform fee at checkout' },
    { icon: Receipt, title: '5% flat', desc: 'Only when freelancers get paid' },
    { icon: ShieldCheck, title: 'Escrow first', desc: 'Funded before work starts' },
    { icon: Eye, title: 'Merit-only', desc: 'Ranking can never be bought' },
  ];

  return (
    <section className="relative overflow-hidden pt-8 sm:pt-12 lg:pt-16 pb-4 sm:pb-6">
      {/* Soft colour glows behind the headline */}
      <div aria-hidden="true" className="pointer-events-none absolute -top-24 right-[8%] h-72 w-72 rounded-full bg-emerald-400/20 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute top-10 left-[4%] h-64 w-64 rounded-full bg-orange-300/20 blur-3xl" />

      <div className={`${CONTAINER} relative`}>
        <div className="mx-auto max-w-4xl text-center">
          <div className="gz-eyebrow">
            <Sparkles className="h-3.5 w-3.5" />
            India-first freelancing · escrow-protected
          </div>

          <h1 className="mt-5 font-display text-4xl sm:text-5xl lg:text-[64px] font-extrabold tracking-[-0.03em] leading-[1.05] text-slate-900">
            Hire <span className="gz-grad-text">real talent.</span>
            <br />
            Not the loudest proposal.
          </h1>

          <p className="mt-5 mx-auto max-w-2xl text-base sm:text-lg text-slate-600 leading-relaxed">
            Post a brief and get a shortlist ranked on fit — skills, availability and
            proof of work. Every contract runs on protected escrow, and we earn one
            flat 5% only when the freelancer gets paid.
          </p>

          {/* Glass search bar — searches the real services catalogue */}
          <form
            onSubmit={handleSearch}
            role="search"
            className="gz-glass mx-auto mt-8 flex max-w-2xl items-center gap-2 rounded-[22px] p-2 pl-4 sm:pl-5"
          >
            <Search className="h-5 w-5 shrink-0 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search 'logo design', 'React developer'..."
              aria-label="Search services"
              className="min-w-0 flex-1 border-0 bg-transparent py-2.5 text-sm sm:text-base text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />
            <button type="submit" className="gz-btn-primary h-11 sm:h-12 px-5 sm:px-7 text-sm shrink-0">
              Search
            </button>
          </form>

          <div className="mt-5 flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              onClick={handleStartHiring}
              className="gz-btn-primary h-12 px-6 text-sm w-full sm:w-auto"
            >
              {isAuthenticated ? (role === 'client' ? 'Post a Project' : 'Browse Projects') : 'Start Hiring'}
              <ArrowRight className="ml-1.5 w-4 h-4" />
            </button>
            <button
              onClick={handleStartFreelancing}
              className="gz-btn-ghost h-12 px-6 text-sm w-full sm:w-auto"
            >
              {isAuthenticated ? (role === 'freelancer' ? 'Browse Projects' : 'Post a Project') : 'Start Freelancing'}
              <ArrowRight className="ml-1.5 w-4 h-4 text-emerald-600" />
            </button>
          </div>

          {/* Trusted by — DB-backed count from get_public_platform_metrics()
              (same source as the About page). Renders nothing until the real
              number arrives, so no visitor ever sees an inflated claim. */}
          {members !== null && (
            <div className="mt-5 text-xs sm:text-sm font-medium text-slate-600">
              Trusted by <span className="font-semibold text-slate-800">{members.toLocaleString('en-US')}</span>{' '}
              member{members === 1 ? '' : 's'}
              {countries !== null && countries > 0
                ? <> across {countries.toLocaleString('en-US')} {countries === 1 ? 'country' : 'countries'}</>
                : null}
            </div>
          )}
        </div>

        {/* Floating glass fact cards */}
        <div className="mx-auto mt-10 grid max-w-5xl grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {facts.map(({ icon: Icon, title, desc }, i) => (
            <div
              key={title}
              className={`gz-glass rounded-2xl p-4 sm:p-5 text-left gz-float ${i % 2 ? 'gz-float-delay' : ''}`}
            >
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-100/80 text-emerald-700">
                  <Icon className="h-4 w-4" />
                </span>
                <span className="text-sm font-bold text-slate-900">{title}</span>
              </div>
              <div className="mt-1.5 text-xs text-slate-500 leading-snug">{desc}</div>
            </div>
          ))}
        </div>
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

        <div className="mx-auto max-w-5xl gz-glass rounded-[28px] p-2 sm:p-3">
          <div className="overflow-hidden rounded-[22px] bg-slate-950">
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
            <Link
              to={ROUTES.SERVICES}
              className="gz-btn-primary h-11 px-5 text-sm w-fit shrink-0"
            >
              Browse All Services
              <ArrowRight className="ml-1.5 w-4 h-4" />
            </Link>
          }
        />

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className={`${GLASS_CARD} overflow-hidden animate-pulse`}>
                <div className="aspect-video bg-white/50" />
                <div className="p-4 space-y-4">
                  <div className="h-3.5 bg-white/70 rounded-full w-3/4" />
                  <div className="h-3 bg-white/70 rounded-full w-1/2" />
                </div>
              </div>
            ))}
          </div>
        ) : services.length === 0 ? (
          <div className={`${GLASS_CARD} p-10 text-center`}>
            <Package className="w-10 h-10 text-slate-300 mx-auto mb-3" />
            <p className="text-slate-500 text-sm">No services published yet — be the first to list one.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {services.map((service) => (
              <Link
                key={service.id}
                to={`/services/${service.id}`}
                className={`${GLASS_CARD} group overflow-hidden hover:-translate-y-1 hover:shadow-glass-lg transition-all duration-200`}
              >
                {service.image_url ? (
                  <div className="aspect-video bg-white/50 overflow-hidden">
                    <img
                      src={service.image_url}
                      alt={service.title}
                      className="w-full h-full object-contain p-2 group-hover:scale-105 transition-transform duration-300"
                      loading="lazy"
                      onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
                    />
                  </div>
                ) : (
                  <div className="aspect-video bg-gradient-to-br from-emerald-100/80 via-white/50 to-indigo-100/70 flex items-center justify-center">
                    <Package className="w-8 h-8 text-emerald-300" />
                  </div>
                )}
                <div className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="font-sans font-semibold text-slate-900 text-sm leading-snug line-clamp-2 group-hover:text-emerald-700 transition-colors">
                      {service.title}
                    </h3>
                    <span className="text-right shrink-0">
                      <span className="block text-[9px] uppercase tracking-wide text-slate-400 font-sans font-semibold leading-none mb-0.5">From</span>
                      <span className="flex items-center gap-0.5 font-bold text-emerald-700 text-sm">
                        <IndianRupee className="w-4 h-4" />
                        {serviceFromPrice(service).toLocaleString('en-IN')}
                      </span>
                    </span>
                  </div>
                  <div className="flex items-center justify-between mt-3 pt-3 border-t border-white/80">
                    <span className="flex items-center gap-1.5 min-w-0">
                      {service.freelancer?.avatar ? (
                        <img src={service.freelancer.avatar} alt="" className="w-5 h-5 rounded-full object-cover" />
                      ) : (
                        <span className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-700 text-xs font-bold flex items-center justify-center">
                          {(service.freelancer?.name || 'F')[0]}
                        </span>
                      )}
                      <span className="text-xs text-slate-500 font-sans font-medium truncate">
                        {service.freelancer?.name || 'Freelancer'}
                      </span>
                      {service.freelancer?.is_pro && <ProBadge size="xs" />}
                    </span>
                    <span className="flex items-center gap-1 text-xs text-slate-400 shrink-0">
                      <Clock3 className="w-3.5 h-3.5" />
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
      icon: ClipboardList,
      number: '01',
      title: 'Post a brief — or a profile',
      desc: 'Clients add scope, budget and timeline. Freelancers publish skills, packages and availability.',
      color: 'bg-gradient-to-br from-slate-900 to-slate-700',
    },
    {
      icon: Wand2,
      number: '02',
      title: 'Match on fit, not bids',
      desc: 'A shortlist ranked on skills, availability and past work — with the signals shown. Ranking can never be bought.',
      color: 'bg-gradient-to-br from-emerald-500 to-emerald-700',
    },
    {
      icon: Handshake,
      number: '03',
      title: 'Fund escrow, deliver, release',
      desc: 'Agree milestones, fund escrow before work starts, collaborate in one workspace and release on approval.',
      color: 'bg-gradient-to-br from-orange-400 to-orange-600',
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

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {steps.map((step) => (
            <div
              key={step.number}
              className={`${GLASS_CARD_LG} relative p-5 sm:p-6 hover:-translate-y-1 hover:shadow-glass-lg transition-all duration-300`}
            >
              <div className="flex items-center justify-between mb-4">
                <div className={`h-11 w-11 rounded-2xl flex items-center justify-center shadow-md ${step.color}`}>
                  <step.icon className="text-white w-5 h-5" />
                </div>
                <span className="text-3xl font-extrabold text-white/80 [text-shadow:0_1px_0_rgba(15,23,42,0.08)] font-display">{step.number}</span>
              </div>
              <h3 className="text-base font-sans font-bold tracking-tight text-slate-900">{step.title}</h3>
              <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">{step.desc}</p>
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
    { icon: Zap, title: 'Shortlist in minutes', desc: 'Ranked on fit, with the reasons shown — not a wall of proposals.' },
    { icon: LockKeyhole, title: 'Escrow before work', desc: 'You fund the agreed amount once. It releases only when you approve.' },
    { icon: FolderKanban, title: 'One workspace', desc: 'Milestones, files, feedback and approvals stay on the contract.' },
    { icon: Wallet, title: 'Nothing added at checkout', desc: 'No platform fee, no buyer premium, no surprise line items.' },
  ];

  const freelancerPoints = [
    { icon: BriefcaseBusiness, title: 'Work that fits', desc: 'Your profile is matched to relevant briefs instead of constant bidding.' },
    { icon: Receipt, title: 'Keep 95%', desc: 'One flat 5%, deducted when the payout is released. Nothing upfront.' },
    { icon: Timer, title: 'Paid on delivery', desc: 'Approved work releases from escrow; a silent client cannot hold it forever.' },
    { icon: MessagesSquare, title: 'Packages stay free', desc: 'Basic, Standard and Premium packages cost nothing to publish.' },
  ];

  return (
    <section className={SECTION_PADDING}>
      <div className={CONTAINER}>
        <SectionHeading
          eyebrow="Built for both sides"
          title="The same contract protects both of you"
          subtitle="One escrow, one scope, one set of milestones — so neither side has to trust the other's screenshots or inbox."
        />

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Clients */}
          <div className={`${GLASS_CARD_LG} p-6 sm:p-8`}>
            <div className="flex items-center gap-3">
              <div className="h-11 w-11 rounded-2xl bg-orange-100/80 ring-1 ring-orange-200/70 flex items-center justify-center">
                <Users className="text-orange-600 w-5 h-5" />
              </div>
              <div>
                <div className="text-[11px] font-sans font-bold text-slate-500 uppercase tracking-widest">For clients</div>
                <div className="text-lg font-bold tracking-tight text-slate-900">Hire without the guesswork</div>
              </div>
            </div>

            <ul className="mt-6 space-y-4">
              {clientPoints.map(({ icon: Icon, title, desc }) => (
                <li key={title} className="flex gap-3">
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-100/80 text-emerald-700">
                    <Icon className="w-4 h-4" />
                  </span>
                  <div>
                    <div className="text-sm font-sans font-semibold text-slate-900">{title}</div>
                    <div className="text-xs sm:text-sm text-slate-600 leading-relaxed">{desc}</div>
                  </div>
                </li>
              ))}
            </ul>

            <button
              onClick={() => onOpenSignup('client')}
              className="gz-btn-primary mt-7 h-11 px-5 text-sm"
            >
              Post a project
              <ArrowRight className="ml-1.5 w-4 h-4" />
            </button>
          </div>

          {/* Freelancers — deep-green glass card for contrast */}
          <div className="relative overflow-hidden rounded-[32px] bg-gradient-to-br from-emerald-950 via-emerald-900 to-teal-900 text-white p-6 sm:p-8 shadow-[0_28px_70px_rgba(15,23,42,0.24)] ring-1 ring-white/10">
            <div className="absolute -top-16 -right-20 h-56 w-56 rounded-full bg-emerald-400/20 blur-3xl pointer-events-none" />
            <div className="absolute -bottom-20 -left-16 h-56 w-56 rounded-full bg-orange-400/10 blur-3xl pointer-events-none" />
            <div className="relative">
              <div className="flex items-center gap-3">
                <div className="h-11 w-11 rounded-2xl bg-white/10 ring-1 ring-white/15 flex items-center justify-center">
                  <Sparkles className="text-emerald-300 w-5 h-5" />
                </div>
                <div>
                  <div className="text-[11px] font-sans font-bold text-emerald-200/80 uppercase tracking-widest">For freelancers</div>
                  <div className="text-lg font-bold tracking-tight">Get paid for the work</div>
                </div>
              </div>

              <ul className="mt-6 space-y-4">
                {freelancerPoints.map(({ icon: Icon, title, desc }) => (
                  <li key={title} className="flex gap-3">
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/10 ring-1 ring-white/15 text-emerald-300">
                      <Icon className="w-4 h-4" />
                    </span>
                    <div>
                      <div className="text-sm font-sans font-semibold text-white">{title}</div>
                      <div className="text-xs sm:text-sm text-emerald-100/75 leading-relaxed">{desc}</div>
                    </div>
                  </li>
                ))}
              </ul>

              <button
                onClick={() => onOpenSignup('freelancer')}
                className="mt-7 inline-flex items-center justify-center h-11 px-5 rounded-full bg-white text-emerald-900 font-sans font-bold hover:bg-emerald-50 transition-all text-sm shadow-lg"
              >
                Create a freelancer profile
                <ArrowRight className="ml-1.5 w-4 h-4" />
              </button>
            </div>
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
          <div className="mb-4 flex items-center gap-3 px-4 py-2.5 bg-amber-50 border border-amber-200 rounded-2xl text-amber-700 text-xs">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>Could not load live category data.</span>
            <button onClick={refresh} className="ml-auto text-xs font-sans font-medium text-amber-700 underline hover:text-amber-800 whitespace-nowrap">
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
            <div className="flex flex-wrap items-center gap-3">
              <Link
                to={ROUTES.CATEGORIES}
                className="gz-btn-ghost h-11 px-5 text-sm"
              >
                View All
                <ArrowRight className="ml-1.5 w-4 h-4" />
              </Link>
              <button
                onClick={() => onOpenSignup('client')}
                className="gz-btn-primary h-11 px-5 text-sm"
              >
                Hire talent
                <ArrowRight className="ml-1.5 w-4 h-4" />
              </button>
            </div>
          }
        />

        <CategoriesSectionComponent mode="browse" maxInitial={12} />

        <div className="mt-7 text-center">
          <Link
            to={ROUTES.CATEGORIES}
            className="gz-btn-ghost h-11 px-5 text-sm text-emerald-700"
          >
            <Layers className="w-4 h-4" />
            {error || loading ? 'Browse all categories' : `Explore all ${categories.length} categories`}
            <ArrowRight className="w-4 h-4" />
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
  return (
    <section className={SECTION_PADDING}>
      <div className={CONTAINER}>
        <div className={`${GLASS_CARD_LG} overflow-hidden`}>
          <div className="p-6 sm:p-8 lg:p-10">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-8">
              <div className="max-w-2xl">
                <div className="inline-flex items-center gap-2 rounded-full bg-violet-50/80 px-3 py-1.5 text-[11px] font-sans font-bold text-violet-700 uppercase tracking-widest ring-1 ring-violet-100">
                  Team Projects
                </div>
                <h2 className="mt-3 text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight text-slate-900 font-display">
                  Hire a whole team without one contract covering everyone
                </h2>
                <p className="mt-3 text-sm sm:text-base text-slate-600 leading-relaxed">
                  Add each role once. Every freelancer gets their own contract, their own
                  escrow and their own milestones — so one delayed member never freezes
                  the rest of the team.
                </p>
                <button
                  onClick={() => onOpenSignup('client')}
                  className="gz-btn-primary mt-6 h-11 px-5 text-sm"
                >
                  Post a team project
                  <ArrowRight className="ml-1.5 w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full lg:w-[430px] shrink-0">
                {[
                  { icon: Users, title: 'Independent contracts', desc: 'One per role, never a mega-contract.' },
                  { icon: LockKeyhole, title: 'Per-role escrow', desc: 'Each role is funded and released on its own.' },
                  { icon: Receipt, title: 'Same 5%', desc: 'Per contract — there is no separate team fee.' },
                  { icon: FolderKanban, title: 'Shared workspace', desc: 'The client sees every role in one project.' },
                ].map(({ icon: Icon, title, desc }) => (
                  <div key={title} className="rounded-2xl bg-white/60 ring-1 ring-white/90 p-4 backdrop-blur-sm">
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-violet-100/80 text-violet-700 mb-2.5">
                      <Icon className="w-4 h-4" />
                    </span>
                    <div className="text-sm font-sans font-semibold text-slate-900">{title}</div>
                    <div className="mt-0.5 text-xs text-slate-600 leading-relaxed">{desc}</div>
                  </div>
                ))}
              </div>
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
      unit: 'platform fee',
      desc: 'You fund the agreed project amount. Growlanzo adds nothing at checkout.',
      points: ['Escrow included', 'AI matching included', 'Unlimited projects'],
      highlight: false,
    },
    {
      audience: 'Freelancers',
      price: '5%',
      unit: 'flat, on payout',
      desc: 'Deducted from the amount released to you. Nothing upfront, nothing monthly.',
      points: ['Free profile and packages', 'Merit-based ranking', 'Milestone payouts'],
      highlight: true,
    },
    {
      audience: 'Optional Premium',
      price: '₹199',
      unit: 'per month',
      desc: 'Extra AI capacity and tools for freelancers and for clients. Core hiring stays free.',
      points: ['Cancel anytime', 'No lock-in', 'Never affects ranking'],
      highlight: false,
    },
  ];

  return (
    <section className={SECTION_PADDING}>
      <div className={CONTAINER}>
        <SectionHeading
          eyebrow="Pricing"
          title="One fee. Charged once. On the payout."
          subtitle="No bidding fees, no buyer premium, no paid placement."
          action={
            <Link
              to={ROUTES.PRICING}
              className="gz-btn-ghost h-11 px-5 text-sm w-fit shrink-0"
            >
              Full pricing details
              <ArrowRight className="ml-1.5 w-4 h-4" />
            </Link>
          }
        />

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {tiers.map((tier) => (
            <div
              key={tier.audience}
              className={
                tier.highlight
                  ? 'relative overflow-hidden rounded-[28px] bg-gradient-to-br from-emerald-950 via-emerald-900 to-teal-900 text-white shadow-[0_28px_70px_rgba(15,23,42,0.24)] ring-1 ring-white/10 p-6 sm:p-7'
                  : `${GLASS_CARD_LG} p-6 sm:p-7`
              }
            >
              {tier.highlight && (
                <div className="absolute -top-14 -right-16 h-44 w-44 rounded-full bg-emerald-400/20 blur-3xl pointer-events-none" />
              )}
              <div className="relative">
                <div className={`text-[11px] font-sans font-bold uppercase tracking-widest ${tier.highlight ? 'text-emerald-300' : 'text-slate-500'}`}>
                  {tier.audience}
                </div>
                <div className="mt-2.5 flex items-baseline gap-1.5">
                  <span className={`text-4xl font-extrabold font-display tracking-tight ${tier.highlight ? 'text-white' : 'text-slate-900'}`}>{tier.price}</span>
                  <span className={`text-xs font-medium ${tier.highlight ? 'text-emerald-100/75' : 'text-slate-500'}`}>{tier.unit}</span>
                </div>
                <p className={`mt-2.5 text-sm leading-relaxed ${tier.highlight ? 'text-emerald-100/80' : 'text-slate-600'}`}>{tier.desc}</p>
                <ul className="mt-5 space-y-2.5">
                  {tier.points.map((point) => (
                    <li key={point} className="flex items-center gap-2">
                      <CheckCircle2 className={`w-4 h-4 shrink-0 ${tier.highlight ? 'text-emerald-300' : 'text-emerald-600'}`} />
                      <span className={`text-xs sm:text-sm ${tier.highlight ? 'text-emerald-50/90' : 'text-slate-700'}`}>{point}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ))}
        </div>

        <p className="mt-5 text-xs text-slate-500 leading-relaxed">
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
    { icon: Eye, title: 'Merit-only ranking', desc: 'Subscription and payment never influence search, matching or placement.' },
    { icon: LockKeyhole, title: 'Escrow, not promises', desc: 'Funds sit in escrow until you approve. Released money is final.' },
    { icon: ClipboardCheck, title: 'A real dispute process', desc: 'Evidence-based review, escrow frozen while a dispute is open.' },
  ];

  return (
    <section className={SECTION_PADDING}>
      <div className={CONTAINER}>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
          {trustPoints.map(({ icon: Icon, title, desc }) => (
            <div key={title} className={`${GLASS_CARD} p-5`}>
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-100/80 text-emerald-700">
                <Icon className="w-5 h-5" />
              </span>
              <div className="mt-3.5 text-base font-sans font-bold tracking-tight text-slate-900">{title}</div>
              <p className="mt-1 text-sm text-slate-600 leading-relaxed">{desc}</p>
            </div>
          ))}
        </div>

        <div className="relative rounded-[32px] bg-gradient-to-br from-emerald-950 via-emerald-900 to-teal-900 text-white shadow-[0_28px_70px_rgba(15,23,42,0.25)] overflow-hidden ring-1 ring-white/10">
          <div className="absolute -top-20 -right-24 h-72 w-72 rounded-full bg-emerald-400/20 blur-3xl pointer-events-none" />
          <div className="absolute -bottom-28 -left-28 h-80 w-80 rounded-full bg-orange-500/15 blur-3xl pointer-events-none" />

          <div className="relative p-6 sm:p-8 lg:p-10">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-7">
                <h2 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight font-display">
                  Start with one brief.
                </h2>
                <p className="mt-2.5 text-sm sm:text-base text-emerald-100/80 leading-relaxed max-w-xl">
                  Post a project for free, review a ranked shortlist, and fund escrow only
                  when you decide to hire. Freelancers keep 95% of every payout.
                </p>
                <div className="mt-6 flex flex-col sm:flex-row gap-3">
                  <button
                    onClick={() => onOpenSignup('client')}
                    className="inline-flex items-center justify-center h-12 px-6 rounded-full bg-white text-emerald-900 hover:bg-emerald-50 transition-colors font-sans font-bold text-sm shadow-lg"
                  >
                    Start hiring
                    <ArrowRight className="ml-1.5 w-4 h-4" />
                  </button>
                  <button
                    onClick={() => onOpenSignup('freelancer')}
                    className="inline-flex items-center justify-center h-12 px-6 rounded-full bg-white/10 ring-1 ring-white/20 text-white hover:bg-white/20 transition-colors font-sans font-semibold text-sm backdrop-blur-sm"
                  >
                    Start freelancing
                    <ArrowRight className="ml-1.5 w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Early-access updates — the same newsletter-subscribe backend,
                  now one compact form instead of a full "launching soon" section. */}
              <div className="lg:col-span-5">
                {submitted ? (
                  <div className="rounded-2xl bg-white/10 ring-1 ring-white/15 p-5 text-center backdrop-blur-sm">
                    <CheckCircle2 className="w-10 h-10 mx-auto mb-2 text-emerald-300" />
                    <div className="text-base font-sans font-semibold">You&apos;re on the list</div>
                    <p className="mt-1 text-xs text-emerald-100/70">
                      We&apos;ll email you when new categories and payment rails go live.
                    </p>
                  </div>
                ) : (
                  <form onSubmit={handleSubmit} className="rounded-2xl bg-white/10 ring-1 ring-white/15 p-4 sm:p-5 backdrop-blur-sm space-y-2.5">
                    <div className="text-[11px] font-sans font-bold text-emerald-200/80 uppercase tracking-widest">
                      Early access updates
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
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
                        className="w-full h-11 px-3 rounded-xl bg-white/10 border border-white/20 text-white placeholder-white/40 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-400"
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
                        className="w-full h-11 px-3 rounded-xl bg-white/10 border border-white/20 text-white placeholder-white/40 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-400"
                      />
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <select
                        value={country}
                        onChange={e => setCountry(e.target.value)}
                        id="waitlist-country"
                        name="country"
                        aria-label="Country"
                        required
                        className="w-full sm:flex-1 h-11 px-3 rounded-xl bg-white/10 border border-white/20 text-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-400"
                      >
                        <option value="">{countriesLoading ? 'Loading countries...' : 'Select your country'}</option>
                        {countries.map((c) => (
                          <option key={c.id} value={c.name}>{c.name}</option>
                        ))}
                      </select>
                      <button
                        type="submit"
                        disabled={isLoading}
                        className="gz-btn-primary h-11 px-5 text-sm disabled:cursor-not-allowed whitespace-nowrap"
                      >
                        {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <>Notify me <ArrowRight className="w-4 h-4" /></>}
                      </button>
                    </div>
                    {error && <p className="text-xs text-red-300">{error}</p>}
                    <p className="text-xs text-emerald-100/60">No spam. Unsubscribe anytime.</p>
                  </form>
                )}
              </div>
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
      <CategoriesSection onOpenSignup={handleOpenSignup} />
      <LiveServicesSection />
      <HomeContestsSection />
      <HowItWorksSection />
      <IndiaValueSection />
      <BothSidesSection onOpenSignup={handleOpenSignup} />
      <PlatformReviewsSection />
      <SupportTrustSection />
      <HowItWorksVideoSection />
      <TeamProjectsSection onOpenSignup={handleOpenSignup} />
      <PricingSection />
      <TrustAndActionSection onOpenSignup={handleOpenSignup} />
    </div>
  );
}
