#!/usr/bin/env node
/**
 * Live test for workflow reminders + handover data.
 *
 * Uses the real Supabase project and real test users
 * (client.test@mydomain.com / freelancer.test@mydomain.com).
 *
 * Checks:
 *   1. Escrow not funded for 24h → client gets realtime notification + email outbox row.
 *   2. Running the reminder function again does not send a duplicate.
 *   3. Past-due milestone → freelancer gets realtime notification.
 *   4. Delivered milestone with review window closing → client gets realtime notification.
 *   5. Handover data (contract file + invoice) is readable by the contract parties.
 *
 * Usage: node scripts/e2e/workflow-reminders-live.mjs
 */
import { readFileSync, existsSync } from 'fs';
import { randomUUID } from 'crypto';
import { createClient } from '@supabase/supabase-js';

function loadEnv(file) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    if (process.env[m[1]] == null) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}
loadEnv('.env');
loadEnv('.env.local');

const URL = process.env.VITE_SUPABASE_URL;
const ANON = process.env.VITE_SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!URL || !ANON || !SERVICE) throw new Error('Missing Supabase env keys');

const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const client = createClient(URL, ANON, opts);
const freelancer = createClient(URL, ANON, opts);
const admin = createClient(URL, SERVICE, opts);

let passed = 0;
function check(name, ok, extra = '') {
  if (!ok) throw new Error(`FAIL: ${name} ${extra}`);
  passed += 1;
  console.log(`  PASS  ${name}`);
}

function waitFor(label, timeoutMs = 10000) {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  const timer = setTimeout(() => reject(new Error(`Timeout waiting for ${label}`)), timeoutMs);
  return {
    promise,
    done: (value) => {
      clearTimeout(timer);
      resolve(value);
    },
  };
}

const cleanup = { projects: [], contracts: [], reminders: [], outboxKeys: [] };

async function createContract({ clientId, freelancerId, title, status, escrowFunded, createdAt, milestones }) {
  const { data: project, error: pErr } = await admin
    .from('projects')
    .insert({
      client_id: clientId,
      title,
      description: 'Temporary project for the workflow reminder live test.',
      budget_min: 1000,
      budget_max: 1000,
      category: 'Web Development',
      skills_required: ['React'],
      experience_level: 'intermediate',
      status: 'in_progress',
      visibility: 'public',
    })
    .select('id')
    .single();
  if (pErr) throw pErr;
  cleanup.projects.push(project.id);

  const row = {
    project_id: project.id,
    client_id: clientId,
    freelancer_id: freelancerId,
    amount: 1000,
    platform_fee: 50,
    freelancer_amount: 950,
    status,
    escrow_funded: escrowFunded,
    milestones: milestones || [],
  };
  if (createdAt) row.created_at = createdAt;

  const { data: contract, error: cErr } = await admin.from('contracts').insert(row).select('id').single();
  if (cErr) throw cErr;
  cleanup.contracts.push(contract.id);
  return { projectId: project.id, contractId: contract.id };
}

async function main() {
  const { data: cLogin, error: cErr } = await client.auth.signInWithPassword({
    email: 'client.test@mydomain.com',
    password: 'Test@1234',
  });
  if (cErr) throw cErr;
  const { data: fLogin, error: fErr } = await freelancer.auth.signInWithPassword({
    email: 'freelancer.test@mydomain.com',
    password: 'Test@1234',
  });
  if (fErr) throw fErr;
  const clientId = cLogin.user.id;
  const freelancerId = fLogin.user.id;
  const stamp = Date.now();

  // Realtime listeners: client + freelancer notifications (their own sessions).
  const escrowNoteWait = waitFor('client escrow reminder', 15000);
  const reviewNoteWait = waitFor('client review-window reminder', 15000);
  const dueNoteWait = waitFor('freelancer past-due reminder', 15000);

  const clientChannel = client
    .channel(`reminder-client-${stamp}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${clientId}` }, (payload) => {
      const row = payload.new;
      if (row?.title === 'Fund escrow to start work') escrowNoteWait.done(row);
      if (row?.title === 'Review window ends soon') reviewNoteWait.done(row);
    });
  const freelancerChannel = freelancer
    .channel(`reminder-freelancer-${stamp}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${freelancerId}` }, (payload) => {
      const row = payload.new;
      if (row?.title === 'Milestone is past its due date') dueNoteWait.done(row);
    });

  const subscribe = async (ch, label) => {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timeout subscribing ${label}`)), 10000);
      ch.subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          clearTimeout(timer);
          resolve();
        }
      });
    });
  };
  await subscribe(clientChannel, 'client channel');
  await subscribe(freelancerChannel, 'freelancer channel');

  // 1. Contract pending + unfunded for 48 hours.
  const old = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
  const fundCase = await createContract({
    clientId,
    freelancerId,
    title: `Reminder test escrow ${stamp}`,
    status: 'pending',
    escrowFunded: false,
    createdAt: old,
    milestones: [],
  });
  cleanup.outboxKeys.push(`fund_escrow:${fundCase.contractId}`);

  // 2. Milestone past due.
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const dueCase = await createContract({
    clientId,
    freelancerId,
    title: `Reminder test due ${stamp}`,
    status: 'active',
    escrowFunded: true,
    milestones: [{ title: 'Design draft', amount: 1000, status: 'in_progress', due_date: yesterday }],
  });
  cleanup.outboxKeys.push(`milestone_due:${dueCase.contractId}:0:${yesterday.slice(0, 10)}`);

  // 3. Delivered milestone, review window ends in ~1 hour.
  const deliveredAt = new Date(Date.now() - 23 * 60 * 60 * 1000).toISOString();
  const reviewCase = await createContract({
    clientId,
    freelancerId,
    title: `Reminder test review ${stamp}`,
    status: 'active',
    escrowFunded: true,
    milestones: [{ title: 'Final files', amount: 1000, status: 'delivered', delivered_at: deliveredAt }],
  });
  cleanup.outboxKeys.push(`review_window:${reviewCase.contractId}:0`);

  const { data: firstRun, error: runErr } = await admin.rpc('send_workflow_reminders');
  if (runErr) throw runErr;
  check('reminder function ran and sent reminders', Number(firstRun) >= 3, `count=${firstRun}`);

  const escrowNote = await escrowNoteWait.promise;
  check('client gets realtime escrow reminder', escrowNote?.title === 'Fund escrow to start work');

  const dueNote = await dueNoteWait.promise;
  check('freelancer gets realtime past-due reminder', dueNote?.title === 'Milestone is past its due date');

  const reviewNote = await reviewNoteWait.promise;
  check('client gets realtime review-window reminder', reviewNote?.title === 'Review window ends soon');

  const reminderKeys = cleanup.outboxKeys;
  const { data: reminderRows } = await admin
    .from('workflow_reminders')
    .select('reminder_key')
    .in('reminder_key', reminderKeys);
  check('all three reminder keys are recorded', (reminderRows || []).length === 3);

  const { data: outboxRows } = await admin
    .from('email_outbox')
    .select('id, idempotency_key, event')
    .in('idempotency_key', reminderKeys);
  check('email outbox rows are queued for reminders', (outboxRows || []).length === 3);
  check(
    'each reminder queues its own dedicated email event',
    (outboxRows || []).some((r) => r.event === 'escrow_funding_reminder') &&
      (outboxRows || []).some((r) => r.event === 'milestone_due_reminder') &&
      (outboxRows || []).some((r) => r.event === 'review_window_reminder')
  );

  // The deployed email-outbox worker must accept all three new events.
  const { data: cronSetting } = await admin.from('cron_settings').select('value').eq('key', 'cron_secret').maybeSingle();
  const cronSecret = cronSetting?.value ? String(cronSetting.value) : '';
  check('cron secret is available for the worker check', !!cronSecret);
  for (const row of outboxRows || []) {
    const res = await fetch(`${URL}/functions/v1/email-outbox`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cronSecret}` },
      body: JSON.stringify({ outbox_id: row.id }),
    });
    const body = await res.json().catch(() => ({}));
    const { data: fresh } = await admin
      .from('email_outbox')
      .select('status, last_error')
      .eq('id', row.id)
      .maybeSingle();
    const handled =
      res.status === 200 &&
      !String(fresh?.last_error || '').includes('Unhandled event') &&
      (body.event === row.event || body.duplicate === true);
    check(`email-outbox handles ${row.event}`, handled, `status=${res.status} body=${JSON.stringify(body).slice(0, 180)}`);
  }

  // Second run must not duplicate.
  const { data: secondRun, error: runErr2 } = await admin.rpc('send_workflow_reminders');
  if (runErr2) throw runErr2;
  const { data: notesAfter } = await admin
    .from('notifications')
    .select('id, title')
    .eq('user_id', clientId)
    .gte('created_at', new Date(Date.now() - 5 * 60 * 1000).toISOString())
    .eq('title', 'Fund escrow to start work');
  check('second run sends no duplicate reminder', Number(secondRun) === 0 && (notesAfter || []).length === 1, `count=${secondRun}`);

  // 4. Handover data: contract file + invoice readable by both parties.
  const fileName = `handover-${stamp}.pdf`;
  const { error: fileErr } = await admin.from('contract_files').insert({
    contract_id: dueCase.contractId,
    uploaded_by: freelancerId,
    file_name: fileName,
    file_path: `live-test/${fileName}`,
    file_size: 1024,
    file_type: 'application/pdf',
    public_url: `https://example.com/${fileName}`,
    description: 'Live test handover file',
  });
  if (fileErr) throw fileErr;

  const invoiceNumber = `INV-LIVE-${stamp}`;
  const { error: invErr } = await admin.from('invoices').insert({
    invoice_number: invoiceNumber,
    contract_id: dueCase.contractId,
    client_id: clientId,
    freelancer_id: freelancerId,
    project_title: `Reminder test due ${stamp}`,
    subtotal: 1000,
    platform_fee: 50,
    freelancer_amount: 950,
    total: 1000,
    payment_method: 'wallet',
    currency: 'INR',
    status: 'paid',
  });
  if (invErr) throw invErr;

  const { data: clientInvoice } = await client
    .from('invoices')
    .select('invoice_number, total')
    .eq('contract_id', dueCase.contractId)
    .maybeSingle();
  check('client can read the handover invoice', clientInvoice?.invoice_number === invoiceNumber);

  const { data: freelancerInvoice } = await freelancer
    .from('invoices')
    .select('invoice_number, freelancer_amount')
    .eq('contract_id', dueCase.contractId)
    .maybeSingle();
  check('freelancer can read the handover invoice', freelancerInvoice?.freelancer_amount === 950);

  const { data: freelancerFiles } = await freelancer
    .from('contract_files')
    .select('file_name')
    .eq('contract_id', dueCase.contractId);
  check(
    'freelancer can read handover files',
    (freelancerFiles || []).some((f) => f.file_name === fileName)
  );

  const { data: clientFiles, error: clientFilesErr } = await client
    .from('contract_files')
    .select('file_name')
    .eq('contract_id', dueCase.contractId);
  check(
    'client can read handover files',
    (clientFiles || []).some((f) => f.file_name === fileName),
    `rows=${JSON.stringify(clientFiles)} err=${clientFilesErr?.message || ''}`
  );

  await client.removeChannel(clientChannel);
  await freelancer.removeChannel(freelancerChannel);
  console.log(`\nALL WORKFLOW REMINDER CHECKS PASSED (${passed})`);
}

try {
  await main();
} catch (err) {
  console.error(err?.message || err);
  process.exitCode = 1;
} finally {
  try {
    if (cleanup.outboxKeys.length) {
      await admin.from('email_outbox').delete().in('idempotency_key', cleanup.outboxKeys);
    }
    if (cleanup.contracts.length) {
      await admin.from('workflow_reminders').delete().in('contract_id', cleanup.contracts);
      const { data: notes } = await admin
        .from('notifications')
        .select('id, title')
        .in('title', ['Fund escrow to start work', 'Milestone is past its due date', 'Review window ends soon'])
        .gte('created_at', new Date(Date.now() - 10 * 60 * 1000).toISOString());
      if (notes?.length) await admin.from('notifications').delete().in('id', notes.map((n) => n.id));
      await admin.from('contract_files').delete().in('contract_id', cleanup.contracts);
      await admin.from('invoices').delete().in('contract_id', cleanup.contracts);
      await admin.from('contracts').delete().in('id', cleanup.contracts);
    }
    if (cleanup.projects.length) {
      await admin.from('projects').delete().in('id', cleanup.projects);
    }
  } catch (e) {
    console.error('cleanup warning:', e?.message || e);
  }
  process.exit(process.exitCode ?? 0);
}
