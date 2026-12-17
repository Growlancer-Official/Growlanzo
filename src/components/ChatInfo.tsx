import { useState } from 'react';
import { Info, ShieldCheck, Sparkles, Zap } from 'lucide-react';
import { Modal } from './Modal';

/**
 * The chat's explanation, behind one round info icon in the header.
 *
 * The three promises used to sit in a strip above the chat and take screen
 * space. They now open on demand, so the conversation gets the full screen.
 */
const FACTS = [
  { icon: Zap, title: 'Any language, any issue', text: 'Hindi, Hinglish, Tamil, English — account, money or a broken page. AI replies 24/7.' },
  { icon: Sparkles, title: 'Reads your real account', text: 'It sees your wallet, contracts, tickets and the screen you are on, so you do not repeat yourself.' },
  { icon: ShieldCheck, title: 'Never leaves the app', text: 'No email, no outside link. If AI cannot fix it, the human team takes over here.' },
];

const ROLE_COPY = {
  freelancer: {
    assistant: 'Day-to-day help: proposals, pricing, profile and finding work.',
    support: 'Account and money problems: wallet, escrow, contracts, disputes, a broken page.',
  },
  client: {
    assistant: 'Day-to-day help: writing a brief, choosing a budget, judging proposals.',
    support: 'Account and money problems: payments, refunds, escrow, hiring and disputes.',
  },
} as const;

export function ChatInfoButton({
  mode,
  role,
}: {
  mode: 'assistant' | 'support';
  role: 'freelancer' | 'client';
}) {
  const [open, setOpen] = useState(false);
  const copy = ROLE_COPY[role];
  const other = mode === 'assistant' ? 'support' : 'assistant';

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="About Growlanzo AI"
        title="About Growlanzo AI"
        className="flex h-7 w-7 flex-none items-center justify-center rounded-full border border-[#E6E3DB] text-[#6A716B] transition-colors hover:border-[#E6E3DB] hover:bg-[#EAF5EA] hover:text-[#14861F]"
      >
        <Info className="h-3.5 w-3.5" />
      </button>

      <Modal isOpen={open} onClose={() => setOpen(false)} title="About Growlanzo AI">
        <div className="space-y-3">
          <p className="text-sm leading-relaxed text-[#6A716B]">
            One AI, two separate chats. This is the{' '}
            <span className="font-semibold text-[#0B0F0C]">{mode === 'assistant' ? 'AI Assistant' : 'AI Support'}</span>{' '}
            chat — the {other} chat keeps its own history.
          </p>

          <div className="divide-y divide-[#F7F6F2] overflow-hidden rounded-xl border border-[#E6E3DB]">
            {FACTS.map((fact) => (
              <div key={fact.title} className="flex items-start gap-2.5 px-3 py-2.5">
                <span className="mt-0.5 flex h-6 w-6 flex-none items-center justify-center rounded-md bg-[#EAF5EA] text-[#14861F]">
                  <fact.icon className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#0B0F0C]">{fact.title}</p>
                  <p className="text-[11.5px] leading-relaxed text-[#6A716B]">{fact.text}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-[#E6E3DB] bg-[#F7F6F2] p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#6A716B]">Which chat to use</p>
            <p className="mt-1 text-[11.5px] leading-relaxed text-[#6A716B]">
              <span className="font-semibold text-[#0B0F0C]">AI Assistant</span> — {copy.assistant}
            </p>
            <p className="mt-1 text-[11.5px] leading-relaxed text-[#6A716B]">
              <span className="font-semibold text-[#0B0F0C]">AI Support</span> — {copy.support}
            </p>
          </div>

          <div className="rounded-xl border border-[#E6E3DB] p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#6A716B]">Your plan</p>
            <p className="mt-1 text-[11.5px] leading-relaxed text-[#6A716B]">
              Basic: 10 assistant messages a month. Pro (₹199/month, optional): 1,000 assistant messages a month and
              priority replies. Both reset on the 1st. Support is open on both plans.
            </p>
            <p className="mt-1 text-[11.5px] leading-relaxed text-[#6A716B]">
              Your plan never changes how your account is read or how you are matched. It only changes speed and the
              assistant allowance.
            </p>
          </div>
        </div>
      </Modal>
    </>
  );
}
