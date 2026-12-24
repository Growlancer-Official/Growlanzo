import { Link } from 'react-router-dom';
import { ArrowRight, MapPin, ShieldCheck } from 'lucide-react';
import { openConsentPreferences } from '../lib/consent';
import { BrandLogo } from './BrandLogo';

type SiteFooterProps = {
  onOpenSignup?: (role?: 'freelancer' | 'client') => void;
};

const FOOT_LINK =
  'text-sm text-[#FCFBF9]/65 hover:text-white transition-colors duration-200';
const FOOT_HEADING =
  'mb-4 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#FCFBF9]/40';

export function SiteFooter({ onOpenSignup }: SiteFooterProps) {
  return (
    <footer className="bg-[#0B0F0C] text-[#FCFBF9]/65">
      <div className="mx-auto max-w-[1280px] px-4 py-14 sm:px-6 lg:px-8">
        {/* Main Footer Content */}
        <div className="grid grid-cols-1 gap-10 sm:grid-cols-2 lg:grid-cols-12 lg:gap-8">
          {/* Brand Column */}
          <div className="sm:col-span-2 lg:col-span-4 lg:pr-10">
            <Link to="/" className="inline-flex items-center gap-3 group">
              <BrandLogo
                variant="wordmark"
                theme="inverse"
                className="h-6 sm:h-7 w-auto group-hover:opacity-90 transition-opacity duration-300"
              />
            </Link>
            <p className="mt-5 max-w-sm text-sm leading-relaxed text-[#FCFBF9]/60">
              Built to reduce hiring noise, protect payments with escrow, and keep collaboration
              structured — so you can focus on the work that matters.
            </p>

            {/* Trust Badges */}
            <div className="mt-6 flex flex-wrap items-center gap-2.5">
              <div className="inline-flex items-center gap-1.5 rounded-md border border-[#24BA35] bg-[#24BA35] px-2.5 py-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#E6E3DB]" />
                <span className="text-xs font-medium text-[#E6E3DB]">Escrow protected</span>
              </div>
              <div className="inline-flex items-center gap-1.5 rounded-md border border-white/15 px-2.5 py-1.5">
                <MapPin className="w-3.5 h-3.5 text-[#FCFBF9]/55" />
                <span className="text-xs font-medium text-[#FCFBF9]/75">India-First</span>
              </div>
            </div>

            {/* Honest plan facts, where every visitor can see them. */}
            <p className="mt-5 max-w-sm text-xs leading-relaxed text-[#FCFBF9]/50">
              <Link to="/pricing" className="font-semibold text-[#E6E3DB] hover:text-[#E6E3DB]">
                14-day Premium trial — no card required
              </Link>{' '}
              for freelancers and clients. In-app support (saved tickets, AI assistant, Help Center) is
              free for everyone; Premium adds priority support. The PRO badge means an active subscription only.
            </p>
          </div>

          {/* Product Links */}
          <div className="lg:col-span-2">
            <div className={FOOT_HEADING}>Product</div>
            <ul className="space-y-2.5">
              <li><Link to="/how-it-works" className={FOOT_LINK}>How it works</Link></li>
              <li><Link to="/features" className={FOOT_LINK}>Features</Link></li>
              <li><Link to="/categories" className={FOOT_LINK}>Categories</Link></li>
              <li><Link to="/pricing" className={FOOT_LINK}>Pricing</Link></li>
              <li><Link to="/contests" className={FOOT_LINK}>Contests</Link></li>
            </ul>
          </div>

          {/* Company Links */}
          <div className="lg:col-span-2">
            <div className={FOOT_HEADING}>Company</div>
            <ul className="space-y-2.5">
              <li><Link to="/about" className={FOOT_LINK}>About</Link></li>
              <li><Link to="/philosophy" className={FOOT_LINK}>Philosophy</Link></li>
              <li><Link to="/contact" className={FOOT_LINK}>Contact</Link></li>
              <li><Link to="/freelancers" className={FOOT_LINK}>Find Freelancers</Link></li>
            </ul>
          </div>

          {/* Support Links */}
          <div className="lg:col-span-2">
            <div className={FOOT_HEADING}>Support</div>
            <ul className="space-y-2.5">
              <li><Link to="/safety" className={FOOT_LINK}>Safety &amp; Trust</Link></li>
              <li><Link to="/guidelines" className={FOOT_LINK}>Guidelines</Link></li>
              <li><Link to="/status" className={FOOT_LINK}>Platform Status</Link></li>
              <li><Link to="/help-center" className={FOOT_LINK}>Help Centre</Link></li>
              <li><Link to="/help-center#support-channels" className={FOOT_LINK}>Get in-app support</Link></li>
              <li><a href="mailto:support@growlanzo.com" className={FOOT_LINK}>support@growlanzo.com</a></li>
              <li><Link to="/report" className={FOOT_LINK}>Report a Bug / Feedback</Link></li>
            </ul>
          </div>

          {/* Legal Links */}
          <div className="lg:col-span-2">
            <div className={FOOT_HEADING}>Legal</div>
            <ul className="space-y-2.5">
              <li><Link to="/terms" className={FOOT_LINK}>Terms of Service</Link></li>
              <li><Link to="/privacy" className={FOOT_LINK}>Privacy Policy</Link></li>
              <li><Link to="/escrow-policy" className={FOOT_LINK}>Escrow Policy</Link></li>
              <li><Link to="/refund-policy" className={FOOT_LINK}>Refund Policy</Link></li>
              <li><Link to="/cookies" className={FOOT_LINK}>Cookie Policy</Link></li>
              {/* Reopens the consent panel on any page — the choice must never
                  be a one-way door. Same line weight as the links beside it. */}
              <li>
                <button
                  type="button"
                  onClick={openConsentPreferences}
                  className="text-sm text-[#FCFBF9]/65 hover:text-white transition-colors duration-200 underline-offset-2 hover:underline"
                >
                  Cookie preferences
                </button>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom Bar */}
        <div className="mt-12 border-t border-white/10 pt-8">
          <div className="flex flex-col gap-8 lg:flex-row lg:items-start lg:justify-between">
            {/* Copyright + legal contact */}
            <div className="text-center lg:text-left">
              <div className="text-sm text-[#FCFBF9]/55">
                &copy; {new Date().getFullYear()}{' '}
                <span className="font-semibold text-[#FCFBF9]/85">Growlanzo Private Limited</span>.
                Growlanzo is our brand name. All rights reserved.
              </div>
              <div className="mt-2 max-w-2xl text-xs leading-relaxed text-[#FCFBF9]/40">
                Registered office: Chalis Mohalla, Jama Masjid Road, Jamner, Dist. Jalgaon, Maharashtra
                424206, India · Operated remotely from India · Support runs inside the app — every account can open a saved
                ticket from its dashboard. The assistant replies in seconds, 24/7, and a human
                follow-up lands on the same ticket.
              </div>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2 lg:justify-start">
                <span className="mr-1 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#FCFBF9]/40">
                  Follow us
                </span>
                <a
                  href="https://x.com/Growlanzo"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Growlanzo on X (Twitter)"
                  className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/15 text-[#FCFBF9]/60 hover:text-white hover:bg-white/10 transition-colors duration-200"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>
                  </svg>
                </a>
                <a
                  href="https://www.instagram.com/invites/contact/?utm_source=ig_contact_invite&utm_medium=copy_link&utm_content=6xoewwb"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Growlanzo on Instagram"
                  className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/15 text-[#FCFBF9]/60 hover:text-white hover:bg-white/10 transition-colors duration-200"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                    <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.844 0 3.204-.012 3.584-.069 4.844-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.844-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.844 0-3.204.013-3.583.07-4.843.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.844-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z"/>
                  </svg>
                </a>
                <a
                  href="https://www.linkedin.com/company/growlancercom/"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Growlanzo on LinkedIn"
                  className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/15 text-[#FCFBF9]/60 hover:text-white hover:bg-white/10 transition-colors duration-200"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                    <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 1 1 0-4.124 2.062 2.062 0 0 1 0 4.124zM7.119 20.452H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.225 0z"/>
                  </svg>
                </a>
              </div>
            </div>

            {/* Trust & Payment Badges */}
            <div className="flex flex-col items-center gap-5 lg:items-end">
              {/* Payment Methods */}
              <div className="flex flex-col items-center gap-2 lg:items-end">
                <div className="flex flex-wrap items-center justify-center gap-3 rounded-lg border border-white/10 bg-white/[0.03] px-4 py-2.5">
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#FCFBF9]/40">Payments</span>
                  {/* Razorpay (primary) */}
                  <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Razorpay">
                    <path fill="#5B8DEF" fillRule="evenodd" d="M22.436 0l-11.91 7.773-1.174 4.276 6.625-4.297L11.65 24h4.391l6.395-24zM14.26 10.098L3.389 17.166 1.564 24h9.008l3.688-13.902Z"/>
                  </svg>
                  {/* PayPal — Coming Soon (badge beside icon so the icon stays fully visible) */}
                  <span className="inline-flex items-center gap-1.5 shrink-0" title="PayPal — Coming Soon">
                    <svg className="h-4 w-4" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="PayPal">
                      <path fill="#8FB3E8" d="M7.016 19.198h-4.2a.562.562 0 0 1-.555-.65L5.093.584A.692.692 0 0 1 5.776 0h7.222c3.417 0 5.904 2.488 5.846 5.5-.006.25-.027.5-.066.747A6.794 6.794 0 0 1 12.071 12H8.743a.69.69 0 0 0-.682.583l-.325 2.056-.013.083-.692 4.39-.015.087z"/>
                      <path fill="#B9D2F5" d="M19.79 6.142c-.01.087-.01.175-.023.261a7.76 7.76 0 0 1-7.695 6.598H9.007l-.283 1.795-.013.083-.692 4.39-.134.843-.014.088H6.86l-.497 3.15a.562.562 0 0 0 .555.65h3.612c.34 0 .63-.249.683-.585l.952-6.031a.692.692 0 0 1 .683-.584h2.126a6.793 6.793 0 0 0 6.707-5.752c.306-1.95-.466-3.744-1.89-4.906z"/>
                    </svg>
                    <span className="rounded border border-amber-400/25 bg-amber-400/10 px-1 py-px text-[9px] font-bold uppercase tracking-wide text-amber-200">Coming</span>
                  </span>
                  {/* UPI */}
                  <span className="rounded border border-[#24BA35] bg-[#24BA35] px-1.5 py-0.5 text-[10px] font-semibold text-[#E6E3DB]">UPI</span>
                  {/* Visa */}
                  <span className="text-xs font-black italic tracking-wide text-[#FCFBF9]/80">VISA</span>
                  {/* Mastercard */}
                  <svg className="h-4 w-7 shrink-0" viewBox="0 0 24 16" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Mastercard">
                    <rect width="24" height="16" rx="3" fill="#fff"/>
                    <circle cx="9" cy="8" r="5" fill="#EB001B"/>
                    <circle cx="15" cy="8" r="5" fill="#F79E1B"/>
                    <path d="M12 4.2a5 5 0 0 1 0 7.6 5 5 0 0 1 0-7.6z" fill="#FF5F00"/>
                  </svg>
                  {/* Net Banking */}
                  <span className="text-xs font-medium text-[#FCFBF9]/65">Net Banking</span>
                  <span className="text-[#FCFBF9]/20 text-xs">|</span>
                  <span className="inline-flex items-center gap-1 text-xs text-[#FCFBF9]/55">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#E6E3DB]" /> SSL Secured
                  </span>
                </div>
                <span className="text-xs text-[#FCFBF9]/40">
                  Payments processed by Razorpay · contract funds held in Growlanzo escrow
                </span>
              </div>

              {/* CTA Buttons */}
              <div className="flex items-center gap-3">
                <button
                  onClick={() => onOpenSignup?.('client')}
                  className="inline-flex h-11 items-center justify-center gap-1.5 rounded-lg bg-white px-5 text-sm font-bold text-[#0B0F0C] transition-colors hover:bg-[#F7F6F2]"
                >
                  Get Started
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  onClick={() => onOpenSignup?.('freelancer')}
                  className="inline-flex h-11 items-center justify-center gap-1.5 rounded-lg border border-white/20 px-5 text-sm font-semibold text-[#FCFBF9] transition-colors hover:bg-white/10"
                >
                  Join as Freelancer
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}
