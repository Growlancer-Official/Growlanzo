/**
 * Seller Levels & Progression System
 *
 * Computes a freelancer's seller level based on performance metrics:
 * - Top Rated Plus: 4.8+ rating, 50+ projects, 95%+ completion
 * - Top Rated: 4.5+ rating, 25+ projects, 90%+ completion
 * - Rising Talent: 4.0+ rating, 5+ projects, 80%+ completion
 * - Level 1: 3.5+ rating, 1+ project
 * - Level 0 / New: Below thresholds
 */

export type SellerLevel =
  | 'top_rated_plus'
  | 'top_rated'
  | 'rising_talent'
  | 'level_1'
  | 'new';

export interface SellerLevelInfo {
  level: SellerLevel;
  label: string;
  color: string;
  bgColor: string;
  borderColor: string;
  iconBg: string;
  description: string;
  requirements: string[];
  nextLevel: SellerLevel | null;
  nextRequirements: string[];
}

const LEVEL_CONFIG: Record<SellerLevel, { label: string; color: string; bgColor: string; borderColor: string; iconBg: string; description: string }> = {
  top_rated_plus: {
    label: 'Top Rated Plus',
    color: 'text-amber-700',
    bgColor: 'bg-amber-50',
    borderColor: 'border-amber-200',
    iconBg: 'bg-amber-100',
    description: 'Elite status. Highest visibility and trust on the platform.',
  },
  top_rated: {
    label: 'Top Rated',
    color: 'text-amber-700',
    bgColor: 'bg-amber-50',
    borderColor: 'border-amber-200',
    iconBg: 'bg-amber-100',
    description: 'Proven track record of excellent work and client satisfaction.',
  },
  rising_talent: {
    label: 'Rising Talent',
    color: 'text-blue-700',
    bgColor: 'bg-blue-50',
    borderColor: 'border-blue-200',
    iconBg: 'bg-blue-100',
    description: 'Strong early performance. On track for Top Rated status.',
  },
  level_1: {
    label: 'Level 1',
    color: 'text-[#14861F]',
    bgColor: 'bg-[#EAF5EA]',
    borderColor: 'border-[#E6E3DB]',
    iconBg: 'bg-[#EAF5EA]',
    description: 'Active freelancer with completed projects.',
  },
  new: {
    label: 'New Freelancer',
    color: 'text-[#6A716B]',
    bgColor: 'bg-[#F7F6F2]',
    borderColor: 'border-[#E6E3DB]',
    iconBg: 'bg-[#F7F6F2]',
    description: 'Just getting started. Complete your profile to attract clients.',
  },
};

/**
 * Compute seller level from performance metrics.
 */
export function computeSellerLevel(metrics: {
  rating: number;
  totalProjects: number;
  completionRate: number;
}): SellerLevel {
  const { rating, totalProjects, completionRate } = metrics;

  if (rating >= 4.8 && totalProjects >= 50 && completionRate >= 95) {
    return 'top_rated_plus';
  }
  if (rating >= 4.5 && totalProjects >= 25 && completionRate >= 90) {
    return 'top_rated';
  }
  if (rating >= 4.0 && totalProjects >= 5 && completionRate >= 80) {
    return 'rising_talent';
  }
  if (totalProjects >= 1) {
    return 'level_1';
  }
  return 'new';
}

/**
 * Get full info for a seller level, including requirements for the next level.
 */
export function getSellerLevelInfo(level: SellerLevel): SellerLevelInfo {
  const config = LEVEL_CONFIG[level];

  const requirementsMap: Record<SellerLevel, { current: string[]; next: string[] }> = {
    top_rated_plus: {
      current: ['4.8+ rating', '50+ projects', '95%+ completion rate'],
      next: [],
    },
    top_rated: {
      current: ['4.5+ rating', '25+ projects', '90%+ completion rate'],
      next: ['4.8+ rating', '50+ projects', '95%+ completion rate'],
    },
    rising_talent: {
      current: ['4.0+ rating', '5+ projects', '80%+ completion rate'],
      next: ['4.5+ rating', '25+ projects', '90%+ completion rate'],
    },
    level_1: {
      current: ['1+ completed project'],
      next: ['4.0+ rating', '5+ projects', '80%+ completion rate'],
    },
    new: {
      current: [],
      next: ['1+ completed project'],
    },
  };

  const levels: SellerLevel[] = ['new', 'level_1', 'rising_talent', 'top_rated', 'top_rated_plus'];
  const currentIdx = levels.indexOf(level);
  const nextLevel = currentIdx < levels.length - 1 ? levels[currentIdx + 1] : null;

  return {
    level,
    label: config.label,
    color: config.color,
    bgColor: config.bgColor,
    borderColor: config.borderColor,
    iconBg: config.iconBg,
    description: config.description,
    requirements: requirementsMap[level].current,
    nextLevel,
    nextRequirements: requirementsMap[level].next,
  };
}

/**
 * Get a progress percentage toward the next seller level.
 */
export function getSellerLevelProgress(metrics: {
  rating: number;
  totalProjects: number;
  completionRate: number;
}): { percent: number; nextLevel: SellerLevel | null } {
  const level = computeSellerLevel({ rating: metrics.rating, totalProjects: metrics.totalProjects, completionRate: metrics.completionRate });
  const info = getSellerLevelInfo(level);

  if (!info.nextLevel) return { percent: 100, nextLevel: null };

  // Thresholds per target level. Zero means "not a factor" for that level
  // (e.g. level_1 only requires 1 completed project — rating/completion are
  // not gating factors there, so dividing by 0 previously produced NaN%).
  const nextThresholds: Record<SellerLevel, { rating: number; projects: number; completion: number }> = {
    level_1: { rating: 0, projects: 1, completion: 0 },
    rising_talent: { rating: 4.0, projects: 5, completion: 80 },
    top_rated: { rating: 4.5, projects: 25, completion: 90 },
    top_rated_plus: { rating: 4.8, projects: 50, completion: 95 },
    new: { rating: 0, projects: 0, completion: 0 },
  };

  const target = nextThresholds[info.nextLevel!];

  // Sanitize inputs (defensive: never NaN/Infinity from bad data)
  const safeRating = Number.isFinite(metrics.rating) ? Math.max(0, metrics.rating) : 0;
  const safeProjects = Number.isFinite(metrics.totalProjects) ? Math.max(0, metrics.totalProjects) : 0;
  const safeCompletion = Number.isFinite(metrics.completionRate) ? Math.max(0, metrics.completionRate) : 0;

  // Build weighted factors only for thresholds that actually gate this level
  const factors: { value: number; target: number; weight: number }[] = [];
  let totalWeight = 0;
  if (target.rating > 0) {
    factors.push({ value: safeRating, target: target.rating, weight: 33 });
    totalWeight += 33;
  }
  if (target.projects > 0) {
    factors.push({ value: safeProjects, target: target.projects, weight: 33 });
    totalWeight += 33;
  }
  if (target.completion > 0) {
    factors.push({ value: safeCompletion, target: target.completion, weight: 34 });
    totalWeight += 34;
  }

  if (totalWeight === 0) {
    return { percent: 0, nextLevel: info.nextLevel };
  }

  const weighted = factors.reduce(
    (acc, f) => acc + Math.min(f.value / f.target, 1) * f.weight,
    0
  );

  // Scale weighted sum back to 0-100 when some factors were skipped
  const percent = Math.min(99, Math.round((weighted / totalWeight) * 100));
  return {
    percent: Number.isFinite(percent) ? percent : 0,
    nextLevel: info.nextLevel,
  };
}

/**
 * Seller level badge component props helper.
 */
export function getSellerLevelBadgeProps(level: SellerLevel) {
  const info = getSellerLevelInfo(level);
  return {
    label: info.label,
    className: `inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border ${info.bgColor} ${info.color} ${info.borderColor}`,
  };
}
