import { describe, expect, it } from 'vitest';
import { buildDefaultMilestones } from '../lib/contractMilestones';

describe('30 / 40 / 30 milestone template', () => {
  it('splits a round amount into 30%, 40%, 30%', () => {
    const ms = buildDefaultMilestones(1000);
    expect(ms.map((m) => m.amount)).toEqual([300, 400, 300]);
    expect(ms.map((m) => m.title)).toEqual(['Kickoff', 'Midpoint delivery', 'Final delivery']);
    expect(ms.every((m) => m.status === 'pending')).toBe(true);
  });

  it('always sums exactly to the contract amount', () => {
    for (const amount of [1, 99, 999, 1234, 49999, 100000]) {
      const ms = buildDefaultMilestones(amount);
      const sum = ms.reduce((acc, m) => acc + (m.amount || 0), 0);
      expect(sum).toBe(amount);
    }
  });

  it('returns no milestones for a zero or invalid amount', () => {
    expect(buildDefaultMilestones(0)).toEqual([]);
    expect(buildDefaultMilestones(NaN)).toEqual([]);
  });
});
