import { Link } from 'react-router-dom';
import { InfoTip } from '../../components/InfoTip';
import { PageSkeleton } from '../../components/PageSkeleton';
import { SupportSlaCommitment } from '../../components/SupportSlaCommitment';
import { useState, useEffect, useCallback } from 'react';
import {
  Headphones, Plus, ChevronDown, ChevronUp, MessageSquare, Bot, HelpCircle,
  Clock, CheckCircle2, AlertCircle, Send, LifeBuoy, Loader2, Paperclip,
  Download, ShieldCheck, ArrowUpRight,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useProStatus } from '../../hooks/useProStatus';
import {
  ticketService, SUPPORT_CATEGORIES,
  type SupportTicket, type TicketCategory, type TicketPriority, type TicketMessage,
  type TicketAttachment, type TicketEvent,
} from '../../lib/supportTicketService';
import { acknowledgementSla, resolutionSla, type SlaStatus } from '../../lib/supportSla';
import { supportMailto } from '../../lib/supportEmail';
import { useEmailSupport } from '../../hooks/useEmailSupport';

const PRIORITIES: { value: TicketPriority; label: string; color: string }[] = [
  { value: 'low', label: 'Low', color: 'bg-[#F7F6F2] text-[#0B0F0C]' },
  { value: 'normal', label: 'Normal', color: 'bg-blue-100 text-blue-700' },
  { value: 'high', label: 'High', color: 'bg-amber-100 text-amber-700' },
  { value: 'urgent', label: 'Urgent', color: 'bg-red-100 text-red-700' },
];

const STATUS_CONFIG: Record<string, { label: string; color: string }> = {
  open: { label: 'Open', color: 'bg-[#EAF5EA] text-[#14861F]' },
  acknowledged: { label: 'Acknowledged', color: 'bg-sky-100 text-sky-700' },
  in_progress: { label: 'In progress', color: 'bg-blue-100 text-blue-700' },
  awaiting_user: { label: 'Awaiting your reply', color: 'bg-amber-100 text-amber-800' },
  escalated: { label: 'Escalated', color: 'bg-orange-100 text-orange-700' },
  resolved: { label: 'Resolved', color: 'bg-[#F7F6F2] text-[#0B0F0C]' },
  closed: { label: 'Closed', color: 'bg-[#F7F6F2] text-[#6A716B]' },
};

const SLA_STYLES: Record<string, string> = {
  on_track: 'bg-[#EAF5EA] text-[#14861F] border-[#C9E6CC]',
  due_soon: 'bg-amber-50 text-amber-800 border-amber-200',
  breached: 'bg-red-50 text-red-700 border-red-200',
  met: 'bg-[#F7F6F2] text-[#6A716B] border-[#E6E3DB]',
  not_applicable: 'bg-[#F7F6F2] text-[#6A716B] border-[#E6E3DB]',
};

function SlaChip({ sla }: { sla: SlaStatus }) {
  return (
    <span
      title={sla.detail}
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${SLA_STYLES[sla.state]}`}
    >
      <Clock className="w-3 h-3" /> {sla.label}
    </span>
  );
}

export default function SupportTicketsPage() {
  const { user } = useAuth();
  const { isPro } = useProStatus();
  const { openEmailSupport, preparing: emailPreparing, error: emailError, fallbackMailto } = useEmailSupport();
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [ticketThreads, setTicketThreads] = useState<Record<string, TicketMessage[]>>({});
  const [ticketFiles, setTicketFiles] = useState<Record<string, TicketAttachment[]>>({});
  const [ticketEvents, setTicketEvents] = useState<Record<string, TicketEvent[]>>({});
  const [replyText, setReplyText] = useState('');
  const [replyFiles, setReplyFiles] = useState<File[]>([]);
  const [threadLoading, setThreadLoading] = useState(false);
  const [threadSending, setThreadSending] = useState(false);
  const [threadError, setThreadError] = useState('');
  const [confirmResolveId, setConfirmResolveId] = useState<string | null>(null);
  const [rating, setRating] = useState(0);
  const [review, setReview] = useState('');
  const [ratingSent, setRatingSent] = useState(false);

  // Create form state
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<TicketCategory>('general');
  const [priority, setPriority] = useState<TicketPriority>('normal');
  const [createFiles, setCreateFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [createdRef, setCreatedRef] = useState('');

  const loadTickets = useCallback(async () => {
    if (!user?.id) { setLoading(false); return; }
    setLoading(true);
    const result = await ticketService.getUserTickets(user.id);
    if (result.success) setTickets(result.tickets);
    setLoading(false);
  }, [user?.id]);

  const loadThread = useCallback(async (ticketId: string) => {
    setThreadLoading(true);
    setThreadError('');
    const result = await ticketService.getTicket(ticketId);
    if (result.success) {
      setTicketThreads((current) => ({ ...current, [ticketId]: result.messages || [] }));
      setTicketFiles((current) => ({ ...current, [ticketId]: result.attachments || [] }));
      setTicketEvents((current) => ({ ...current, [ticketId]: result.events || [] }));
      if (result.ticket) {
        setTickets((current) => current.map((item) => item.id === ticketId ? result.ticket! : item));
      }
    } else {
      setThreadError(result.error || 'Could not load this ticket conversation.');
    }
    setThreadLoading(false);
  }, []);

  useEffect(() => {
    if (!user?.id) return;
    void loadTickets();
    const channel = ticketService.subscribeToTickets(user.id, () => {
      void loadTickets();
    });
    return () => { void channel.unsubscribe(); };
  }, [user?.id, loadTickets]);

  // Pro members are escalated server-side on insert; the form default follows
  // so the priority they actually get is the one they can see.
  useEffect(() => {
    if (isPro) setPriority((current) => (current === 'normal' ? 'high' : current));
  }, [isPro]);

  function pickFiles(list: FileList | null, setter: (files: File[]) => void) {
    setFileError('');
    if (!list) { setter([]); return; }
    const files = Array.from(list);
    const tooBig = files.find((file) => file.size > 10 * 1024 * 1024);
    if (tooBig) {
      setFileError(`"${tooBig.name}" is larger than 10 MB. Please attach a smaller file.`);
      setter([]);
      return;
    }
    setter(files.slice(0, 5));
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!user?.id || !subject.trim() || !description.trim()) return;
    setSubmitting(true);
    setSubmitError('');
    setCreatedRef('');

    const result = await ticketService.create({
      userId: user.id,
      userRole: (user.role as 'freelancer' | 'client') || 'freelancer',
      subject: subject.trim(),
      description: description.trim(),
      category,
      priority,
    });

    if (!result.success || !result.ticket) {
      setSubmitting(false);
      setSubmitError(result.error || 'Failed to create ticket. Please try again.');
      return;
    }

    // Attachments need the ticket id, so they go in after the ticket exists.
    for (const file of createFiles) {
      const uploaded = await ticketService.uploadAttachment({
        ticketId: result.ticket.id,
        userId: user.id,
        file,
      });
      if (!uploaded.success) {
        setFileError(uploaded.error || `Could not attach ${file.name}. The ticket was still created.`);
      }
    }

    setSubmitting(false);
    setCreatedRef(result.ticket.ticket_ref || '');
    setSubject('');
    setDescription('');
    setCategory('general');
    setPriority('normal');
    setCreateFiles([]);
    await loadTickets();

    // Automatic first line: open the ticket and let AI Support answer now.
    // No click needed, and a failure never blocks the created ticket.
    setExpandedId(result.ticket.id);
    await loadThread(result.ticket.id);
    const answer = await ticketService.askAI(result.ticket);
    if (answer.success) {
      await loadThread(result.ticket.id);
      await loadTickets();
    } else {
      setThreadError(answer.error || 'AI Support is temporarily unavailable. Your ticket is saved and our team will reply here.');
    }
  }

  function toggleExpand(id: string) {
    const next = expandedId === id ? null : id;
    setExpandedId(next);
    setReplyText('');
    setReplyFiles([]);
    setThreadError('');
    setConfirmResolveId(null);
    setRating(0);
    setReview('');
    setRatingSent(false);
    if (next) void loadThread(next);
  }

  async function handleReply(ticket: SupportTicket) {
    if (!user?.id || !replyText.trim() || threadSending) return;
    setThreadSending(true);
    setThreadError('');
    const text = replyText.trim();

    if (ticket.status === 'resolved' || ticket.status === 'closed') {
      const reopened = await ticketService.reopenTicket(ticket.id, user.id);
      if (!reopened.success) {
        setThreadError(reopened.error || 'Could not reopen this conversation.');
        setThreadSending(false);
        return;
      }
    }

    const added = await ticketService.addMessage({ ticketId: ticket.id, userId: user.id, message: text });
    if (!added.success) {
      setThreadError(added.error || 'Your message could not be saved.');
      setThreadSending(false);
      return;
    }

    for (const file of replyFiles) {
      const uploaded = await ticketService.uploadAttachment({
        ticketId: ticket.id,
        userId: user.id,
        file,
        messageId: added.message?.id,
      });
      if (!uploaded.success) {
        setThreadError(uploaded.error || `Could not attach ${file.name}.`);
      }
    }

    setReplyText('');
    setReplyFiles([]);
    await loadThread(ticket.id);
    const answer = await ticketService.askAI(ticket);
    setThreadSending(false);
    if (!answer.success) {
      setThreadError(answer.error || 'AI Support is temporarily unavailable. Reply below and our team will pick this ticket up here.');
      return;
    }
    await loadThread(ticket.id);
    await loadTickets();
  }

  async function handleResolve(ticket: SupportTicket) {
    if (!user?.id) return;
    const result = await ticketService.resolveTicket(ticket.id, user.id);
    if (!result.success) {
      setThreadError(result.error || 'Could not mark this issue resolved.');
      return;
    }
    setConfirmResolveId(null);
    await loadTickets();
    await loadThread(ticket.id);
  }

  async function handleRate(ticket: SupportTicket) {
    if (!user?.id || rating === 0) return;
    const result = await ticketService.addSatisfaction(ticket.id, user.id, rating, review);
    if (!result.success) { setThreadError(result.error || 'Could not save your rating.'); return; }
    setRatingSent(true);
  }

  async function handleReopen(ticket: SupportTicket) {
    if (!user?.id) return;
    const result = await ticketService.reopenTicket(ticket.id, user.id);
    if (!result.success) {
      setThreadError(result.error || 'Could not reopen this ticket.');
      return;
    }
    await loadTickets();
    await loadThread(ticket.id);
  }

  async function handleDownload(attachment: TicketAttachment) {
    const url = await ticketService.getAttachmentUrl(attachment.storage_path);
    if (!url) {
      setThreadError('Could not open this attachment. Please try again.');
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  const isFreelancer = user?.role === 'freelancer';
  const priorityOptions = isPro
    ? PRIORITIES
    : PRIORITIES.filter((p) => p.value === 'low' || p.value === 'normal');

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#0B0F0C] flex items-center justify-center">
            <Headphones className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold text-[#0B0F0C] flex items-center gap-2">
              Support Tickets
              <InfoTip title="How support works" text="Open a ticket and keep one saved conversation with AI help and the human support team. Acknowledgement target: 1 hour. Target resolution: 24 hours. If more time is needed, we explain why and give a revised time. A ticket is resolved only when you confirm the fix or support records a verified resolution." />
            </h1>
            <p className="text-[#6A716B] text-xs">
              Acknowledge in 1 hour · resolve in 24 hours (target) · email copy sent to you
              {isPro && <span className="ml-2 font-semibold text-[#14861F]">· Priority support active</span>}
            </p>
          </div>
        </div>
        <button
          onClick={() => setShowForm(!showForm)}
          className="inline-flex items-center gap-2 px-4 py-2 bg-[#0B0F0C] text-white font-semibold text-sm rounded-xl hover:bg-[#202722] transition-all"
        >
          <Plus className="w-4 h-4" />
          New Ticket
        </button>
      </div>

      <SupportSlaCommitment />

      <div className={`rounded-xl border p-4 ${isPro ? 'border-amber-200 bg-amber-50' : 'border-[#E6E3DB] bg-white'}`}>
        <div className="flex flex-col sm:flex-row sm:items-start gap-3">
          <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${isPro ? 'bg-amber-100 text-amber-700' : 'bg-[#EAF5EA] text-[#14861F]'}`}>
            <Headphones className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="font-display font-bold text-[#0B0F0C] flex flex-wrap items-center gap-2">
              {isPro ? 'Priority support' : 'Basic support'}
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${isPro ? 'bg-amber-200 text-amber-900' : 'bg-[#F7F6F2] text-[#0B0F0C]'}`}>
                {isPro ? 'Premium included' : 'Free plan'}
              </span>
            </h2>
            <p className="text-sm text-[#0B0F0C] mt-1 max-w-2xl">
              {isPro
                ? 'Priority lane: the team is alerted when you open this ticket and picks it up first. AI answers instantly, 24/7, and a human follow-up lands in the same ticket.'
                : 'Tickets, the AI assistant and the Help Centre are included on every plan. The assistant answers in seconds, 24/7, and the team follows up in the same ticket.'}
            </p>
            <div className="flex flex-wrap items-center gap-2 mt-3">
              <Link to={isFreelancer ? '/dashboard/help-center' : '/client/help-center'} className="inline-flex items-center gap-2 px-3 py-1.5 border border-[#E6E3DB] text-[#0B0F0C] font-medium text-xs rounded-lg hover:bg-[#F7F6F2] transition-colors">
                <HelpCircle className="w-3.5 h-3.5" /> Help Centre
              </Link>
              <Link to={isFreelancer ? '/dashboard/ai-assistant' : '/client/ai-assistant'} className="inline-flex items-center gap-2 px-3 py-1.5 bg-[#0B0F0C] text-white font-semibold text-xs rounded-lg hover:bg-[#202722] transition-all">
                <Bot className="w-3.5 h-3.5" /> Ask the AI assistant
              </Link>
              <a
                href={fallbackMailto}
                onClick={(event) => void openEmailSupport(event)}
                aria-busy={emailPreparing}
                className="inline-flex items-center gap-2 px-3 py-1.5 border border-[#E6E3DB] text-[#0B0F0C] font-medium text-xs rounded-lg hover:bg-[#F7F6F2] transition-colors"
              >
                <MessageSquare className="w-3.5 h-3.5" /> {emailPreparing ? 'Preparing ticket…' : 'support@growlanzo.com'}
              </a>
            </div>
            {emailError && <p role="alert" className="mt-2 text-xs text-amber-800">{emailError}</p>}
          </div>
        </div>
      </div>

      {showForm && (
        <div className="bg-white rounded-xl border border-[#E6E3DB] p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display text-lg font-bold text-[#0B0F0C]">Submit a support request</h2>
            <button onClick={() => setShowForm(false)} className="text-[#6A716B] hover:text-[#0B0F0C]" aria-label="Close form">
              <ChevronUp className="w-5 h-5" />
            </button>
          </div>

          {createdRef ? (
            <div className="space-y-3 p-4 bg-[#EAF5EA] rounded-xl border border-[#C9E6CC]">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="w-5 h-5 text-[#14861F]" />
                <span className="text-[#14861F] font-medium">Ticket {createdRef} created.</span>
              </div>
              <p className="text-sm text-[#0B0F0C]">
                We will acknowledge within 1 hour and aim to resolve within 24 hours. A copy with the ticket ID is on its way to your email.
              </p>
              <div className="flex gap-2">
                <button type="button" onClick={() => { setCreatedRef(''); setShowForm(false); }} className="px-4 py-2 bg-[#0B0F0C] text-white font-semibold text-sm rounded-xl hover:bg-[#202722]">View my tickets</button>
                <button type="button" onClick={() => setCreatedRef('')} className="px-4 py-2 border border-[#C9E6CC] text-[#0B0F0C] font-medium text-sm rounded-xl hover:bg-[#EAF5EA]">New request</button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleCreate} className="space-y-4">
              {submitError && (
                <div className="flex items-center gap-3 p-3 bg-red-50 rounded-xl border border-red-200">
                  <AlertCircle className="w-4 h-4 text-red-500" />
                  <span className="text-sm text-red-700">{submitError}</span>
                </div>
              )}

              <div>
                <label className="block text-sm font-medium text-[#0B0F0C] mb-1" htmlFor="ticket-subject">Subject</label>
                <input
                  id="ticket-subject"
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Brief description of your issue"
                  required
                  maxLength={160}
                  className="w-full px-4 py-3 bg-[#F7F6F2] border border-[#E6E3DB] rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#14861F] focus:border-transparent" aria-label="Brief description of your issue" />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-[#0B0F0C] mb-1" htmlFor="ticket-category">Category</label>
                  <select
                    id="ticket-category"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as TicketCategory)}
                    className="w-full px-4 py-3 bg-[#F7F6F2] border border-[#E6E3DB] rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#14861F]"
                  >
                    {SUPPORT_CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>{c.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-[#0B0F0C] mb-1" htmlFor="ticket-priority">Priority</label>
                  <select
                    id="ticket-priority"
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as TicketPriority)}
                    className="w-full px-4 py-3 bg-[#F7F6F2] border border-[#E6E3DB] rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#14861F]"
                  >
                    {priorityOptions.map((p) => (
                      <option key={p.value} value={p.value}>{p.label}</option>
                    ))}
                  </select>
                  <p className="mt-1 text-[11px] text-[#6A716B]">
                    {isPro
                      ? 'High is applied automatically for Premium; Urgent is yours to choose.'
                      : 'Free plan tickets are handled in the normal queue. High/Urgent handling is part of Priority support.'}
                  </p>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-[#0B0F0C] mb-1" htmlFor="ticket-description">Description</label>
                <textarea
                  id="ticket-description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Explain the issue in detail. Include error messages and steps to reproduce. Do not include passwords, OTPs or full card numbers."
                  required
                  rows={5}
                  maxLength={8000}
                  className="w-full px-4 py-3 bg-[#F7F6F2] border border-[#E6E3DB] rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#14861F] focus:border-transparent resize-y" aria-label="Explain the issue in detail. Include error messages and steps to reproduce. Do not include passwords, OTPs or full card numbers." />
              </div>

              <div>
                <label className="block text-sm font-medium text-[#0B0F0C] mb-1" htmlFor="ticket-files">Screenshots or files (optional)</label>
                <input
                  id="ticket-files"
                  type="file" aria-label="Upload file"
                  multiple
                  onChange={(e) => pickFiles(e.target.files, setCreateFiles)}
                  className="block w-full text-sm text-[#0B0F0C] file:mr-3 file:rounded-lg file:border-0 file:bg-[#EAF5EA] file:px-3 file:py-2 file:text-[#14861F] file:font-semibold hover:file:bg-[#EAF5EA]"
                />
                <p className="mt-1 text-[11px] text-[#6A716B]">Up to 5 files, 10 MB each. Images, PDF, TXT, CSV, ZIP, DOC/DOCX.</p>
                {createFiles.length > 0 && (
                  <ul className="mt-2 space-y-1">
                    {createFiles.map((file) => (
                      <li key={file.name} className="flex items-center gap-2 text-xs text-[#0B0F0C]"><Paperclip className="w-3 h-3" /> {file.name} ({(file.size / 1024).toFixed(0)} KB)</li>
                    ))}
                  </ul>
                )}
                {fileError && <p className="mt-2 text-xs text-red-600">{fileError}</p>}
              </div>

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="submit"
                  disabled={submitting || !subject.trim() || !description.trim()}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-[#0B0F0C] text-white font-semibold text-sm rounded-xl hover:bg-[#202722] transition-all disabled:opacity-50"
                >
                  {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  {submitting ? 'Submitting…' : 'Submit request'}
                </button>
                <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 border border-[#E6E3DB] text-[#0B0F0C] font-medium text-sm rounded-xl hover:bg-[#F7F6F2] transition-colors">
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-12">
          <PageSkeleton showStats={false} cards={false} />
        </div>
      ) : tickets.length === 0 ? (
        <div className="text-center py-12 bg-white rounded-xl border border-[#E6E3DB]">
          <div className="w-12 h-12 rounded-xl bg-[#EAF5EA] flex items-center justify-center mx-auto mb-3">
            <LifeBuoy className="w-6 h-6 text-[#14861F]" />
          </div>
          <h3 className="font-display text-lg font-bold text-[#0B0F0C] mb-1">No tickets yet</h3>
          <p className="text-[#6A716B] text-xs mb-4 max-w-sm mx-auto">
            {isFreelancer
              ? "You have not submitted any support tickets. Basic support is included on the free plan."
              : "You have not submitted any support tickets. We are here to help."}
          </p>
          <button onClick={() => setShowForm(true)} className="inline-flex items-center gap-3 px-6 py-3 bg-[#0B0F0C] text-white font-semibold rounded-xl hover:bg-[#202722] transition-all">
            <Plus className="w-4 h-4" /> Create your first ticket
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {tickets.map((ticket) => {
            const isDraft = Boolean(ticket.email_draft);
            const status = isDraft
              ? { label: 'Email draft', color: 'bg-amber-100 text-amber-800' }
              : (STATUS_CONFIG[ticket.status] || STATUS_CONFIG.open);
            const isExpanded = expandedId === ticket.id;
            const ackSla = acknowledgementSla(ticket);
            const resSla = resolutionSla(ticket);
            const files = ticketFiles[ticket.id] || [];
            const events = ticketEvents[ticket.id] || [];
            const isClosed = ticket.status === 'resolved' || ticket.status === 'closed';

            return (
              <div key={ticket.id} className="bg-white rounded-xl border border-[#E6E3DB]">
                <button
                  onClick={() => toggleExpand(ticket.id)}
                  aria-expanded={isExpanded}
                  className="w-full flex items-center justify-between p-3 text-left hover:bg-[#F7F6F2]/50 transition-colors"
                >
                  <div className="flex items-center gap-4 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[#F7F6F2] flex items-center justify-center flex-shrink-0">
                      <MessageSquare className="w-5 h-5 text-[#6A716B]" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-semibold text-[#0B0F0C] truncate">{ticket.subject}</h3>
                      <div className="flex items-center gap-x-3 gap-y-1 mt-1 text-xs text-[#6A716B] flex-wrap">
                        <span className="font-mono font-semibold text-[#0B0F0C]">{ticket.ticket_ref || ticket.id.slice(0, 8).toUpperCase()}</span>
                        <span className={`px-2 py-0.5 rounded-full font-medium ${status.color}`}>{status.label}</span>
                        <span>{SUPPORT_CATEGORIES.find(c => c.value === ticket.category)?.label || ticket.category}</span>
                        <span>{new Date(ticket.created_at).toLocaleDateString()}</span>
                      </div>
                      {!isClosed && !isDraft && (
                        <div className="flex flex-wrap gap-1.5 mt-1.5">
                          <SlaChip sla={ackSla} />
                          <SlaChip sla={resSla} />
                        </div>
                      )}
                    </div>
                  </div>
                  {isExpanded ? <ChevronUp className="w-5 h-5 text-[#6A716B] flex-shrink-0" /> : <ChevronDown className="w-5 h-5 text-[#6A716B] flex-shrink-0" />}
                </button>

                {isExpanded && (
                  <div className="px-4 pb-4 border-t border-[#E6E3DB] pt-3 space-y-3">
                    {isDraft && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-1.5">
                        <p className="text-sm font-semibold text-[#0B0F0C]">This ticket is ready for your email</p>
                        <p className="text-xs text-[#6A716B]">
                          Send your email to <span className="font-semibold text-[#0B0F0C]">support@growlanzo.com</span> and keep{' '}
                          <span className="font-mono font-semibold text-[#0B0F0C]">{ticket.ticket_ref}</span> in the subject.
                          Your email joins this ticket, then Growlanzo AI Support replies. The 1-hour acknowledgement and 24-hour target start when your email arrives.
                        </p>
                        <a
                          href={supportMailto({ ticketRef: ticket.ticket_ref, subject: ticket.subject, page: 'Support Tickets' })}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#14861F] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#202722]"
                        >
                          <Send className="w-3.5 h-3.5" /> Open email app
                        </a>
                      </div>
                    )}
                    <div className="rounded-xl border border-[#E6E3DB] p-3 sm:p-4 bg-[#F7F6F2]">
                      <p className="text-xs font-semibold text-[#6A716B] mb-1">Your issue</p>
                      <p className="text-sm text-[#0B0F0C] whitespace-pre-wrap break-words">{ticket.description}</p>
                      {ticket.escalation_reason && (
                        <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800">{ticket.escalation_reason}</p>
                      )}
                    </div>

                    {threadLoading && !(ticketThreads[ticket.id]?.length) ? (
                      <div className="flex items-center gap-2 text-sm text-[#6A716B] py-3"><Loader2 className="w-4 h-4 animate-spin" /> Loading conversation…</div>
                    ) : (
                      <div className="space-y-2" aria-live="polite" aria-label="Support conversation">
                        {(ticketThreads[ticket.id] || []).map((message) => (
                          <div key={message.id} className={`max-w-[92%] rounded-xl p-3 ${message.sender_type === 'assistant' ? 'mr-auto bg-[#EAF5EA] border border-[#C9E6CC]' : message.sender_type === 'support' ? 'mr-auto bg-sky-50 border border-sky-100' : 'ml-auto bg-white border border-[#E6E3DB]'}`}>
                            <p className="text-[11px] font-semibold text-[#6A716B] mb-1">
                              {message.sender_type === 'assistant' ? 'Growlanzo AI Support' : message.sender_type === 'support' ? 'Growlanzo Support' : 'You'}
                            </p>
                            <p className="text-sm text-[#0B0F0C] whitespace-pre-wrap break-words">{message.message}</p>
                            <time className="block text-[10px] text-[#6A716B] mt-1">{new Date(message.created_at).toLocaleString()}</time>
                          </div>
                        ))}
                        {files.length > 0 && (
                          <div className="rounded-xl border border-[#E6E3DB] bg-white p-3">
                            <p className="text-[11px] font-semibold text-[#6A716B] mb-1.5">Attachments</p>
                            <ul className="space-y-1">
                              {files.map((file) => (
                                <li key={file.id}>
                                  <button type="button" onClick={() => void handleDownload(file)} className="inline-flex items-center gap-1.5 text-xs font-medium text-[#14861F] hover:underline">
                                    <Download className="w-3 h-3" /> {file.file_name} ({(file.file_size / 1024).toFixed(0)} KB)
                                  </button>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}

                    {threadError && (
                      <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 space-y-2">
                        <p>{threadError}</p>
                        <p className="text-xs">Your ticket is saved. Reply below and the team continues here — you do not need to contact anyone outside the app.</p>
                      </div>
                    )}

                    {isClosed ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <button type="button" onClick={() => void handleReopen(ticket)} className="inline-flex items-center gap-2 rounded-xl border border-[#E6E3DB] px-3 py-2 text-sm font-semibold text-[#0B0F0C] hover:bg-white">
                          <ArrowUpRight className="w-4 h-4" /> Reopen ticket
                        </button>
                        <p className="text-xs text-[#6A716B]">Reopening restarts the 24-hour resolution target.</p>
                      </div>
                    ) : (
                      <form onSubmit={(event) => { event.preventDefault(); void handleReply(ticket); }} className="space-y-2">
                        <textarea id={`reply-${ticket.id}`} aria-label="Reply to support" value={replyText} onChange={(event) => setReplyText(event.target.value)} rows={3} maxLength={8000} placeholder="Describe what is still wrong or ask a follow-up question…" className="w-full rounded-xl border border-[#E6E3DB] bg-white p-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#14861F] resize-y" />
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#E6E3DB] px-3 py-2 text-xs font-semibold text-[#0B0F0C] hover:bg-white">
                            <Paperclip className="w-3.5 h-3.5" /> Attach
                            <input type="file" aria-label="Upload file" multiple className="sr-only" onChange={(e) => pickFiles(e.target.files, setReplyFiles)} />
                          </label>
                          {replyFiles.length > 0 && <span className="text-xs text-[#6A716B]">{replyFiles.length} file(s) ready</span>}
                          <button type="submit" disabled={threadSending || !replyText.trim()} className="inline-flex items-center gap-2 rounded-xl bg-[#14861F] px-4 py-2 text-sm font-semibold text-white hover:bg-[#202722] disabled:opacity-50">
                            {threadSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                            {threadSending ? 'Sending…' : 'Send to support'}
                          </button>
                          {ticket.status !== 'resolved' && ticket.status !== 'closed' && !isDraft && (
                            <a
                              href={supportMailto({ ticketRef: ticket.ticket_ref, subject: ticket.subject, page: 'Support Tickets' })}
                              className="inline-flex items-center gap-2 rounded-xl border border-[#E6E3DB] px-3 py-2 text-xs font-semibold text-[#0B0F0C] hover:bg-white"
                              title="Opens your email app with this ticket ID in the subject"
                            >
                              <MessageSquare className="w-3.5 h-3.5" /> Email this ticket
                            </a>
                          )}
                          {ticket.status !== 'resolved' && ticket.status !== 'closed' && !isDraft && (confirmResolveId === ticket.id ? (
                            <span className="inline-flex items-center gap-1.5">
                              <button type="button" onClick={() => void handleResolve(ticket)} className="inline-flex items-center gap-1 rounded-xl bg-[#0B0F0C] px-3 py-2 text-xs font-semibold text-white hover:bg-[#0B0F0C]">
                                <CheckCircle2 className="w-3.5 h-3.5" /> Yes, it is fixed
                              </button>
                              <button type="button" onClick={() => setConfirmResolveId(null)} className="rounded-xl px-2 py-2 text-xs font-semibold text-[#6A716B] hover:text-[#0B0F0C]">Cancel</button>
                            </span>
                          ) : (
                            <button type="button" onClick={() => setConfirmResolveId(ticket.id)} className="inline-flex items-center gap-2 rounded-xl border border-[#E6E3DB] px-3 py-2 text-sm font-semibold text-[#0B0F0C] hover:bg-white">
                              <CheckCircle2 className="w-4 h-4" /> My issue is resolved
                            </button>
                          ))}
                        </div>
                        <p className="text-xs text-[#6A716B]">
                          AI cannot access or change your account, payment, or verification. For those issues the human team follows up in this same ticket.
                          Never send passwords, OTPs or card numbers.
                        </p>
                      </form>
                    )}

                    {(ticket.status === 'resolved' || ticket.status === 'closed') && (
                      <div className="rounded-xl border border-[#E6E3DB] bg-white p-3">
                        {ratingSent ? (
                          <p className="text-xs font-semibold text-[#14861F]">Thanks for your feedback. It helps improve Growlanzo AI Support.</p>
                        ) : (
                          <>
                            <p className="text-xs font-semibold text-[#0B0F0C]">Rate this support experience (1-5)</p>
                            <div className="mt-2 flex gap-1">
                              {[1, 2, 3, 4, 5].map((n) => (
                                <button key={n} type="button" onClick={() => setRating(n)} className={`h-8 w-8 rounded-lg text-sm font-semibold ${rating >= n ? 'bg-amber-400 text-white' : 'bg-[#F7F6F2] text-[#0B0F0C]'}`}>{n}</button>
                              ))}
                            </div>
                            <textarea value={review} onChange={(e) => setReview(e.target.value)} placeholder="Optional: what went well or what could improve?" className="mt-2 w-full rounded-lg border border-[#E6E3DB] p-2 text-xs" rows={2} aria-label="Optional: what went well or what could improve?" />
                            <button type="button" onClick={() => void handleRate(ticket)} disabled={rating === 0} className="mt-2 rounded-lg bg-[#0B0F0C] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">Submit rating</button>
                          </>
                        )}
                      </div>
                    )}

                    {events.length > 0 && (
                      <details className="rounded-xl border border-[#E6E3DB] bg-white p-3">
                        <summary className="cursor-pointer text-xs font-semibold text-[#0B0F0C]">Ticket history</summary>
                        <ol className="mt-2 space-y-1.5">
                          {events.map((event) => (
                            <li key={event.id} className="flex items-start gap-2 text-xs text-[#6A716B]">
                              <ShieldCheck className="w-3 h-3 mt-0.5 text-[#6A716B] shrink-0" />
                              <span>
                                <span className="font-medium text-[#0B0F0C]">{event.action.replace(/_/g, ' ')}</span>
                                {event.to_status ? ` → ${event.to_status.replace(/_/g, ' ')}` : ''}
                                <span className="text-[#6A716B]"> · {new Date(event.created_at).toLocaleString()}</span>
                              </span>
                            </li>
                          ))}
                        </ol>
                      </details>
                    )}

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#6A716B]">
                      <span>Ticket: <span className="font-mono">{ticket.ticket_ref || ticket.id.slice(0, 8)}</span></span>
                      <span>Created: {new Date(ticket.created_at).toLocaleString()}</span>
                      {ticket.resolution_due_at && !isClosed && <span>Target: {new Date(ticket.resolution_due_at).toLocaleString()}</span>}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
