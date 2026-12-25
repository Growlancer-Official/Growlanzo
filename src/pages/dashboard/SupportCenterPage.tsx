import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Headphones, LifeBuoy } from 'lucide-react';
import { AIChatSupport } from '../../components/AIChatSupport';
import { SupportReviewPanel } from '../../components/SupportReviewPanel';
import { useAuth } from '../../context/AuthContext';
import { supportReviewService } from '../../lib/supportReviewService';
import { supportMailto } from '../../lib/supportEmail';
import { useEmailSupport } from '../../hooks/useEmailSupport';

/**
 * Support Center — the only support screen a member starts from.
 *
 * AI reads the problem, checks the real page and resolves it in this chat.
 * There is no ticket form here: the saved-request flow exists only as the
 * extra path for a member the AI could not fix.
 */
export default function SupportCenterPage() {
  const { user } = useAuth();
  const isClient = user?.role === 'client';
  const role: 'client' | 'freelancer' = isClient ? 'client' : 'freelancer';
  const { openEmailSupport, preparing: emailPreparing, error: emailError } = useEmailSupport(role);

  const sessionIdRef = useRef<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);

  // A real support session is opened when the member lands on this screen, so
  // the rating they leave later is tied to a real visit the database can see.
  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    void supportReviewService.startSession(role).then((id) => {
      if (cancelled || !id) return;
      sessionIdRef.current = id;
      setSessionId(id);
    });
    return () => { cancelled = true; };
  }, [user?.id, role]);

  const handleUserMessage = useCallback(() => {
    const id = sessionIdRef.current;
    if (id) void supportReviewService.bumpSession(id);
  }, []);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      {/* Header — same emerald language as every other support surface */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0B0F0C]">
            <Headphones className="h-5 w-5 text-white" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold text-[#0B0F0C]">Support</h1>
            <p className="text-xs text-[#6A716B]">
              Solved in the app, in real time. No email, no ticket needed.
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-2 self-start rounded-full border border-[#C9E6CC] bg-[#EAF5EA] px-3 py-1 text-xs font-semibold text-[#14861F]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#14861F]" />
          AI Support online · any language
        </span>
      </div>

      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(0,1fr)_360px] lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden">
        {/* The support itself — fills the screen on desktop, fixed card on mobile */}
        <div className="h-[70vh] min-h-[520px] lg:h-full lg:min-h-0">
          <AIChatSupport
            context={role}
            chatMode="support"
            title="Growlanzo AI Support"
            onUserMessage={handleUserMessage}
          />
        </div>

        <div className="min-h-0 space-y-4 lg:overflow-y-auto">
          <SupportReviewPanel userId={user?.id ?? null} sessionId={sessionId} />

          {/* Extra support: only for a member the AI could not fix */}
          <section aria-labelledby="human-support" className="rounded-xl border border-[#E6E3DB] bg-[#F7F6F2] p-4">
            <h2 id="human-support" className="flex items-center gap-2 font-display text-sm font-bold text-[#0B0F0C]">
              <LifeBuoy className="h-4 w-4 text-[#14861F]" /> AI could not fix it?
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#0B0F0C]">
              If AI support could not solve your issue, save it as a ticket. A human reads it in the same
              place, and every reply lands in your account — no mailbox needed.
            </p>
            <Link
              to={isClient ? '/client/support-tickets' : '/dashboard/support-tickets'}
              className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#14861F] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#202722]"
            >
              <Headphones className="h-4 w-4" /> Open a saved ticket
            </Link>
            <a
              href={supportMailto({ page: 'Support Center' })}
              onClick={(event) => void openEmailSupport(event)}
              aria-busy={emailPreparing}
              className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[#E6E3DB] bg-white px-4 py-2 text-xs font-medium text-[#0B0F0C] transition-colors hover:bg-[#F7F6F2]"
            >
              {emailPreparing ? 'Preparing your ticket…' : 'Or email support@growlanzo.com'}
            </a>
            {emailError && <p role="alert" className="mt-2 text-[11px] text-amber-800">{emailError}</p>}
            <p className="mt-2 text-[11px] text-[#6A716B]">
              Your email opens with a ready ticket ID in the subject, so the reply joins your ticket. Never send a password, OTP or card number.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
