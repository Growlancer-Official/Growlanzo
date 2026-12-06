import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  CONTEST_GROUPS,
  CONTEST_PLATFORM_FEE_RATE,
  contestClientTotal,
  contestPlatformFee,
  contestPrizePool,
} from '../lib/contests';

const ROOT = path.resolve(__dirname, '../..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const contest = { prize_amount: 5000, second_prize: 2000, third_prize: 1000 };

describe('contest revenue model', () => {
  it('charges a 5% platform fee on the prize pool, on top of the prize', () => {
    expect(CONTEST_PLATFORM_FEE_RATE).toBe(0.05);
    expect(contestPrizePool(contest)).toBe(8000);
    expect(contestPlatformFee(contest)).toBe(400);
    expect(contestClientTotal(contest)).toBe(8400);
  });

  it('never takes the fee out of the winner prize', () => {
    // The freelancer receives prizePool; the client pays clientTotal.
    expect(contestClientTotal(contest) - contestPrizePool(contest)).toBe(contestPlatformFee(contest));
  });

  it('handles contests without second/third prizes', () => {
    const solo = { prize_amount: 1000, second_prize: 0, third_prize: 0 };
    expect(contestPlatformFee(solo)).toBe(50);
    expect(contestClientTotal(solo)).toBe(1050);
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

  it('shows the fee and who pays it on the public board and contest page', () => {
    expect(read('src/pages/ContestsPage.tsx')).toContain('contestPlatformFee(contest)');
    expect(read('src/pages/ContestDetailPage.tsx')).toContain('Winners keep 100% of the prize');
    expect(read('src/pages/ClientContestCreatePage.tsx')).toContain('contestClientTotal(preview)');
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
