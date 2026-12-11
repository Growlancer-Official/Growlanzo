import { supabase, uniqueChannelName } from './supabase';

/**
 * In-app AI support: session log + public reviews.
 *
 * The database owns identity, role and eligibility (migration
 * 20271223000000_in_app_support_reviews.sql). This service only calls it.
 */

export interface SupportReview {
  id: string;
  user_id: string;
  role: 'client' | 'freelancer';
  stars: number;
  comment: string | null;
  resolved: boolean;
  created_at: string;
  author?: { name: string | null; avatar: string | null } | null;
}

export interface SupportStats {
  review_count: number;
  average_stars: number;
  solved_count: number;
}

const REVIEW_SELECT =
  'id, user_id, role, stars, comment, resolved, created_at, author:profiles!support_ai_reviews_user_id_fkey(name, avatar)';

export const supportReviewService = {
  /** Open a real support session for this visit. Returns null on failure. */
  async startSession(role: 'client' | 'freelancer', topic?: string): Promise<string | null> {
    const { data, error } = await supabase
      .from('support_ai_sessions' as any)
      .insert({ role, topic: topic ?? null })
      .select('id')
      .single();
    if (error) return null;
    return (data as unknown as { id: string }).id;
  },

  async bumpSession(sessionId: string): Promise<void> {
    await supabase.rpc('bump_support_ai_session' as any, { p_session_id: sessionId });
  },

  async markResolved(sessionId: string): Promise<void> {
    await supabase.rpc('resolve_support_ai_session' as any, { p_session_id: sessionId });
  },

  /** One review per member. The trigger checks a real support session exists. */
  async submitReview(params: {
    stars: number;
    comment?: string | null;
    resolved: boolean;
  }): Promise<{ success: boolean; error?: string }> {
    const { error } = await supabase
      .from('support_ai_reviews' as any)
      .upsert(
        {
          stars: params.stars,
          comment: params.comment?.trim() || null,
          resolved: params.resolved,
        },
        { onConflict: 'user_id' }
      );
    if (error) return { success: false, error: error.message };
    return { success: true };
  },

  async getMyReview(userId: string): Promise<SupportReview | null> {
    const { data, error } = await supabase
      .from('support_ai_reviews' as any)
      .select('id, user_id, role, stars, comment, resolved, created_at')
      .eq('user_id', userId)
      .maybeSingle();
    if (error || !data) return null;
    return data as unknown as SupportReview;
  },

  async listPublished(limit = 12): Promise<{ reviews: SupportReview[]; error?: string }> {
    const { data, error } = await supabase
      .from('support_ai_reviews' as any)
      .select(REVIEW_SELECT)
      .eq('status', 'published')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) return { reviews: [], error: error.message };
    return { reviews: (data || []) as unknown as SupportReview[] };
  },

  async stats(): Promise<SupportStats | null> {
    const { data, error } = await supabase.rpc('support_review_stats' as any);
    if (error) return null;
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) return { review_count: 0, average_stars: 0, solved_count: 0 };
    return {
      review_count: Number(row.review_count) || 0,
      average_stars: Number(row.average_stars) || 0,
      solved_count: Number(row.solved_count) || 0,
    };
  },

  subscribe(callback: () => void) {
    return supabase
      .channel(uniqueChannelName('support-ai-reviews'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'support_ai_reviews' }, () => callback())
      .subscribe();
  },
};
