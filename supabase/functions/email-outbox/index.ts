// email-outbox — durable lifecycle email worker
//
// pg_cron → public.process_email_outbox() → pg_net posts one outbox row here.
// The database triggers decide WHAT happened; this function decides WHO reads
// it and sends through the one shared pipeline (sender routing, idempotency,
// email_logs audit, retries).
//
// Handled events:
//   proposal_received   → the client who owns the project
//   proposal_accepted   → the freelancer who was hired
//   proposal_rejected   → the freelancer who was not selected
//   review_received     → the freelancer or client who was reviewed
//   dispute_opened      → both parties
//   dispute_resolved    → both parties
//   milestone_released  → the freelancer whose milestone paid out
//   project_completed   → the hired freelancer
//   escrow_funding_reminder / milestone_due_reminder / review_window_reminder
//                       → workflow reminders (cron already wrote the in-app row)
//
// Recipients are resolved from the database, never from the request body, and
// only pg_cron holds the secret. A row is marked sent/failed/skipped so a
// failure is visible instead of silent.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { sendTransactionalEmail } from '../_shared/emailService.ts'
import type { EmailEventKey, EmailData } from '../_shared/emailTemplates.ts'

const HANDLED: Record<string, { notifType: string }> = {
  project_created: { notifType: 'contract' },
  project_invitation: { notifType: 'invite' },
  proposal_submitted: { notifType: 'proposal' },
  proposal_received: { notifType: 'proposal' },
  proposal_accepted: { notifType: 'proposal' },
  proposal_rejected: { notifType: 'proposal' },
  escrow_funded: { notifType: 'escrow' },
  project_started: { notifType: 'contract' },
  review_request: { notifType: 'review' },
  review_received: { notifType: 'review' },
  dispute_opened: { notifType: 'dispute' },
  dispute_resolved: { notifType: 'dispute' },
  milestone_update: { notifType: 'milestone' },
  milestone_released: { notifType: 'milestone' },
  project_completed: { notifType: 'contract' },
  escrow_funding_reminder: { notifType: 'reminder' },
  milestone_due_reminder: { notifType: 'reminder' },
  review_window_reminder: { notifType: 'reminder' },
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const admin = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    { auth: { persistSession: false } },
  )

  // 🔐 Only pg_cron (via pg_net) may call this. The env secret and the DB row
  // are both accepted, so a one-sided rotation cannot stop every lifecycle
  // email without anyone noticing.
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  let authorized = !!token && token === (Deno.env.get('CRON_SECRET') ?? '')
  if (!authorized && token) {
    const { data } = await admin.from('cron_settings').select('value').eq('key', 'cron_secret').maybeSingle()
    authorized = !!data?.value && token === String(data.value)
  }
  if (!authorized) return json({ error: 'Unauthorized' }, 401)

  const body = await req.json().catch(() => ({}))
  const outboxId = typeof body?.outbox_id === 'string' ? body.outbox_id : ''
  if (!outboxId) return json({ error: 'outbox_id is required' }, 400)

  const { data: row, error: rowError } = await admin
    .from('email_outbox')
    .select('id, event, recipient_id, payload, idempotency_key, status, attempts')
    .eq('id', outboxId)
    .maybeSingle()

  if (rowError) return json({ error: rowError.message }, 500)
  if (!row) return json({ error: 'Outbox row not found' }, 404)
  if (row.status === 'sent' || row.status === 'skipped') {
    return json({ ok: true, status: row.status, duplicate: true })
  }

  const meta = HANDLED[row.event]
  if (!meta) {
    await admin.from('email_outbox')
      .update({ status: 'skipped', last_error: `Unhandled event ${row.event}`, sent_at: new Date().toISOString() })
      .eq('id', row.id)
    return json({ ok: false, status: 'skipped', error: 'Unhandled event' })
  }

  // Recipient identity + display name, resolved server-side only.
  const [{ data: priv }, { data: pub }] = await Promise.all([
    admin.from('profiles_private').select('email').eq('id', row.recipient_id).maybeSingle(),
    admin.from('profiles').select('name, role').eq('id', row.recipient_id).maybeSingle(),
  ])
  const email = String(priv?.email ?? '').trim()
  const name = String(pub?.name ?? 'there')
  if (!email) {
    await admin.from('email_outbox')
      .update({ status: 'failed', last_error: 'Recipient has no email address', sent_at: new Date().toISOString() })
      .eq('id', row.id)
    return json({ ok: false, status: 'failed', error: 'Recipient has no email address' })
  }

  const payload = (row.payload ?? {}) as Record<string, unknown>
  const data: EmailData = { name }

  // Enrich the payload with names and titles the template needs, from the DB.
  if (row.event === 'project_created') {
    Object.assign(data, {
      project_id: payload.project_id,
      project_title: payload.project_title,
      budget: payload.budget,
      status: payload.status ?? 'Open',
    })
  } else if (row.event === 'project_invitation') {
    const { data: client } = await admin.from('profiles').select('name').eq('id', payload.client_id).maybeSingle()
    Object.assign(data, {
      project_id: payload.project_id,
      project_title: payload.project_title,
      client_name: client?.name ?? 'A client',
      budget: payload.budget,
    })
  } else if (row.event === 'proposal_submitted') {
    Object.assign(data, {
      project_id: payload.project_id,
      project_title: payload.project_title,
      bid_amount: payload.bid_amount,
    })
  } else if (row.event === 'proposal_received') {
    const { data: freelancer } = await admin.from('profiles').select('name').eq('id', payload.freelancer_id).maybeSingle()
    Object.assign(data, {
      project_id: payload.project_id,
      project_title: payload.project_title,
      freelancer_name: freelancer?.name ?? 'A freelancer',
      bid_amount: payload.bid_amount,
    })
  } else if (row.event === 'proposal_accepted' || row.event === 'proposal_rejected') {
    const { data: client } = await admin.from('profiles').select('name').eq('id', payload.client_id).maybeSingle()
    Object.assign(data, {
      project_title: payload.project_title,
      client_name: client?.name ?? 'The client',
      proposal_id: payload.proposal_id,
      project_id: payload.project_id,
    })
  } else if (row.event === 'review_received') {
    let projectTitle = 'your project'
    if (payload.contract_id) {
      const { data: contract } = await admin
        .from('contracts')
        .select('project_id, projects(title)')
        .eq('id', payload.contract_id)
        .maybeSingle()
      const embedded = (contract as { projects?: { title?: string } | null } | null)?.projects
      if (embedded?.title) projectTitle = embedded.title
    }
    Object.assign(data, { rating: payload.rating, project_title: projectTitle, contract_id: payload.contract_id })
  } else if (row.event === 'dispute_opened' || row.event === 'dispute_resolved') {
    Object.assign(data, {
      dispute_id: payload.dispute_id,
      contract_id: payload.contract_id,
      reason: payload.reason,
      role: payload.role ?? pub?.role ?? 'freelancer',
      resolution: payload.resolution,
      outcome: payload.outcome,
    })
  } else if (row.event === 'milestone_released' || row.event === 'project_completed') {
    Object.assign(data, {
      project_id: payload.project_id,
      project_title: payload.project_title,
      milestone_id: payload.milestone_id,
      milestone_title: payload.milestone_title,
      contract_id: payload.contract_id,
      amount: payload.amount,
    })
  } else if (row.event === 'escrow_funding_reminder') {
    Object.assign(data, {
      project_id: payload.project_id,
      project_title: payload.project_title,
      contract_id: payload.contract_id,
      amount: payload.amount,
    })
  } else if (row.event === 'milestone_due_reminder') {
    Object.assign(data, {
      project_id: payload.project_id,
      project_title: payload.project_title,
      contract_id: payload.contract_id,
      milestone_title: payload.milestone_title,
      due_date: payload.due_date,
      amount: payload.amount,
    })
  } else if (row.event === 'review_window_reminder') {
    Object.assign(data, {
      project_id: payload.project_id,
      project_title: payload.project_title,
      contract_id: payload.contract_id,
      milestone_title: payload.milestone_title,
      window_ends: payload.window_ends,
      amount: payload.amount,
    })
  } else if (row.event === 'milestone_update') {
    Object.assign(data, {
      project_id: payload.project_id,
      project_title: payload.project_title,
      milestone_id: payload.milestone_id,
      milestone_title: payload.milestone_title,
      contract_id: payload.contract_id,
      status: payload.status,
      amount: payload.amount,
    })
  } else if (row.event === 'escrow_funded' || row.event === 'project_started') {
    Object.assign(data, {
      project_id: payload.project_id,
      project_title: payload.project_title,
      contract_id: payload.contract_id,
      amount: payload.amount,
    })
  } else if (row.event === 'review_request') {
    Object.assign(data, {
      project_id: payload.project_id,
      project_title: payload.project_title,
      contract_id: payload.contract_id,
    })
  }

  // Dispute-opened in-app notification. The browser may already have emailed
  // the other party (so the outbox email is a duplicate), and the email result
  // must not decide whether the bell gets a row. Insert it once per outbox row
  // and link it to the real dispute with the right role-based URL.
  const mirrorDisputeOpened = async () => {
    if (row.event !== 'dispute_opened') return;
    const { data: already } = await admin
      .from('notifications')
      .select('id')
      .eq('user_id', row.recipient_id)
      .eq('type', 'dispute')
      .contains('metadata', { outbox_id: row.id })
      .maybeSingle();
    if (already) return;
    const role = String(payload.role ?? pub?.role ?? 'freelancer');
    const reason = String(payload.reason ?? '').trim();
    const { error: notifError } = await admin.from('notifications').insert({
      user_id: row.recipient_id,
      type: meta.notifType,
      title: 'A dispute was opened',
      message: reason
        ? `Reason: ${reason} — see the details in your dashboard.`
        : 'A dispute was opened on your contract — see the details in your dashboard.',
      action_url: role === 'client' ? '/client/contracts' : '/dashboard/contracts',
      metadata: { event: row.event, outbox_id: row.id, dispute_id: payload.dispute_id },
    });
    if (notifError) console.error('[email-outbox] dispute in-app notification failed:', notifError.message);
  };

  // The app may have already sent this one from the browser. Same event, same
  // recipient, same reference inside 24h means it is a duplicate.
  const referenceKeys = ['proposal_id', 'review_id', 'dispute_id', 'milestone_id', 'project_id'] as const
  const reference = referenceKeys.map((k) => payload[k]).find((v) => typeof v === 'string') as string | undefined
  if (reference) {
    const { data: existing } = await admin
      .from('email_logs')
      .select('id, metadata')
      .eq('event_type', row.event)
      .eq('recipient_email', email)
      .gte('created_at', new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())
      .order('created_at', { ascending: false })
      .limit(20)
    const duplicate = (existing ?? []).some((log) =>
      referenceKeys.some((k) => (log.metadata as Record<string, unknown> | null)?.[k] === reference),
    )
    if (duplicate) {
      await admin.from('email_outbox')
        .update({ status: 'skipped', last_error: 'Already emailed by the app', sent_at: new Date().toISOString() })
        .eq('id', row.id)
      if (row.event === 'dispute_opened') await mirrorDisputeOpened();
      return json({ ok: true, status: 'skipped', duplicate: true })
    }
  }

  const outcome = await sendTransactionalEmail({
    event: row.event as EmailEventKey,
    to: email,
    recipientName: name,
    recipientUserId: row.recipient_id,
    data,
    idempotencyKey: row.idempotency_key,
    metadata: { source: 'email_outbox', outbox_id: row.id, ...(reference ? { reference } : {}) },
  })

  const finalStatus = outcome.ok ? 'sent' : outcome.skipped ? 'skipped' : 'failed'
  await admin.from('email_outbox')
    .update({
      status: finalStatus,
      last_error: outcome.error ?? null,
      sent_at: new Date().toISOString(),
    })
    .eq('id', row.id)

  // In-app mirror, so the bell matches the inbox. Its failure must never
  // change the email result. Workflow reminders already wrote their own
  // in-app notification in the cron function, so skip the mirror for them.
  // A resolved dispute already gets its in-app rows from admin_decide_dispute
  // (_refund_notify), so mirroring the email again would create duplicates.
  if (row.event === 'dispute_opened') {
    await mirrorDisputeOpened();
  } else if (outcome.ok && !row.event.endsWith('_reminder') && row.event !== 'dispute_resolved') {
    const title =
      row.event === 'project_created' ? 'Project published'
      : row.event === 'project_invitation' ? 'You have a project invitation'
      : row.event === 'proposal_submitted' ? 'Proposal sent'
      : row.event === 'proposal_received' ? 'New proposal received'
      : row.event === 'proposal_accepted' ? 'Proposal accepted'
      : row.event === 'proposal_rejected' ? 'Proposal not selected'
      : row.event === 'escrow_funded' ? 'Escrow funded — you can start'
      : row.event === 'project_started' ? 'Project started'
      : row.event === 'review_request' ? 'Leave a review'
      : row.event === 'review_received' ? 'New review received'
      : row.event === 'milestone_update' ? 'Milestone update'
      : row.event === 'milestone_released' ? 'Milestone payment released'
      : 'Project completed'
    const actionUrl =
      row.event === 'project_invitation' ? '/dashboard/invites'
      : row.event.startsWith('proposal') ? '/dashboard/proposals'
      : row.event === 'review_request' || row.event === 'review_received' ? '/dashboard/reviews'
      : row.event === 'project_created' ? '/dashboard/client/projects'
      : '/dashboard/contracts'
    const { error: notifError } = await admin.from('notifications').insert({
      user_id: row.recipient_id,
      type: meta.notifType,
      title,
      message: `${String(data.project_title ?? 'Your project')} — see the details in your dashboard.`,
      metadata: { event: row.event, outbox_id: row.id },
      action_url: actionUrl,
    })
    if (notifError) console.error('[email-outbox] in-app notification failed:', notifError.message)
  }

  return json({ ok: outcome.ok, status: finalStatus, event: row.event })
})
