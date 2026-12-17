import { Link } from 'react-router-dom';
import { ArrowRight, History, Lock, Scale, ShieldCheck, UserCheck } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';

export function SafetyPage() {
  const safetyFeatures = [
    {
      icon: ShieldCheck,
      title: 'Escrow Protection with Auto-Release',
      description: 'Your project funds are set aside in Growlanzo\u2019s escrow ledger before work begins. Once the freelancer delivers, a fixed 24-hour review window starts and both sides see the same live countdown. If you do not respond, the milestone releases to the freelancer automatically, so funds are not held open indefinitely.',
      color: 'bg-[#14861F]',
      badge: 'Payments'
    },
    {
      icon: Lock,
      title: 'Asset Locker Freeze',
      description: 'Shared design files, code bundle deposits, and documents are securely versioned in the workspace. In the event of a coordination dispute, files and escrow are automatically frozen to prevent tampering while our team reviews the evidence.',
      color: 'bg-[#14861F]',
      badge: 'Assets'
    },
    {
      icon: UserCheck,
      title: 'Identity Verification — Coming Soon',
      description: 'Identity verification (KYC) is Coming Soon and is not yet available to either role. For now, accounts go through basic checks: full name, confirmed email and a confirmed phone number, visible in account settings. There is no public verified badge, and no government identity documents are collected today. Referral rewards that depend on KYC are on hold while verification is not live; project-based Grow Coin credits still follow the published rules for completed, settled projects. The green PRO badge on a profile means an active Premium subscription only — it is never an identity check or a ranking boost.',
      color: 'bg-orange-500',
      badge: 'Coming Soon'
    },
    {
      icon: History,
      title: 'Real-Time Audit Trails',
      description: 'Every status change on tasks, chat histories, milestone funding, deliveries and releases is logged and timestamped. Our resolution team uses these complete audits to settle disputes fairly and quickly.',
      color: 'bg-amber-500',
      badge: 'Auditing'
    },
    {
      icon: Scale,
      title: 'Fair Dispute Resolution',
      description: 'If a refund or cancellation is requested after work starts, the freelancer must accept it or the case is escalated to our resolution team with escrow frozen. Fraud accusations freeze everything instantly for evidence review — genuine clients are always protected, only fraud and abuse are not.',
      color: ' ',
      badge: 'Fairness'
    },
    {
      icon: ShieldCheck,
      title: 'Outside-Payment Protection',
      description: 'All payments must happen through Growlanzo Escrow. Paying or being asked to pay outside the platform is a policy violation — report it from your workspace and repeat violations lead to suspension or permanent ban.',
      color: 'bg-[#14861F]',
      badge: 'Protection'
    },
  ];

  return (
    <div className="min-h-screen bg-cream font-sans pb-24 text-[#0B0F0C]">
      {/* Symmetrical Header */}
      <header className="bg-white/95  sticky top-0 z-40 border-b border-[#E6E3DB]">
        <div className="mx-auto max-w-[100rem] px-4 sm:px-6 lg:px-8 2xl:px-12 h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-3 group">
            <BrandLogo variant="wordmark" className="h-8 sm:h-9 transition-transform group-hover:scale-105 w-auto" />
          </Link>
          <Link
            to="/"
            className="flex items-center gap-1.5 py-1 text-sm font-bold text-[#6A716B] hover:text-[#14861F] transition-colors"
          >
            Back to Home
          </Link>
        </div>
      </header>

      {/* Hero section */}
      <section className="gz-hero relative py-10 overflow-hidden bg-[#0B0F0C] text-white border-b border-white/10">
        <div className="absolute top-0 right-0 w-[500px] h-[500px] bg-[#24BA35] rounded-full -mr-40 -mt-40"></div>
        <div className="absolute bottom-0 left-0 w-96 h-96 bg-indigo-500/5 rounded-full -ml-40 -mb-20"></div>

        <div className="relative mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 2xl:px-12 text-center space-y-3">
          <span className="inline-flex items-center gap-3 px-3.5 py-1 bg-[#24BA35] text-[#E6E3DB] font-bold rounded-full border border-[#24BA35] text-xs uppercase tracking-wider">
            <ShieldCheck className="w-4 h-4" />
            Security & Trust
          </span>
          <h1 className="font-display text-4xl sm:text-6xl font-black tracking-tight leading-none">
            A secure foundation for <span className="text-[#E6E3DB]">remote commerce</span>
          </h1>
          <p className="text-[#E6E3DB] text-sm sm:text-base max-w-xl mx-auto font-medium">
            We built multiple security systems directly into active workspaces to help reduce payment issues, work loss, and communication breakdowns.
          </p>
        </div>
      </section>

      {/* Safety Grid */}
      <section className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 2xl:px-12 mt-16">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {safetyFeatures.map((feature, index) => (
            <div 
              key={index} 
              className="bg-white rounded-xl p-4 border border-[#E6E3DB]  hover: transition-shadow relative overflow-hidden group hover:border-[#24BA35]"
            >
              <div className="flex justify-between items-start mb-3">
                <div className={`w-14 h-14 rounded-xl  ${feature.color} text-white flex items-center justify-center  group-hover:scale-105 transition-transform`}>
                  <feature.icon className="w-7 h-7" />
                </div>
                <span className="px-2.5 py-0.5 bg-[#F7F6F2] text-[#6A716B] font-bold rounded-full text-xs uppercase tracking-wider">
                  {feature.badge}
                </span>
              </div>
              <h2 className="font-display text-xl font-bold text-[#0B0F0C] mb-3">{feature.title}</h2>
              <p className="text-[#6A716B] text-sm leading-relaxed font-medium">{feature.description}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Proactive Help Promo */}
      <section className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 2xl:px-12 mt-20">
        <div className="bg-[#14861F] rounded-[2.5rem] p-4 sm:p-12 text-center text-white relative overflow-hidden ">
          <div className="absolute top-0 right-0 w-64 h-64 bg-[#24BA35] rounded-full -mr-20 -mt-20"></div>
          
          <div className="relative space-y-3">
            <h2 className="font-display text-3xl font-black tracking-tight leading-tight">Collaborate with Complete Assurance</h2>
            <p className="text-[#EAF5EA] text-xs max-w-md mx-auto leading-relaxed">
              Have any questions or need to raise an issue? Browse our Help Center or chat with our AI assistant.
            </p>
            <div className="flex flex-col sm:flex-row gap-3 justify-center items-center">
              <Link
                to="/help-center"
                className="inline-flex h-12 px-6 items-center justify-center font-bold bg-white text-[#14861F] rounded-xl hover:bg-[#EAF5EA] transition-colors  text-sm shrink-0"
              >
                Browse Help Center
              </Link>
              <Link
                to="/contact"
                className="inline-flex h-12 px-6 items-center justify-center font-bold bg-[#14861F] hover:bg-[#14861F] text-white rounded-xl transition-colors border border-[#24BA35] text-sm shrink-0"
              >
                Ask AI Assistant
                <ArrowRight className="w-4 h-4 ml-1" />
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
