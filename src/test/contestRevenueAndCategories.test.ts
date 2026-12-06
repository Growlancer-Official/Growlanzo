import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  CONTEST_GROUPS,
  CONTEST_PLATFORM_FEE_RATE,
  contestClientTotal,
  contestPlatformFee,
  contestPrizePool,
  contestWinnerPayout,
} from '../lib/contests';

const ROOT = path.resolve(__dirname, '../..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const contest = { prize_amount: 5000, second_prize: 2000, third_prize: 1000 };

describe('contest revenue model', () => {
  it('takes the flat 5% out of the prize, never on top of it', () => {
    expect(CONTEST_PLATFORM_FEE_RATE).toBe(0.05);
    expect(contestPrizePool(contest)).toBe(8000);
    expect(contestPlatformFee(contest)).toBe(400);
    // The client funds the pool only; winners are paid 95% of their prize.
    expect(contestClientTotal(contest)).toBe(8000);
    expect(contestWinnerPayout(5000)).toBe(4750);
    expect(contestWinnerPayout(2000)).toBe(1900);
    expect(contestWinnerPayout(1000)).toBe(950);
  });

  it('keeps the freelancer share at 95% and the platform share at 5% of the pool', () => {
    const winners = [5000, 2000, 1000].map(contestWinnerPayout).reduce((a, b) => a + b, 0);
    expect(winners + contestPlatformFee(contest)).toBe(contestPrizePool(contest));
    expect(winners).toBe(7600);
  });

  it('handles contests without second/third prizes', () => {
    const solo = { prize_amount: 1000, second_prize: 0, third_prize: 0 };
    expect(contestPlatformFee(solo)).toBe(50);
    expect(contestClientTotal(solo)).toBe(1000);
    expect(contestWinnerPayout(1000)).toBe(950);
  });

  it('pins the 5/95 split in the database functions, not just the copy', () => {
    const sql = read('supabase/migrations/20271206020000_contest_fee_from_prize.sql');
    // Funding charges the pool only (no fee on top of the prize).
    expect(sql).toContain('v_total := v_pool;');
    // Award withholds 5% per prize and records it as released commission.
    expect(sql).toContain('v_fee := ROUND(v_gross * 0.05 * 100) / 100;');
    expect(sql).toContain('INSERT INTO public.platform_revenue');
  });
});

describe('contest overall categories', () => {
  it('groups every contest type into exactly one overall category', () => {
    const keys = CONTEST_GROUPS.map((group) => group.key).sort();
    expect(keys).toEqual(['design', 'development', 'marketing', 'other', 'writing']);
  });

  it('lists sub-categories for each overall category', () => {
    for (const group of CONTEST_GROUPS) {
      expect(group.categories.length).toBeGreaterThan(0);
      expect(group.label.length).toBeGreaterThan(0);
    }
  });

  it('does not list a contest whose deadline has passed', () => {
    const src = read('src/lib/contests.ts');
    // `status` stays active until the client closes entries; the board must filter
    // on the deadline as well or it advertises a closed contest as live.
    expect(src).toContain(".gt('end_date', new Date().toISOString())");
  });

  it('pins a new contest deadline to the end of the chosen day', () => {
    const page = read('src/pages/ClientContestCreatePage.tsx');
    expect(page).toContain('T23:59:59');
    expect(page).not.toMatch(/end_date: new Date\(formData\.end_date\)/);
  });

  it('enforces the entry cap and deadline in the database', () => {
    const sql = read('supabase/migrations/20271206010000_contest_capacity_guard.sql');
    expect(sql).toContain('FOR UPDATE');
    expect(sql).toContain('Contest entry limit reached');
    expect(sql).toContain('BEFORE INSERT ON public.contest_submissions');
    expect(sql).toContain('REVOKE ALL ON FUNCTION public.enforce_contest_entry_capacity()');
  });

  it('shows live contests on the homepage', () => {
    expect(read('src/pages/HomePage.tsx')).toContain('<HomeContestsSection');
    const section = read('src/components/HomeContestsSection.tsx');
    expect(section).toContain('getActiveContests');
    expect(section).toContain('to="/contests"');
  });

  it('public and dashboard boards group by the overall category', () => {
    const publicPage = read('src/pages/ContestsPage.tsx');
    const dashboardPage = read('src/pages/dashboard/ContestsDashboardPage.tsx');
    for (const page of [publicPage, dashboardPage]) {
      expect(page).toContain('CONTEST_GROUPS');
      expect(page).toContain("contest.contest_type === group.key");
    }
  });

  it('lets the owner close entries so a funded prize can actually be awarded', () => {
    const page = read('src/pages/ContestDetailPage.tsx');
    // The judging panel only renders for status === 'judging'; without an owner
    // action the prize stayed in escrow forever.
    expect(page).toContain("updateContest(contestId, { status: 'judging' })");
    expect(page).toContain('Close entries & start judging');
    expect(page).toContain("contest.status === 'judging' && contest.prize_funded");
  });

  it('states the same 95/5 split on every contest surface', () => {
    expect(read('src/pages/ContestsPage.tsx')).toContain('Winner keeps 95%');
    expect(read('src/pages/ContestDetailPage.tsx')).toContain('Winners keep 95% of the prize');
    expect(read('src/pages/ClientContestCreatePage.tsx')).toContain('contestClientTotal(preview)');
    expect(read('src/components/HomeContestsSection.tsx')).toContain('Winners keep 95% of every prize');
    // No surface may promise the winner 100% or charge the client on top.
    for (const file of [
      'src/pages/ContestsPage.tsx',
      'src/pages/ContestDetailPage.tsx',
      'src/pages/ClientContestCreatePage.tsx',
      'src/components/HomeContestsSection.tsx',
    ]) {
      const src = read(file);
      expect(src).not.toContain('Winners keep 100%');
      expect(src).not.toContain('paid by the client on top');
    }
  });
});

describe('contest result surfaces', () => {
  it('filters certificates with ->> so the json filter actually matches', () => {
    // `metadata->contest_id` returns json; eq against a string never matched and the
    // winner-certificate card rendered empty even though the row existed.
    expect(read('src/lib/contests.ts')).toContain("filter('metadata->>contest_id', 'eq', contestId)");
  });

  it('does not show a countdown on a finished contest', () => {
    const page = read('src/pages/ContestDetailPage.tsx');
    expect(page).toContain("contest.status === 'completed'");
    expect(page).toContain("'Completed'");
  });
});

describe('support timing copy stays honest', () => {
  it('footer no longer promises 24 hours or 15 days', () => {
    const footer = read('src/components/SiteFooter.tsx');
    expect(footer).not.toMatch(/within 24 hours/i);
    expect(footer).not.toMatch(/15 days/i);
    expect(footer).toContain('replies in seconds');
  });

  it('support page does not promise a business-day human SLA', () => {
    const page = read('src/pages/dashboard/SupportTicketsPage.tsx');
    expect(page).not.toMatch(/2 business days/i);
    expect(page).not.toMatch(/12 business hours/i);
    expect(page).toContain('answers in seconds');
  });
});
