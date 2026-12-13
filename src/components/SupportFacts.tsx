import { ShieldCheck, Sparkles, Zap } from 'lucide-react';

/**
 * The three promises of the chat, kept in one compact strip under the section
 * title. Both screens (AI Assistant and Support Center) render this same strip,
 * so the two surfaces stay visually consistent instead of drifting apart.
 */
const FACTS = [
  { icon: Zap, title: 'Any language, any issue', text: 'Hindi, Hinglish, Tamil, English — account, money or a broken page. AI replies 24/7.' },
  { icon: Sparkles, title: 'Reads your real account', text: 'It sees your wallet, contracts, tickets and the screen you are on, so you do not repeat yourself.' },
  { icon: ShieldCheck, title: 'Never leaves the app', text: 'No email, no outside link. If AI cannot fix it, the human team takes over here.' },
];

export function SupportFacts({ className = '' }: { className?: string }) {
  return (
    <div
      className={`grid gap-x-4 gap-y-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 sm:grid-cols-3 ${className}`}
    >
      {FACTS.map((fact) => (
        <div key={fact.title} className="flex min-w-0 items-start gap-1.5">
          <fact.icon className="mt-0.5 h-3 w-3 flex-none text-emerald-600" aria-hidden />
          <p className="text-[11px] leading-snug text-slate-500">
            <span className="font-semibold text-slate-900">{fact.title}. </span>
            {fact.text}
          </p>
        </div>
      ))}
    </div>
  );
}
