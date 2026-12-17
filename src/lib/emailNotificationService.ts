/**
 * Email Notification Service
 * Frontend bridge to the email-notifications edge function.
 * Fires transactional emails for: withdrawals, disputes, escrow, milestones, verification, account suspension.
 * 
 * Call these fire-and-forget after successful backend operations.
 */

import { supabase } from './supabase';

type EmailType =
  | 'welcome_account'
  | 'email_verified'
  | 'withdrawal_completed'
  | 'withdrawal_failed'
  | 'dispute_opened'
  | 'dispute_resolved'
  | 'escrow_funded'
  | 'milestone_released'
  | 'verification_approved'
  | 'verification_rejected'
  | 'account_suspended'
  | 'support_ticket_ack'
  | 'support_reply'
  | 'support_resolved'
  | 'admin_notification'
  | 'skills_courses';

interface EmailData {
  recipient_email: string;
  recipient_name: string;
  [key: string]: unknown;
}

/**
 * Send a transactional email via the email-notifications edge function.
 * Fire-and-forget — errors are logged but not thrown so they never block the caller.
 */
async function sendEmail(type: EmailType, data: EmailData): Promise<void> {
  try {
    const { error } = await supabase.functions.invoke('email-notifications', {
      method: 'POST',
      body: { type, data },
    });
    if (error) {
      // Intentionally silent: email notifications are fire-and-forget.
      // Failure here should never block the caller's success path.
      console.error(`[EmailNotification] ${type} failed:`, error.message);
    }
  } catch (err) {
    // Intentionally silent: edge function invocation errors in fire-and-forget emails
    // are non-critical and should not block the user-facing operation.
    console.error(`[EmailNotification] ${type} error:`, err);
  }
}

/**
 * Send an admin notification email (for contact inquiries, support tickets, etc.)
 */
export async function sendAdminNotification(params: {
  subject: string;
  message: string;
  requester_name: string;
  requester_email: string;
  details?: Record<string, unknown>;
}): Promise<void> {
  try {
    // Send via the admin-data edge function
    const { error } = await supabase.functions.invoke('admin-data', {
      method: 'POST',
      body: {
        action: 'send_admin_notification',
        subject: params.subject,
        message: params.message,
        requester_name: params.requester_name,
        requester_email: params.requester_email,
        details: params.details || {},
      },
    });
    if (error) {
      // Intentionally silent: admin notification is fire-and-forget.
      // The main operation (contact inquiry, support ticket) has already completed.
      console.error('[AdminNotification] failed:', error.message);
    }
  } catch (err) {
    // Intentionally silent: non-critical background notification.
    console.error('[AdminNotification] error:', err);
  }
}

export const emailNotificationService = {
  // ─── Withdrawals ──────────────────────────────────────────────

  async withdrawalCompleted(params: {
    recipientEmail: string;
    recipientName: string;
    amount: number;
    netAmount: number;
    method: string;
  }): Promise<void> {
    await sendEmail('withdrawal_completed', {
      recipient_email: params.recipientEmail,
      recipient_name: params.recipientName,
      amount: params.amount,
      net_amount: params.netAmount,
      method: params.method,
    });
  },

  async withdrawalFailed(params: {
    recipientEmail: string;
    recipientName: string;
    amount: number;
    reason: string;
  }): Promise<void> {
    await sendEmail('withdrawal_failed', {
      recipient_email: params.recipientEmail,
      recipient_name: params.recipientName,
      amount: params.amount,
      reason: params.reason,
    });
  },

  // ─── Disputes ─────────────────────────────────────────────────

  async disputeOpened(params: {
    recipientEmail: string;
    recipientName: string;
    disputeId: string;
    reason: string;
    role: 'client' | 'freelancer';
  }): Promise<void> {
    await sendEmail('dispute_opened', {
      recipient_email: params.recipientEmail,
      recipient_name: params.recipientName,
      dispute_id: params.disputeId,
      reason: params.reason,
      role: params.role,
    });
  },

  async disputeResolved(params: {
    recipientEmail: string;
    recipientName: string;
    disputeId: string;
    resolution: string;
    outcome: string;
  }): Promise<void> {
    await sendEmail('dispute_resolved', {
      recipient_email: params.recipientEmail,
      recipient_name: params.recipientName,
      dispute_id: params.disputeId,
      resolution: params.resolution,
      outcome: params.outcome,
    });
  },

  // ─── Escrow & Milestones ──────────────────────────────────────

  async escrowFunded(params: {
    recipientEmail: string;
    recipientName: string;
    projectTitle: string;
    amount: number;
  }): Promise<void> {
    await sendEmail('escrow_funded', {
      recipient_email: params.recipientEmail,
      recipient_name: params.recipientName,
      project_title: params.projectTitle,
      amount: params.amount,
    });
  },

  async milestoneReleased(params: {
    recipientEmail: string;
    recipientName: string;
    projectTitle: string;
    amount: number;
  }): Promise<void> {
    await sendEmail('milestone_released', {
      recipient_email: params.recipientEmail,
      recipient_name: params.recipientName,
      project_title: params.projectTitle,
      amount: params.amount,
    });
  },

  // ─── Verification ─────────────────────────────────────────────

  async verificationApproved(params: {
    recipientEmail: string;
    recipientName: string;
  }): Promise<void> {
    await sendEmail('verification_approved', {
      recipient_email: params.recipientEmail,
      recipient_name: params.recipientName,
    });
  },

  async verificationRejected(params: {
    recipientEmail: string;
    recipientName: string;
    rejectionReason: string;
  }): Promise<void> {
    await sendEmail('verification_rejected', {
      recipient_email: params.recipientEmail,
      recipient_name: params.recipientName,
      rejection_reason: params.rejectionReason,
    });
  },

  // ─── Signup (real time) ───────────────────────────────────────────

  /**
   * Welcome email — fired the moment a NEW account is created through GitHub
   * or LinkedIn. The address is the one the provider verified, so the email is
   * real-time proof that the account is live. Fire-and-forget: the account
   * exists whether or not this send succeeds.
   */
  async welcomeAccount(params: {
    recipientEmail: string;
    recipientName: string;
    role: 'freelancer' | 'client';
    provider: string;
  }): Promise<void> {
    await sendEmail('welcome_account', {
      recipient_email: params.recipientEmail,
      recipient_name: params.recipientName,
      role: params.role,
      provider: params.provider,
    });
  },

  /**
   * "Your email is verified" confirmation. OAuth providers confirm the address
   * at sign-in, so Supabase sends no confirmation link for them — this is the
   * honest equivalent: the address on the account is verified, here is proof.
   */
  async emailVerified(params: {
    recipientEmail: string;
    recipientName: string;
    provider: string;
  }): Promise<void> {
    await sendEmail('email_verified', {
      recipient_email: params.recipientEmail,
      recipient_name: params.recipientName,
      provider: params.provider,
    });
  },

  // ─── Support tickets ─────────────────────────────────────────
  // Sent by support staff from the admin desk. Users get the ack from the
  // ticket create flow; the SLA is stated in every message.

  async supportReply(params: {
    recipientEmail: string;
    recipientName: string;
    ticketRef: string;
    subject: string;
    status: string;
  }): Promise<void> {
    await sendEmail('support_reply', {
      recipient_email: params.recipientEmail,
      recipient_name: params.recipientName,
      ticket_ref: params.ticketRef,
      subject: params.subject,
      status: params.status,
    });
  },

  async supportResolved(params: {
    recipientEmail: string;
    recipientName: string;
    ticketRef: string;
    subject: string;
    resolutionNote?: string;
  }): Promise<void> {
    await sendEmail('support_resolved', {
      recipient_email: params.recipientEmail,
      recipient_name: params.recipientName,
      ticket_ref: params.ticketRef,
      subject: params.subject,
      resolution_note: params.resolutionNote,
    });
  },

  // ─── Account ──────────────────────────────────────────────────

  async accountSuspended(params: {
    recipientEmail: string;
    recipientName: string;
    reason?: string;
  }): Promise<void> {
    await sendEmail('account_suspended', {
      recipient_email: params.recipientEmail,
      recipient_name: params.recipientName,
      reason: params.reason,
    });
  },

  // ─── Skills-based courses ─────────────────────────────────────
  // Triggered when a freelancer adds skills to their profile, so the
  // matching skill courses are emailed automatically.

  async skillsCourses(params: {
    recipientEmail: string;
    recipientName: string;
    skills: string[];
  }): Promise<void> {
    await sendEmail('skills_courses', {
      recipient_email: params.recipientEmail,
      recipient_name: params.recipientName,
      skills: params.skills,
    });
  },
};
