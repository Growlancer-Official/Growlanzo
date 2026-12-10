import { CheckCircle2, Clock, Mail, RefreshCw, ShieldCheck } from 'lucide-react';
import { ACK_TARGET_HOURS, RESOLUTION_TARGET_HOURS } from '../lib/supportSla';

/**
 * The published support commitment. Shown in the Help Centre, the ticket page
 * and the admin desk so users and staff read the same numbers.
 */
export function SupportSlaCommitment({ compact = false }: { compact?: boolean }) {
  const items = [
    {
      icon: Clock,
      title: 'Acknowledgement within 1 hour',
      detail: `We confirm we have your request within ${ACK_TARGET_HOURS} hour, 7 days a week.`,
    },
    {
      icon: CheckCircle2,
      title: 'Target resolution within 24 hours',
      detail: `Most requests are solved within ${RESOLUTION_TARGET_HOURS} hours of the request.`,
    },
    {
      icon: RefreshCw,
      title: 'Transparent updates',
      detail: 'If we need more time, we say why and give a revised time.',
    },
    {
      icon: ShieldCheck,
      title: 'Verified resolution only',
      detail: 'We never close an issue without your confirmation or a verified fix.',
    },
  ];

  if (compact) {
    return (
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-emerald-100 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-900">
        <span className="inline-flex items-center gap-1.5 font-semibold"><Clock className="w-3.5 h-3.5" /> Acknowledge in 1 hour</span>
        <span className="inline-flex items-center gap-1.5 font-semibold"><CheckCircle2 className="w-3.5 h-3.5" /> Resolve in 24 hours (target)</span>
        <span className="inline-flex items-center gap-1.5 font-semibold"><ShieldCheck className="w-3.5 h-3.5" /> Verified resolution</span>
      </div>
    );
  }

  return (
    <section aria-labelledby="sla-heading" className="rounded-2xl border border-emerald-100 bg-white p-4 sm:p-5 shadow-sm">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
          <ShieldCheck className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <h2 id="sla-heading" className="font-display text-base font-bold text-slate-900">Our support commitment</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Service targets for every client and freelancer. Complex third-party or infrastructure incidents can take longer —
            we then tell you what happened and give a revised time.
          </p>
        </div>
      </div>
      <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
        {items.map((item) => (
          <div key={item.title} className="flex items-start gap-2.5 rounded-xl bg-slate-50 border border-slate-100 p-3">
            <item.icon className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-semibold text-slate-800">{item.title}</p>
              <p className="text-xs text-slate-500 mt-0.5">{item.detail}</p>
            </div>
          </div>
        ))}
      </div>
      <p className="mt-3 inline-flex items-center gap-1.5 text-xs text-slate-500">
        <Mail className="w-3.5 h-3.5" />
        Email support: <a className="font-semibold text-emerald-700 hover:underline" href="mailto:support@growlanzo.com">support@growlanzo.com</a>
      </p>
    </section>
  );
}
