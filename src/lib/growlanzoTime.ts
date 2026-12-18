/**
 * Time Invested on Growlanzo — shared definitions for BOTH roles.
 *
 * The freelancer and the client see the SAME picture: total time invested,
 * where that time went (activity breakdown), and what they gained from it.
 * Only the benefit labels differ, because the two roles gain different things.
 *
 * Activity keys must match the CHECK constraint in
 * supabase/migrations/20271234000000_platform_time_invested.sql.
 */

export type TimeActivityKey = 'work' | 'delivery' | 'learning' | 'money' | 'support' | 'other';

export interface TimeActivityDef {
  key: TimeActivityKey;
  label: string;
  hint: string;
}

export const TIME_ACTIVITIES: TimeActivityDef[] = [
  { key: 'work', label: 'Projects & proposals', hint: 'Finding work, posting projects, proposals and invites' },
  { key: 'delivery', label: 'Contracts & workspace', hint: 'Contracts, workspace, delivery and time tracking' },
  { key: 'learning', label: 'Skills & growth', hint: 'Courses, certifications, contests, services and portfolio' },
  { key: 'money', label: 'Payments & rewards', hint: 'Wallet, payments, referrals and Premium' },
  { key: 'support', label: 'Support & account', hint: 'Support, disputes, notifications, settings and AI assistant' },
  { key: 'other', label: 'Other pages', hint: 'Everything else on Growlanzo' },
];

export const TIME_ACTIVITY_LABEL: Record<TimeActivityKey, string> = TIME_ACTIVITIES.reduce(
  (acc, item) => {
    acc[item.key] = item.label;
    return acc;
  },
  {} as Record<TimeActivityKey, string>
);

/**
 * Map any dashboard route (freelancer OR client shell) to one shared activity
 * key. Unknown routes fall back to 'other' — time is never dropped, only
 * grouped honestly.
 */
export function activityForPath(pathname: string): TimeActivityKey {
  const path = (pathname || '').split('?')[0].split('#')[0];

  // Projects, proposals, invites, matches, finding work
  if (
    /^\/(dashboard\/(feed|invites|proposals|projects)|client\/(post|projects|matches|invites|proposals|find-talent|team-projects))(\/|$)/.test(path)
  ) {
    return 'work';
  }

  // Contracts, workspace, time tracking
  if (/^\/(dashboard\/(contracts|workspace|time-tracking)|client\/(contracts|workspace))(\/|$)/.test(path)) {
    return 'delivery';
  }

  // Learning, certifications, contests, services, portfolio, profile
  if (
    /^\/(dashboard\/(courses|certifications|contests|services|portfolio|profile)|client\/(contests))(\/|$)/.test(path)
  ) {
    return 'learning';
  }

  // Wallet, payments, referrals, premium
  if (/^\/(dashboard\/(wallet|referrals|pro)|client\/(payments|referrals|premium))(\/|$)/.test(path)) {
    return 'money';
  }

  // Support, disputes, notifications, settings, verification, AI assistant, analytics
  if (
    /^\/(dashboard\/(support|support-tickets|disputes|notifications|settings|identity-verification|ai-assistant|analytics|help-center|reviews)|client\/(support|support-tickets|settings|verification|notifications|ai-assistant|analytics|reviews|help-center))(\/|$)/.test(path)
  ) {
    return 'support';
  }

  return 'other';
}

/** 0 → "0m", 90 → "1m", 3660 → "1h 1m", 90000 → "1d 1h" */
export function formatInvestedTime(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  if (days > 0) {
    const remHours = hours % 24;
    return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
  }
  if (hours > 0) {
    const remMinutes = minutes % 60;
    return remMinutes > 0 ? `${hours}h ${remMinutes}m` : `${hours}h`;
  }
  return `${minutes}m`;
}

/** Milestones are encouragement only — no promised reward is attached. */
export const TIME_MILESTONES_HOURS = [1, 5, 10, 25, 50, 100, 250, 500, 1000];

export function nextTimeMilestone(totalSeconds: number): {
  nextHours: number | null;
  progressPct: number;
} {
  const hours = Math.max(0, totalSeconds) / 3600;
  const next = TIME_MILESTONES_HOURS.find((m) => m > hours);
  if (next === undefined) return { nextHours: null, progressPct: 100 };
  return {
    nextHours: next,
    progressPct: Math.min(100, Math.round((hours / next) * 100)),
  };
}

export function encouragementFor(role: string | null | undefined, totalSeconds: number): string {
  const hours = totalSeconds / 3600;
  if (hours < 1) {
    return 'You are just getting started. Every minute you invest builds your profile and your trust on Growlanzo.';
  }
  if (hours < 10) {
    return role === 'client'
      ? 'You are building momentum. Every hour you invest helps you hire faster and choose better.'
      : 'You are building momentum. Every hour you invest sharpens your profile and earns client trust.';
  }
  if (hours < 50) {
    return role === 'client'
      ? 'Strong commitment. Your projects move faster because you invest real time in them.'
      : 'Strong commitment. Steady work is what turns into repeat clients and better ratings.';
  }
  return role === 'client'
    ? 'You are a long-term partner on Growlanzo. Your investment keeps quality high for everyone.'
    : 'You are a long-term partner on Growlanzo. Your consistency is your biggest advantage.';
}
