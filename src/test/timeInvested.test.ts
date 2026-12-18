import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  activityForPath,
  formatInvestedTime,
  nextTimeMilestone,
  encouragementFor,
} from '../lib/growlanzoTime';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');

describe('Time Invested activity mapping is shared by both roles', () => {
  it('maps freelancer and client routes to the same activity keys', () => {
    expect(activityForPath('/dashboard/feed')).toBe('work');
    expect(activityForPath('/client/projects')).toBe('work');
    expect(activityForPath('/dashboard/contracts')).toBe('delivery');
    expect(activityForPath('/client/workspace/123')).toBe('delivery');
    expect(activityForPath('/dashboard/courses/abc')).toBe('learning');
    expect(activityForPath('/client/contests')).toBe('learning');
    expect(activityForPath('/dashboard/wallet')).toBe('money');
    expect(activityForPath('/client/payments')).toBe('money');
    expect(activityForPath('/dashboard/support')).toBe('support');
    expect(activityForPath('/client/settings')).toBe('support');
    expect(activityForPath('/unknown/page')).toBe('other');
  });

  it('does not drop a route with a query string', () => {
    expect(activityForPath('/dashboard/feed?search=logo')).toBe('work');
  });
});

describe('Time Invested formatting and milestones', () => {
  it('formats seconds into readable durations', () => {
    expect(formatInvestedTime(0)).toBe('0s');
    expect(formatInvestedTime(90)).toBe('1m');
    expect(formatInvestedTime(3660)).toBe('1h 1m');
    expect(formatInvestedTime(90000)).toBe('1d 1h');
  });

  it('returns the next milestone and bounded progress', () => {
    expect(nextTimeMilestone(0)).toEqual({ nextHours: 1, progressPct: 0 });
    expect(nextTimeMilestone(30 * 60).nextHours).toBe(1);
    expect(nextTimeMilestone(30 * 60).progressPct).toBe(50);
    expect(nextTimeMilestone(2000 * 3600)).toEqual({ nextHours: null, progressPct: 100 });
  });

  it('gives role-appropriate encouragement from real hours', () => {
    expect(encouragementFor('freelancer', 60)).toContain('just getting started');
    expect(encouragementFor('client', 2 * 3600)).toContain('hire faster');
  });
});

describe('Time Invested backend is private and server-clamped', () => {
  const sql = read('supabase/migrations/20271234000000_platform_time_invested.sql');

  it('enables RLS with own-row read/delete policies only', () => {
    expect(sql).toContain('ALTER TABLE public.platform_time_logs ENABLE ROW LEVEL SECURITY;');
    expect(sql).toContain('USING (auth.uid() = user_id)');
    expect(sql).not.toMatch(/FOR INSERT/);
  });

  it('clamps each flush to 5 minutes and derives the user from auth.uid()', () => {
    expect(sql).toContain('v_uid uuid := auth.uid();');
    expect(sql).toContain('IF v_seconds > 300 THEN');
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.log_time_invested(text, integer) FROM PUBLIC, anon;");
  });

  it('only whitelists the shared activity keys', () => {
    expect(sql).toContain("activity IN ('work', 'delivery', 'learning', 'money', 'support', 'other')");
  });
});
