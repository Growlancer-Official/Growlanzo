import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Crown,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Shield,
  User,
  UserPlus,
} from 'lucide-react';
import { supabase, clearSupabaseAuthStorage } from '../../lib/supabase';
import { createOwnerAccount, fetchAdminSetupStatus } from '../../lib/adminBootstrap';
import { adminTeamService } from '../../lib/adminTeam';
import { startAdminSignupFlow, endAdminSignupFlow } from '../../lib/adminSignupFlow';
import { BrandLogo } from '../../components/BrandLogo';

/**
 * AdminLoginPage — email + password authentication and account setup.
 *
 * Sections, all server-side:
 *   • Sign in   — supabase.auth.signInWithPassword(); AdminAuthGuard reacts to
 *                 the auth-state change and renders the console.
 *   • Sign up   — redeems a one-time setup link (/admin?setup=…) to create the
 *                 platform owner. Confirmed account, no code.
 *   • Sub-admin — owner-only email + password form, live on the same page right
 *                 after the owner signs up, and on the console team page later.
 *
 * There are no pre-set, shared or demo admin credentials anywhere in this page.
 */

type Mode = 'login' | 'signup';

interface Feedback {
  kind: 'error' | 'success';
  text: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function validateEmail(email: string): string | null {
  return EMAIL_RE.test(email.trim()) ? null : 'Enter a valid email address.';
}

function validatePassword(password: string): string | null {
  if (password.length < 8) return 'Password must be at least 8 characters.';
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Password must contain at least one letter and one number.';
  }
  return null;
}

function validateName(name: string): string | null {
  return name.trim().length >= 2 ? null : 'Enter the full name.';
}

const inputClass =
  'w-full pl-11 pr-4 py-3 bg-slate-800/50 border border-white/5 rounded-xl text-sm text-white placeholder:text-slate-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all disabled:opacity-50 disabled:cursor-not-allowed';

interface TextFieldProps {
  id: string;
  label: string;
  icon: typeof Mail;
  type?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  autoComplete?: string;
  autoFocus?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  trailing?: React.ReactNode;
}

function TextField({
  id,
  label,
  icon: Icon,
  type = 'text',
  value,
  onChange,
  placeholder,
  autoComplete,
  autoFocus,
  disabled,
  ariaLabel,
  trailing,
}: TextFieldProps) {
  return (
    <div>
      <label htmlFor={id} className="block text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-2">
        {label}
      </label>
      <div className="relative">
        <Icon className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
        <input
          id={id}
          type={type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          disabled={disabled}
          aria-label={ariaLabel}
          className={`${inputClass} ${trailing ? 'pr-11' : ''}`}
        />
        {trailing && (
          <div className="absolute right-4 top-1/2 -translate-y-1/2">{trailing}</div>
        )}
      </div>
    </div>
  );
}

export function AdminLoginPage() {
  const navigate = useNavigate();

  // A one-time setup token may arrive from the operator's link. Read it once,
  // during the first render (prerender-safe).
  const [setupToken] = useState(() =>
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('setup') || ''
      : '',
  );

  const [mode, setMode] = useState<Mode>(setupToken ? 'signup' : 'login');
  const [ownerExists, setOwnerExists] = useState<boolean | null>(null);
  const [ownerSignedIn, setOwnerSignedIn] = useState(false);

  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginLoading, setLoginLoading] = useState(false);

  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [ownerConfirm, setOwnerConfirm] = useState('');
  const [showOwnerPassword, setShowOwnerPassword] = useState(false);
  const [ownerFeedback, setOwnerFeedback] = useState<Feedback | null>(null);
  const [ownerLoading, setOwnerLoading] = useState(false);

  const [subName, setSubName] = useState('');
  const [subEmail, setSubEmail] = useState('');
  const [subPassword, setSubPassword] = useState('');
  const [subConfirm, setSubConfirm] = useState('');
  const [showSubPassword, setShowSubPassword] = useState(false);
  const [subFeedback, setSubFeedback] = useState<Feedback | null>(null);
  const [subLoading, setSubLoading] = useState(false);

  // Server truth for the signup section + whether this browser holds an owner
  // session (so the sub-admin form can be used right here).
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const status = await fetchAdminSetupStatus();
      if (!cancelled) setOwnerExists(status.ownerExists);

      const { data } = await supabase.auth.getSession();
      if (!data.session?.user) return;
      const owner = await adminTeamService.amIOwner();
      if (!cancelled) setOwnerSignedIn(owner);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);

    if (!loginEmail.trim() || !loginPassword.trim()) {
      setLoginError('Please enter email and password.');
      return;
    }

    setLoginLoading(true);
    try {
      const { data, error: authError } = await supabase.auth.signInWithPassword({
        email: loginEmail.trim().toLowerCase(),
        password: loginPassword.trim(),
      });

      if (authError) {
        if (authError.message.includes('Invalid login credentials')) {
          setLoginError('Invalid email or password. Please try again.');
        } else if (authError.message.includes('Email not confirmed')) {
          setLoginError('This account is not confirmed. Ask the platform owner to recreate it.');
        } else {
          setLoginError(authError.message);
        }
        return;
      }

      if (!data.user) {
        setLoginError('Login failed. Please try again.');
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
        setLoginError('This account does not have admin access.');
        return;
      }

      endAdminSignupFlow();
      navigate('/admin', { replace: true });
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Login failed. Please try again.');
    } finally {
      setLoginLoading(false);
    }
  };

  const handleOwnerSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setOwnerFeedback(null);

    const validation =
      validateName(ownerName) ||
      validateEmail(ownerEmail) ||
      validatePassword(ownerPassword) ||
      (ownerPassword !== ownerConfirm ? 'The two passwords do not match.' : null);
    if (validation) {
      setOwnerFeedback({ kind: 'error', text: validation });
      return;
    }

    setOwnerLoading(true);
    try {
      const created = await createOwnerAccount({
        token: setupToken,
        name: ownerName.trim(),
        email: ownerEmail.trim().toLowerCase(),
        password: ownerPassword,
      });
      if (!created.success) {
        setOwnerFeedback({ kind: 'error', text: created.error || 'Could not create the owner account.' });
        return;
      }

      // Keep this page visible after the guard sees the new owner session so the
      // sub-admin form below can be used immediately.
      startAdminSignupFlow();

      const { error: authError } = await supabase.auth.signInWithPassword({
        email: ownerEmail.trim().toLowerCase(),
        password: ownerPassword,
      });
      setOwnerExists(true);
      if (authError) {
        setOwnerFeedback({
          kind: 'success',
          text: 'Account created. Sign in with your new credentials to continue.',
        });
        setMode('login');
        setLoginEmail(ownerEmail.trim().toLowerCase());
        return;
      }

      setOwnerSignedIn(true);
      setOwnerPassword('');
      setOwnerConfirm('');
      setOwnerFeedback({
        kind: 'success',
        text: 'Owner account created. Add your first sub-admin below, or open the admin console.',
      });
    } catch (err) {
      setOwnerFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Setup failed. Please try again.',
      });
    } finally {
      setOwnerLoading(false);
    }
  };

  const handleSubAdminCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubFeedback(null);

    const validation =
      validateName(subName) ||
      validateEmail(subEmail) ||
      validatePassword(subPassword) ||
      (subPassword !== subConfirm ? 'The two passwords do not match.' : null);
    if (validation) {
      setSubFeedback({ kind: 'error', text: validation });
      return;
    }

    setSubLoading(true);
    try {
      const res = await adminTeamService.create({
        name: subName.trim(),
        email: subEmail.trim().toLowerCase(),
        password: subPassword,
      });
      if (!res.success) {
        setSubFeedback({ kind: 'error', text: res.error || 'Could not create the sub-admin account.' });
        return;
      }
      setSubFeedback({
        kind: 'success',
        text: `${subEmail.trim().toLowerCase()} can sign in at /admin now.`,
      });
      setSubName('');
      setSubEmail('');
      setSubPassword('');
      setSubConfirm('');
    } catch (err) {
      setSubFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not create the sub-admin account.',
      });
    } finally {
      setSubLoading(false);
    }
  };

  const handleOwnerSignOut = async () => {
    await supabase.auth.signOut().catch(() => {});
    clearSupabaseAuthStorage();
    endAdminSignupFlow();
    window.location.href = '/admin';
  };

  const openConsole = () => {
    endAdminSignupFlow();
    window.location.assign('/admin');
  };

  // Owner creation is closed to the public: the signup form opens only for a
  // one-time setup link (/admin?setup=…), never from public "first owner" signup.
  const ownerSignupOpen = Boolean(setupToken);
  const signupEnabled = ownerSignedIn || ownerSignupOpen;

  return (
    <div className="min-h-screen bg-[#0F172A] relative overflow-hidden flex items-center justify-center p-4 py-10">
      <div className="pointer-events-none absolute -top-32 -left-24 h-80 w-80 rounded-full bg-emerald-500/10 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-32 -right-24 h-80 w-80 rounded-full bg-sky-500/10 blur-3xl" />

      <div className="relative w-full max-w-lg">
        {/* Brand */}
        <div className="text-center mb-7">
          <div className="inline-flex items-center gap-3 mb-3">
            <BrandLogo variant="full" theme="inverse" className="h-11 w-auto" />
            <span className="text-[10px] uppercase tracking-widest text-emerald-400 font-bold border border-emerald-500/30 rounded-full px-2.5 py-1">
              Admin
            </span>
          </div>
          <p className="text-slate-400 text-sm">Manage the marketplace — restricted access</p>
        </div>

        <div
          className="p-7 rounded-[2rem] shadow-2xl shadow-black/40"
          style={{ background: '#1E293B', border: '1px solid rgba(255,255,255,0.06)' }}
        >
          {ownerSignedIn ? (
            /* ── Owner session: add sub-admins, then open the console ──────── */
            <div className="space-y-6">
              <div className="flex items-start gap-3">
                <div className="h-10 w-10 rounded-xl bg-amber-500/10 flex items-center justify-center shrink-0">
                  <Crown className="w-5 h-5 text-amber-400" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-white">Owner signed in</h2>
                  <p className="text-xs text-slate-500">
                    Create sub-admin accounts with an email and password you choose.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={openConsole}
                className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-sm transition-all flex items-center justify-center gap-2"
              >
                Open admin console <ArrowRight className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-3">
                <div className="h-px flex-1 bg-white/10" />
                <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                  Add a sub-admin
                </span>
                <div className="h-px flex-1 bg-white/10" />
              </div>

              {subFeedback && (
                <FeedbackBox feedback={subFeedback} />
              )}

              <SubAdminForm
                name={subName}
                onName={setSubName}
                email={subEmail}
                onEmail={setSubEmail}
                password={subPassword}
                onPassword={setSubPassword}
                confirm={subConfirm}
                onConfirm={setSubConfirm}
                showPassword={showSubPassword}
                onTogglePassword={() => setShowSubPassword((v) => !v)}
                loading={subLoading}
                disabled={false}
                onSubmit={handleSubAdminCreate}
              />

              <button
                type="button"
                onClick={() => void handleOwnerSignOut()}
                className="w-full inline-flex items-center justify-center gap-2 text-xs text-slate-500 hover:text-slate-300 transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" /> Sign out
              </button>
            </div>
          ) : (
            <>
              {/* Tabs */}
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-900/60 mb-6">
                {(['login', 'signup'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setMode(tab)}
                    className={`py-2.5 rounded-lg text-sm font-semibold transition-all ${
                      mode === tab
                        ? 'bg-emerald-600 text-white shadow'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tab === 'login' ? 'Sign in' : 'Sign up'}
                  </button>
                ))}
              </div>

              {mode === 'login' ? (
                <form onSubmit={handleLogin} className="space-y-4">
                  <div className="flex items-center gap-3 mb-2">
                    <div className="h-9 w-9 rounded-xl bg-emerald-500/10 flex items-center justify-center">
                      <Shield className="w-4 h-4 text-emerald-400" />
                    </div>
                    <div>
                      <h2 className="text-base font-bold text-white">Admin login</h2>
                      <p className="text-[11px] text-slate-500">Owner and sub-admins sign in here.</p>
                    </div>
                  </div>

                  {loginError && <FeedbackBox feedback={{ kind: 'error', text: loginError }} />}

                  <TextField
                    id="admin-login-email"
                    label="Admin email"
                    icon={Mail}
                    type="email"
                    value={loginEmail}
                    onChange={setLoginEmail}
                    placeholder="you@example.com"
                    autoComplete="email"
                    autoFocus
                    ariaLabel="Admin email"
                  />
                  <TextField
                    id="admin-login-password"
                    label="Password"
                    icon={Lock}
                    type={showLoginPassword ? 'text' : 'password'}
                    value={loginPassword}
                    onChange={setLoginPassword}
                    placeholder="Enter your admin password"
                    autoComplete="current-password"
                    ariaLabel="Admin password"
                    trailing={
                      <button
                        type="button"
                        onClick={() => setShowLoginPassword((v) => !v)}
                        aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                        className="text-slate-500 hover:text-slate-300 transition-colors"
                      >
                        {showLoginPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    }
                  />

                  <button
                    type="submit"
                    disabled={loginLoading}
                    className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold rounded-xl text-sm transition-all flex items-center justify-center gap-2"
                  >
                    {loginLoading ? (
                      <><Loader2 className="w-4 h-4 animate-spin" /> Signing in...</>
                    ) : (
                      <><Lock className="w-4 h-4" /> Access admin panel</>
                    )}
                  </button>
                </form>
              ) : (
                /* ── Sign up: owner account, then sub-admin accounts ──────── */
                <div className="space-y-6">
                  <div className="flex items-center gap-3">
                    <div className="h-9 w-9 rounded-xl bg-emerald-500/10 flex items-center justify-center">
                      <UserPlus className="w-4 h-4 text-emerald-400" />
                    </div>
                    <div>
                      <h2 className="text-base font-bold text-white">Create admin account</h2>
                      <p className="text-[11px] text-slate-500">
                        {setupToken
                          ? 'One-time owner setup — email and password, no code.'
                          : 'First-time setup — becomes the platform owner.'}
                      </p>
                    </div>
                  </div>

                  {ownerExists === null && (
                    <p className="text-[11px] text-slate-500 flex items-center gap-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> Checking setup status...
                    </p>
                  )}

                  {ownerExists === true && !setupToken && (
                    <FeedbackBox
                      feedback={{
                        kind: 'error',
                        text: 'The owner account already exists. Sign in, or ask the owner to add you as a sub-admin.',
                      }}
                    />
                  )}

                  {ownerSignupOpen && (
                    <>
                      {ownerFeedback && <FeedbackBox feedback={ownerFeedback} />}
                      <form onSubmit={handleOwnerSignup} className="space-y-4">
                        <TextField
                          id="admin-signup-name"
                          label="Full name"
                          icon={User}
                          value={ownerName}
                          onChange={setOwnerName}
                          placeholder="Your full name"
                          autoComplete="name"
                          autoFocus={!setupToken}
                        />
                        <TextField
                          id="admin-signup-email"
                          label="Email"
                          icon={Mail}
                          type="email"
                          value={ownerEmail}
                          onChange={setOwnerEmail}
                          placeholder="you@example.com"
                          autoComplete="email"
                        />
                        <TextField
                          id="admin-signup-password"
                          label="Password"
                          icon={Lock}
                          type={showOwnerPassword ? 'text' : 'password'}
                          value={ownerPassword}
                          onChange={setOwnerPassword}
                          placeholder="Min 8 chars, letters + numbers"
                          autoComplete="new-password"
                          trailing={
                            <button
                              type="button"
                              onClick={() => setShowOwnerPassword((v) => !v)}
                              aria-label={showOwnerPassword ? 'Hide password' : 'Show password'}
                              className="text-slate-500 hover:text-slate-300 transition-colors"
                            >
                              {showOwnerPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                          }
                        />
                        <TextField
                          id="admin-signup-confirm"
                          label="Confirm password"
                          icon={Lock}
                          type={showOwnerPassword ? 'text' : 'password'}
                          value={ownerConfirm}
                          onChange={setOwnerConfirm}
                          placeholder="Repeat the password"
                          autoComplete="new-password"
                        />

                        <button
                          type="submit"
                          disabled={ownerLoading}
                          className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold rounded-xl text-sm transition-all flex items-center justify-center gap-2"
                        >
                          {ownerLoading ? (
                            <><Loader2 className="w-4 h-4 animate-spin" /> Creating account...</>
                          ) : (
                            <><UserPlus className="w-4 h-4" /> Create owner account</>
                          )}
                        </button>
                      </form>
                    </>
                  )}

                  {/* Sub-admin accounts live right below the signup form. */}
                  <div className="flex items-center gap-3">
                    <div className="h-px flex-1 bg-white/10" />
                    <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                      Sub-admin account
                    </span>
                    <div className="h-px flex-1 bg-white/10" />
                  </div>

                  {!signupEnabled ? (
                    <p className="text-xs text-slate-500 leading-relaxed">
                      Sub-admins are created by the platform owner. Sign in as the owner to add one.
                    </p>
                  ) : (
                    <>
                      <p className="text-xs text-slate-500 leading-relaxed">
                        Create a confirmed admin account with an email and password. It gets full
                        console access but cannot add or remove admins.
                      </p>
                      {subFeedback && <FeedbackBox feedback={subFeedback} />}
                      <SubAdminForm
                        name={subName}
                        onName={setSubName}
                        email={subEmail}
                        onEmail={setSubEmail}
                        password={subPassword}
                        onPassword={setSubPassword}
                        confirm={subConfirm}
                        onConfirm={setSubConfirm}
                        showPassword={showSubPassword}
                        onTogglePassword={() => setShowSubPassword((v) => !v)}
                        loading={subLoading}
                        disabled={!ownerSignedIn}
                        onSubmit={handleSubAdminCreate}
                      />
                      {!ownerSignedIn && (
                        <button
                          type="button"
                          onClick={() => setMode('login')}
                          className="text-xs font-semibold text-emerald-400 hover:text-emerald-300 transition-colors"
                        >
                          Sign in as the owner to use this form
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        <p className="text-center mt-6 text-[10px] text-slate-600">
          Unauthorized access is prohibited and may result in legal action.
        </p>
      </div>
    </div>
  );
}

function FeedbackBox({ feedback }: { feedback: Feedback }) {
  const isSuccess = feedback.kind === 'success';
  return (
    <div
      className={`p-3 rounded-xl border flex items-start gap-2 ${
        isSuccess
          ? 'bg-emerald-500/10 border-emerald-500/20'
          : 'bg-red-500/10 border-red-500/20'
      }`}
    >
      {isSuccess ? (
        <CheckCircle2 className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
      ) : (
        <AlertCircle className="w-4 h-4 text-red-400 mt-0.5 shrink-0" />
      )}
      <p className={`text-xs ${isSuccess ? 'text-emerald-300' : 'text-red-400'}`}>{feedback.text}</p>
    </div>
  );
}

interface SubAdminFormProps {
  name: string;
  onName: (value: string) => void;
  email: string;
  onEmail: (value: string) => void;
  password: string;
  onPassword: (value: string) => void;
  confirm: string;
  onConfirm: (value: string) => void;
  showPassword: boolean;
  onTogglePassword: () => void;
  loading: boolean;
  disabled: boolean;
  onSubmit: (e: React.FormEvent) => void;
}

function SubAdminForm({
  name,
  onName,
  email,
  onEmail,
  password,
  onPassword,
  confirm,
  onConfirm,
  showPassword,
  onTogglePassword,
  loading,
  disabled,
  onSubmit,
}: SubAdminFormProps) {
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <TextField
        id="admin-sub-name"
        label="Full name"
        icon={User}
        value={name}
        onChange={onName}
        placeholder="Sub-admin full name"
        autoComplete="off"
        disabled={disabled}
      />
      <TextField
        id="admin-sub-email"
        label="Email"
        icon={Mail}
        type="email"
        value={email}
        onChange={onEmail}
        placeholder="subadmin@example.com"
        autoComplete="off"
        disabled={disabled}
      />
      <TextField
        id="admin-sub-password"
        label="Password"
        icon={Lock}
        type={showPassword ? 'text' : 'password'}
        value={password}
        onChange={onPassword}
        placeholder="Min 8 chars, letters + numbers"
        autoComplete="new-password"
        disabled={disabled}
        trailing={
          <button
            type="button"
            onClick={onTogglePassword}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            className="text-slate-500 hover:text-slate-300 transition-colors"
          >
            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        }
      />
      <TextField
        id="admin-sub-confirm"
        label="Confirm password"
        icon={Lock}
        type={showPassword ? 'text' : 'password'}
        value={confirm}
        onChange={onConfirm}
        placeholder="Repeat the password"
        autoComplete="new-password"
        disabled={disabled}
      />

      <button
        type="submit"
        disabled={loading || disabled}
        className="w-full py-3 bg-white/5 hover:bg-white/10 border border-white/10 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold rounded-xl text-sm transition-all flex items-center justify-center gap-2"
      >
        {loading ? (
          <><Loader2 className="w-4 h-4 animate-spin" /> Creating sub-admin...</>
        ) : (
          <><UserPlus className="w-4 h-4" /> Create sub-admin</>
        )}
      </button>
    </form>
  );
}
