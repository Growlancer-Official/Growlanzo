import { useState } from 'react';
import { AIChatSupport } from '../../components/AIChatSupport';

type Tab = 'assistant' | 'support';

/**
 * AI Assistant and AI Support are two different chats and always stay separate.
 * The mode switch lives in the chat header (Assistant / Support), and the whole
 * card fills the screen so the conversation is the only thing that scrolls.
 */
export function AIAssistantPage() {
  const [tab, setTab] = useState<Tab>('assistant');

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1">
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
            onModeSwitch={setTab}
          />
        )}
      </div>
    </div>
  );
}
