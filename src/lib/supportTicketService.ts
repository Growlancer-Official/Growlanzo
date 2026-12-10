import { supabase, uniqueChannelName } from './supabase';
import { sendAdminNotification } from './emailNotificationService';

export type TicketCategory =
  | 'general'
  | 'technical'
  | 'account'
  | 'payments'
  | 'project'
  | 'kyc'
  | 'referral'
  | 'security'
  | 'billing'
  | 'dispute'
  | 'feature_request'
  | 'other';

export type TicketPriority = 'low' | 'normal' | 'high' | 'urgent';
export type TicketStatus =
  | 'open'
  | 'acknowledged'
  | 'in_progress'
  | 'awaiting_user'
  | 'escalated'
  | 'resolved'
  | 'closed';
export type TicketSender = 'user' | 'assistant' | 'support';

export interface SupportTicket {
  id: string;
  ticket_ref: string | null;
  user_id: string;
  user_role: 'freelancer' | 'client';
  subject: string;
  description: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  related_contract_id: string | null;
  contact_email: string | null;
  ack_due_at: string | null;
  resolution_due_at: string | null;
  acknowledged_at: string | null;
  first_response_at: string | null;
  last_support_reply_at: string | null;
  last_user_reply_at: string | null;
  assigned_to: string | null;
  escalated_at: string | null;
  escalation_reason: string | null;
  resolution_note: string | null;
  user_confirmed: boolean;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
  closed_at: string | null;
}

export interface TicketMessage {
  id: string;
  ticket_id: string;
  user_id: string;
  message: string;
  is_internal: boolean;
  sender_type?: TicketSender;
  created_at: string;
}

export interface TicketAttachment {
  id: string;
  ticket_id: string;
  message_id: string | null;
  uploaded_by: string;
  storage_path: string;
  file_name: string;
  file_size: number;
  mime_type: string;
  created_at: string;
}

export interface TicketEvent {
  id: string;
  ticket_id: string;
  actor_id: string | null;
  actor_role: 'user' | 'support' | 'admin' | 'ai' | 'system';
  action: string;
  from_status: string | null;
  to_status: string | null;
  detail: Record<string, unknown>;
  created_at: string;
}

export const SUPPORT_CATEGORIES: { value: TicketCategory; label: string; desc: string }[] = [
  { value: 'general', label: 'General Enquiry', desc: 'Questions about Growlanzo' },
  { value: 'technical', label: 'Technical Issue', desc: 'Bugs, errors, pages that do not work' },
  { value: 'account', label: 'Account & Login', desc: 'Sign-in, profile, settings, email' },
  { value: 'payments', label: 'Payments & Transactions', desc: 'Escrow, wallet, withdrawals, invoices' },
  { value: 'project', label: 'Project & Collaboration', desc: 'Proposals, contracts, workspace, disputes' },
  { value: 'kyc', label: 'KYC & Verification', desc: 'Identity verification and documents' },
  { value: 'referral', label: 'Referral & Rewards', desc: 'Referral credit and Grow Coin' },
  { value: 'security', label: 'Security Concern', desc: 'Fraud, account takeover, suspicious activity' },
];

const ATTACHMENT_BUCKET = 'support-attachments';
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

function safeFileName(name: string): string {
  return name.replace(/[^\w.-]+/g, '_').slice(0, 120) || 'attachment';
}

async function currentEmailAndName(): Promise<{ email: string; name: string }> {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    return {
      email: user?.email ?? '',
      name: (user?.user_metadata?.name as string) || (user?.email ?? ''),
    };
  } catch {
    return { email: '', name: '' };
  }
}

const ticketService = {
  /** Open a ticket. The database owns ticket_ref, SLA clocks and tier/priority. */
  async create(params: {
    userId: string;
    userRole: 'freelancer' | 'client';
    subject: string;
    description: string;
    category?: TicketCategory;
    priority?: TicketPriority;
    relatedContractId?: string;
  }): Promise<{ success: boolean; ticket?: SupportTicket; error?: string }> {
    const { email } = await currentEmailAndName();
    const { data, error } = await supabase
      .from('support_tickets' as any)
      .insert({
        user_id: params.userId,
        user_role: params.userRole,
        subject: params.subject.trim(),
        description: params.description.trim(),
        category: params.category || 'general',
        priority: params.priority || 'normal',
        related_contract_id: params.relatedContractId || null,
      })
      .select()
      .single();

    if (error) {
      if (error.message?.includes('permission denied') || error.message?.includes('violates row-level security')) {
        return { success: false, error: 'You do not have permission to create tickets. Please make sure you are logged in.' };
      }
      return { success: false, error: error.message };
    }

    const ticket = data as unknown as SupportTicket;
    const { name } = await currentEmailAndName();

    // Internal ops alert + acknowledgement email with the ticket ID. Both are
    // best effort: a mail failure must never cost the user their ticket.
    void sendAdminNotification({
      subject: `New Support Ticket ${ticket.ticket_ref ?? ''}: ${params.subject.substring(0, 80)}`,
      message: `A new support ticket has been created by ${params.userRole}: ${params.description.substring(0, 200)}`,
      requester_name: name || params.userId,
      requester_email: email,
      details: {
        ticket_ref: ticket.ticket_ref,
        ticket_id: ticket.id,
        category: params.category || 'general',
        priority: ticket.priority,
        created_at: new Date().toISOString(),
        user_role: params.userRole,
      },
    });

    if (email) {
      void supabase.functions.invoke('email-notifications', {
        method: 'POST',
        body: {
          type: 'support_ticket_ack',
          data: {
            recipient_email: email,
            recipient_name: name,
            ticket_ref: ticket.ticket_ref,
            ticket_id: ticket.ticket_ref,
            subject: ticket.subject,
          },
        },
      });
    }

    return { success: true, ticket };
  },

  async getUserTickets(userId: string): Promise<{ success: boolean; tickets: (SupportTicket & { message_count: number })[]; error?: string }> {
    const { data, error } = await supabase
      .from('support_tickets' as any)
      .select('*, message_count:ticket_messages(count)')
      .eq('user_id', userId)
      .order('updated_at', { ascending: false });

    if (error) return { success: false, tickets: [], error: error.message };

    const tickets = (data as any[]).map((t) => ({
      ...t,
      message_count: t.message_count?.[0]?.count || 0,
    }));

    return { success: true, tickets };
  },

  async getTicket(ticketId: string): Promise<{
    success: boolean;
    ticket?: SupportTicket;
    messages?: TicketMessage[];
    attachments?: TicketAttachment[];
    events?: TicketEvent[];
    error?: string;
  }> {
    const [ticketResult, messagesResult, attachmentsResult, eventsResult] = await Promise.all([
      supabase.from('support_tickets' as any).select('*').eq('id', ticketId).single(),
      supabase.from('ticket_messages' as any).select('*').eq('ticket_id', ticketId).order('created_at', { ascending: true }),
      supabase.from('ticket_attachments' as any).select('*').eq('ticket_id', ticketId).order('created_at', { ascending: true }),
      supabase.from('support_ticket_events' as any).select('*').eq('ticket_id', ticketId).order('created_at', { ascending: true }),
    ]);

    if (ticketResult.error) return { success: false, error: ticketResult.error.message };
    // Attachment/event read failures must not hide the conversation.
    return {
      success: true,
      ticket: ticketResult.data as unknown as SupportTicket,
      messages: (messagesResult.data || []) as unknown as TicketMessage[],
      attachments: (attachmentsResult.data || []) as unknown as TicketAttachment[],
      events: (eventsResult.data || []) as unknown as TicketEvent[],
    };
  },

  /** Store one file in the private bucket and register it against the ticket. */
  async uploadAttachment(params: {
    ticketId: string;
    userId: string;
    file: File;
    messageId?: string;
  }): Promise<{ success: boolean; attachment?: TicketAttachment; error?: string }> {
    if (params.file.size > MAX_ATTACHMENT_BYTES) {
      return { success: false, error: 'Each file must be 10 MB or smaller.' };
    }
    if (params.file.size === 0) {
      return { success: false, error: 'That file is empty.' };
    }

    const path = `${params.ticketId}/${crypto.randomUUID()}-${safeFileName(params.file.name)}`;
    const { error: uploadError } = await supabase.storage
      .from(ATTACHMENT_BUCKET)
      .upload(path, params.file, { cacheControl: '3600', upsert: false, contentType: params.file.type || 'application/octet-stream' });

    if (uploadError) {
      return { success: false, error: `Upload failed: ${uploadError.message}` };
    }

    const { data, error } = await supabase
      .from('ticket_attachments' as any)
      .insert({
        ticket_id: params.ticketId,
        message_id: params.messageId ?? null,
        uploaded_by: params.userId,
        storage_path: path,
        file_name: params.file.name.slice(0, 200),
        file_size: params.file.size,
        mime_type: params.file.type || 'application/octet-stream',
      })
      .select()
      .single();

    if (error) {
      // Do not leave an orphan object behind if the row was refused.
      await supabase.storage.from(ATTACHMENT_BUCKET).remove([path]);
      return { success: false, error: error.message };
    }
    return { success: true, attachment: data as unknown as TicketAttachment };
  },

  /** Short-lived download link for a private attachment. */
  async getAttachmentUrl(storagePath: string): Promise<string | null> {
    const { data, error } = await supabase.storage
      .from(ATTACHMENT_BUCKET)
      .createSignedUrl(storagePath, 300);
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
  },

  async addMessage(params: {
    ticketId: string;
    userId: string;
    message: string;
  }): Promise<{ success: boolean; message?: TicketMessage; error?: string }> {
    const { data, error } = await supabase
      .from('ticket_messages' as any)
      .insert({
        ticket_id: params.ticketId,
        user_id: params.userId,
        message: params.message.trim(),
        is_internal: false,
        sender_type: 'user',
      })
      .select()
      .single();

    if (error) return { success: false, error: error.message };

    await supabase
      .from('support_tickets' as any)
      .update({ updated_at: new Date().toISOString() })
      .eq('id', params.ticketId);

    const { email, name } = await currentEmailAndName();
    void sendAdminNotification({
      subject: `New reply on Support Ticket #${params.ticketId.substring(0, 8)}`,
      message: `A new message was added to a support ticket.\n\n${params.message.substring(0, 300)}`,
      requester_name: name || params.userId,
      requester_email: email,
      details: {
        ticket_id: params.ticketId,
        message_length: params.message.length,
        replied_at: new Date().toISOString(),
      },
    });

    return { success: true, message: data as unknown as TicketMessage };
  },

  async askAI(ticket: SupportTicket): Promise<{ success: boolean; message?: string; error?: string }> {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return { success: false, error: 'Please sign in again to continue this support conversation.' };

    const { data, error } = await supabase.functions.invoke('ai-ticket-responder', {
      body: { ticket_id: ticket.id },
    });

    if (error) {
      const context = (error as any).context;
      const payload = context?.json ? await context.json().catch(() => null) : null;
      return { success: false, error: payload?.error || error.message || 'AI Support could not respond. Please try again or email support.' };
    }
    if (!data?.success || typeof data.message !== 'string' || !data.message.trim()) {
      return { success: false, error: 'AI Support did not return a reply. Please try again or email support.' };
    }
    return { success: true, message: data.message };
  },

  /** Resolve only when the user says it is fixed — the database records the confirmation. */
  async resolveTicket(ticketId: string, userId: string): Promise<{ success: boolean; error?: string }> {
    const { error } = await supabase
      .from('support_tickets' as any)
      .update({ status: 'resolved', user_confirmed: true, resolved_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq('id', ticketId)
      .eq('user_id', userId);
    if (error) return { success: false, error: error.message };
    return { success: true };
  },

  async addSatisfaction(ticketId: string, userId: string, rating: number, review?: string): Promise<{ success: boolean; error?: string }> {
    const { error } = await supabase
      .from('support_satisfaction' as any)
      .upsert({ ticket_id: ticketId, user_id: userId, rating, review: review?.trim() || null }, { onConflict: 'ticket_id,user_id' });
    if (error) return { success: false, error: error.message };
    return { success: true };
  },

  async closeTicket(ticketId: string, userId: string): Promise<{ success: boolean; error?: string }> {
    const { error } = await supabase
      .from('support_tickets' as any)
      .update({ status: 'closed', updated_at: new Date().toISOString() })
      .eq('id', ticketId)
      .eq('user_id', userId);
    if (error) return { success: false, error: error.message };
    return { success: true };
  },

  /** Reopen so the user can continue; a fresh 24-hour target applies. */
  async reopenTicket(ticketId: string, userId: string): Promise<{ success: boolean; error?: string }> {
    const { error } = await supabase
      .from('support_tickets' as any)
      .update({ status: 'open', resolved_at: null, closed_at: null, updated_at: new Date().toISOString() })
      .eq('id', ticketId)
      .eq('user_id', userId);
    if (error) return { success: false, error: error.message };
    return { success: true };
  },

  /** Admin-only: status, priority, assignment, escalation and revised ETA. */
  async adminUpdate(params: {
    ticketId: string;
    status?: TicketStatus;
    priority?: TicketPriority;
    assignTo?: string;
    escalate?: boolean;
    reason?: string;
    resolutionNote?: string;
    revisedDue?: string;
  }): Promise<{ success: boolean; ticket?: SupportTicket; error?: string }> {
    const { data, error } = await supabase.rpc('admin_update_support_ticket' as any, {
      p_ticket_id: params.ticketId,
      p_status: params.status ?? null,
      p_priority: params.priority ?? null,
      p_assign_to: params.assignTo ?? null,
      p_escalate: params.escalate ?? false,
      p_reason: params.reason ?? null,
      p_resolution_note: params.resolutionNote ?? null,
      p_revised_due: params.revisedDue ?? null,
    });
    if (error) return { success: false, error: error.message };
    return { success: true, ticket: data as unknown as SupportTicket };
  },

  subscribeToTickets(userId: string, callback: () => void) {
    const channel = supabase
      .channel(uniqueChannelName('support-tickets', userId))
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'support_tickets', filter: `user_id=eq.${userId}` },
        () => { callback(); }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'ticket_messages' },
        async (payload) => {
          const ticketId = (payload.new as { ticket_id?: string }).ticket_id;
          if (!ticketId) return;
          const { data: owned } = await supabase
            .from('support_tickets' as any)
            .select('id')
            .eq('id', ticketId)
            .eq('user_id', userId)
            .maybeSingle();
          if (owned) callback();
        }
      )
      .subscribe();

    return channel;
  },
};

export { ticketService };
