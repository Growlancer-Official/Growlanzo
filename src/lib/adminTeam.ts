// Admin Team Service
// The owner (super admin) account creates and revokes sub-admin accounts from
// the admin console. Sub-admins get the full admin surface; only the owner can
// manage the team. Every mutation goes through the admin-team edge function,
// which re-checks the owner flag server-side — the UI gate is convenience only.

import { supabase, uniqueChannelName } from './supabase';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;

export interface AdminTeamMember {
  id: string;
  email: string | null;
  name: string | null;
  role: string | null;
  is_super_admin: boolean;
  created_at: string | null;
  added_at: string | null;
  last_sign_in_at: string | null;
}

export interface CreateAdminInput {
  name: string;
  email: string;
  password: string;
}

export interface AdminTeamEvent {
  action: 'created' | 'revoked' | string;
  admin_id: string;
  email: string | null;
}

interface AdminTeamResult {
  success: boolean;
  error?: string;
  member?: AdminTeamMember;
}

async function callAdminTeam(body: Record<string, unknown>): Promise<AdminTeamResult> {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return { success: false, error: 'Not authenticated' };

    const response = await fetch(`${SUPABASE_URL}/functions/v1/admin-team`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok || data?.success === false) {
      return { success: false, error: data?.error || 'Admin team request failed' };
    }
    return { success: true, member: data?.member as AdminTeamMember | undefined };
  } catch (error) {
    console.error('Admin team request error:', error);
    return { success: false, error: error instanceof Error ? error.message : 'Network error' };
  }
}

export const adminTeamService = {
  /** True only for the platform owner account. */
  async amIOwner(): Promise<boolean> {
    try {
      const { data, error } = await supabase.rpc('is_super_admin' as never);
      if (error) {
        console.warn('is_super_admin check failed:', error.message);
        return false;
      }
      return data === true;
    } catch (error) {
      console.warn('is_super_admin check failed:', error);
      return false;
    }
  },

  /** Owner-only roster. Non-owners get an empty list from the RPC. */
  async list(): Promise<{ success: boolean; members?: AdminTeamMember[]; error?: string }> {
    try {
      const { data, error } = await supabase.rpc('admin_team_list' as never);
      if (error) return { success: false, error: error.message };
      return { success: true, members: (data || []) as unknown as AdminTeamMember[] };
    } catch (error) {
      console.error('Admin team list error:', error);
      return { success: false, error: 'Failed to load the admin team' };
    }
  },

  /** Create a confirmed auth account and grant the sub-admin tier. */
  async create(input: CreateAdminInput): Promise<AdminTeamResult> {
    return callAdminTeam({
      action: 'create',
      name: input.name,
      email: input.email,
      password: input.password,
    });
  },

  /** Remove admin access from a sub-admin (their normal account survives). */
  async revoke(userId: string): Promise<AdminTeamResult> {
    return callAdminTeam({ action: 'revoke', userId });
  },

  /** Live roster updates — one signal row per team change. */
  subscribe(onEvent: (event: AdminTeamEvent) => void): () => void {
    const channel = supabase
      .channel(uniqueChannelName('admin-team-live'))
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'admin_team_events' },
        (payload) => onEvent(payload.new as AdminTeamEvent),
      )
      .subscribe((status, err) => {
        if (status !== 'SUBSCRIBED') {
          console.warn('admin-team realtime status:', status, err);
        }
      });
    return () => { channel.unsubscribe(); };
  },
};
