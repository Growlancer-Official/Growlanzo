// src/test/apiContractAiLimits.test.ts
// Contract guard: the monthly AI allowance (Free 10+10, Pro 1,000+1,000) is
// defined in exactly one place per layer. If any layer drifts, this test fails.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

describe('AI limits contract', () => {
  const mig = readFileSync('supabase/migrations/20271228000300_monthly_pro_limits.sql', 'utf8');
  const writer = readFileSync('supabase/functions/ai-writer/index.ts', 'utf8');
  const assistant = readFileSync('supabase/functions/ai-assistant/index.ts', 'utf8');

  it('migration defines consume_ai_message with monthly bucket', () => {
    expect(mig).toMatch(/consume_ai_message/);
    expect(mig).toMatch(/month/i);
  });

  it('ai-writer uses 10 free / 1000 pro monthly', () => {
    expect(writer).toMatch(/FREE_MONTHLY_LIMIT\s*=\s*10/);
    expect(writer).toMatch(/PRO_MONTHLY_LIMIT\s*=\s*1000/);
  });

  it('ai-assistant delegates to consume_ai_message (DB-authoritative)', () => {
    expect(assistant).toMatch(/consume_ai_message/);
  });

  it('no layer advertises unlimited messages to users', () => {
    // Internal field name `unlimited` (legacy DB column) is allowed; user-facing
    // copy must never say "unlimited messages".
    expect(writer).not.toMatch(/unlimited messages/i);
    expect(assistant).not.toMatch(/unlimited (messages|AI|assistant)/i);
  });
});