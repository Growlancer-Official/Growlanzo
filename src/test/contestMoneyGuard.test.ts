import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const MIGRATION = 'supabase/migrations/20271207000000_contest_money_guard.sql';
const sql = read(MIGRATION);

/**
 * Production proof (2026-12-06): a throwaway client created a ₹100 contest and
 * PATCHed `prize_amount=1000000, prize_funded=true, escrow_amount=1` straight
 * through PostgREST (HTTP 200). `award_contest_prizes` paid 95% of
 * `prize_amount`, so that row would have minted ~₹9.5 lakh from a ₹1 escrow.
 * These assertions pin the guard so the hole cannot come back silently.
 */
describe('contest money guard (P0)', () => {
  it('guards contests on INSERT, UPDATE and DELETE', () => {
    expect(sql).toContain('CREATE TRIGGER trg_guard_contest_money_update');
    expect(sql).toContain('CREATE TRIGGER trg_guard_contest_money_insert');
    expect(sql).toContain('CREATE TRIGGER trg_guard_contest_money_delete');
    expect(sql).toContain('EXECUTE FUNCTION public.guard_contest_money_columns()');
  });

  it('is SECURITY INVOKER so it can see the calling role', () => {
    // A SECURITY DEFINER trigger would run as its owner and `current_user`
    // would never be anon/authenticated — the guard would silently never fire.
    const fn = sql.slice(
      sql.indexOf('CREATE OR REPLACE FUNCTION public.guard_contest_money_columns()'),
      sql.indexOf('REVOKE ALL ON FUNCTION public.guard_contest_money_columns()'),
    );
    expect(fn.slice(0, 300)).not.toContain('SECURITY DEFINER');
    expect(fn).toContain('RETURNS TRIGGER');
    expect(fn).toContain("IF current_user NOT IN ('anon', 'authenticated')");
  });

  it('freezes funding, payout and the funded prize pool', () => {
    expect(sql).toContain("RAISE EXCEPTION 'Contest funding and payout fields are managed by the platform'");
    expect(sql).toContain("RAISE EXCEPTION 'The prize pool cannot change after it is funded'");
    expect(sql).toContain("RAISE EXCEPTION 'A funded contest cannot be deleted");
    expect(sql).toContain("RAISE EXCEPTION 'Use cancel_funded_contest so the escrowed prize is refunded'");
  });

  it('blocks entrants from setting their own result', () => {
    expect(sql).toContain('trg_guard_contest_submission_columns');
    expect(sql).toContain("RAISE EXCEPTION 'Entry result fields are managed by the platform'");
  });

  it('awards from the escrow, requires a 1st place and refunds unclaimed places', () => {
    expect(sql).toContain("'A 1st place winner is required'");
    expect(sql).toContain("'Escrowed prize does not cover the advertised prizes'");
    expect(sql).toContain("'Contest prize refund (unawarded places)'");
    expect(sql).toContain('v_leftover := ROUND((v_escrow - v_gross_total) * 100) / 100;');
    // Escrow is emptied once released, so it can never be paid twice.
    expect(sql).toContain('prize_released_at = NOW(), escrow_amount = 0');
  });

  it('offers a funded exit that refunds the whole escrow', () => {
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.cancel_funded_contest(p_contest_id uuid)');
    expect(sql).toContain("'Contest cancelled — prize refunded'");
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon/);
  });

  it('generates certificate links from one DB origin, and repairs the old ones', () => {
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.site_origin()');
    expect(sql).toContain("public.site_origin() || '/verify-certificate/' || v_code");
    expect(sql).toContain('growlancer\\.vercel\\.app/verify-certificate/');
  });

  it('closes the last public document bucket', () => {
    expect(sql).toContain("UPDATE storage.buckets SET public = false WHERE id = 'certificate_documents'");
  });
});

describe('client-side contest edits', () => {
  const service = read('src/lib/contests.ts');

  it('never sends money or payout columns from updateContest', () => {
    expect(service).toContain("const EDITABLE = ['title', 'description', 'category', 'skills_required', 'contest_type', 'end_date', 'max_submissions', 'status']");
    expect(service).not.toContain('update({ ...updates, updated_at');
    expect(service).toContain("'cancel_funded_contest'");
  });

  it('offers cancel-and-refund instead of delete for a funded contest', () => {
    const page = read('src/pages/ClientContestsPage.tsx');
    expect(page).toContain('handleCancelContest');
    expect(page).toContain('contestToDelete?.prize_funded');
    expect(page).toContain('Cancel Contest & Refund');
  });

  it('tells the owner that unclaimed places are refunded', () => {
    const page = read('src/pages/ContestDetailPage.tsx');
    expect(page).toContain('Any place you leave empty is refunded to your wallet');
    expect(page).toContain('Cancel contest &amp; refund');
  });
});
