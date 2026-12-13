import { useState } from 'react';
import { InfoTip } from '../../components/InfoTip';
import { AIChatSupport } from '../../components/AIChatSupport';
import { SupportFacts } from '../../components/SupportFacts';
import { FREELANCER_SUPPORT_TOPICS } from '../../lib/supportTopics';

type Tab = 'assistant' | 'support';

/**
 * AI Assistant and AI Support are two different chats and always stay separate.
 * The mode switch lives in the chat header (Assistant / Support) — one screen,
 * one conversation surface, no duplicated tab row above it.
 *
 * The card has a fixed height on every screen, so a long answer scrolls inside
 * the conversation and never grows the page under the composer.
 */
export function AIAssistantPage() {
  const [tab, setTab] = useState<Tab>('assistant');

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <SupportFacts className="min-w-0 flex-1" />
        <InfoTip
          title="Support vs. AI Assistant"
          text="AI Support is for payments, escrow, verification, contracts, disputes and account issues. AI Assistant is for day-to-day help: pricing, proposals, hiring and profile advice. The two chats stay completely separate."
        />
      </div>

      <div className="h-[70vh] min-h-[520px] max-h-[820px]">
        {tab === 'assistant' ? (
          <AIChatSupport
            context="freelancer"
            chatMode="assistant"
            title="AI Assistant"
            onModeSwitch={setTab}
          />
        ) : (
          <AIChatSupport
            context="freelancer"
            chatMode="support"
            title="AI Support"
            supportTopics={FREELANCER_SUPPORT_TOPICS}
            onModeSwitch={setTab}
          />
        )}
      </div>
    </div>
  );
}
