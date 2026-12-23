#!/usr/bin/env node
/**
 * Live test for the visibility rule + shortlist tracking.
 *
 * Uses the real Supabase project and the real test users
 * (client.test@mydomain.com / freelancer.test@mydomain.com).
 *
 * Checks:
 *   1. Open public project is readable by anon.
 *   2. Freelancer gets the new-proposal realtime event and can apply.
 *   3. Client shortlists the proposal (realtime UPDATE reaches freelancer).
 *   4. Ongoing project (in_progress) is hidden from anon.
 *   5. Completed public project is readable by anon (public proof).
 *   6. Cancelled project is hidden from anon.
 *
 * Usage: node scripts/e2e/project-visibility-live.mjs
 */
import { readFileSync, existsSync } from 'fs';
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
const anon = createClient(URL, ANON, opts);
const client = createClient(URL, ANON, opts);
const freelancer = createClient(URL, ANON, opts);
const admin = createClient(URL, SERVICE, opts);

let passed = 0;
function check(name, ok, extra = '') {
  if (!ok) throw new Error(`FAIL: ${name} ${extra}`);
  passed += 1;
  console.log(`  PASS  ${name}`);
}

function waitFor(label, timeoutMs = 8000) {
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

let projectId = null;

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

  // 1. Client posts an open public project.
  const stamp = Date.now();
  const { data: project, error: pErr } = await client
    .from('projects')
    .insert({
      client_id: clientId,
      title: `Live visibility test ${stamp}`,
      description: 'Temporary project for the visibility live test.',
      budget_min: 1000,
      budget_max: 1000,
      category: 'Web Development',
      skills_required: ['React'],
      experience_level: 'intermediate',
      status: 'open',
      visibility: 'public',
    })
    .select()
    .single();
  if (pErr) throw pErr;
  projectId = project.id;

  const { data: anonOpen } = await anon.from('projects').select('id').eq('id', projectId).maybeSingle();
  check('open public project is readable by anon', !!anonOpen);

  // 2. Realtime: freelancer watches new proposals for this project.
  const insertSeen = waitFor('proposal INSERT realtime event');
  const proposalChannel = freelancer
    .channel(`live-test-proposals-${stamp}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'proposals', filter: `project_id=eq.${projectId}` },
      (payload) => {
        if (payload.eventType === 'INSERT') insertSeen.done(payload.new);
        if (payload.eventType === 'UPDATE' && payload.new?.status === 'shortlisted') updateSeen.done(payload.new);
      }
    );
  const updateSeen = waitFor('proposal UPDATE realtime event');
  await new Promise((resolve) => {
    proposalChannel.subscribe((status) => {
      if (status === 'SUBSCRIBED') resolve();
    });
  });

  const { data: proposal, error: prErr } = await freelancer
    .from('proposals')
    .insert({
      project_id: projectId,
      freelancer_id: freelancerId,
      proposed_rate: 1000,
      rate_type: 'fixed',
      message: 'Live test proposal',
      estimated_duration: 3,
      status: 'pending',
      application_type: 'standard',
    })
    .select()
    .single();
  if (prErr) throw prErr;
  const insertEvent = await insertSeen.promise;
  check('freelancer proposal INSERT reaches realtime', insertEvent?.id === proposal.id);

  // 3. Client shortlists the proposal; freelancer hears the realtime UPDATE.
  const { error: shortErr } = await client
    .from('proposals')
    .update({ status: 'shortlisted', updated_at: new Date().toISOString() })
    .eq('id', proposal.id);
  if (shortErr) throw shortErr;

  const updateEvent = await updateSeen.promise;
  check('client can shortlist and freelancer gets realtime UPDATE', updateEvent?.status === 'shortlisted');

  const { data: freshProposal } = await freelancer
    .from('proposals')
    .select('status')
    .eq('id', proposal.id)
    .maybeSingle();
  check('freelancer sees shortlisted status', freshProposal?.status === 'shortlisted');

  await freelancer.removeChannel(proposalChannel);

  // 4. Ongoing project is hidden from anon.
  const { error: ongoingErr } = await client
    .from('projects')
    .update({ status: 'in_progress', updated_at: new Date().toISOString() })
    .eq('id', projectId);
  if (ongoingErr) throw ongoingErr;

  const { data: anonOngoing } = await anon.from('projects').select('id').eq('id', projectId).maybeSingle();
  check('ongoing project is hidden from anon', !anonOngoing);

  const { data: freelancerView } = await freelancer.from('projects').select('id').eq('id', projectId).maybeSingle();
  check('applicant freelancer can still see the project', !!freelancerView);

  // 5. Completed project is public read-only proof.
  const { error: doneErr } = await client
    .from('projects')
    .update({ status: 'completed', updated_at: new Date().toISOString() })
    .eq('id', projectId);
  if (doneErr) throw doneErr;

  const { data: anonDone } = await anon
    .from('projects')
    .select('id, title, status, visibility')
    .eq('id', projectId)
    .maybeSingle();
  check('completed public project is readable by anon', anonDone?.status === 'completed');

  const { data: anonCompletedList } = await anon
    .from('projects')
    .select('id')
    .eq('status', 'completed')
    .eq('visibility', 'public')
    .eq('id', projectId);
  check('completed project appears in the public completed list', (anonCompletedList || []).length === 1);

  // 6. Cancelled project stays private.
  const { error: cancelErr } = await client
    .from('projects')
    .update({ status: 'cancelled', updated_at: new Date().toISOString() })
    .eq('id', projectId);
  if (cancelErr) throw cancelErr;
  const { data: anonCancelled } = await anon.from('projects').select('id').eq('id', projectId).maybeSingle();
  check('cancelled project is hidden from anon', !anonCancelled);

  console.log(`\nALL LIVE CHECKS PASSED (${passed})`);
}

try {
  await main();
} catch (err) {
  console.error(err?.message || err);
  process.exitCode = 1;
} finally {
  if (projectId) {
    await admin.from('proposals').delete().eq('project_id', projectId);
    await admin.from('projects').delete().eq('id', projectId);
  }
}
