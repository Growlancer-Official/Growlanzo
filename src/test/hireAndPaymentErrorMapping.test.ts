import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Two regressions this locks, both found in the 2026-12-07 audit:
 *
 * 1. `hireFreelancerFromProposal` used to fall back to
 *    `contractsService.createFromProposal` when the escrow RPC failed. That
 *    fallback inserts `contracts` + `escrow` from the browser, and neither table
 *    has an INSERT policy, so it could only ever fail — while hiding the real
 *    RPC error. There must be exactly one hire path: the server-side RPC.
 *
 * 2. The razorpay edge function's catch-all reported every error as 500 with the
 *    raw message, including "Unauthorized…" and "Invalid payment signature".
 *    Authorization refusals must be 403, bad signatures/known refusals 400, and
 *    unexpected internals a generic 500 — never the raw text.
 */
const THIS_FILE = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(THIS_FILE), '../..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('hire has a single server-side path', () => {
  const src = read('src/lib/workflowService.ts');

  it('never falls back to the client-side contract writer', () => {
    expect(src).not.toContain('createFromProposal');
    expect(src).not.toContain('contractsService');
  });

  it('still goes through the escrow RPC', () => {
    expect(src).toContain('dbFunctions.createContractWithEscrow');
  });

  it('surfaces the RPC error instead of swallowing it', () => {
    expect(src).toContain("error.message || 'Failed to create contract'");
    expect(src).not.toMatch(/catch\s*\{\s*\}/);
  });
});

describe('razorpay error mapping is classified and non-leaking', () => {
  const src = read('supabase/functions/razorpay/index.ts');

  it('maps an authorization refusal to 403', () => {
    expect(src).toContain("const forbidden = message.startsWith('Unauthorized')");
    expect(src).toContain('forbidden ? 403');
  });

  it('maps a bad payment signature to 400', () => {
    expect(src).toContain("message.startsWith('Invalid payment signature')");
    expect(src).toContain('badSignature || knownRefusal ? 400');
  });

  it('never returns an unknown internal message to the browser', () => {
    expect(src).toContain("'Payment service error'");
    expect(src).toContain('console.error(\'Razorpay function error:\', message)');
  });

  it('no longer answers a flat 500 with the raw error', () => {
    expect(src).not.toContain(
      "error: error instanceof Error ? error.message : 'Unknown error'",
    );
  });
});
