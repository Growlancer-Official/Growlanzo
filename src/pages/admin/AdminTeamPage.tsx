import { useCallback, useEffect, useState } from 'react';
import {
  ShieldCheck, UserPlus, Loader2, Eye, EyeOff, RefreshCw, Crown,
  Shield, Trash2, AlertCircle, Mail, Clock, CheckCircle2,
} from 'lucide-react';
import { useToast } from '../../components/Toast';
import { ConfirmModal } from '../../components/ConfirmModal';
import { adminTeamService, type AdminTeamMember } from '../../lib/adminTeam';

function formatDateTime(value: string | null): string {
  if (!value) return '—';
  try {
    return new Date(value).toLocaleString('en-IN', {
      day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    });
  } catch {
    return value;
  }
}

/**
 * AdminTeamPage — owner-only admin signup + team roster.
 *
 * Only the platform owner (profiles_private.is_super_admin) can open the form.
 * The edge function re-checks that flag on every create/revoke, so a sub-admin
 * who reaches this route sees the restricted panel and cannot write anything.
 */
export function AdminTeamPage() {
  const toast = useToast();

  const [isOwner, setIsOwner] = useState<boolean | null>(null);
  const [members, setMembers] = useState<AdminTeamMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Signup form
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Revoke
  const [revokeTarget, setRevokeTarget] = useState<AdminTeamMember | null>(null);
  const [revoking, setRevoking] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await adminTeamService.list();
    if (!res.success) setError(res.error || 'Failed to load the admin team');
    else setMembers(res.members || []);
    setLoading(false);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const owner = await adminTeamService.amIOwner();
      if (cancelled) return;
      setIsOwner(owner);
      if (owner) await load();
      else setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [load]);

  // Real-time roster: one signal row per owner action.
  useEffect(() => {
    if (!isOwner) return;
    const unsubscribe = adminTeamService.subscribe((event) => {
      void load();
      if (event?.action === 'created') {
        toast.info('Admin added', `${event.email || 'A new admin'} now has full admin access.`);
      } else if (event?.action === 'revoked') {
        toast.info('Admin removed', `${event.email || 'An admin'} lost admin access.`);
      }
    });
    return () => { unsubscribe(); };
  }, [isOwner, load, toast]);

  const validateForm = (): string | null => {
    if (name.trim().length < 2) return 'Enter the admin’s full name.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) return 'Enter a valid email address.';
    if (password.length < 8) return 'Password must be at least 8 characters.';
    if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
      return 'Password must contain at least one letter and one number.';
    }
    if (password !== confirmPassword) return 'The two passwords do not match.';
    return null;
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const validation = validateForm();
    if (validation) {
      setFormError(validation);
      return;
    }

    setSubmitting(true);
    try {
      const res = await adminTeamService.create({
        name: name.trim(),
        email: email.trim().toLowerCase(),
        password,
      });
      if (!res.success) {
        setFormError(res.error || 'Could not create the admin account');
        return;
      }
      toast.success('Admin account created', `${email.trim().toLowerCase()} can sign in at /admin now.`);
      setName('');
      setEmail('');
      setPassword('');
      setConfirmPassword('');
      await load();
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevoke = async () => {
    if (!revokeTarget) return;
    setRevoking(true);
    try {
      const res = await adminTeamService.revoke(revokeTarget.id);
      if (!res.success) {
        toast.error('Could not remove admin', res.error);
        return;
      }
      toast.success('Admin access removed', `${revokeTarget.email || revokeTarget.name || 'The account'} is back to a normal account.`);
      setRevokeTarget(null);
      await load();
    } finally {
      setRevoking(false);
    }
  };

  if (isOwner === null) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="w-8 h-8 animate-spin text-emerald-500" />
      </div>
    );
  }

  if (!isOwner) {
    return (
      <div className="max-w-2xl">
        <div className="bg-slate-900/60 border border-white/5 rounded-2xl p-8 text-center">
          <div className="w-14 h-14 rounded-2xl bg-amber-500/10 flex items-center justify-center mx-auto mb-4">
            <Shield className="w-7 h-7 text-amber-400" />
          </div>
          <h1 className="text-xl font-bold text-white mb-2">Owner-only area</h1>
          <p className="text-sm text-slate-400 leading-relaxed">
            Admin accounts can only be created or removed by the platform owner.
            Your admin access works everywhere else in the console.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Crown className="w-4 h-4 text-amber-400" />
            <span className="text-[10px] font-bold uppercase tracking-widest text-amber-400">Owner only</span>
          </div>
          <h1 className="text-2xl font-bold text-white">Admin Signup &amp; Team</h1>
          <p className="text-sm text-slate-400 mt-1">
            Create sub-admin accounts with an email and password you choose. Sub-admins get the full admin console;
            only you can add or remove them.
          </p>
        </div>
        <button
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-sm font-medium transition-colors disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {/* New admin signup */}
      <div className="bg-slate-900/60 border border-white/5 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-white/5 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/10 flex items-center justify-center">
            <UserPlus className="w-4 h-4 text-emerald-400" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-white">New admin signup</h2>
            <p className="text-[11px] text-slate-500">The account is created confirmed — no email verification step.</p>
          </div>
        </div>

        <form onSubmit={handleCreate} className="p-6 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="admin-team-name" className="block text-[11px] font-bold uppercase tracking-widest text-slate-500 mb-2">
                Full name
              </label>
              <input
                id="admin-team-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Rahul Sharma"
                autoComplete="off"
                className="w-full px-4 py-2.5 bg-slate-800/60 rounded-xl border border-white/5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500" aria-label="e.g. Rahul Sharma" />
            </div>
            <div>
              <label htmlFor="admin-team-email" className="block text-[11px] font-bold uppercase tracking-widest text-slate-500 mb-2">
                Email
              </label>
              <input
                id="admin-team-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin2@growlancer.com"
                autoComplete="off"
                className="w-full px-4 py-2.5 bg-slate-800/60 rounded-xl border border-white/5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500" aria-label="admin2@growlancer.com" />
            </div>
            <div>
              <label htmlFor="admin-team-password" className="block text-[11px] font-bold uppercase tracking-widest text-slate-500 mb-2">
                Password
              </label>
              <div className="relative">
                <input
                  id="admin-team-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Min 8 chars, letters + numbers"
                  autoComplete="new-password"
                  className="w-full px-4 py-2.5 pr-11 bg-slate-800/60 rounded-xl border border-white/5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500" aria-label="Min 8 chars, letters + numbers" />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <div>
              <label htmlFor="admin-team-confirm" className="block text-[11px] font-bold uppercase tracking-widest text-slate-500 mb-2">
                Confirm password
              </label>
              <input
                id="admin-team-confirm"
                type={showPassword ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repeat the password"
                autoComplete="new-password"
                className="w-full px-4 py-2.5 bg-slate-800/60 rounded-xl border border-white/5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500" aria-label="Repeat the password" />
            </div>
          </div>

          {formError && (
            <div className="flex items-start gap-2 text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-3">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" /> {formError}
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5" /> Share these credentials with the admin yourself — they are not emailed.
            </p>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold transition-colors disabled:opacity-50"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
              {submitting ? 'Creating…' : 'Create admin account'}
            </button>
          </div>
        </form>
      </div>

      {/* Roster */}
      <div className="bg-slate-900/60 border border-white/5 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-white/5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#0B0F0C]/10 flex items-center justify-center">
              <ShieldCheck className="w-4 h-4 text-blue-400" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">Admin team</h2>
              <p className="text-[11px] text-slate-500">Updates live when an admin is added or removed.</p>
            </div>
          </div>
          <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-400 flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" /> Live
          </span>
        </div>

        {error && (
          <div className="m-6 flex items-start gap-2 text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-3">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" /> {error}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="text-[10px] text-slate-500 uppercase tracking-widest border-b border-white/5">
                <th className="py-3 px-6">Admin</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Added</th>
                <th className="py-3 px-4">Last sign-in</th>
                <th className="py-3 px-6 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {members.map((member) => (
                <tr key={member.id} className="border-b border-white/5 text-xs text-slate-300 hover:bg-white/5 transition-colors">
                  <td className="py-3 px-6">
                    <p className="font-bold text-white">{member.name || 'Admin'}</p>
                    <p className="text-[11px] text-slate-500">{member.email || '—'}</p>
                  </td>
                  <td className="py-3 px-4">
                    {member.is_super_admin ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-bold uppercase bg-amber-500/10 text-amber-400">
                        <Crown className="w-3 h-3" /> Owner
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-bold uppercase bg-emerald-500/10 text-emerald-400">
                        <CheckCircle2 className="w-3 h-3" /> Sub-admin
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-slate-400">{formatDateTime(member.added_at)}</td>
                  <td className="py-3 px-4 text-slate-400">
                    {member.last_sign_in_at ? (
                      <span className="inline-flex items-center gap-1.5">
                        <Clock className="w-3 h-3" /> {formatDateTime(member.last_sign_in_at)}
                      </span>
                    ) : 'Never'}
                  </td>
                  <td className="py-3 px-6 text-right">
                    {member.is_super_admin ? (
                      <span className="text-[10px] text-slate-500 uppercase tracking-widest">Protected</span>
                    ) : (
                      <button
                        onClick={() => setRevokeTarget(member)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-500/10 text-red-400 hover:bg-red-500/20 text-[11px] font-bold transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Remove
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {!loading && members.length === 0 && !error && (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-slate-500">
                    No admin accounts yet.
                  </td>
                </tr>
              )}
              {loading && (
                <tr>
                  <td colSpan={5} className="py-10 text-center">
                    <Loader2 className="w-5 h-5 animate-spin text-emerald-500 mx-auto" />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmModal
        isOpen={revokeTarget !== null}
        onClose={() => { if (!revoking) setRevokeTarget(null); }}
        onConfirm={handleRevoke}
        title="Remove admin access?"
        message={`${revokeTarget?.email || revokeTarget?.name || 'This account'} will lose the admin console. Their normal Growlanzo account and data stay intact.`}
        confirmLabel="Remove admin"
        variant="danger"
        loading={revoking}
      />
    </div>
  );
}
