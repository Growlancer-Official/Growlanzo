import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { useProStatus } from '../hooks/useProStatus';
import { useToast } from './Toast';
import type { SupportOption, SupportTopic } from '../lib/supportTopics';
import {
  ArrowUp,
  Bot,
  Check,
  Copy,
  Globe,
  Headphones,
  ImagePlus,
  Loader2,
  Mail,
  RefreshCw,
  Sparkles,
  Trash2,
  User,
  X,
} from 'lucide-react';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;
  isStreaming?: boolean;
  /** Real time from send to the first streamed token, shown on the reply. */
  firstTokenMs?: number;
  /** Screenshot attached to this message (data URL). Never saved to storage. */
  image?: string;
}

/** Max edge of an attached screenshot after downscaling. */
const MAX_IMAGE_EDGE = 1280;
/** Max file the member may pick before downscaling (bytes). */
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

/**
 * Downscale a screenshot in the browser before it leaves the device, so a
 * phone photo does not become a 6&nbsp;MB upload. Returns a JPEG data URL.
 */
async function compressScreenshot(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();
  return canvas.toDataURL('image/jpeg', 0.82);
}

interface AIChatSupportProps {
  context?: 'freelancer' | 'client';
  title?: string;
  /** Explicit mode override — when set, this takes priority over the
   * 'assistant' → free-typing mode, general help
   * 'support'   → guided topic flow, account/payment help
   * When omitted, defaults to 'assistant'. */
  chatMode?: 'assistant' | 'support';
  /** Preloaded support topics (role-aware). When provided in support mode,
   * the user clicks a topic and follows a guided flow instead of free-typing. */
  supportTopics?: SupportTopic[];
  /** Fired once for every message the member sends. Used by the Support Center
   * to count a real support conversation without changing chat behaviour. */
  onUserMessage?: (text: string) => void;
  /** When provided, the header shows the Assistant / Support switch and calls
   * this with the chosen mode. Both chats stay separate (separate storage). */
  onModeSwitch?: (mode: 'assistant' | 'support') => void;
}

/**
 * Growlanzo AI chat — the shared assistant/support conversation.
 *
 * Presentation follows the "Product Suite" direction: quiet header with the
 * Growlanzo AI badge, a plain conversation surface (no heavy bubbles), a reply
 * meta line, a tool row, and a composer card. Replies stream in line by line
 * and every markdown symbol is stripped before it reaches the screen, so the
 * answer reads like a well-written message, not raw model output.
 */
export function AIChatSupport({
  context = 'freelancer',
  title,
  chatMode: explicitMode,
  supportTopics = [],
  onUserMessage,
  onModeSwitch,
}: AIChatSupportProps) {
  const { user } = useAuth();
  // Real-time Pro status — Pro freelancers have unlimited AI messages, so the
  // usage meter must NOT render for them (a "0/10" bar would be a lie).
  const { isPro: userIsPro } = useProStatus();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [streamingContent, setStreamingContent] = useState('');
  // Real-time model name — defaults to the configured model, updates live from
  // the AI stream (the edge function relays the actual model on first chunk).
  // The PRODUCT name is always Growlanzo AI. VITE_AI_MODEL / the gateway slug
  // may name a vendor model — that is an implementation detail and must never
  // appear in the chat header.
  const [modelName, setModelName] = useState('Growlanzo AI');
  const toast = useToast();
  const [verifyCta, _setVerifyCta] = useState(false);
  const [resendingVerification, setResendingVerification] = useState(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const userScrolledUpRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  // ── Guided support flow state ──
  const [activeTopic, setActiveTopic] = useState<SupportTopic | null>(null);
  const [activeStepIndex, setActiveStepIndex] = useState(0);
  const [flowEnded, setFlowEnded] = useState(false);
  const [guestPrompted, setGuestPrompted] = useState(false);
  // ── Screenshot attachment (support mode) ──
  // A member who cannot explain the bug in words attaches a screenshot; the
  // image goes with the message and the AI reads it before it answers.
  const [attachment, setAttachment] = useState<{ dataUrl: string; name: string } | null>(null);
  const [readingImage, setReadingImage] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // ── AI usage tracking (freelancer free tier only) ──
  const [aiUsage, setAiUsage] = useState<{ used: number; limit: number } | null>(null);

  // ── Line-by-line reveal ──
  // The stream arrives in chunks of any size. We keep the full received text in
  // a ref and reveal it at a steady pace, so the answer appears line by line
  // instead of jumping in half-sentences.
  const targetTextRef = useRef('');
  const revealedTextRef = useRef('');
  const revealTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const revealIdRef = useRef<string | null>(null);

  const chatMode = explicitMode || 'assistant';
  const heading = title || (chatMode === 'support' ? 'Growlanzo AI Support' : 'Growlanzo AI');
  // Stable per-render key factory — deps are only the context/mode, so the
  // key never changes identity mid-chat and hooks deps stay clean.
  // KEY ISOLATION: AI Assistant and AI Support are DIFFERENT chats and must
  // never share history. The key includes both the role (freelancer/client)
  // and the mode (assistant vs support) so the two never cross-contaminate.
  const CHAT_STORAGE_KEY = useCallback((uid: string) => `growlancer_ai_chat_v2_${context}_${chatMode}_${uid}`, [context, chatMode]);

  useEffect(() => {
    if (!user) return;
    const saved = localStorage.getItem(CHAT_STORAGE_KEY(user.id));
    if (saved) {
      try {
        const parsed = JSON.parse(saved) as Array<{
          id: string;
          role: 'user' | 'assistant';
          content: string;
          timestamp: string;
          firstTokenMs?: number;
        }>;
        if (Array.isArray(parsed) && parsed.length > 0) {
          setMessages(parsed.map((m) => ({ ...m, timestamp: new Date(m.timestamp), isStreaming: false })));
          return; // history restored — skip the greeting
        }
      } catch {
        // corrupted history — fall through to greeting
      }
    }
    // ONE friendly welcome message on first visit — no time-of-day greetings
    const name = user.name || user.email?.split('@')[0] || 'there';
    const assistantLabel = chatMode === 'support' ? 'AI support assistant' : 'AI assistant';
    setMessages([
      {
        id: `greeting-${Date.now()}`,
        role: 'assistant',
        content: `Hi ${name}. I'm your Growlanzo ${assistantLabel}. How can I help you today?`,
        timestamp: new Date(),
      },
    ]);
  }, [user, CHAT_STORAGE_KEY, chatMode]);

  // Persist chat history so it survives refreshes. When the chat is emptied
  // (e.g. every message deleted via selection), the saved key is removed so the
  // cleared history doesn't resurrect on the next page load.
  useEffect(() => {
    if (!user) return;
    try {
      if (messages.length === 0) {
        localStorage.removeItem(CHAT_STORAGE_KEY(user.id));
      } else {
        // Screenshot data URLs are large — keep them out of localStorage so a
        // few images can never push the saved history past the storage quota.
        const stored = messages.map(({ image: _image, ...rest }) => rest);
        localStorage.setItem(CHAT_STORAGE_KEY(user.id), JSON.stringify(stored));
      }
    } catch {
      // storage unavailable — non-critical
    }
  }, [messages, user, CHAT_STORAGE_KEY]);

  // Fetch AI usage stats for freelancers (free tier limit display). Exposed as
  // a callback so the meter also refreshes AFTER each message — the server
  // logs usage server-side, and the old mount-only fetch meant the bar never
  // moved while chatting ("rate limit not working in real time").
  const refreshAiUsage = useCallback(async () => {
    // The database is the source of truth (ai_support_entitlement reads the
    // same rows consume_ai_message writes), so the meter can never drift from
    // what the edge function will actually allow.
    if (!user || context === 'client') return;
    try {
      const { data, error } = await supabase.rpc('ai_support_entitlement' as any);
      if (error) throw error;
      const row = (data || {}) as Record<string, unknown>;
      if (row.unlimited === true) {
        setAiUsage(null); // Pro — unlimited is unlimited; a meter would be a lie
        return;
      }
      setAiUsage({
        used: Number(row.used) || 0,
        limit: Number(row.limit) || 10,
      });
    } catch (err) {
      console.error('Failed to fetch AI usage:', err);
    }
  }, [user, context]);

  useEffect(() => {
    void refreshAiUsage();
  }, [refreshAiUsage]);

  // The usage counter is only pushed live when the usage table is in the
  // realtime publication. Until that deploy has run, re-sync whenever the tab
  // becomes active so the meter — and the client-side block below — always
  // reflect the same allowance the server will enforce.
  useEffect(() => {
    if (!user || context === 'client') return;
    const sync = () => {
      if (document.visibilityState === 'visible') void refreshAiUsage();
    };
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', sync);
    return () => {
      window.removeEventListener('focus', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [user, context, refreshAiUsage]);

  // Real-time quota: every AI message writes a usage_logs row and a Pro upgrade
  // rewrites the subscription. Subscribing here is what makes the meter move
  // the moment either happens.
  useEffect(() => {
    if (!user?.id || context === 'client') return;
    const channel = supabase
      .channel(`ai-usage-${context}-${user.id}-${Date.now()}-${Math.random().toString(36).slice(2)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'usage_logs', filter: `user_id=eq.${user.id}` },
        () => void refreshAiUsage()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'subscriptions', filter: `user_id=eq.${user.id}` },
        () => void refreshAiUsage()
      )
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [user?.id, context, refreshAiUsage]);

  // Track whether the user has scrolled up away from the bottom.
  useEffect(() => {
    const container = messagesContainerRef.current;
    if (!container) return;
    const onScroll = () => {
      const nearBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 80;
      userScrolledUpRef.current = !nearBottom;
    };
    container.addEventListener('scroll', onScroll, { passive: true });
    return () => container.removeEventListener('scroll', onScroll);
  }, []);

  // Scroll only the chat container — never scrollIntoView, which also scrolls
  // every scrollable ancestor (the whole page). Keep the chat self-contained.
  useEffect(() => {
    const container = messagesContainerRef.current;
    if (!container || userScrolledUpRef.current) return;
    container.scrollTo({ top: container.scrollHeight, behavior: 'auto' });
  }, [messages, streamingContent]);

  // Stop the reveal ticker on unmount.
  useEffect(() => {
    return () => {
      if (revealTimerRef.current) clearInterval(revealTimerRef.current);
      if (abortControllerRef.current) abortControllerRef.current.abort();
    };
  }, []);

  // ── Reveal engine ──
  const paintRevealed = useCallback((text: string) => {
    setStreamingContent(text);
    const id = revealIdRef.current;
    if (!id) return;
    setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, content: text } : m)));
  }, []);

  const startReveal = useCallback(() => {
    if (revealTimerRef.current) return;
    revealTimerRef.current = setInterval(() => {
      const target = targetTextRef.current;
      const shown = revealedTextRef.current;
      if (shown.length >= target.length) return;
      const backlog = target.length - shown.length;
      // Small backlog → slow, readable pace. A large burst → catch up faster so
      // the screen never lags behind the network.
      const step = Math.min(backlog, Math.max(2, Math.ceil(backlog / 8)));
      revealedTextRef.current = target.slice(0, shown.length + step);
      paintRevealed(revealedTextRef.current);
    }, 18);
  }, [paintRevealed]);

  const stopReveal = useCallback(() => {
    if (revealTimerRef.current) {
      clearInterval(revealTimerRef.current);
      revealTimerRef.current = null;
    }
  }, []);

  /** Wait until the visible text catches up with what the server sent. */
  const flushReveal = useCallback(async () => {
    let guard = 0;
    while (revealedTextRef.current.length < targetTextRef.current.length && guard < 400) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      guard += 1;
    }
    revealedTextRef.current = targetTextRef.current;
    paintRevealed(targetTextRef.current);
    stopReveal();
  }, [paintRevealed, stopReveal]);

  const handleCopy = async (content: string, id: string) => {
    await navigator.clipboard.writeText(content);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  // ── Chat management: clear chat / delete selected messages ──
  const handleToggleSelectionMode = () => {
    setSelectionMode((prev) => !prev);
    setSelectedIds(new Set());
  };

  const handleToggleMessageSelection = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleDeleteSelected = () => {
    if (selectedIds.size === 0) return;
    setMessages((prev) => prev.filter((m) => !selectedIds.has(m.id)));
    setSelectedIds(new Set());
    setSelectionMode(false);
  };

  const handleClearAllChat = () => {
    setMessages([]);
    setSelectedIds(new Set());
    setSelectionMode(false);
    setStreamingContent('');
    targetTextRef.current = '';
    revealedTextRef.current = '';
    stopReveal();
    if (user) {
      try {
        localStorage.removeItem(CHAT_STORAGE_KEY(user.id));
      } catch {
        // non-critical
      }
    }
  };

  const getStreamingAIResponse = async (userMessage: string, priorMessages?: Message[], imageDataUrl?: string): Promise<void> => {
    if (!user?.id) return;

    const base = priorMessages ?? messages;
    const history = base.slice(-8).map((m) => ({
      role: m.role as 'user' | 'assistant',
      content: m.content,
    }));
    history.push({ role: 'user', content: userMessage });

    const startedAt = Date.now();

    try {
      const authResult = await supabase.auth.getSession();
      const session = authResult.data?.session ?? null;
      if (!session) throw new Error('Not authenticated');

      abortControllerRef.current = new AbortController();

      const response = await fetch(
        `${SUPABASE_URL}/functions/v1/ai-assistant`,
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${session.access_token}`,
            'Content-Type': 'application/json',
            'Accept': 'text/event-stream',
          },
          body: JSON.stringify({
            user_id: user.id,
            user_role: context,
            messages: history,
            // Only the attached screenshot travels with the request; the saved
            // history above stays text-only.
            ...(imageDataUrl ? { images: [imageDataUrl] } : {}),
            context: chatMode === 'support'
              ? {
                  mode: 'support',
                  topic: activeTopic?.title || undefined,
                  // The real screen the member is looking at, so support reads
                  // the actual page instead of guessing from the question.
                  page: typeof window !== 'undefined' ? window.location.pathname : undefined,
                }
              : undefined,
          }),
          signal: abortControllerRef.current.signal,
        }
      );

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        // 429 message_limit carries the authoritative used/limit — sync the
        // meter immediately instead of waiting for the next fetch.
        if (data?.code === 'message_limit' && typeof data.used === 'number') {
          setAiUsage({ used: data.used, limit: data.limit ?? 10 });
        }
        throw new Error(data.error || 'Failed to get AI response');
      }

      // Create a streaming message placeholder
      const assistantId = (Date.now() + 1).toString();
      const streamingMsg: Message = {
        id: assistantId,
        role: 'assistant',
        content: '',
        timestamp: new Date(),
        isStreaming: true,
      };
      setMessages((prev) => [...prev, streamingMsg]);
      setStreamingContent('');
      targetTextRef.current = '';
      revealedTextRef.current = '';
      revealIdRef.current = assistantId;

      // Read the stream
      const reader = response.body?.getReader();
      if (!reader) throw new Error('No response body');

      const decoder = new TextDecoder();
      let buffer = '';
      let firstToken = true;

      // eslint-disable-next-line no-constant-condition
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          // Accept BOTH SSE ('data: {...}') and raw-JSON ('{...}') chunk formats
          const trimmed = line.trim();
          if (!trimmed || trimmed === '[DONE]') continue;
          const jsonStr = trimmed.startsWith('data:') ? trimmed.slice(5).trim() : trimmed;
          if (!jsonStr || jsonStr === '[DONE]') continue;
          try {
            const parsed = JSON.parse(jsonStr);
            // Only accept our own product label — a raw vendor slug must never
            // replace it in the header.
            if (typeof parsed.model === 'string' && parsed.model.startsWith('Growlanzo AI')) {
              setModelName(parsed.model);
            }
            // Server sends the authoritative quota in the first frame.
            if (parsed.usage && typeof parsed.usage.used === 'number') {
              setAiUsage(
                parsed.usage.unlimited
                  ? null
                  : { used: parsed.usage.used, limit: parsed.usage.limit ?? 10 }
              );
            }
            if (parsed.text) {
              if (firstToken) {
                firstToken = false;
                const elapsed = Date.now() - startedAt;
                setMessages((prev) =>
                  prev.map((msg) => (msg.id === assistantId ? { ...msg, firstTokenMs: elapsed } : msg))
                );
              }
              targetTextRef.current += parsed.text;
              startReveal();
            }
            if (parsed.warning) {
              targetTextRef.current += `\n\n${parsed.warning}`;
              startReveal();
            }
          } catch {
            // Skip malformed JSON
          }
        }
      }

      // Let the visible text finish, then finalize.
      await flushReveal();
      const finalText = cleanReply(targetTextRef.current);
      setMessages((prev) =>
        prev.map((msg) =>
          msg.id === assistantId ? { ...msg, content: finalText, isStreaming: false } : msg
        )
      );
      setStreamingContent('');
      revealIdRef.current = null;

      // Real-time meter — the server just logged this message; reflect it now
      // instead of waiting for the next mount.
      void refreshAiUsage();

      // ⚠️ Usage is recorded SERVER-SIDE by the ai-assistant edge function (for
      // non-Pro users). Do NOT insert another usage_logs row here — that would
      // double-count free users and make them hit their monthly limit 2× fast.

    } catch (error: any) {
      if (error.name === 'AbortError') {
        stopReveal();
        return; // User cancelled
      }
      console.error('Error getting AI response:', error);
      stopReveal();
      toast.error('AI Error', 'Failed to get response. Please try again.');
      let errMsg = error.message || 'Something went wrong';
      if (/localhost|connection refused|econnrefused|fetch failed|temporarily unavailable/i.test(errMsg)) {
        errMsg = 'The AI service is temporarily unavailable. Please try again in a few moments.';
      }
      setMessages((prev) => [
        ...prev,
        {
          id: (Date.now() + 1).toString(),
          role: 'assistant',
          content: `Sorry, I couldn't respond right now: ${errMsg}`,
          timestamp: new Date(),
        },
      ]);
    } finally {
      setStreamingContent('');
      abortControllerRef.current = null;
    }
  };

  const sendText = async (rawText: string) => {
    const screenshot = attachment?.dataUrl;
    const text = rawText.trim()
      || (screenshot ? 'Here is a screenshot of the problem. Please read it and help me fix it.' : '');
    if (!text || loading) return;
    setSelectionMode(false);
    setSelectedIds(new Set());

    const userMessage: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: text,
      timestamp: new Date(),
      ...(screenshot ? { image: screenshot } : {}),
    };

    // ── GUEST (no account): professional account-creation message — no AI
    // call, no dead end. Applies to the public 24/7 Contact chat.
    if (!user?.id) {
      setMessages((prev) => [
        ...prev,
        userMessage,
        {
          id: (Date.now() + 1).toString(),
          role: 'assistant',
          content: 'Thanks for reaching out. To chat with our AI support and get help with your account, please create a free Growlanzo account first (it takes under a minute), or log in if you already have one. Your question matters to us, and we will be right here waiting.',
          timestamp: new Date(),
        },
      ]);
      setInput('');
      setGuestPrompted(true);
      return;
    }

    setMessages((prev) => [...prev, userMessage]);
    setInput('');
    // Clear the composer attachment as soon as it is sent, so the next message
    // never carries an old screenshot by accident.
    setAttachment(null);
    setLoading(true);
    onUserMessage?.(userMessage.content);

    await getStreamingAIResponse(userMessage.content, undefined, screenshot);

    setLoading(false);
  };

  const handleSend = () => {
    // Client-side stop so the user doesn't type a full message the server will
    // refuse. The server remains the enforcement point.
    if (
      chatMode === 'assistant' &&
      context === 'freelancer' &&
      !userIsPro &&
      aiUsage &&
      aiUsage.used >= aiUsage.limit
    ) {
      toast.error(
        'Free AI limit reached',
        'You have used all free AI messages this month. Premium (₹199/month) gives you unlimited AI messages with priority replies.'
      );
      return;
    }
    void sendText(input);
  };

  /** Pick a screenshot for the current support message. */
  const handlePickScreenshot = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Not an image', 'Attach a PNG, JPG or WebP screenshot.');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      toast.error('Image too large', 'Pick a screenshot under 8 MB.');
      return;
    }
    setReadingImage(true);
    try {
      const dataUrl = await compressScreenshot(file);
      setAttachment({ dataUrl, name: file.name });
    } catch (err) {
      console.error('Failed to read screenshot:', err);
      toast.error('Could not read image', 'Try another screenshot (PNG or JPG).');
    } finally {
      setReadingImage(false);
    }
  };

  /** Re-run the last question and replace the last answer with a fresh one. */
  const handleRegenerate = async () => {
    if (loading) return;
    const lastUserIndex = [...messages].map((m) => m.role).lastIndexOf('user');
    if (lastUserIndex < 0) return;
    const lastUser = messages[lastUserIndex];
    const trimmed = messages.slice(0, lastUserIndex + 1);
    setMessages(trimmed);
    setLoading(true);
    await getStreamingAIResponse(lastUser.content, trimmed);
    setLoading(false);
  };

  const hasUserMessage = messages.some((m) => m.role === 'user');
  const lastAssistantId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === 'assistant') return messages[i].id;
    }
    return null;
  }, [messages]);

  // ── Guided support flow: pick a topic ──
  const handlePickTopic = (topic: SupportTopic) => {
    if (loading || !user) return;
    setActiveTopic(topic);
    setActiveStepIndex(0);
    setFlowEnded(false);
    const first = topic.steps[0];
    setMessages((prev) => [
      ...prev,
      {
        id: `topic-${topic.id}-${Date.now()}`,
        role: 'assistant',
        content: cleanReply(`${topic.title}\n\n${first.text}`),
        timestamp: new Date(),
      },
    ]);
  };

  // ── Guided support flow: pick an option ──
  const handlePickOption = (option: SupportOption) => {
    if (!activeTopic || loading) return;
    // User's choice appears in chat
    setMessages((prev) => [
      ...prev,
      {
        id: `opt-${Date.now()}`,
        role: 'user',
        content: option.label,
        timestamp: new Date(),
      },
    ]);

    if (option.done) {
      setFlowEnded(true);
      setMessages((prev) => [
        ...prev,
        {
          id: `done-${Date.now()}`,
          role: 'assistant',
          content: cleanReply(option.done || 'Glad I could help.'),
          timestamp: new Date(),
        },
      ]);
      return;
    }
    if (typeof option.next === 'number' && activeTopic.steps[option.next]) {
      const step = activeTopic.steps[option.next];
      setActiveStepIndex(option.next);
      setMessages((prev) => [
        ...prev,
        {
          id: `step-${option.next}-${Date.now()}`,
          role: 'assistant',
          content: cleanReply(step.text),
          timestamp: new Date(),
        },
      ]);
    }
  };

  // ── Resend the email verification link ──
  const handleResendVerification = async () => {
    if (!user?.email || resendingVerification) return;
    setResendingVerification(true);
    try {
      const { error } = await supabase.auth.resend({ type: 'signup', email: user.email });
      if (error) throw error;
      toast.success('Verification Email Sent', 'Check your inbox (and spam folder) for the verification link.');
      setMessages(prev => [...prev, {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: `Verification email sent to ${user.email}. Open the link in your inbox to verify, then come back and continue chatting.`,
        timestamp: new Date(),
      }]);
    } catch (err) {
      console.error('Failed to resend verification:', err);
      toast.error('Failed', 'Could not resend the verification email. Please try again.');
    } finally {
      setResendingVerification(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  // Keep the composer usable: textarea grows with the text, up to 5 lines.
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [input]);

  const contextChip = context === 'client' ? 'Client account' : 'Freelancer account';
  const initials = (user?.name || user?.email || 'You')
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
      {/* Header — quiet, product-style, same bar on client and freelancer */}
      <div className="flex-none border-b border-slate-100 px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-7 w-7 flex-none items-center justify-center rounded-lg bg-gradient-to-br from-emerald-400 to-emerald-600 text-[13px] font-extrabold text-white">
              G
            </span>
            <h3 className="truncate text-[13px] font-bold text-slate-900">{heading}</h3>
            <span className="hidden flex-none rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 sm:inline">
              {modelName}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {onModeSwitch && (
              <div className="flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-semibold text-slate-600" role="tablist" aria-label="Chat mode">
                <button
                  type="button"
                  role="tab"
                  aria-selected={chatMode === 'assistant'}
                  onClick={() => onModeSwitch('assistant')}
                  className={`rounded-md px-2.5 py-1 transition-all ${chatMode === 'assistant' ? 'bg-white text-slate-900 shadow-sm' : 'hover:text-slate-900'}`}
                >
                  Assistant
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={chatMode === 'support'}
                  onClick={() => onModeSwitch('support')}
                  className={`rounded-md px-2.5 py-1 transition-all ${chatMode === 'support' ? 'bg-white text-slate-900 shadow-sm' : 'hover:text-slate-900'}`}
                >
                  Support
                </button>
              </div>
            )}
            {messages.length > 0 && (
              <button
                onClick={handleToggleSelectionMode}
                title={selectionMode ? 'Cancel selection' : 'Manage / clear chat'}
                aria-label={selectionMode ? 'Cancel selection' : 'Manage or clear chat'}
                className={`rounded-lg p-1.5 transition-colors ${
                  selectionMode
                    ? 'bg-emerald-100 text-emerald-700'
                    : 'text-slate-400 hover:bg-slate-100 hover:text-slate-600'
                }`}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Live state under the title: what the chat can see, and the quota */}
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 pl-9 text-[10.5px] text-slate-500">
          <span className="inline-flex items-center gap-1">
            <Globe className="h-3 w-3" />
            Any language
          </span>
          <span className="inline-flex items-center gap-1">
            <Sparkles className="h-3 w-3 text-emerald-500" />
            {contextChip}
          </span>
          {chatMode === 'assistant' && context === 'freelancer' && aiUsage && !userIsPro && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1 w-16 overflow-hidden rounded-full bg-slate-100">
                <span
                  className={`block h-1 rounded-full transition-all ${aiUsage.used >= aiUsage.limit ? 'bg-red-500' : 'bg-emerald-500'}`}
                  style={{ width: `${Math.min(100, (aiUsage.used / aiUsage.limit) * 100)}%` }}
                />
              </span>
              {aiUsage.used}/{aiUsage.limit} messages this month
              {aiUsage.used >= aiUsage.limit && (
                <Link to="/dashboard/pro" className="font-bold text-emerald-600 hover:underline">
                  Upgrade
                </Link>
              )}
            </span>
          )}
          {chatMode === 'assistant' && userIsPro && (
            <span className="inline-flex items-center gap-1 font-bold text-emerald-600">
              <Sparkles className="h-3 w-3" />
              Priority support active
            </span>
          )}
        </div>
      </div>

      {/* Conversation */}
      <div ref={messagesContainerRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4 sm:px-5">
        {!hasUserMessage && chatMode === 'support' && supportTopics.length > 0 && (
          <div className="mb-4 flex min-h-full flex-col justify-center">
            <div className="mb-2.5 flex items-start gap-2.5">
              <span className="flex h-6 w-6 flex-none items-center justify-center rounded-md bg-gradient-to-br from-emerald-400 to-emerald-600 text-white">
                <Headphones className="h-3.5 w-3.5" />
              </span>
              <div className="min-w-0">
                <p className="text-[13px] leading-relaxed text-slate-800">
                  Tell me what is wrong in any language, or pick the closest topic. I read your real account and the page you are on.
                </p>
              </div>
            </div>
            <div className="overflow-hidden rounded-xl border border-slate-200">
              <p className="border-b border-slate-100 bg-slate-50 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Help topics
              </p>
              {supportTopics.map((topic) => (
                <button
                  key={topic.id}
                  onClick={() => handlePickTopic(topic)}
                  className="flex w-full items-start gap-2.5 border-b border-slate-100 px-3 py-2.5 text-left transition-colors last:border-0 hover:bg-emerald-50/60"
                >
                  <span className="text-base leading-none">{topic.emoji}</span>
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold text-slate-900">{topic.title}</span>
                    <span className="block text-[11px] text-slate-500">{topic.description}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.length === 0 && !(chatMode === 'support' && supportTopics.length > 0) && (
          <div className="flex min-h-full flex-col items-center justify-center py-10 text-center">
            <div className="mx-auto mb-2 flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-100">
              <Sparkles className="h-5 w-5 text-emerald-600" />
            </div>
            <h4 className="text-sm font-semibold text-slate-900">Ask me anything</h4>
            <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-slate-500">
              I answer in your language — English, Hindi, Hinglish, Tamil, and more. Ask me about{' '}
              {context === 'freelancer' ? 'freelancing, projects, or pricing' : 'hiring, contracts, or finding talent'}.
            </p>
          </div>
        )}

        <div className="space-y-4">
          {messages.map((message) => {
            const isAssistant = message.role === 'assistant';
            const showTools = isAssistant && !message.isStreaming && Boolean(message.content);
            return (
              <div key={message.id} className="flex items-start gap-2.5">
                {selectionMode && (
                  <button
                    onClick={() => handleToggleMessageSelection(message.id)}
                    className={`mt-0.5 flex h-5 w-5 flex-none items-center justify-center rounded border-2 transition-colors ${
                      selectedIds.has(message.id)
                        ? 'border-emerald-600 bg-emerald-600 text-white'
                        : 'border-slate-300 hover:border-emerald-400'
                    }`}
                    title={selectedIds.has(message.id) ? 'Remove from selection' : 'Select message'}
                    aria-label={selectedIds.has(message.id) ? 'Remove from selection' : 'Select message'}
                  >
                    {selectedIds.has(message.id) && <Check className="h-3.5 w-3.5" />}
                  </button>
                )}
                <span
                  className={`mt-0.5 flex h-6 w-6 flex-none items-center justify-center rounded-md text-[10px] font-bold ${
                    isAssistant
                      ? 'bg-gradient-to-br from-emerald-400 to-emerald-600 text-white'
                      : 'bg-slate-200 text-slate-600'
                  }`}
                  aria-hidden
                >
                  {isAssistant ? <Bot className="h-3.5 w-3.5" /> : initials || <User className="h-3.5 w-3.5" />}
                </span>

                <div className="min-w-0 flex-1">
                  <div className="mb-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10.5px] text-slate-400">
                    <span className="text-[11.5px] font-bold text-slate-900">
                      {isAssistant ? 'Growlanzo AI' : 'You'}
                    </span>
                    <span>{message.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                    {isAssistant && message.firstTokenMs != null && (
                      <span className="hidden sm:inline">
                        · replied in {(message.firstTokenMs / 1000).toFixed(1)}s
                      </span>
                    )}
                    {message.isStreaming && (
                      <span className="inline-flex items-center gap-1 text-emerald-600">
                        · <TypingDots />
                      </span>
                    )}
                  </div>

                  {isAssistant ? (
                    <div className="text-[13px] leading-relaxed text-slate-700">
                      {message.isStreaming && !message.content ? (
                        <p className="inline-flex items-center gap-1.5 py-0.5 text-slate-500">
                          <TypingDots />
                          <span className="text-[11px]">Growlanzo AI is typing</span>
                        </p>
                      ) : (
                        <ReplyText text={message.content} streaming={message.isStreaming} />
                      )}
                    </div>
                  ) : (
                    <>
                      {message.image && (
                        <img
                          src={message.image}
                          alt="Screenshot attached to this message"
                          className="mb-1.5 max-h-48 w-auto max-w-[240px] rounded-lg border border-slate-200 object-contain"
                        />
                      )}
                      <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-slate-800">
                        {message.content}
                      </p>
                    </>
                  )}

                  {showTools && (
                    <div className="mt-1.5 flex items-center gap-1">
                      <button
                        onClick={() => handleCopy(message.content, message.id)}
                        aria-label={copiedId === message.id ? 'Copied' : 'Copy reply'}
                        title={copiedId === message.id ? 'Copied' : 'Copy'}
                        className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
                      >
                        {copiedId === message.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      </button>
                      {message.id === lastAssistantId && (
                        <button
                          onClick={() => void handleRegenerate()}
                          disabled={loading}
                          aria-label="Regenerate reply"
                          title="Regenerate reply"
                          className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 disabled:opacity-40"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Guided support flow — the sub-issues of the topic the member picked,
            plus a way to describe their own case or attach a screenshot. */}
        {activeTopic && !flowEnded && !loading && (
          <div className="mt-3 pl-8">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
              <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                {activeTopic.title} — pick the sub-issue that matches
              </p>
              <div className="flex flex-wrap gap-1.5">
                {activeTopic.steps[activeStepIndex]?.options.map((opt, idx) => (
                  <button
                    key={`${activeTopic.id}-${activeStepIndex}-${idx}`}
                    onClick={() => handlePickOption(opt)}
                    className="rounded-full border border-emerald-200 bg-white px-3 py-1.5 text-xs font-medium text-emerald-800 transition-colors hover:bg-emerald-50"
                  >
                    {opt.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => inputRef.current?.focus()}
                  className="rounded-full border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100"
                >
                  None of these — I will describe it
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100"
                >
                  <ImagePlus className="h-3.5 w-3.5" /> Add a screenshot
                </button>
              </div>
            </div>
          </div>
        )}

        {chatMode === 'support' && activeTopic && flowEnded && !loading && (
          <div className="mt-3 pl-8">
            <button
              type="button"
              onClick={() => {
                void sendText(
                  `I followed the "${activeTopic.title}" steps above but my issue is not solved yet. Please help me fix it step by step.`
                );
              }}
              className="rounded-full bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700"
            >
              Still stuck? Ask AI Support for a step-by-step fix
            </button>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Selection action bar */}
      {selectionMode && (
        <div className="flex flex-none flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50 px-4 py-2.5">
          <span className="text-[11px] font-medium text-slate-500">
            {selectedIds.size > 0
              ? `${selectedIds.size} message${selectedIds.size > 1 ? 's' : ''} selected`
              : 'Select messages to delete'}
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={handleToggleSelectionMode}
              className="rounded-lg px-2.5 py-1 text-[11px] font-medium text-slate-600 transition-colors hover:bg-slate-200"
            >
              Cancel
            </button>
            <button
              onClick={handleDeleteSelected}
              disabled={selectedIds.size === 0}
              className="rounded-lg bg-red-50 px-2.5 py-1 text-[11px] font-medium text-red-600 transition-colors hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Delete selected
            </button>
            <button
              onClick={handleClearAllChat}
              className="rounded-lg px-2.5 py-1 text-[11px] font-medium text-red-600 transition-colors hover:bg-red-100"
            >
              Delete all
            </button>
          </div>
        </div>
      )}

      {/* Composer */}
      <div className="flex-none px-3 pb-3 pt-2 sm:px-5 sm:pb-4">
        {verifyCta && (
          <div className="mb-2">
            <button
              onClick={handleResendVerification}
              disabled={resendingVerification}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-800 transition-colors hover:bg-amber-100 disabled:opacity-50"
            >
              {resendingVerification ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mail className="h-3.5 w-3.5" />}
              {resendingVerification ? 'Sending...' : 'Verify email and resend link'}
            </button>
          </div>
        )}
        {/* Guest CTA — professional account-creation call to action */}
        {guestPrompted && !user && (
          <div className="mb-2 grid grid-cols-2 gap-2">
            <Link
              to="/signup"
              className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-[11px] font-bold text-white transition-colors hover:bg-emerald-700"
            >
              <User className="h-3.5 w-3.5" />
              Create free account
            </Link>
            <Link
              to="/?modal=login"
              className="flex items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3 py-2 text-[11px] font-bold text-emerald-700 transition-colors hover:bg-emerald-50"
            >
              Log in
            </Link>
          </div>
        )}

        {/* Hidden file input — one screenshot per message, support mode only */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          onChange={(event) => void handlePickScreenshot(event)}
          className="hidden"
          aria-label="Attach a screenshot"
        />

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_6px_20px_-14px_rgba(15,23,42,0.5)] transition-shadow focus-within:border-emerald-300 focus-within:ring-2 focus-within:ring-emerald-500/15">
          {attachment && (
            <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-2.5 py-1.5">
              <img
                src={attachment.dataUrl}
                alt="Attached screenshot preview"
                className="h-9 w-9 flex-none rounded border border-slate-200 object-cover"
              />
              <span className="min-w-0 flex-1 truncate text-[10.5px] text-slate-500">
                {attachment.name} — Growlanzo AI will read this screenshot
              </span>
              <button
                type="button"
                onClick={() => setAttachment(null)}
                aria-label="Remove screenshot"
                title="Remove screenshot"
                className="flex-none rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-200 hover:text-slate-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          <div className="flex flex-wrap gap-1.5 px-2.5 pt-2">
            <span className="rounded-md border border-slate-100 px-1.5 py-0.5 text-[10px] text-slate-400">
              {chatMode === 'support' ? 'Context: your account + this screen' : `Context: ${contextChip.toLowerCase()}`}
            </span>
            <span className="rounded-md border border-slate-100 px-1.5 py-0.5 text-[10px] text-slate-400">
              Language: auto
            </span>
          </div>
          <label className="sr-only" htmlFor="ai-chat-input">
            Message to {chatMode === 'support' ? 'AI support' : 'the AI assistant'}
          </label>
          <textarea
            id="ai-chat-input"
            ref={inputRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              !user
                ? 'Type your question — we will help you get started'
                : chatMode === 'support'
                  ? 'Tell AI Support what is still wrong'
                  : 'Ask anything in any language'
            }
            className="block w-full resize-none bg-transparent px-3 py-2.5 text-[13px] text-slate-900 placeholder:text-slate-400 focus:outline-none disabled:opacity-60"
            disabled={loading}
          />
          <div className="flex items-center justify-between px-2.5 pb-2">
            <div className="flex items-center gap-2 text-[10px] text-slate-400">
              {chatMode === 'support' && (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={loading || readingImage}
                  aria-label="Attach a screenshot"
                  title="Attach a screenshot"
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[10px] font-semibold text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40"
                >
                  {readingImage ? <Loader2 className="h-3 w-3 animate-spin" /> : <ImagePlus className="h-3 w-3" />}
                  Screenshot
                </button>
              )}
              <span className="inline-flex items-center gap-1">
                <Globe className="h-3 w-3" />
                Auto
              </span>
              <span className="hidden sm:inline">Shift + Enter for a new line</span>
            </div>
            <button
              onClick={handleSend}
              disabled={loading || (!input.trim() && !attachment)}
              aria-label="Send message"
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11.5px] font-bold text-white transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {loading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ArrowUp className="h-3.5 w-3.5" />
              )}
              Send
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Three-dot typing indicator — the reply has started but shows no text yet. */
function TypingDots() {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label="Typing" role="status">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400"
          style={{ animationDelay: `${i * 0.15}s`, animationDuration: '1.2s' }}
        />
      ))}
    </span>
  );
}

/**
 * Strip every markdown symbol from a reply. The model is told not to use them,
 * but a model can slip — the screen must never show `**`, `##`, backticks or
 * bullet characters.
 */
function cleanReply(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/```[a-zA-Z]*\n?/g, '')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:;]|$)/g, '$1$2')
    .replace(/^\s*#{1,6}\s*/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-*•·–—]\s+/gm, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Render a reply as plain lines. Each non-empty line is its own paragraph and
 * a blank line becomes extra space, so the answer arrives (and reads) line by
 * line with no bullet characters, hashes or asterisks.
 */
function ReplyText({ text, streaming }: { text: string; streaming?: boolean }) {
  const cleaned = cleanReply(text);
  if (!cleaned) return null;
  const lines = cleaned.split('\n');
  return (
    <div>
      {lines.map((line, i) => {
        const value = line.trim();
        if (!value) return <div key={`gap-${i}`} className="h-2" aria-hidden />;
        return (
          <p key={i} className="mb-1 break-words last:mb-0">
            {value}
            {streaming && i === lines.length - 1 && (
              <span className="ml-0.5 inline-block h-3 w-0.5 translate-y-0.5 animate-pulse rounded-full bg-emerald-500" aria-hidden />
            )}
          </p>
        );
      })}
    </div>
  );
}
