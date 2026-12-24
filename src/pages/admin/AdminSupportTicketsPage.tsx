import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { supabase } from '../../lib/supabase';
import {
  ArrowLeft, Search, Loader2, MessageSquare, User, Clock,
  Headphones, Send, X, AlertTriangle, CheckCircle2, ShieldAlert,
  Paperclip, Mail, Lock, TimerReset,
} from 'lucide-react';
import { useToast } from '../../components/Toast';
import { useAuth } from '../../context/AuthContext';
import { ticketService, type SupportTicket, type TicketMessage, type TicketPriority, type TicketStatus } from '../../lib/supportTicketService';
import { acknowledgementSla, resolutionSla, needsSupportAction } from '../../lib/supportSla';
import { emailNotificationService } from '../../lib/emailNotificationService';

const STATUSES: { value: TicketStatus; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'acknowledged', label: 'Acknowledged' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'awaiting_user', label: 'Awaiting user' },
  { value: 'escalated', label: 'Escalated' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'closed', label: 'Closed' },
];

const PRIORITIES: TicketPriority[] = ['low', 'normal', 'high', 'urgent'];

function statusBadge(status: string): string {
  switch (status) {
    case 'open': return 'bg-emerald-500/10 text-emerald-400';
    case 'acknowledged': return 'bg-sky-500/10 text-sky-400';
    case 'in_progress': return 'bg-blue-500/10 text-blue-400';
    case 'awaiting_user': return 'bg-amber-500/10 text-amber-400';
    case 'escalated': return 'bg-orange-500/10 text-orange-400';
    case 'resolved': return 'bg-slate-500/10 text-slate-300';
    default: return 'bg-slate-500/10 text-slate-400';
  }
}

function priorityBadge(priority: string): string {
  switch (priority) {
    case 'urgent': return 'text-red-400 bg-red-500/10 border-red-500/20';
    case 'high': return 'text-orange-400 bg-orange-500/10 border-orange-500/20';
    case 'normal': return 'text-blue-400 bg-blue-500/10 border-blue-500/20';
    default: return 'text-slate-400 bg-slate-500/10 border-slate-500/20';
  }
}

export function AdminSupportTicketsPage() {
  const toast = useToast();
  const { user } = useAuth();
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('unresolved');
  const [slaFilter, setSlaFilter] = useState<'all' | 'ack_overdue' | 'at_risk' | 'escalated'>('all');
  const [selectedTicket, setSelectedTicket] = useState<SupportTicket | null>(null);
  const [requester, setRequester] = useState<{ name: string; email: string; role: string } | null>(null);
  const [ticketMessages, setTicketMessages] = useState<TicketMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [busy, setBusy] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [internalNote, setInternalNote] = useState(false);
  const [sendingReply, setSendingReply] = useState(false);
  const [resolveOpen, setResolveOpen] = useState(false);
  const [resolveNote, setResolveNote] = useState('');
  const [escalateOpen, setEscalateOpen] = useState(false);
  const [escalateReason, setEscalateReason] = useState('');
  const [revisedDue, setRevisedDue] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const selectedTicketIdRef = useRef<string | null>(null);

  const fetchTickets = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('support_tickets' as any)
        .select('*')
        .order('created_at', { ascending: false })
        .limit(500);
      if (error) throw error;
      setTickets((data as unknown as SupportTicket[]) || []);
    } catch (err) {
      console.error('Error fetching tickets:', err);
      toast.error('Failed to fetch tickets', err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => { void fetchTickets(); }, [fetchTickets]);

  useEffect(() => {
    const channel = supabase
      .channel('admin-tickets-realtime-' + Date.now())
      .on('postgres_changes' as any, { event: '*', schema: 'public', table: 'support_tickets' } as any, () => { void fetchTickets(); })
      .on('postgres_changes' as any, { event: 'INSERT', schema: 'public', table: 'ticket_messages' } as any, () => {
        const ticketId = selectedTicketIdRef.current;
        if (ticketId) void fetchTicketMessages(ticketId);
      })
      .subscribe();
    return () => { void channel.unsubscribe(); };
    // fetchTicketMessages is re-created per render; the channel must not resubscribe.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchTickets]);

  const fetchTicketMessages = async (ticketId: string) => {
    setLoadingMessages(true);
    try {
      const { data, error } = await supabase
        .from('ticket_messages' as any)
        .select('*')
        .eq('ticket_id', ticketId)
        .order('created_at', { ascending: true });
      if (error) throw error;
      setTicketMessages((data as unknown as TicketMessage[]) || []);
    } catch (err) {
      toast.error('Failed to load messages', err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoadingMessages(false);
    }
  };

  const handleSelectTicket = async (ticket: SupportTicket) => {
    setSelectedTicket(ticket);
    selectedTicketIdRef.current = ticket.id;
    setResolveOpen(false);
    setEscalateOpen(false);
    setInternalNote(false);
    setReplyText('');
    await fetchTicketMessages(ticket.id);
    try {
      const { data } = await supabase
        .from('profiles')
        .select('name, role')
        .eq('id', ticket.user_id)
        .maybeSingle();
      setRequester({
        name: (data as { name?: string } | null)?.name || 'User',
        email: ticket.contact_email || '',
        role: (data as { role?: string } | null)?.role || ticket.user_role,
      });
    } catch {
      setRequester({ name: 'User', email: ticket.contact_email || '', role: ticket.user_role });
    }
  };

  async function refreshSelected(ticketId: string) {
    const { data } = await supabase.from('support_tickets' as any).select('*').eq('id', ticketId).maybeSingle();
    if (data) {
      setSelectedTicket(data as unknown as SupportTicket);
      setTickets((current) => current.map((t) => t.id === ticketId ? data as unknown as SupportTicket : t));
    }
    await fetchTicketMessages(ticketId);
    await fetchTickets();
  }

  async function applyUpdate(params: Parameters<typeof ticketService.adminUpdate>[0], options?: { email?: boolean }) {
    setBusy(true);
    const result = await ticketService.adminUpdate(params);
    setBusy(false);
    if (!result.success) {
      toast.error('Update failed', result.error || 'Unknown error');
      return false;
    }
    await refreshSelected(params.ticketId);

    if (options?.email && selectedTicket) {
      const email = selectedTicket.contact_email || requester?.email;
      if (email) {
        const ref = selectedTicket.ticket_ref || selectedTicket.id.slice(0, 8).toUpperCase();
        if (params.status === 'resolved') {
          void emailNotificationService.supportResolved({
            recipientEmail: email,
            recipientName: requester?.name || 'there',
            ticketRef: ref,
            subject: selectedTicket.subject,
            resolutionNote: params.resolutionNote,
          });
        } else {
          void emailNotificationService.supportReply({
            recipientEmail: email,
            recipientName: requester?.name || 'there',
            ticketRef: ref,
            subject: selectedTicket.subject,
            status: params.status || selectedTicket.status,
          });
        }
      }
    }
    return true;
  }

  const handleSendReply = async () => {
    if (!replyText.trim() || !selectedTicket) return;
    setSendingReply(true);
    try {
      const { data: { user: adminUser } } = await supabase.auth.getUser();
      const { error } = await supabase.from('ticket_messages' as any).insert({
        ticket_id: selectedTicket.id,
        user_id: adminUser?.id ?? selectedTicket.user_id,
        message: replyText.trim(),
        is_internal: internalNote,
        sender_type: 'support',
      });
      if (error) throw error;

      // A public reply answers the user; move an open/acknowledged ticket to
      // in_progress explicitly so the status reflects the conversation.
      if (!internalNote && ['open', 'acknowledged', 'awaiting_user'].includes(selectedTicket.status)) {
        await ticketService.adminUpdate({ ticketId: selectedTicket.id, status: 'in_progress' });
      }

      const email = selectedTicket.contact_email || requester?.email;
      if (!internalNote && email) {
        void emailNotificationService.supportReply({
          recipientEmail: email,
          recipientName: requester?.name || 'there',
          ticketRef: selectedTicket.ticket_ref || selectedTicket.id.slice(0, 8).toUpperCase(),
          subject: selectedTicket.subject,
          status: 'in_progress',
        });
      }

      setReplyText('');
      await refreshSelected(selectedTicket.id);
      setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 100);
    } catch (err) {
      toast.error('Failed to send reply', err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setSendingReply(false);
    }
  };

  const handleStatus = async (status: TicketStatus) => {
    if (!selectedTicket) return;
    if (status === 'resolved') { setResolveOpen(true); return; }
    // Every status change is emailed, not only acknowledgements: the user must
    // never learn about a status change only by opening the dashboard.
    const ok = await applyUpdate({ ticketId: selectedTicket.id, status }, { email: true });
    if (ok) toast.success(`Ticket moved to ${status.replace(/_/g, ' ')}`);
  };

  const handleResolve = async () => {
    if (!selectedTicket) return;
    if (resolveNote.trim().length < 10) {
      toast.error('Resolution note required', 'Write at least 10 characters describing the verified fix.');
      return;
    }
    const ok = await applyUpdate(
      { ticketId: selectedTicket.id, status: 'resolved', resolutionNote: resolveNote.trim() },
      { email: true },
    );
    if (ok) { setResolveOpen(false); setResolveNote(''); toast.success('Ticket resolved and the user was emailed'); }
  };

  const handleEscalate = async () => {
    if (!selectedTicket) return;
    if (escalateReason.trim().length < 10) {
      toast.error('Reason required', 'Explain the investigation and the revised plan (at least 10 characters).');
      return;
    }
    const ok = await applyUpdate({
      ticketId: selectedTicket.id,
      escalate: true,
      status: 'escalated',
      reason: escalateReason.trim(),
      revisedDue: revisedDue ? new Date(revisedDue).toISOString() : undefined,
    }, { email: true });
    if (ok) { setEscalateOpen(false); setEscalateReason(''); setRevisedDue(''); toast.success('Escalated; the user sees the reason and revised time'); }
  };

  const handleAssignToMe = async () => {
    if (!selectedTicket || !user?.id) return;
    const ok = await applyUpdate({ ticketId: selectedTicket.id, assignTo: user.id, status: selectedTicket.status === 'open' ? 'acknowledged' : undefined });
    if (ok) toast.success('Assigned to you');
  };

  const handlePriority = async (priority: TicketPriority) => {
    if (!selectedTicket) return;
    const ok = await applyUpdate({ ticketId: selectedTicket.id, priority });
    if (ok) toast.success(`Priority set to ${priority}`);
  };

  const filtered = useMemo(() => {
    return tickets.filter((t) => {
      if (filterStatus === 'unresolved') {
        if (!needsSupportAction(t.status)) return false;
      } else if (filterStatus === 'new') {
        if (t.status !== 'open') return false;
      } else if (filterStatus !== 'all' && t.status !== filterStatus) {
        return false;
      }
      if (slaFilter === 'escalated' && t.status !== 'escalated') return false;
      if (slaFilter === 'ack_overdue') {
        if (t.acknowledged_at || t.first_response_at) return false;
        if (new Date(t.created_at).getTime() + 3_600_000 > Date.now()) return false;
      }
      if (slaFilter === 'at_risk') {
        if (!needsSupportAction(t.status)) return false;
        const due = t.resolution_due_at ? new Date(t.resolution_due_at).getTime() : new Date(t.created_at).getTime() + 86_400_000;
        if (due < Date.now() || due > Date.now() + 2 * 3_600_000) return false;
      }
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        return `${t.subject} ${t.description} ${t.ticket_ref ?? ''} ${t.contact_email ?? ''}`.toLowerCase().includes(q);
      }
      return true;
    });
  }, [tickets, filterStatus, slaFilter, searchQuery]);

  const stats = useMemo(() => {
    const unresolved = tickets.filter((t) => needsSupportAction(t.status));
    const ackOverdue = unresolved.filter((t) => !t.acknowledged_at && !t.first_response_at && new Date(t.created_at).getTime() + 3_600_000 < Date.now());
    const resolutionOverdue = unresolved.filter((t) => {
      const due = t.resolution_due_at ? new Date(t.resolution_due_at).getTime() : new Date(t.created_at).getTime() + 86_400_000;
      return due < Date.now();
    });
    const atRisk = unresolved.filter((t) => {
      const due = t.resolution_due_at ? new Date(t.resolution_due_at).getTime() : new Date(t.created_at).getTime() + 86_400_000;
      return due >= Date.now() && due <= Date.now() + 2 * 3_600_000;
    });
    const resolvedTickets = tickets.filter((t) => t.resolved_at);
    const ackMinutes = tickets
      .filter((t) => t.acknowledged_at)
      .map((t) => (new Date(t.acknowledged_at!).getTime() - new Date(t.created_at).getTime()) / 60000)
      .filter((m) => m >= 0);
    const resolutionHours = resolvedTickets
      .map((t) => (new Date(t.resolved_at!).getTime() - new Date(t.created_at).getTime()) / 3_600_000)
      .filter((h) => h >= 0);
    const withinTarget = resolutionHours.filter((h) => h <= 24).length;
    return {
      total: tickets.length,
      unresolved: unresolved.length,
      ackOverdue: ackOverdue.length,
      resolutionOverdue: resolutionOverdue.length,
      atRisk: atRisk.length,
      awaitingUser: tickets.filter((t) => t.status === 'awaiting_user').length,
      resolved: resolvedTickets.length,
      avgAckMinutes: ackMinutes.length ? Math.round(ackMinutes.reduce((a, b) => a + b, 0) / ackMinutes.length) : null,
      avgResolutionHours: resolutionHours.length ? Math.round((resolutionHours.reduce((a, b) => a + b, 0) / resolutionHours.length) * 10) / 10 : null,
      onTimeRate: resolutionHours.length ? Math.round((withinTarget / resolutionHours.length) * 100) : null,
    };
  }, [tickets]);

  const ackSla = selectedTicket ? acknowledgementSla(selectedTicket) : null;
  const resSla = selectedTicket ? resolutionSla(selectedTicket) : null;

  return (
    <div className="space-y-6 pb-20 lg:pb-0 flex flex-col h-full" style={{ background: '#0F172A' }}>
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Support desk</h1>
          <p className="text-slate-400 text-sm mt-1">Ticket queue, SLA monitoring and conversations. Targets: acknowledge in 1 hour, resolve in 24 hours.</p>
        </div>
        <div className="flex flex-wrap gap-2 text-[11px]">
          <span className="rounded-lg border border-white/10 px-2.5 py-1 text-slate-300">Unresolved <strong className="text-white">{stats.unresolved}</strong></span>
          <span className={`rounded-lg border px-2.5 py-1 ${stats.ackOverdue ? 'border-red-500/30 bg-red-500/10 text-red-300' : 'border-white/10 text-slate-300'}`}>Ack overdue <strong>{stats.ackOverdue}</strong></span>
          <span className={`rounded-lg border px-2.5 py-1 ${stats.resolutionOverdue ? 'border-orange-500/30 bg-orange-500/10 text-orange-300' : 'border-white/10 text-slate-300'}`}>Resolution overdue <strong>{stats.resolutionOverdue}</strong></span>
          <span className="rounded-lg border border-white/10 px-2.5 py-1 text-slate-300">At risk <strong className="text-white">{stats.atRisk}</strong></span>
          <span className="rounded-lg border border-white/10 px-2.5 py-1 text-slate-300">Awaiting user <strong className="text-white">{stats.awaitingUser}</strong></span>
          <span className="rounded-lg border border-white/10 px-2.5 py-1 text-slate-300">Avg ack <strong className="text-white">{stats.avgAckMinutes === null ? '—' : `${stats.avgAckMinutes} min`}</strong></span>
          <span className="rounded-lg border border-white/10 px-2.5 py-1 text-slate-300">Avg resolution <strong className="text-white">{stats.avgResolutionHours === null ? '—' : `${stats.avgResolutionHours} h`}</strong></span>
          <span className="rounded-lg border border-white/10 px-2.5 py-1 text-slate-300">Within 24h <strong className="text-white">{stats.onTimeRate === null ? '—' : `${stats.onTimeRate}%`}</strong></span>
        </div>
      </div>

      {selectedTicket && (
        <div className="lg:hidden">
          <button
            onClick={() => { setSelectedTicket(null); selectedTicketIdRef.current = null; setTicketMessages([]); setRequester(null); }}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold text-slate-400 hover:text-white hover:bg-white/5 transition-all"
          >
            <ArrowLeft className="w-4 h-4" /> Back to tickets
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 flex-1 min-h-0">
        <div className={`lg:col-span-1 rounded-[2rem] flex flex-col overflow-hidden ${selectedTicket ? 'hidden lg:flex' : 'flex'}`} style={{ background: '#1E293B', border: '1px solid rgba(255,255,255,0.05)' }}>
          <div className="p-4 border-b border-white/5 shrink-0 space-y-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                aria-label="Search support tickets"
                placeholder="Search ticket ID, subject, email…"
                className="w-full pl-9 pr-4 py-2 bg-slate-800/50 border border-white/5 rounded-lg text-sm text-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              />
            </div>
            <div className="flex gap-1 flex-wrap">
              {[
                { value: 'unresolved', label: 'Unresolved' },
                { value: 'new', label: 'New' },
                { value: 'escalated', label: 'Escalated' },
                { value: 'awaiting_user', label: 'Awaiting user' },
                { value: 'all', label: 'All' },
              ].map((item) => (
                <button
                  key={item.value}
                  onClick={() => setFilterStatus(item.value)}
                  className={`px-2.5 py-1 text-[10px] font-bold uppercase rounded-lg transition-all ${filterStatus === item.value ? 'bg-emerald-500/10 text-emerald-400' : 'text-slate-500 hover:text-slate-300 hover:bg-white/5'}`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <div className="flex gap-1 flex-wrap">
              {[
                { value: 'all', label: 'All SLAs' },
                { value: 'ack_overdue', label: 'Ack overdue' },
                { value: 'at_risk', label: 'At risk' },
                { value: 'escalated', label: 'Escalated' },
              ].map((item) => (
                <button
                  key={item.value}
                  onClick={() => setSlaFilter(item.value as typeof slaFilter)}
                  className={`px-2.5 py-1 text-[10px] font-bold uppercase rounded-lg transition-all ${slaFilter === item.value ? 'bg-amber-500/10 text-amber-300' : 'text-slate-500 hover:text-slate-300 hover:bg-white/5'}`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-white/5 flex-1 overflow-y-auto">
            {loading ? (
              <div className="flex items-center justify-center py-12"><Loader2 className="w-6 h-6 animate-spin text-slate-500 mx-auto" /></div>
            ) : filtered.length === 0 ? (
              <div className="text-center py-12 text-slate-500">
                <Headphones className="w-10 h-10 mx-auto mb-3 text-slate-600" />
                <p className="text-sm">No tickets in this view</p>
              </div>
            ) : filtered.map(ticket => {
              const ack = acknowledgementSla(ticket);
              const res = resolutionSla(ticket);
              return (
                <button
                  key={ticket.id}
                  onClick={() => void handleSelectTicket(ticket)}
                  className={`w-full text-left px-4 py-3.5 hover:bg-white/[0.02] transition-colors ${selectedTicket?.id === ticket.id ? 'bg-emerald-500/5' : ''}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <p className="text-[10px] font-mono text-slate-500">{ticket.ticket_ref || ticket.id.slice(0, 8).toUpperCase()}</p>
                      <p className="text-sm font-bold text-white truncate">{ticket.subject}</p>
                      <p className="text-[10px] text-slate-500 mt-0.5">{ticket.category} • {ticket.user_role}</p>
                    </div>
                    <span className={`px-2 py-0.5 text-[9px] font-bold uppercase rounded-full ${statusBadge(ticket.status)}`}>
                      {ticket.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 mt-2">
                    <span className={`text-[9px] px-1.5 py-0.5 rounded border font-bold uppercase ${priorityBadge(ticket.priority)}`}>{ticket.priority}</span>
                    {ack.state === 'breached' && <span className="text-[9px] font-bold text-red-400">ACK LATE</span>}
                    {res.state === 'breached' && <span className="text-[9px] font-bold text-orange-400">RES LATE</span>}
                    {res.state === 'due_soon' && <span className="text-[9px] font-bold text-amber-300">DUE SOON</span>}
                    <span className="text-[10px] text-slate-500">{new Date(ticket.created_at).toLocaleDateString()}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-2 flex flex-col min-h-0">
          {selectedTicket ? (
            <div className="rounded-[2rem] overflow-hidden flex flex-col flex-1" style={{ background: '#1E293B', border: '1px solid rgba(255,255,255,0.05)' }}>
              <div className="p-5 border-b border-white/5 shrink-0 space-y-3">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="min-w-0">
                    <p className="text-[10px] font-mono text-slate-500">{selectedTicket.ticket_ref || selectedTicket.id.slice(0, 8).toUpperCase()}</p>
                    <h2 className="text-lg font-bold text-white break-words">{selectedTicket.subject}</h2>
                    <div className="flex items-center gap-3 mt-1.5 text-xs text-slate-400 flex-wrap">
                      <span className="flex items-center gap-1"><User className="w-3.5 h-3.5 text-slate-500" /> {requester?.name || 'User'} · {selectedTicket.user_role}</span>
                      {selectedTicket.contact_email && <span className="flex items-center gap-1"><Mail className="w-3.5 h-3.5 text-slate-500" /> {selectedTicket.contact_email}</span>}
                      <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5 text-slate-500" /> {new Date(selectedTicket.created_at).toLocaleString()}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap justify-end">
                    <button onClick={() => void handleAssignToMe()} disabled={busy} className="px-3 py-1.5 bg-slate-700 text-white text-xs font-bold rounded-lg hover:bg-slate-600 disabled:opacity-50 transition-colors">
                      Assign to me
                    </button>
                    <button onClick={() => setEscalateOpen(true)} disabled={busy} className="px-3 py-1.5 bg-orange-600 text-white text-xs font-bold rounded-lg hover:bg-orange-700 disabled:opacity-50 transition-colors">
                      Escalate
                    </button>
                    <button onClick={() => setResolveOpen(true)} disabled={busy} className="px-3 py-1.5 bg-emerald-600 text-white text-xs font-bold rounded-lg hover:bg-emerald-700 disabled:opacity-50 transition-colors">
                      Resolve
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {STATUSES.filter((s) => s.value !== 'resolved').map((s) => (
                    <button
                      key={s.value}
                      onClick={() => void handleStatus(s.value)}
                      disabled={busy || selectedTicket.status === s.value}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase transition-colors ${selectedTicket.status === s.value ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/5 text-slate-400 hover:text-white'}`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <label className="text-[10px] font-bold uppercase text-slate-500" htmlFor="ticket-priority">Priority</label>
                  <select
                    id="ticket-priority"
                    value={selectedTicket.priority}
                    onChange={(e) => void handlePriority(e.target.value as TicketPriority)}
                    disabled={busy}
                    className="bg-slate-800 border border-white/10 rounded-lg px-2 py-1 text-xs text-slate-200"
                  >
                    {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
                  </select>
                  {ackSla && <span className={`text-[11px] font-semibold ${ackSla.state === 'breached' ? 'text-red-400' : ackSla.state === 'due_soon' ? 'text-amber-300' : 'text-slate-400'}`}>{ackSla.label}</span>}
                  {resSla && <span className={`text-[11px] font-semibold ${resSla.state === 'breached' ? 'text-orange-400' : resSla.state === 'due_soon' ? 'text-amber-300' : 'text-slate-400'}`}>{resSla.label}</span>}
                  {selectedTicket.assigned_to && <span className="text-[11px] text-slate-500">Assigned {selectedTicket.assigned_to === user?.id ? 'to you' : selectedTicket.assigned_to.slice(0, 8)}</span>}
                </div>

                {selectedTicket.escalation_reason && (
                  <p className="rounded-lg border border-orange-500/20 bg-orange-500/5 p-2 text-xs text-orange-200">{selectedTicket.escalation_reason}</p>
                )}
              </div>

              <div className="flex-1 overflow-y-auto">
                <div className="p-5 border-b border-white/5">
                  <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-2">Issue</h3>
                  <p className="text-sm text-slate-300 whitespace-pre-wrap leading-relaxed break-words">{selectedTicket.description}</p>
                </div>

                <div className="p-5 pb-2">
                  <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-4">Conversation</h3>
                  {loadingMessages ? (
                    <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-slate-500" /></div>
                  ) : ticketMessages.length === 0 ? (
                    <p className="text-sm text-slate-500 text-center py-6">No messages yet on this ticket</p>
                  ) : (
                    <div className="space-y-4">
                      {ticketMessages.map(msg => (
                        <div key={msg.id} className="p-4 rounded-xl" style={{ background: msg.is_internal ? 'rgba(245,158,11,0.05)' : 'rgba(255,255,255,0.03)', border: msg.is_internal ? '1px solid rgba(245,158,11,0.2)' : '1px solid rgba(255,255,255,0.05)' }}>
                          <div className="flex items-center justify-between mb-2 flex-wrap gap-1">
                            <span className="text-[10px] font-bold flex items-center gap-1" style={{ color: msg.is_internal ? '#f59e0b' : '#94a3b8' }}>
                              {msg.is_internal ? (<><Lock className="w-3 h-3" /> Internal note</>)
                                : msg.sender_type === 'assistant' ? (<><Headphones className="w-3 h-3" /> AI Support</>)
                                : msg.sender_type === 'support' ? (<><Headphones className="w-3 h-3" /> Support</>)
                                : msg.user_id === selectedTicket.user_id ? (<><User className="w-3 h-3" /> User</>)
                                : (<><Headphones className="w-3 h-3" /> Support</>)}
                            </span>
                            <span className="text-[10px] text-slate-500">{new Date(msg.created_at).toLocaleString()}</span>
                          </div>
                          <p className="text-sm text-slate-300 whitespace-pre-wrap break-words">{msg.message}</p>
                        </div>
                      ))}
                    </div>
                  )}
                  <div ref={messagesEndRef} />
                </div>

                <div className="px-5 pb-5 pt-2 shrink-0 space-y-2">
                  {internalNote && (
                    <p className="flex items-center gap-1.5 text-[11px] text-amber-300"><ShieldAlert className="w-3 h-3" /> Internal note — the user never sees this.</p>
                  )}
                  <div className="flex items-end gap-3 p-3 rounded-xl" style={{ background: 'rgba(15, 23, 42, 0.5)', border: '1px solid rgba(255,255,255,0.05)' }}>
                    <textarea
                      value={replyText}
                      onChange={e => setReplyText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void handleSendReply(); }
                      }}
                      placeholder={internalNote ? 'Internal note for the team…' : 'Reply to the user… (Ctrl+Enter to send)'}
                      rows={3}
                      className="flex-1 bg-transparent text-sm text-white placeholder-slate-600 resize-none focus:outline-none min-h-[44px] max-h-[140px]" aria-label="Text area" />
                    <button
                      onClick={() => void handleSendReply()}
                      disabled={sendingReply || !replyText.trim()}
                      className="flex items-center gap-1.5 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-30 disabled:cursor-not-allowed text-white text-xs font-bold rounded-lg transition-all shrink-0"
                    >
                      {sendingReply ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                      Send
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
                      <input type="checkbox" checked={internalNote} onChange={(e) => setInternalNote(e.target.checked)} className="rounded border-white/20 bg-slate-800" aria-label="Checkbox" />
                      Internal note
                    </label>
                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-500"><Paperclip className="w-3 h-3" /> Attachments are managed by the user in their ticket.</span>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-[2rem] flex items-center justify-center flex-1 min-h-[300px]" style={{ background: '#1E293B', border: '1px solid rgba(255,255,255,0.05)' }}>
              <div className="text-center px-6">
                <div className="w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-4" style={{ background: 'rgba(255,255,255,0.05)' }}>
                  <MessageSquare className="w-8 h-8 text-slate-600" />
                </div>
                <h3 className="text-lg font-bold text-white mb-2">Select a ticket</h3>
                <p className="text-sm text-slate-400">Tickets approaching or past the 1-hour acknowledgement and 24-hour resolution targets are marked in the list.</p>
              </div>
            </div>
          )}
        </div>
      </div>

      {resolveOpen && selectedTicket && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60" role="dialog" aria-modal="true" aria-label="Resolve ticket">
          <div className="w-full max-w-lg rounded-2xl bg-slate-900 border border-white/10 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-white flex items-center gap-2"><CheckCircle2 className="w-5 h-5 text-emerald-400" /> Resolve ticket</h3>
              <button onClick={() => setResolveOpen(false)} aria-label="Close" className="text-slate-400 hover:text-white"><X className="w-4 h-4" /></button>
            </div>
            <p className="text-xs text-slate-400">
              A ticket can be resolved only with the user's confirmation or a verified fix recorded here. The user receives this note by email and can reopen the ticket.
            </p>
            <textarea
              value={resolveNote}
              onChange={(e) => setResolveNote(e.target.value)}
              rows={4}
              maxLength={1000}
              placeholder="What was verified and fixed? (minimum 10 characters)"
              className="w-full rounded-xl bg-slate-800 border border-white/10 p-3 text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/40" aria-label="What was verified and fixed? (minimum 10 characters)" />
            <div className="flex justify-end gap-2">
              <button onClick={() => setResolveOpen(false)} className="px-3 py-2 text-xs font-bold text-slate-300 hover:text-white">Cancel</button>
              <button onClick={() => void handleResolve()} disabled={busy || resolveNote.trim().length < 10} className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold disabled:opacity-40 hover:bg-emerald-700">
                {busy ? 'Resolving…' : 'Resolve and email user'}
              </button>
            </div>
          </div>
        </div>
      )}

      {escalateOpen && selectedTicket && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60" role="dialog" aria-modal="true" aria-label="Escalate ticket">
          <div className="w-full max-w-lg rounded-2xl bg-slate-900 border border-white/10 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-white flex items-center gap-2"><AlertTriangle className="w-5 h-5 text-orange-400" /> Escalate ticket</h3>
              <button onClick={() => setEscalateOpen(false)} aria-label="Close" className="text-slate-400 hover:text-white"><X className="w-4 h-4" /></button>
            </div>
            <p className="text-xs text-slate-400">The user sees this reason and, when you set one, the revised resolution time.</p>
            <textarea
              value={escalateReason}
              onChange={(e) => setEscalateReason(e.target.value)}
              rows={3}
              maxLength={1000}
              placeholder="What needs investigation, and what happens next? (minimum 10 characters)"
              className="w-full rounded-xl bg-slate-800 border border-white/10 p-3 text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-orange-500/40" aria-label="What needs investigation, and what happens next? (minimum 10 characters)" />
            <label className="block text-[11px] font-bold uppercase text-slate-500" htmlFor="revised-due">Revised resolution target (optional)</label>
            <input
              id="revised-due"
              type="datetime-local"
              value={revisedDue}
              onChange={(e) => setRevisedDue(e.target.value)}
              className="w-full rounded-xl bg-slate-800 border border-white/10 px-3 py-2 text-sm text-white" aria-label="Text input" />
            <div className="flex justify-end gap-2">
              <button onClick={() => setEscalateOpen(false)} className="px-3 py-2 text-xs font-bold text-slate-300 hover:text-white">Cancel</button>
              <button onClick={() => void handleEscalate()} disabled={busy || escalateReason.trim().length < 10} className="px-4 py-2 rounded-lg bg-orange-600 text-white text-xs font-bold disabled:opacity-40 hover:bg-orange-700">
                {busy ? 'Escalating…' : 'Escalate and notify user'}
              </button>
            </div>
          </div>
        </div>
      )}

      <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
        <TimerReset className="w-3.5 h-3.5" /> SLA scan runs every 10 minutes. Overdue tickets are escalated automatically and the user is told.
      </p>
    </div>
  );
}
