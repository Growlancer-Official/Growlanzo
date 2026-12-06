import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, Eye, EyeOff, Shield, Loader2, AlertCircle, UserPlus, User, Mail } from 'lucide-react';
import { supabase, clearSupabaseAuthStorage } from '../../lib/supabase';
import { createOwnerAccount } from '../../lib/adminBootstrap';
import { BrandLogo } from '../../components/BrandLogo';

/**
 * AdminLoginPage — real-time email + password authentication via Supabase Auth.
 *
 * Two modes, both fully server-side:
 *   • normal: supabase.auth.signInWithPassword(); AdminAuthGuard reacts to the
 *     auth-state change and renders the console.
 *   • one-time owner setup: reached through a single-use setup link
 *     (/admin?setup=…). Name, email and password are sent to the admin-bootstrap
 *     edge function, which creates a confirmed account and grants the owner
 *     tier only while no owner exists. No verification code is involved.
 *
 * There are no pre-set, shared or demo admin credentials anywhere in this page.
 */
export function AdminLoginPage() {
  const navigate = useNavigate();

  // The setup token comes from the one-time link the operator generated
  // server-side. Read it once, during the first render (prerender-safe).
  const [setupToken] = useState(() =>
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('setup') || ''
      : '',
  );
  const isSetup = setupToken.length > 0;

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (name.trim().length < 2) {
      setError('Enter your full name.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) {
      setError('Enter a valid email address.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
      setError('Password must contain at least one letter and one number.');
      return;
    }
    if (password !== confirmPassword) {
      setError('The two passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const created = await createOwnerAccount({
        token: setupToken,
        name: name.trim(),
        email: email.trim().toLowerCase(),
        password,
      });
      if (!created.success) {
        setError(created.error || 'Could not create the owner account.');
        return;
      }

      // Account exists and owns the console — sign in with the same password so
      // the guard's real-time listener opens the dashboard.
      const { error: authError } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });
      if (authError) {
        setError('Account created. Please sign in with your new credentials.');
        window.history.replaceState({}, '', '/admin');
        return;
      }

      window.history.replaceState({}, '', '/admin');
      navigate('/admin', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Setup failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!email.trim() || !password.trim()) {
      setError('Please enter email and password');
      return;
    }

    setLoading(true);
    try {
      const { data, error: authError } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password: password.trim(),
      });

      if (authError) {
        if (authError.message.includes('Invalid login credentials')) {
          setError('Invalid email or password. Please try again.');
        } else if (authError.message.includes('Email not confirmed')) {
          setError('This account is not confirmed. Ask the platform owner to recreate it.');
        } else {
          setError(authError.message);
        }
        return;
      }

      if (!data.user) {
        setError('Login failed. Please try again.');
        return;
      }

      // Confirm the account really is an admin before navigating. This read is
      // server-side (RLS) and mirrors AdminAuthGuard; it only exists to give a
      // clear message instead of silently bouncing off the guard.
      const { data: priv } = await supabase
        .from('profiles_private')
        .select('is_admin')
        .eq('id', data.user.id)
        .maybeSingle();
      const { data: pub } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', data.user.id)
        .maybeSingle();

      if (priv?.is_admin !== true && pub?.role !== 'admin') {
        await supabase.auth.signOut().catch(() => {});
        clearSupabaseAuthStorage();
        setError('This account does not have admin access.');
        return;
      }

      navigate('/admin', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0F172A] flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        {/* Logo */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-3 mb-4">
            <BrandLogo variant="full" theme="inverse" className="h-12 w-auto" />
            <div className="text-left">
              <span className="text-[10px] uppercase tracking-widest text-emerald-400 font-bold">Admin Panel</span>
            </div>
          </div>
          <p className="text-slate-400 text-sm">Restricted Access — Authorized Personnel Only</p>
        </div>

        {/* Form */}
        <form
          onSubmit={isSetup ? handleSetup : handleLogin}
          className="p-8 rounded-[2rem]"
          style={{ background: '#1E293B', border: '1px solid rgba(255,255,255,0.05)' }}
        >
          <div className="flex items-center gap-3 mb-6">
            <div className="h-10 w-10 rounded-xl bg-emerald-500/10 flex items-center justify-center">
              <Shield className="w-5 h-5 text-emerald-400" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">
                {isSetup ? 'Create owner account' : 'Admin Login'}
              </h2>
              <p className="text-xs text-slate-500">
                {isSetup
                  ? 'One-time setup · email and password · no verification code'
                  : 'Sign in with your admin email and password'}
              </p>
            </div>
          </div>

          {/* Error */}
          {error && (
            <div className="mb-4 p-3 rounded-xl bg-red-500/10 border border-red-500/20 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-red-400 mt-0.5 shrink-0" />
              <p className="text-xs text-red-400">{error}</p>
            </div>
          )}

          {isSetup && (
            <div className="mb-4">
              <label htmlFor="admin-setup-name" className="block text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-2">
                Full name
              </label>
              <div className="relative">
                <User className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                <input
                  id="admin-setup-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your full name"
                  autoComplete="name"
                  autoFocus
                  className="w-full pl-11 pr-4 py-3 bg-slate-800/50 border border-white/5 rounded-xl text-sm text-white placeholder:text-slate-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all"
                />
              </div>
            </div>
          )}

          {/* Email */}
          <div className="mb-4">
            <label htmlFor="admin-login-email" className="block text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-2">
              Admin Email
            </label>
            <div className="relative">
              <Mail className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
              <input
                id="admin-login-email"
                type="email"
                aria-label="Admin email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="your admin email"
                autoComplete="email"
                autoFocus={!isSetup}
                className="w-full pl-11 pr-4 py-3 bg-slate-800/50 border border-white/5 rounded-xl text-sm text-white placeholder:text-slate-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all"
              />
            </div>
          </div>

          {/* Password */}
          <div className={isSetup ? 'mb-4' : 'mb-6'}>
            <label htmlFor="admin-login-password" className="block text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-2">
              Password
            </label>
            <div className="relative">
              <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
              <input
                id="admin-login-password"
                type={showPassword ? 'text' : 'password'}
                aria-label="Admin password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={isSetup ? 'Min 8 chars, letters + numbers' : 'Enter your admin password'}
                autoComplete={isSetup ? 'new-password' : 'current-password'}
                className="w-full pl-11 pr-11 py-3 bg-slate-800/50 border border-white/5 rounded-xl text-sm text-white placeholder:text-slate-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 transition-colors"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {isSetup && (
            <div className="mb-6">
              <label htmlFor="admin-setup-confirm" className="block text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-2">
                Confirm password
              </label>
              <input
                id="admin-setup-confirm"
                type={showPassword ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repeat the password"
                autoComplete="new-password"
                className="w-full px-4 py-3 bg-slate-800/50 border border-white/5 rounded-xl text-sm text-white placeholder:text-slate-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all"
              />
            </div>
          )}

          {/* Submit */}
          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold rounded-xl text-sm transition-all flex items-center justify-center gap-2"
          >
            {loading ? (
              <><Loader2 className="w-4 h-4 animate-spin" /> {isSetup ? 'Creating account...' : 'Signing in...'}</>
            ) : isSetup ? (
              <><UserPlus className="w-4 h-4" /> Create owner account</>
            ) : (
              <><Lock className="w-4 h-4" /> Access Admin Panel</>
            )}
          </button>

        </form>

        {/* Footer */}
        <p className="text-center mt-6 text-[10px] text-slate-600">
          Unauthorized access is prohibited and may result in legal action.
        </p>
      </div>
    </div>
  );
}
