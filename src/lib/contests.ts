import { supabase } from './supabase';

// Types
export interface Contest {
  id: string;
  client_id: string;
  title: string;
  description: string;
  category: string;
  prize_amount: number;
  second_prize: number;
  third_prize: number;
  skills_required: string[];
  contest_type: 'design' | 'development' | 'writing' | 'marketing' | 'other';
  status: 'draft' | 'active' | 'judging' | 'completed' | 'cancelled';
  start_date: string;
  end_date: string;
  max_submissions: number;
  submission_count: number;
  winner_id: string | null;
  prize_funded?: boolean;
  escrow_amount?: number;
  prize_released?: boolean;
  created_at: string;
  updated_at: string;
  client?: {
    name: string;
    avatar: string | null;
  };
}

export interface ContestSubmission {
  id: string;
  contest_id: string;
  freelancer_id: string;
  title: string;
  description: string | null;
  file_url: string | null;
  file_type: string | null;
  preview_url: string | null;
  status: 'submitted' | 'shortlisted' | 'winner' | 'rejected';
  rank: number | null;
  prize_amount: number;
  created_at: string;
  updated_at: string;
  freelancer?: {
    name: string;
    avatar: string | null;
    is_pro?: boolean | null;
  };
  vote_count?: number;
  has_voted?: boolean;
}

export interface ContestComment {
  id: string;
  contest_id: string;
  user_id: string;
  content: string;
  parent_id: string | null;
  created_at: string;
  user?: {
    name: string;
    avatar: string | null;
  };
}

// Contest revenue model (single source of truth for every contest surface).
// Same flat 5% as contracts: the client funds exactly the prize pool, and each
// winner is paid 95% of their prize with the 5% withheld as platform commission.
// One rule across projects and contests, visible on every contest surface.
export const CONTEST_PLATFORM_FEE_RATE = 0.05;

/** Advertised prize pool (1st + 2nd + 3rd) — exactly what the client escrows. */
export function contestPrizePool(contest: Pick<Contest, 'prize_amount' | 'second_prize' | 'third_prize'>): number {
  return Number(contest.prize_amount || 0) + Number(contest.second_prize || 0) + Number(contest.third_prize || 0);
}

/** 5% of a prize, withheld from the winner's payout (never charged to the client). */
export function contestPrizeFee(prizeAmount: number): number {
  return Math.round(Number(prizeAmount || 0) * CONTEST_PLATFORM_FEE_RATE * 100) / 100;
}

/** What a winner receives for a prize (95% of it). */
export function contestWinnerPayout(prizeAmount: number): number {
  return Math.round((Number(prizeAmount || 0) - contestPrizeFee(prizeAmount)) * 100) / 100;
}

/** Platform commission on the whole pool (5% of the advertised prizes). */
export function contestPlatformFee(contest: Pick<Contest, 'prize_amount' | 'second_prize' | 'third_prize'>): number {
  return Math.round(contestPrizePool(contest) * CONTEST_PLATFORM_FEE_RATE * 100) / 100;
}

/** What leaves the client's wallet when the prize is funded — the pool, no fee on top. */
export function contestClientTotal(contest: Pick<Contest, 'prize_amount' | 'second_prize' | 'third_prize'>): number {
  return contestPrizePool(contest);
}

// Overall contest categories. Every contest belongs to exactly one of these,
// and the public page groups contests by them so a visitor can read the board
// at a glance instead of scanning one flat list.
export const CONTEST_GROUPS = [
  {
    key: 'design',
    label: 'Design',
    blurb: 'Logos, brand systems, UI screens and graphics.',
    categories: ['Logo Design', 'Web Design', 'Mobile App Design', 'UI/UX Design', 'Graphic Design'],
  },
  {
    key: 'development',
    label: 'Development',
    blurb: 'Frontend, backend, full-stack and mobile builds.',
    categories: ['Frontend Development', 'Backend Development', 'Full Stack Development', 'Mobile Development'],
  },
  {
    key: 'writing',
    label: 'Writing',
    blurb: 'Content, copy and SEO writing with a clear brief.',
    categories: ['Content Writing', 'Copywriting', 'SEO Content'],
  },
  {
    key: 'marketing',
    label: 'Marketing',
    blurb: 'Campaigns, social and brand strategy work.',
    categories: ['Social Media Marketing', 'Brand Strategy'],
  },
  {
    key: 'other',
    label: 'Other',
    blurb: 'Anything that does not fit the four main tracks.',
    categories: ['Other'],
  },
] as const;

export type ContestGroupKey = (typeof CONTEST_GROUPS)[number]['key'];

/** Broad category for a contest (falls back to Other for unknown types). */
export function contestGroupLabel(type: string): string {
  return CONTEST_GROUPS.find((group) => group.key === type)?.label ?? 'Other';
}

// Contest Categories
export const CONTEST_CATEGORIES = [
  'Logo Design',
  'Web Design',
  'Mobile App Design',
  'UI/UX Design',
  'Graphic Design',
  'Frontend Development',
  'Backend Development',
  'Full Stack Development',
  'Mobile Development',
  'Content Writing',
  'Copywriting',
  'SEO Content',
  'Social Media Marketing',
  'Brand Strategy',
  'Other',
] as const;

// Contest Service
// Shared utility
export function getTimeRemaining(endDate: string): string {
  const now = new Date();
  const end = new Date(endDate);
  const diff = end.getTime() - now.getTime();

  if (diff <= 0) return 'Ended';

  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
  const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));

  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

export const contestService = {
  // Get all active contests (public)
  async getActiveContests(limit = 20): Promise<Contest[]> {
    const { data, error } = await supabase
      .from('contests')
      .select('*')
      .eq('status', 'active')
      // A contest whose deadline has passed is no longer open for entries, but the
      // row stays `active` until the client closes it. Listing it told visitors a
      // closed contest was live, so filter on the deadline too.
      .gt('end_date', new Date().toISOString())
      .order('end_date', { ascending: true })
      .limit(limit);

    if (error) {
      // Expected when the backend is unreachable (offline dev, CI placeholder
      // envs) — pages render their empty-state fallback. Not an app defect.
      console.warn('Could not load contests (backend unreachable or empty):', error.message);
      return [];
    }
    return (data ?? []) as unknown as Contest[];
  },

  // Get contest by ID
  async getContestById(contestId: string): Promise<Contest | null> {
    // `.single()` raises PGRST116 (HTTP 406) whenever the contest does not
    // exist, which is a normal "this contest was deleted / never existed"
    // visit — not a failure. It filled the console with a red 406 + an error
    // object on every such page view. `maybeSingle()` returns null instead so
    // the page can show its friendly not-found state quietly.
    const { data, error } = await supabase
      .from('contests')
      .select('*')
      .eq('id', contestId)
      .maybeSingle();

    if (error) {
      // Expected when the backend is unreachable (offline dev, CI placeholder
      // envs) — detail page shows its not-found state.
      console.warn('Could not load contest (backend unreachable):', error.message);
      return null;
    }
    return (data as unknown as Contest) ?? null;
  },

  // Get client's contests
  async getClientContests(clientId: string): Promise<Contest[]> {
    const { data, error } = await supabase
      .from('contests')
      .select('*')
      .eq('client_id', clientId)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Error fetching client contests:', error);
      return [];
    }
    return (data || []) as unknown as Contest[];
  },

  // Create contest
  async createContest(contest: Omit<Contest, 'id' | 'created_at' | 'updated_at' | 'submission_count' | 'winner_id' | 'status'>): Promise<{ success: boolean; data?: Contest; error?: string }> {
    try {
      const { data, error } = await supabase
        .from('contests')
        .insert({
          client_id: contest.client_id,
          title: contest.title,
          description: contest.description,
          category: contest.category,
          prize_amount: contest.prize_amount,
          second_prize: contest.second_prize,
          third_prize: contest.third_prize,
          skills_required: contest.skills_required,
          contest_type: contest.contest_type,
          status: 'active',
          start_date: contest.start_date,
          end_date: contest.end_date,
          max_submissions: contest.max_submissions,
        })
        .select()
        .single();

      if (error) throw error;
      return { success: true, data: data as unknown as Contest };
    } catch (err) {
      const error = err instanceof Error ? err.message : 'Failed to create contest';
      return { success: false, error };
    }
  },

  // Update the fields a client may edit. Money and payout columns
  // (`prize_amount`, `prize_funded`, `escrow_amount`, `prize_released`,
  // `winner_id`, …) are owned by the database guard + money RPCs, so they are
  // never sent from here — the guard rejects the whole UPDATE if they are.
  async updateContest(contestId: string, updates: Partial<Contest>): Promise<boolean> {
    const EDITABLE = ['title', 'description', 'category', 'skills_required', 'contest_type', 'end_date', 'max_submissions', 'status'] as const;
    const payload: Record<string, unknown> = {};
    for (const key of EDITABLE) {
      if (updates[key] !== undefined) payload[key] = updates[key];
    }
    if (Object.keys(payload).length === 0) return false;

    const { error } = await (supabase as any)
      .from('contests')
      .update({ ...payload, updated_at: new Date().toISOString() })
      .eq('id', contestId);

    return !error;
  },

  // Delete contest
  async deleteContest(contestId: string): Promise<boolean> {
    const { error } = await supabase
      .from('contests')
      .delete()
      .eq('id', contestId);

    return !error;
  },

  // Get submissions for a contest (with live vote counts + current user's vote)
  async getContestSubmissions(contestId: string): Promise<ContestSubmission[]> {
    const { data, error } = await supabase
      .from('contest_submissions')
      .select('*, freelancer:profiles!contest_submissions_freelancer_id_fkey(name, avatar, is_pro)')
      .eq('contest_id', contestId)
      .order('created_at', { ascending: false });

    if (error) {
      // Expected when the backend is unreachable (offline dev, CI placeholder
      // envs) — detail page shows its "No submissions yet" empty state.
      console.warn('Could not load contest submissions (backend unreachable or empty):', error.message);
      return [];
    }

    const subs = (data ?? []) as unknown as ContestSubmission[];
    if (subs.length === 0) return subs;

    // Live vote counts for all submissions in one query
    const { data: { session } } = await supabase.auth.getSession();
    const userId = session?.user?.id;

    const { data: voteRows, error: voteErr } = await supabase
      .from('contest_votes')
      .select('submission_id, user_id')
      .in('submission_id', subs.map(s => s.id));

    if (!voteErr && voteRows) {
      const countMap = new Map<string, number>();
      const votedMap = new Map<string, boolean>();
      for (const v of voteRows as Array<{ submission_id: string; user_id: string }>) {
        countMap.set(v.submission_id, (countMap.get(v.submission_id) || 0) + 1);
        if (userId && v.user_id === userId) votedMap.set(v.submission_id, true);
      }
      return subs.map(s => ({
        ...s,
        vote_count: countMap.get(s.id) || 0,
        has_voted: userId ? !!votedMap.get(s.id) : false,
      }));
    }
    return subs;
  },

  /** Escrow the advertised prize pool from the client's wallet. The flat 5% is withheld from winners at award time, never charged on top. */
  async fundContestPrizeFromWallet(contestId: string): Promise<{ success: boolean; error?: string; balance?: number }> {
    try {
      const { data, error } = await (supabase.rpc as any)('fund_contest_prize_from_wallet', { p_contest_id: contestId });
      if (error) throw error;
      return { success: data?.success !== false, balance: data?.balance, error: data?.error };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : 'Failed to fund prize' };
    }
  },

  /** Award 1st (required) + optional 2nd/3rd prizes — releases escrow to winner wallets. */
  async awardContestPrizes(
    contestId: string,
    firstSubmissionId: string,
    secondSubmissionId?: string | null,
    thirdSubmissionId?: string | null
  ): Promise<{ success: boolean; error?: string; certificates?: { submission_id: string; place: number; code: string }[] }> {
    try {
      const { data, error } = await (supabase.rpc as any)('award_contest_prizes', {
        p_contest_id: contestId,
        p_first_submission_id: firstSubmissionId,
        p_second_submission_id: secondSubmissionId || null,
        p_third_submission_id: thirdSubmissionId || null,
      });
      if (error) throw error;
      return {
        success: data?.success !== false,
        error: data?.error,
        certificates: Array.isArray(data?.certificates) ? data.certificates : [],
      };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : 'Failed to award prizes' };
    }
  },

  /** Cancel a funded contest and refund the whole escrow to the client wallet. */
  async cancelFundedContest(contestId: string): Promise<{ success: boolean; error?: string; refunded?: number }> {
    try {
      const { data, error } = await (supabase.rpc as any)('cancel_funded_contest', { p_contest_id: contestId });
      if (error) throw error;
      return { success: data?.success !== false, error: data?.error, refunded: Number(data?.refunded || 0) };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : 'Failed to cancel contest' };
    }
  },

  /** Winner achievement certificates for a contest (auto-issued on award). */
  async getContestCertificates(contestId: string): Promise<{ submission_id: string; place: number; code: string }[]> {
    try {
      const { data, error } = await supabase
        .from('skill_certifications')
        .select('metadata, verification_code, recipient_name')
        .eq('certificate_type', 'achievement')
        // `->>` is required: `->` returns json, so an eq comparison never matches
        // and the winner-certificate card silently stayed empty.
        .filter('metadata->>contest_id', 'eq', contestId);
      if (error) throw error;
      return (data ?? [])
        .filter((c: any) => c?.metadata?.place)
        .map((c: any) => ({
          submission_id: String(c.metadata.submission_id || ''),
          place: Number(c.metadata.place),
          code: String(c.verification_code || ''),
        }));
    } catch (err) {
      console.error('Error fetching contest certificates:', err);
      return [];
    }
  },

  // Get user's submission for a contest
  async getUserSubmission(contestId: string, userId: string): Promise<ContestSubmission | null> {
    const { data, error } = await supabase
      .from('contest_submissions')
      .select('*')
      .eq('contest_id', contestId)
      .eq('freelancer_id', userId)
      .single();

    if (error) return null;
    return data as unknown as ContestSubmission;
  },

  // Submit to contest
  async submitToContest(submission: Omit<ContestSubmission, 'id' | 'created_at' | 'updated_at' | 'status' | 'rank' | 'prize_amount'>): Promise<{ success: boolean; data?: ContestSubmission; error?: string }> {
    try {
      const { data, error } = await supabase
        .from('contest_submissions')
        .insert({
          contest_id: submission.contest_id,
          freelancer_id: submission.freelancer_id,
          title: submission.title,
          description: submission.description,
          file_url: submission.file_url,
          file_type: submission.file_type,
          preview_url: submission.preview_url,
        })
        .select()
        .single();

      if (error) throw error;
      return { success: true, data: data as unknown as ContestSubmission };
    } catch (err) {
      const error = err instanceof Error ? err.message : 'Failed to submit';
      return { success: false, error };
    }
  },

  // Update submission status (contest owner only)
  async updateSubmissionStatus(submissionId: string, status: ContestSubmission['status'], rank?: number, prizeAmount?: number): Promise<boolean> {
    const updates: Record<string, unknown> = { status, updated_at: new Date().toISOString() };
    if (rank !== undefined) updates.rank = rank;
    if (prizeAmount !== undefined) updates.prize_amount = prizeAmount;

    const { error } = await (supabase as any)
      .from('contest_submissions')
      .update(updates)
      .eq('id', submissionId);

    return !error;
  },

  // Vote on submission
  async voteOnSubmission(submissionId: string, userId: string): Promise<{ success: boolean; error?: string }> {
    try {
      const { error } = await supabase
        .from('contest_votes')
        .insert({ submission_id: submissionId, user_id: userId });

      if (error) throw error;
      return { success: true };
    } catch (err) {
      const error = err instanceof Error ? err.message : 'Failed to vote';
      return { success: false, error };
    }
  },

  // Remove vote
  async removeVote(submissionId: string, userId: string): Promise<boolean> {
    const { error } = await supabase
      .from('contest_votes')
      .delete()
      .eq('submission_id', submissionId)
      .eq('user_id', userId);

    return !error;
  },

  // Get vote count for submission
  async getVoteCount(submissionId: string): Promise<number> {
    const { count, error } = await supabase
      .from('contest_votes')
      .select('id', { count: 'exact', head: true })
      .eq('submission_id', submissionId);

    if (error) return 0;
    return count || 0;
  },

  // Check if user has voted
  async hasUserVoted(submissionId: string, userId: string): Promise<boolean> {
    const { data, error } = await supabase
      .from('contest_votes')
      .select('id')
      .eq('submission_id', submissionId)
      .eq('user_id', userId)
      .single();

    return !error && !!data;
  },

  // Get comments for contest
  async getContestComments(contestId: string): Promise<ContestComment[]> {
    const { data, error } = await supabase
      .from('contest_comments')
      .select('*, user:profiles!contest_comments_user_id_fkey(name, avatar)')
      .eq('contest_id', contestId)
      .order('created_at', { ascending: true });

    if (error) {
      console.warn('Could not load contest comments (backend unreachable or empty):', error.message);
      return [];
    }
    return (data || []) as unknown as ContestComment[];
  },

  // Add comment
  async addComment(contestId: string, userId: string, content: string, parentId?: string): Promise<{ success: boolean; data?: ContestComment; error?: string }> {
    try {
      const { data, error } = await supabase
        .from('contest_comments')
        .insert({
          contest_id: contestId,
          user_id: userId,
          content,
          parent_id: parentId || null,
        })
        .select()
        .single();

      if (error) throw error;
      return { success: true, data: data as unknown as ContestComment };
    } catch (err) {
      const error = err instanceof Error ? err.message : 'Failed to add comment';
      return { success: false, error };
    }
  },

  // Delete comment
  async deleteComment(commentId: string): Promise<boolean> {
    const { error } = await supabase
      .from('contest_comments')
      .delete()
      .eq('id', commentId);

    return !error;
  },

  // Get contests by category
  async getContestsByCategory(category: string, limit = 20): Promise<Contest[]> {
    const { data, error } = await supabase
      .from('contests')
      .select('*')
      .eq('category', category)
      .eq('status', 'active')
      .gt('end_date', new Date().toISOString())
      .order('end_date', { ascending: true })
      .limit(limit);

    if (error) {
      console.error('Error fetching contests by category:', error);
      return [];
    }
    return (data ?? []) as unknown as Contest[];
  },

  // Search contests
  async searchContests(query: string): Promise<Contest[]> {
    const { data, error } = await supabase
      .from('contests')
      .select('*')
      .eq('status', 'active')
      .or(`title.ilike.%${query}%,description.ilike.%${query}%`)
      .order('end_date', { ascending: true })
      .limit(20);

    if (error) {
      console.error('Error searching contests:', error);
      return [];
    }
    return (data || []) as unknown as Contest[];
  },
};
