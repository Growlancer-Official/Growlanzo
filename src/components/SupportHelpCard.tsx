import { Link } from 'react-router-dom';
import { ArrowRight, Clock, Headphones, Mail, ShieldCheck } from 'lucide-react';
import { ACK_TARGET_HOURS, RESOLUTION_TARGET_HOURS } from '../lib/supportSla';
import { supportMailto } from '../lib/supportEmail';
import { useEmailSupport } from '../hooks/useEmailSupport';

/** Compact support entry point for account settings screens. */
export function SupportHelpCard({ role }: { role: 'freelancer' | 'client' }) {
  const base = role === 'client' ? '/client' : '/dashboard';
  const { openEmailSupport, preparing: emailPreparing, error: emailError } = useEmailSupport(role);
  return (
    <section aria-labelledby="settings-support" className="rounded-xl border border-[#E6E3DB] bg-white p-4 ">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-[#EAF5EA] text-[#14861F] flex items-center justify-center shrink-0">
          <Headphones className="w-5 h-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 id="settings-support" className="font-display text-sm font-bold text-[#0B0F0C]">Help &amp; support</h2>
          <p className="mt-0.5 text-xs text-[#6A716B]">
            Solved in the app by AI in real time. No ticket needed. If AI cannot fix it, the human team takes over — acknowledgement within {ACK_TARGET_HOURS} hour, target resolution within {RESOLUTION_TARGET_HOURS} hours.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link to={`${base}/support`} className="inline-flex items-center gap-1.5 rounded-lg bg-[#14861F] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#14861F]">
              <ShieldCheck className="w-3.5 h-3.5" /> In-app AI support
            </Link>
            <Link to={`${base}/help-center`} className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E3DB] px-3 py-1.5 text-xs font-semibold text-[#0B0F0C] hover:bg-[#F7F6F2]">
              <Clock className="w-3.5 h-3.5" /> Help Centre <ArrowRight className="w-3 h-3" />
            </Link>
            <a
              href={supportMailto({ page: 'Account settings' })}
              onClick={(event) => void openEmailSupport(event)}
              aria-busy={emailPreparing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E3DB] px-3 py-1.5 text-xs font-semibold text-[#0B0F0C] hover:bg-[#F7F6F2]"
            >
              <Mail className="w-3.5 h-3.5" /> {emailPreparing ? 'Preparing ticket…' : 'Email support'}
            </a>
          </div>
          {emailError && <p role="alert" className="mt-2 text-xs text-amber-800">{emailError}</p>}
        </div>
      </div>
    </section>
  );
}
