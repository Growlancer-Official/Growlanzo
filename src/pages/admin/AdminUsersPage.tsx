import { useState, useEffect, useCallback, useRef } from 'react';
import {
  CheckCircle,
  Eye,
  Loader2,
  Mail,
  MoreHorizontal,
  RefreshCw,
  Search,
  Star,
  ExternalLink,
  Shield,
  Send,
  Ban,
  Trash2,
} from 'lucide-react';
import { adminQuery, adminUpdate, adminDelete } from '../../lib/adminDataProxy';
import { supabase, realtimeChannels } from '../../lib/supabase';
import { useToast } from '../../components/Toast';
import { ConfirmModal } from '../../components/ConfirmModal';
import type { UserRole } from '../../types/auth';

interface AdminUser {                  id: string;
  email: string;
  name: string;
  role: UserRole;
  is_super_admin: boolean | null;
  avatar: string | null;
  created_at: string;
  is_pro: boolean | null;
  onboarding_completed: boolean | null;
  referral_code: string | null;
  suspended_at: string | null;
  suspend_reason: string | null;
  deleted_at: string | null;
}

function getUserInitials(name: string): string {
  return name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);
}

function formatRelativeTime(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return new Date(dateStr).toLocaleDateString();
}

export function AdminUsersPage() {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'freelancer' | 'client' | 'admin'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'pending' | 'pro' | 'suspended'>('all');
  const [statsData, setStatsData] = useState<{ total: number; freelancers: number; clients: number; admins: number; pro: number; active: number } | null>(null);
  const [openDropdown, setOpenDropdown] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    variant: 'danger' | 'warning' | 'info';
    confirmLabel?: string;
    onConfirm: () => void | Promise<void>;
  } | null>(null);

  // Templated email modal state
  const [emailModalUser, setEmailModalUser] = useState<AdminUser | null>(null);
  const [emailType, setEmailType] = useState('admin_message');
  const [emailTitle, setEmailTitle] = useState('');
  const [emailMessage, setEmailMessage] = useState('');
  const [emailReason, setEmailReason] = useState('');
  const [emailSending, setEmailSending] = useState(false);
  const toast = useToast();
  const dropdownRef = useRef<HTMLDivElement>(null);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);

  // Fetch platform-wide stats accurately (no limit, full counts)
  const fetchStats = useCallback(async () => {
    try {
      const [totalRes, freelancerRes, clientRes, adminRes, proRes, activeRes] = await Promise.all([
        adminQuery({ table: 'profiles', count: 'exact', head: true, isNull: { deleted_at: true } }),
        adminQuery({ table: 'profiles', count: 'exact', head: true, filters: { role: 'freelancer' }, isNull: { deleted_at: true } }),
        adminQuery({ table: 'profiles', count: 'exact', head: true, filters: { role: 'client' }, isNull: { deleted_at: true } }),
        adminQuery({ table: 'profiles', count: 'exact', head: true, filters: { role: 'admin' }, isNull: { deleted_at: true } }),
        adminQuery({ table: 'profiles', count: 'exact', head: true, filters: { is_pro: 'true' }, isNull: { deleted_at: true } }),
        adminQuery({ table: 'profiles_private', count: 'exact', head: true, filters: { onboarding_completed: 'true' } }),
      ]);
      setStatsData({
        total: totalRes.total || 0,
        freelancers: freelancerRes.total || 0,
        clients: clientRes.total || 0,
        admins: adminRes.total || 0,
        pro: proRes.total || 0,
        active: activeRes.total || 0,
      });
    } catch (err) {
      console.error('Failed to fetch user stats:', err);
      toast.error('Failed to fetch user stats', err instanceof Error ? err.message : 'Unknown error');
    }
  }, [toast]);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    try {
      // Fetch public profiles
      const opts: any = {
        table: 'profiles',
        select: 'id, name, role, avatar, created_at, is_pro, deleted_at',
        isNull: { deleted_at: true },
        order: 'created_at',
        orderDir: 'desc',
        limit: 100,
      };
      if (roleFilter !== 'all') opts.filters = { role: roleFilter };
      if (statusFilter === 'pro') opts.filters = { ...opts.filters, is_pro: 'true' };
      
      // Show suspended users when 'suspended' filter is active
      if (statusFilter === 'suspended') {
        delete opts.isNull;
      }

      const publicData = (await adminQuery(opts)).data || [];

      // Fetch sensitive data from profiles_private to merge
      const privateOpts: any = {
        table: 'profiles_private',
        select: 'id, email, onboarding_completed, referral_code, suspended_at, suspend_reason, is_super_admin',
      };

      const privateData = (await adminQuery(privateOpts)).data || [];
      const privateMap = new Map(privateData.map((p: any) => [p.id, p]));

      // Merge public + private data
      let merged = publicData.map((pub: any) => ({
        ...pub,
        email: privateMap.get(pub.id)?.email || null,
        is_super_admin: privateMap.get(pub.id)?.is_super_admin ?? null,
        onboarding_completed: privateMap.get(pub.id)?.onboarding_completed ?? null,
        referral_code: privateMap.get(pub.id)?.referral_code || null,
        suspended_at: privateMap.get(pub.id)?.suspended_at || null,
        suspend_reason: privateMap.get(pub.id)?.suspend_reason || null,
      })) as AdminUser[];

      // Apply status filter on merged data (so pending/active actually filter users)
      if (statusFilter === 'active') merged = merged.filter(u => u.onboarding_completed === true);
      if (statusFilter === 'pending') merged = merged.filter(u => u.onboarding_completed !== true);
      if (statusFilter === 'suspended') merged = merged.filter(u => !!u.suspended_at);

      setUsers(merged);
    } catch (err) {
      console.error('Failed to fetch users:', err);
      toast.error('Failed to fetch users', err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [roleFilter, statusFilter, toast]);

  useEffect(() => { fetchStats(); fetchUsers(); }, [fetchStats, fetchUsers]);

  // Real-time subscription
  useEffect(() => {
    const channel = realtimeChannels.profiles(`admin-users-${Date.now()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => { fetchStats(); fetchUsers(); })
      .subscribe();
    channelRef.current = channel;
    return () => { channel.unsubscribe(); };
  }, [fetchStats, fetchUsers]);

  // Close dropdown on outside click
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setOpenDropdown(null);
      }
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  // ─── ACTIONS ─────────────────────────────────────────────────────

  const handleVerifyUser = async (userId: string, userName: string) => {
    setConfirmDialog({
      isOpen: true,
      title: 'Verify User',
      message: `✅ Verify "${userName}"? They will be marked as an active user.`,
      variant: 'info',
      confirmLabel: 'Verify',
      onConfirm: async () => {
        setActionLoading(`verify-${userId}`);
        try {
          await adminUpdate('profiles_private', userId, { onboarding_completed: true });
          await fetchUsers();
          toast.success(`User "${userName}" verified successfully`);
          setConfirmDialog(null);
        } catch (err) { 
          console.error(err);
          toast.error('Failed to verify user', err instanceof Error ? err.message : 'Unknown error');
        }
        finally { setActionLoading(null); setOpenDropdown(null); }
      },
    });
  };

  const handleTogglePro = async (userId: string, currentPro: boolean | null, userName: string) => {
    setConfirmDialog({
      isOpen: true,
      title: currentPro ? 'Remove Pro Status' : 'Grant Pro Status',
      message: `${currentPro ? '🔄 Remove Pro status from' : '⭐ Grant Pro status to'} "${userName}"?`,
      variant: 'warning',
      confirmLabel: currentPro ? 'Remove Pro' : 'Grant Pro',
      onConfirm: async () => {
        setActionLoading(`pro-${userId}`);
        try {
          await adminUpdate('profiles', userId, { is_pro: !currentPro });
          await fetchUsers();
          toast.success(`Pro status ${currentPro ? 'removed from' : 'granted to'} "${userName}"`);
          setConfirmDialog(null);
        } catch (err) { 
          console.error(err);
          toast.error('Failed to update pro status', err instanceof Error ? err.message : 'Unknown error');
        }
        finally { setActionLoading(null); setOpenDropdown(null); }
      },
    });
  };

  const handleMakeAdmin = async (userId: string, userName: string) => {
    setConfirmDialog({
      isOpen: true,
      title: 'Make Admin',
      message: `⚠️ Make "${userName}" an ADMIN? This gives full platform access.`,
      variant: 'warning',
      confirmLabel: 'Make Admin',
      onConfirm: async () => {
        setActionLoading(`admin-${userId}`);
        try {
          await adminUpdate('profiles', userId, { role: 'admin' });
          await fetchUsers();
          toast.success(`"${userName}" is now an admin`);
          setConfirmDialog(null);
        } catch (err) { 
          console.error(err);
          toast.error('Failed to make admin', err instanceof Error ? err.message : 'Unknown error');
        }
        finally { setActionLoading(null); setOpenDropdown(null); }
      },
    });
  };

  const handleSuspendUser = async (userId: string, userName: string) => {
    const reason = prompt(`🚫 Suspend "${userName}"? Enter reason (optional):`);
    if (reason === null) return; // User cancelled prompt
    setActionLoading(`suspend-${userId}`);
    try {
      // Suspension state lives in profiles_private since migration 20261221000000
      // (profiles PII-leak fix dropped suspended_at/suspend_reason from profiles).
      // Writing to profiles here would 500 in admin-data (unknown column).
      await adminUpdate('profiles_private', userId, {
        suspended_at: new Date().toISOString(),
        suspend_reason: reason?.trim() || null,
      });
      await fetchUsers();
      
      // Send suspension email (fire-and-forget). `email` lives in
      // profiles_private since migration 20261221000000.
      const { data: profile } = await adminQuery({
        table: 'profiles_private',
        select: 'email',
        filters: { id: userId },
        limit: 1,
      });
      if (profile?.[0]?.email) {
        supabase.functions.invoke('email-notifications', {
          method: 'POST',
          body: {
            type: 'account_suspended',
            data: {
              recipient_email: profile[0].email,
              recipient_name: userName,
              reason: reason?.trim() || undefined,
            },
          },
        }).catch(err => console.error('[Email notification failed]', err));
      }
    } catch (err) { 
      console.error(err);
      toast.error('Failed to suspend user', err instanceof Error ? err.message : 'Unknown error');
    }
    finally { setActionLoading(null); setOpenDropdown(null); }
  };

  const handleReactivateUser = async (userId: string, userName: string) => {
    setConfirmDialog({
      isOpen: true,
      title: 'Reactivate User',
      message: `🔄 Reactivate "${userName}"? They will regain full platform access.`,
      variant: 'warning',
      confirmLabel: 'Reactivate',
      onConfirm: async () => {
        setActionLoading(`reactivate-${userId}`);
        try {
          // Same as suspend: suspension state lives in profiles_private.
          await adminUpdate('profiles_private', userId, { suspended_at: null, suspend_reason: null });
          await fetchUsers();
          toast.success(`"${userName}" reactivated successfully`);
          setConfirmDialog(null);
        } catch (err) { 
          console.error(err);
          toast.error('Failed to reactivate user', err instanceof Error ? err.message : 'Unknown error');
        }
        finally { setActionLoading(null); setOpenDropdown(null); }
      },
    });
  };

  const handleViewProfile = (userId: string) => {
    window.open(`/freelancer/${userId}`, '_blank');
    setOpenDropdown(null);
  };

  const handleDeleteUser = async (userId: string, userName: string) => {
    setConfirmDialog({
      isOpen: true,
      title: 'Permanently Delete User',
      message: `🗑️ PERMANENTLY DELETE "${userName}"? This will remove their profile and all associated data. This cannot be undone!`,
      variant: 'danger',
      confirmLabel: 'Delete Permanently',
      onConfirm: async () => {
        setActionLoading(`delete-${userId}`);
        try {
          await adminDelete('profiles', userId);
          await fetchUsers();
          toast.success(`User "${userName}" permanently deleted`);
          setConfirmDialog(null);
        } catch (err) { 
          console.error(err);
          toast.error('Failed to delete user', err instanceof Error ? err.message : 'Unknown error');
        }
        finally { setActionLoading(null); setOpenDropdown(null); }
      },
    });
  };

  const handleSendEmail = (email: string) => {
    window.open(`mailto:${email}`, '_blank');
    setOpenDropdown(null);
  };

  const handleSendTemplateEmail = async () => {
    if (!emailModalUser?.email) return;
    setEmailSending(true);
    try {
      const data: Record<string, unknown> = {
        recipient_email: emailModalUser.email,
        recipient_name: emailModalUser.name,
      };
      if (emailType === 'admin_message') {
        data.title = emailTitle || 'Message from Growlanzo';
        data.subject = emailTitle || 'Message from Growlanzo';
        data.message = emailMessage || '';
      } else if (emailType === 'account_suspended') {
        data.reason = emailReason || undefined;
      } else if (emailType === 'verification_rejected') {
        data.rejection_reason = emailReason || undefined;
      } else if (emailType === 'welcome_account') {
        data.role = emailModalUser.role;
        data.provider = 'email';
      }
      const { error } = await supabase.functions.invoke('email-notifications', {
        method: 'POST',
        body: { type: emailType, data },
      });
      if (error) throw error;
      toast.success(`Email sent to ${emailModalUser.email}`);
      setEmailModalUser(null);
    } catch (err) {
      toast.error('Failed to send email', err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setEmailSending(false);
    }
  };

  // ─── FILTERED USERS ──────────────────────────────────────────────

  const filteredUsers = users.filter(u =>
    u.name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
    u.email?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="space-y-8 pb-20 lg:pb-0">
      {/* Header */}
      <div>
        <h1 className="font-display text-2xl font-bold text-white">User Management</h1>
        <p className="text-slate-400 text-sm mt-1">Monitor, verify, and manage all platform users</p>
      </div>

      {/* Stats Cards - Accurate counts from DB */}
      <div className="grid grid-cols-2 md:grid-cols-6 gap-4">
        {[
          { label: 'Total', value: statsData?.total ?? users.length, color: 'text-slate-100' },
          { label: 'Freelancers', value: statsData?.freelancers ?? users.filter(u => u.role === 'freelancer').length, color: 'text-emerald-400' },
          { label: 'Clients', value: statsData?.clients ?? users.filter(u => u.role === 'client').length, color: 'text-blue-400' },
          { label: 'Admins', value: statsData?.admins ?? users.filter(u => u.role === 'admin').length, color: 'text-purple-400' },
          { label: 'Pro', value: statsData?.pro ?? users.filter(u => u.is_pro).length, color: 'text-amber-400' },
          { label: 'Active', value: statsData?.active ?? users.filter(u => u.onboarding_completed).length, color: 'text-green-400' },
        ].map((stat, i) => (
          <div key={i} className="p-4 rounded-2xl" style={{ background: '#1E293B', border: '1px solid rgba(255,255,255,0.05)' }}>
            <p className="text-slate-500 text-[10px] font-bold uppercase tracking-widest mb-1">{stat.label}</p>
            <p className={`text-2xl font-bold ${stat.color}`}>{stat.value}</p>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center justify-between"
        style={{ background: '#1E293B', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '1rem', padding: '1rem' }}>
        <div className="flex items-center gap-3 flex-1 flex-wrap">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
            <input type="text" value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search by name or email..." className="w-full pl-9 pr-3 py-2 bg-slate-800/50 border border-white/5 rounded-lg text-sm text-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500" aria-label="Search by name or email..." />
          </div>
          <select value={roleFilter} onChange={e => setRoleFilter(e.target.value as any)}
            className="bg-slate-800 border border-white/5 text-[10px] font-bold uppercase rounded-lg px-3 py-2 text-slate-300 cursor-pointer">
            <option value="all">All Roles</option>
            <option value="freelancer">Freelancers</option>
            <option value="client">Clients</option>
            <option value="admin">Admins</option>
          </select>
          <select value={statusFilter} onChange={e => setStatusFilter(e.target.value as any)}
            className="bg-slate-800 border border-white/5 text-[10px] font-bold uppercase rounded-lg px-3 py-2 text-slate-300 cursor-pointer">
            <option value="all">All Status</option>
            <option value="active">Active</option>
            <option value="pending">Pending</option>
            <option value="pro">Pro</option>
            <option value="suspended">Suspended</option>
          </select>
        </div>
        <button onClick={fetchUsers}
          className="flex items-center gap-1.5 text-[10px] font-bold text-slate-400 hover:text-white px-3 py-2 rounded-lg hover:bg-white/5 transition-colors">
          <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {/* Users Table */}
      <div className="rounded-[2rem] overflow-hidden" style={{ background: '#1E293B', border: '1px solid rgba(255,255,255,0.05)' }}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="text-slate-500 uppercase text-[10px] font-bold tracking-widest border-b border-white/5">
                <th className="px-6 py-4">User</th>
                <th className="px-6 py-4">Role</th>
                <th className="px-6 py-4">Status</th>
                <th className="px-6 py-4">Joined</th>
                <th className="px-6 py-4">Referral</th>
                <th className="px-6 py-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {loading ? (
                <tr><td colSpan={6} className="px-6 py-12 text-center"><Loader2 className="w-6 h-6 animate-spin text-slate-500 mx-auto" /></td></tr>
              ) : filteredUsers.length === 0 ? (
                <tr><td colSpan={6} className="px-6 py-12 text-center text-slate-500 text-xs">No users found</td></tr>
              ) : (
                filteredUsers.map(user => (
                  <tr key={user.id} className="hover:bg-white/[0.02] transition-colors">
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <div className="h-9 w-9 rounded-lg bg-slate-700 flex items-center justify-center text-xs font-bold text-white shrink-0 overflow-hidden cursor-pointer"
                          onClick={() => handleViewProfile(user.id)}>
                          {user.avatar ? (
                            <img src={user.avatar} className="h-full w-full object-cover" alt={user.name} />
                          ) : getUserInitials(user.name)}
                        </div>
                        <div>
                          <p className="font-bold text-white text-sm">{user.name}</p>
                          <p className="text-[10px] text-slate-500 flex items-center gap-1">
                            <Mail className="w-3 h-3" /> {user.email}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      {user.is_super_admin ? (
                        <span className="text-[10px] font-bold uppercase text-amber-400">Owner</span>
                      ) : (
                        <span className={`text-[10px] font-bold uppercase ${user.role === 'freelancer' ? 'text-emerald-400' : user.role === 'client' ? 'text-blue-400' : 'text-purple-400'}`}>
                          {user.role}
                        </span>
                      )}
                      {user.is_pro && <span className="ml-1 text-[8px] bg-amber-500/20 text-amber-500 px-1 py-0.5 rounded-full uppercase font-bold">PRO</span>}
                    </td>
                    <td className="px-6 py-4">
                      <span className={`px-2 py-0.5 text-[10px] font-bold rounded-full uppercase ${user.onboarding_completed ? 'bg-emerald-500/10 text-emerald-400' : 'bg-amber-500/10 text-amber-400'}`}>
                        {user.onboarding_completed ? 'Active' : 'Pending'}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-slate-400 text-xs">{formatRelativeTime(user.created_at)}</td>
                    <td className="px-6 py-4 text-slate-500 text-[10px]">{user.referral_code || '—'}</td>
                    <td className="px-6 py-4 text-right">
                      <div className="flex items-center justify-end gap-1" ref={openDropdown === user.id ? dropdownRef : undefined}>
                        {/* Quick Actions */}
                        <button onClick={() => handleViewProfile(user.id)}
                          className="p-1.5 hover:bg-white/5 rounded-lg text-slate-400 hover:text-white transition-colors min-h-11 min-w-11" title="View Profile (opens in new tab)">
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button onClick={() => handleVerifyUser(user.id, user.name)}
                          disabled={actionLoading === `verify-${user.id}` || user.onboarding_completed}
                          className={`p-1.5 rounded-lg transition-colors ${user.onboarding_completed ? 'text-emerald-400 opacity-50 cursor-not-allowed' : 'text-emerald-400 hover:bg-emerald-500/10'} min-h-11 min-w-11`}
                          title={user.onboarding_completed ? 'Already Verified' : 'Verify User'}>
                          {actionLoading === `verify-${user.id}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle className="w-3.5 h-3.5" />}
                        </button>
                        <button onClick={() => handleTogglePro(user.id, user.is_pro, user.name)}
                          disabled={actionLoading === `pro-${user.id}`}
                          className={`p-1.5 rounded-lg transition-colors ${user.is_pro ? 'text-amber-400 hover:bg-amber-500/10' : 'text-slate-400 hover:text-amber-400 hover:bg-amber-500/10'} min-h-11 min-w-11`}
                          title={user.is_pro ? 'Remove Pro Status' : 'Grant Pro Status'}>
                          {actionLoading === `pro-${user.id}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Star className="w-3.5 h-3.5" />}
                        </button>
                        {/* More Actions Dropdown */}
                        <div className="relative">
                          <button onClick={() => setOpenDropdown(openDropdown === user.id ? null : user.id)}
                            className="p-1.5 hover:bg-white/5 rounded-lg text-slate-400 transition-colors min-h-11 min-w-11" title="More Actions">
                            <MoreHorizontal className="w-3.5 h-3.5" />
                          </button>
                          {openDropdown === user.id && (
                            <div className="absolute right-0 top-full mt-1 bg-slate-800 rounded-xl border border-slate-700 shadow-2xl z-50 min-w-[200px] py-1 animate-in fade-in slide-in-from-top-2">
                              {/* View Profile */}
                              <button onClick={() => handleViewProfile(user.id)}
                                className="w-full flex items-center gap-3 px-4 py-2.5 text-xs text-slate-300 hover:bg-white/5 hover:text-white transition-colors">
                                <ExternalLink className="w-3.5 h-3.5 text-blue-400" />
                                View Public Profile
                              </button>
                              {/* Send templated email */}
                              <button onClick={() => { setEmailModalUser(user); setEmailType('admin_message'); setEmailTitle(''); setEmailMessage(''); setEmailReason(''); }}
                                className="w-full flex items-center gap-3 px-4 py-2.5 text-xs text-slate-300 hover:bg-white/5 hover:text-white transition-colors">
                                <Send className="w-3.5 h-3.5 text-emerald-400" />
                                Send Template Email
                              </button>
                              {/* Open in mail client */}
                              <button onClick={() => handleSendEmail(user.email)}
                                className="w-full flex items-center gap-3 px-4 py-2.5 text-xs text-slate-300 hover:bg-white/5 hover:text-white transition-colors">
                                <Mail className="w-3.5 h-3.5 text-slate-400" />
                                Open in Mail Client
                              </button>
                              {/* Make Admin */}
                              {user.role !== 'admin' && (
                                <button onClick={() => handleMakeAdmin(user.id, user.name)}
                                  disabled={actionLoading === `admin-${user.id}`}
                                  className="w-full flex items-center gap-3 px-4 py-2.5 text-xs text-slate-300 hover:bg-white/5 hover:text-white transition-colors">
                                  {actionLoading === `admin-${user.id}` ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin text-purple-400" />
                                  ) : (
                                    <Shield className="w-3.5 h-3.5 text-purple-400" />
                                  )}
                                  Make Admin
                                </button>
                              )}
                              {/* Divider */}
                              <div className="my-1 border-t border-slate-700/50" />
                              {/* Hard Delete */}
                              <button onClick={() => handleDeleteUser(user.id, user.name)}
                                disabled={actionLoading === `delete-${user.id}`}
                                className="w-full flex items-center gap-3 px-4 py-2.5 text-xs text-red-400 hover:bg-red-500/10 transition-colors">
                                {actionLoading === `delete-${user.id}` ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Trash2 className="w-3.5 h-3.5" />
                                )}
                                Delete User Permanently
                              </button>
                              <div className="my-1 border-t border-slate-700/50" />
                              {user.suspended_at ? (
                                <button onClick={() => handleReactivateUser(user.id, user.name)}
                                  disabled={actionLoading === `reactivate-${user.id}`}
                                  className="w-full flex items-center gap-3 px-4 py-2.5 text-xs text-emerald-400 hover:bg-emerald-500/10 transition-colors">
                                  {actionLoading === `reactivate-${user.id}` ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <CheckCircle className="w-3.5 h-3.5" />
                                  )}
                                  Reactivate User
                                </button>
                              ) : (
                                <button onClick={() => handleSuspendUser(user.id, user.name)}
                                  disabled={actionLoading === `suspend-${user.id}`}
                                  className="w-full flex items-center gap-3 px-4 py-2.5 text-xs text-red-400 hover:bg-red-500/10 transition-colors">
                                  {actionLoading === `suspend-${user.id}` ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Ban className="w-3.5 h-3.5" />
                                  )}
                                  Suspend User
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Templated email modal */}
      {emailModalUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-slate-800 border border-slate-700 p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-white">Send template email</h2>
              <button onClick={() => setEmailModalUser(null)} className="text-slate-400 hover:text-white text-lg leading-none">×</button>
            </div>
            <p className="text-xs text-slate-400 mb-4">To: {emailModalUser.name} &lt;{emailModalUser.email}&gt;</p>
            <div className="space-y-3">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-500 mb-1.5">Situation / template</label>
                <select value={emailType} onChange={e => setEmailType(e.target.value)}
                  className="w-full px-3 py-2.5 bg-slate-900/50 border border-white/5 rounded-xl text-sm text-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500/20">
                  <option value="admin_message">Custom message (branded)</option>
                  <option value="account_suspended">Account suspended notice</option>
                  <option value="verification_approved">Identity verification approved</option>
                  <option value="verification_rejected">Identity verification rejected</option>
                  <option value="welcome_account">Welcome / onboarding</option>
                </select>
              </div>
              {emailType === 'admin_message' && (
                <>
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-500 mb-1.5">Subject / title</label>
                    <input value={emailTitle} onChange={e => setEmailTitle(e.target.value)}
                      placeholder="e.g. Update on your account"
                      className="w-full px-3 py-2.5 bg-slate-900/50 border border-white/5 rounded-xl text-sm text-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 placeholder:text-slate-600" />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-500 mb-1.5">Message</label>
                    <textarea value={emailMessage} onChange={e => setEmailMessage(e.target.value)} rows={4}
                      placeholder="Write the message to the user..."
                      className="w-full px-3 py-2.5 bg-slate-900/50 border border-white/5 rounded-xl text-sm text-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 placeholder:text-slate-600" />
                  </div>
                </>
              )}
              {(emailType === 'account_suspended' || emailType === 'verification_rejected') && (
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-500 mb-1.5">Reason</label>
                  <textarea value={emailReason} onChange={e => setEmailReason(e.target.value)} rows={3}
                    placeholder="Reason shown to the user"
                    className="w-full px-3 py-2.5 bg-slate-900/50 border border-white/5 rounded-xl text-sm text-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 placeholder:text-slate-600" />
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 mt-5">
              <button onClick={() => setEmailModalUser(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-400 hover:text-white hover:bg-white/5 transition-colors">
                Cancel
              </button>
              <button onClick={() => void handleSendTemplateEmail()} disabled={emailSending}
                className="px-4 py-2 rounded-xl bg-emerald-500 text-white text-xs font-bold hover:bg-emerald-400 disabled:opacity-60 transition-colors flex items-center gap-2">
                {emailSending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                Send now
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal */}
      {confirmDialog && (
        <ConfirmModal
          isOpen={confirmDialog.isOpen}
          onClose={() => setConfirmDialog(null)}
          onConfirm={confirmDialog.onConfirm}
          title={confirmDialog.title}
          message={confirmDialog.message}
          variant={confirmDialog.variant}
          confirmLabel={confirmDialog.confirmLabel}
        />
      )}
    </div>
  );
}
