import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AIChatSupport } from '../components/AIChatSupport';
import { useAuth } from '../context/AuthContext';
import { ArrowLeft, Clock, Headphones, MessageSquare, Phone, Shield, Sparkles, Zap,  } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';

export function ContactPage() {
  const { user } = useAuth();
  const [chatContext, setChatContext] = useState<'freelancer' | 'client'>('freelancer');

  return (
    <div className="min-h-screen bg-[#F7F6F2] font-sans pb-24">
      {/* Header */}
      <header className="bg-white/95  sticky top-0 z-40 border-b border-[#E6E3DB]">
        <div className="mx-auto max-w-[100rem] px-4 sm:px-6 lg:px-8 2xl:px-12 h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-3 group">
            <BrandLogo variant="wordmark" className="h-8 sm:h-9 transition-transform group-hover:scale-105 w-auto" />
          </Link>
          <Link
            to="/"
            className="flex items-center gap-1.5 py-1 text-sm font-bold text-[#6A716B] hover:text-[#14861F] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Home
          </Link>
        </div>
      </header>

      {/* Hero Section */}
      <section className="gz-hero relative py-10 overflow-hidden  from-[#0B0F0C]  to-[#0B0F0C] text-white border-b border-white/10">
        <div className="absolute top-0 right-0 w-96 h-96 bg-[#24BA35] rounded-full -mr-20 -mt-20"></div>
        <div className="absolute bottom-0 left-0 w-80 h-80 bg-[#24BA35] rounded-full -ml-20 -mb-20"></div>

        <div className="relative mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 2xl:px-12 text-center space-y-3">
          <span className="inline-flex items-center gap-3 px-3.5 py-1 bg-[#24BA35] text-[#E6E3DB] font-bold rounded-full border border-[#24BA35] text-xs uppercase tracking-wider">
            <Sparkles className="w-4 h-4 animate-pulse" />
            AI Support
          </span>
          <h1 className="font-display text-4xl sm:text-5xl font-black tracking-tight leading-none">
            We're here to <span className="text-[#E6E3DB]">help you grow</span>
          </h1>
          <p className="text-[#E6E3DB] text-sm sm:text-base max-w-2xl mx-auto font-medium leading-relaxed">
            Get instant answers from our AI support assistant. Real-time help whenever you need it.
          </p>
        </div>
      </section>

      {/* Main Content */}
      <main className="max-w-[100rem] mx-auto px-4 sm:px-6 lg:px-8 2xl:px-12 relative z-10">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 items-start">
          {/* Left: Context selector + Info cards */}
          <div className="lg:col-span-1 space-y-4">
            {/* Role Context Selector */}
            {!user && (
              <div className="bg-white rounded-xl border border-[#E6E3DB] p-3 ">
                <h2 className="text-sm font-bold text-[#0B0F0C] mb-3">I need help as a...</h2>
                <div className="flex gap-3">
                  <button
                    onClick={() => setChatContext('freelancer')}
                    className={`flex-1 px-4 py-2.5 rounded-xl text-sm font-bold transition-all ${
                      chatContext === 'freelancer'
                        ? 'bg-[#14861F] text-white '
                        : 'bg-[#F7F6F2] text-[#6A716B] hover:bg-[#F7F6F2]'
                    }`}
                  >
                    Freelancer
                  </button>
                  <button
                    onClick={() => setChatContext('client')}
                    className={`flex-1 px-4 py-2.5 rounded-xl text-sm font-bold transition-all ${
                      chatContext === 'client'
                        ? 'bg-[#14861F] text-white '
                        : 'bg-[#F7F6F2] text-[#6A716B] hover:bg-[#F7F6F2]'
                    }`}
                  >
                    Client
                  </button>
                </div>
              </div>
            )}

            {/* Features */}
            <div className="space-y-3">
              <div className="bg-white rounded-xl border border-[#E6E3DB] p-3  hover:border-[#E6E3DB] transition-colors">
                <div className="flex items-center gap-3 mb-3">
                  <div className="w-10 h-10 rounded-xl bg-[#EAF5EA] flex items-center justify-center">
                    <Zap className="w-5 h-5 text-[#14861F]" />
                  </div>
                  <div>
                    <h3 className="font-bold text-[#0B0F0C] text-sm">Instant Responses</h3>
                    <p className="text-xs text-[#6A716B]">Get help in seconds, not hours</p>
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-[#E6E3DB] p-3  hover:border-[#E6E3DB] transition-colors">
                <div className="flex items-center gap-3 mb-3">
                  <div className="w-10 h-10 rounded-xl bg-[#F7F6F2] flex items-center justify-center">
                    <Clock className="w-5 h-5 text-indigo-600" />
                  </div>
                  <div>
                    <h3 className="font-bold text-[#0B0F0C] text-sm">24/7 Availability</h3>
                    <p className="text-xs text-[#6A716B]">Always here, day or night</p>
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-[#E6E3DB] p-3  hover:border-[#E6E3DB] transition-colors">
                <div className="flex items-center gap-3 mb-3">
                  <div className="w-10 h-10 rounded-xl bg-[#F7F6F2] flex items-center justify-center">
                    <Shield className="w-5 h-5 text-purple-600" />
                  </div>
                  <div>
                    <h3 className="font-bold text-[#0B0F0C] text-sm">Personalized Help</h3>
                    <p className="text-xs text-[#6A716B]">Tailored to your role and needs</p>
                  </div>
                </div>
              </div>
            </div>

            {/* Quick Links */}
            <div className=" from-[#F7F6F2] to-[#EAF5EA]/50 border border-[#E6E3DB] rounded-xl p-3 space-y-3 ">
              <div className="flex items-center gap-3">
                <Headphones className="w-4 h-4 text-[#14861F]" />
                <h2 className="font-bold text-[#0B0F0C] text-sm">Quick Resources</h2>
              </div>
              <Link to="/help-center" className="block text-xs py-1.5 text-[#14861F] hover:text-[#14861F] font-medium hover:underline">
                → Browse Help Center
              </Link>
              <Link to="/guidelines" className="block text-xs py-1.5 text-[#14861F] hover:text-[#14861F] font-medium hover:underline">
                → Platform Guidelines
              </Link>
              <Link to="/status" className="block text-xs py-1.5 text-[#14861F] hover:text-[#14861F] font-medium hover:underline">
                → System Status
              </Link>
            </div>

            {/* Support channels — honest availability, no invented channels */}
            <div className="bg-white rounded-xl border border-[#E6E3DB] p-4  space-y-3">
              <h2 className="font-bold text-[#0B0F0C] text-sm">Support channels</h2>

              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-[#EAF5EA] flex items-center justify-center shrink-0">
                  <MessageSquare className="w-4 h-4 text-[#14861F]" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#0B0F0C]">In-app AI support</p>
                  <p className="text-[11px] text-[#6A716B] leading-relaxed">Real-time, 24/7 — open a ticket above and AI works the issue with you until it is actually fixed. Available to freelancers and clients.</p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-[#F7F6F2] flex items-center justify-center shrink-0">
                  <Headphones className="w-4 h-4 text-indigo-600" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#0B0F0C]">Human follow-up in the same ticket</p>
                  <p className="text-[11px] text-[#6A716B] leading-relaxed">
                    For account, payment or verification changes AI cannot make, reply in your support
                    ticket and the team continues there. Nothing is handled outside the app.
                  </p>
                </div>
              </div>

              {/* Two real support tiers — free basic for everyone, priority on Premium. */}
              <div className="rounded-xl border border-[#E6E3DB] bg-[#F7F6F2] p-3 space-y-2">
                <p className="text-xs font-bold text-[#0B0F0C]">Support commitment</p>
                <p className="text-[11px] text-[#6A716B] leading-relaxed">
                  Every account, on both plans: we acknowledge a request within <strong className="text-[#0B0F0C]">1 hour</strong>{' '}
                  and target resolution within <strong className="text-[#0B0F0C]">24 hours</strong>. If more time is needed, we explain why and give a revised time.
                </p>
                <p className="text-[11px] text-[#6A716B] leading-relaxed">
                  <strong className="text-[#0B0F0C]">Premium adds a priority queue</strong> and the faster AI lane. It changes speed, never whether you get help.
                </p>
                <Link to="/pricing" className="inline-block text-[11px] font-bold text-[#14861F] hover:text-[#14861F]">
                  Compare Free and Premium →
                </Link>
              </div>

              <div className="flex items-start gap-3 opacity-70">
                <div className="w-8 h-8 rounded-lg bg-[#F7F6F2] flex items-center justify-center shrink-0">
                  <Phone className="w-4 h-4 text-[#6A716B]" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#0B0F0C]">Phone & live chat <span className="ml-1 align-middle text-[10px] font-bold uppercase tracking-wide rounded-full bg-[#F7F6F2] text-[#6A716B] px-2 py-0.5">Coming soon</span></p>
                  <p className="text-[11px] text-[#6A716B] leading-relaxed">We are an early-stage team — these channels are not live yet, so we will not pretend otherwise.</p>
                </div>
              </div>
            </div>
          </div>

          {/* Right: Chat Support */}
          <div className="lg:col-span-2">
            <div className="h-[600px]">
              <AIChatSupport
                context={chatContext}
                chatMode="support"
                title={user ? `Support Chat — ${user.name || user.email}` : '24/7 Support Chat'}
              />
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
