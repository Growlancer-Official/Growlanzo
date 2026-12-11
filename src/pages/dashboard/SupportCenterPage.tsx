import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Headphones, LifeBuoy, ShieldCheck, Sparkles, Zap } from 'lucide-react';
import { AIChatSupport } from '../../components/AIChatSupport';
import { SupportReviewPanel } from '../../components/SupportReviewPanel';
import { useAuth } from '../../context/AuthContext';
import { FREELANCER_SUPPORT_TOPICS, CLIENT_SUPPORT_TOPICS } from '../../lib/supportTopics';
import { supportReviewService } from '../../lib/supportReviewService';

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
  const topics = isClient ? CLIENT_SUPPORT_TOPICS : FREELANCER_SUPPORT_TOPICS;
  const humanPath = isClient ? '/client/support-tickets' : '/dashboard/support-tickets';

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
    <div className="space-y-4">
      {/* Header — same emerald language as every other support surface */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-emerald-700 shadow-sm">
            <Headphones className="h-5 w-5 text-white" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900">Support</h1>
            <p className="text-xs text-slate-500">
              Solved in the app, in real time. No email, no ticket needed.
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-2 self-start rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          AI Support online · any language
        </span>
      </div>

      {/* What this screen promises — three plain facts, no marketing */}
      <div className="grid gap-2 sm:grid-cols-3">
        {[
          { icon: Zap, title: 'Any language, any issue', text: 'Hindi, Hinglish, Tamil, English — account, money or a broken page. AI replies 24/7.' },
          { icon: Sparkles, title: 'Reads your real account', text: 'It sees your wallet, contracts, tickets and the screen you are on, so you do not repeat yourself.' },
          { icon: ShieldCheck, title: 'Never leaves the app', text: 'No email, no outside link. If AI cannot fix it, the human team takes over here.' },
        ].map((fact) => (
          <div key={fact.title} className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
              <fact.icon className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900">{fact.title}</p>
              <p className="text-xs text-slate-500">{fact.text}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        {/* The support itself */}
        <div className="h-[70vh] min-h-[520px]">
          <AIChatSupport
            context={role}
            chatMode="support"
            title="Growlanzo AI Support"
            supportTopics={topics}
            onUserMessage={handleUserMessage}
          />
        </div>

        <div className="space-y-4">
          <SupportReviewPanel userId={user?.id ?? null} sessionId={sessionId} />

          {/* Extra support: only for a member the AI could not fix */}
          <section aria-labelledby="human-support" className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <h2 id="human-support" className="flex items-center gap-2 font-display text-sm font-bold text-slate-900">
              <LifeBuoy className="h-4 w-4 text-emerald-600" /> AI could not fix it?
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              Send the saved conversation to the human team. This is the extra support path — use it only when the
              AI support above has not solved the issue.
            </p>
            <Link
              to={humanPath}
              className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-100"
            >
              <Headphones className="h-4 w-4" /> Send to the human team
            </Link>
            <p className="mt-2 text-[11px] text-slate-500">
              The conversation and your rating stay in the app. Never send a password, OTP or card number.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
