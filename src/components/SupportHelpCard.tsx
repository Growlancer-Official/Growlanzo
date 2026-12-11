import { Link } from 'react-router-dom';
import { ArrowRight, Clock, Headphones, Mail, ShieldCheck } from 'lucide-react';
import { ACK_TARGET_HOURS, RESOLUTION_TARGET_HOURS } from '../lib/supportSla';

/** Compact support entry point for account settings screens. */
export function SupportHelpCard({ role }: { role: 'freelancer' | 'client' }) {
  const base = role === 'client' ? '/client' : '/dashboard';
  return (
    <section aria-labelledby="settings-support" className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
          <Headphones className="w-5 h-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 id="settings-support" className="font-display text-sm font-bold text-slate-900">Help &amp; support</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Solved in the app by AI in real time. No ticket needed. If AI cannot fix it, the human team takes over — acknowledgement within {ACK_TARGET_HOURS} hour, target resolution within {RESOLUTION_TARGET_HOURS} hours.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link to={`${base}/support`} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700">
              <ShieldCheck className="w-3.5 h-3.5" /> In-app AI support
            </Link>
            <Link to={`${base}/help-center`} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
              <Clock className="w-3.5 h-3.5" /> Help Centre <ArrowRight className="w-3 h-3" />
            </Link>
            <a href="mailto:support@growlanzo.com" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
              <Mail className="w-3.5 h-3.5" /> Email support
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
