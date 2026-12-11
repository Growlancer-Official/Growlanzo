import { Outlet, Link, useNavigate, useLocation } from 'react-router-dom';
import { Menu, X, LayoutDashboard, AlertTriangle, CircleDollarSign, HelpCircle, Info, LayoutGrid, Loader2, LogIn, Mail, Package, Trophy, UserPlus, Users, Zap } from 'lucide-react';
import { useState, useEffect } from 'react';
import { ROUTES } from '../routes';
import { useAuth } from '../context/AuthContext';
import { LoginModal } from '../components/LoginModal';
import { SignupModal } from '../components/SignupModal';
import { SiteFooter } from '../components/SiteFooter';
import { buildModalCleanupUrl } from '../lib/referralCode';
import { getPostAuthPath } from '../lib/authAction';
import { isFeatureEnabled } from '../lib/featureFlags';
import { BrandLogo } from '../components/BrandLogo';

export function MainLayout() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
  const [isSignupModalOpen, setIsSignupModalOpen] = useState(false);
  const [signupRole, setSignupRole] = useState<'freelancer' | 'client' | undefined>(undefined);
  const { isAuthenticated, role, user, session, isLoading: authLoading } = useAuth();
  const isRestoringSession = !isAuthenticated && (Boolean(session) || authLoading);
  const navigate = useNavigate();
  const location = useLocation();

  // A signed-in visitor never has to sign in again. Every entry point that
  // opens a login/signup form — the `?modal=login` links, old bookmarks,
  // `/login`, and the header CTAs — resumes the persisted session instead, so
  // nobody is walked back through GitHub/LinkedIn just to reach a dashboard
  // they already have. (Switching accounts is an explicit action: log out, or
  // "use a different account" in the modal.)
  const resumeDestination = isAuthenticated && user ? getPostAuthPath(user) : null;

  // 🔑 The unresolved window, which is the whole point. Auth restore is
  // asynchronous (session read + server validation + profile fetch), and until
  // it settles this page does NOT know whether the visitor is a returning user.
  // Login must not be offered in that window: it is the button a signed-in user
  // tapped right before being sent back through GitHub/LinkedIn, and it is also
  // what the pre-rendered shell baked in, so a signed-in visitor saw it flash on
  // every page load. The space is reserved instead. A genuinely signed-out
  // visitor gets Login/Signup the moment the restore settles (milliseconds when
  // nothing is stored), and a session that yields no user after loading — a dead
  // token — still gets Login back so the person can sign in again.

  // Escape closes the mobile menu (Section-1G: every dismissible overlay must
  // close on Escape, not just the toggle button). No-op when menu is closed.
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [mobileMenuOpen]);

  // Check URL params to open modal on page load
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const modal = params.get('modal');
    const roleParam = params.get('role') as 'freelancer' | 'client' | null;

    if (authLoading) return; // wait for the session before deciding modal vs. resume

    if ((modal === 'login' || modal === 'signup') && resumeDestination) {
      // Already signed in — the modal is a dead end, go straight to the app.
      window.history.replaceState(null, '', buildModalCleanupUrl(location.pathname, location.search));
      navigate(resumeDestination, { replace: true });
      return;
    }

    if (modal === 'login') {
      setIsLoginModalOpen(true);
      // Clean URL params without triggering React Router navigation (prevents race conditions with lazy-loaded components)
      window.history.replaceState(null, '', buildModalCleanupUrl(location.pathname, location.search));
    } else if (modal === 'signup') {
      if (roleParam) setSignupRole(roleParam);
      setIsSignupModalOpen(true);
      // Clean URL params without triggering React Router navigation — but keep
      // `ref`: the OAuth call reads it later, after the modal is open.
      window.history.replaceState(null, '', buildModalCleanupUrl(location.pathname, location.search));
    }
  }, [location.search, location.pathname, navigate, resumeDestination, authLoading]);

  const handleOpenLogin = () => {
    if (resumeDestination) {
      navigate(resumeDestination, { replace: true });
      return;
    }
    setIsLoginModalOpen(true);
    setMobileMenuOpen(false);
  };

  const handleOpenSignup = (role?: 'freelancer' | 'client') => {
    if (resumeDestination) {
      navigate(resumeDestination, { replace: true });
      return;
    }
    if (role) {
      setSignupRole(role);
    } else {
      // 🆕 No role param → don't pre-select any role in SignupModal
      setSignupRole(undefined);
    }
    setIsSignupModalOpen(true);
    setMobileMenuOpen(false);
  };

  const handleCloseLogin = () => {
    setIsLoginModalOpen(false);
  };

  const handleCloseSignup = () => {
    setIsSignupModalOpen(false);
  };

  const handleSwitchToSignup = () => {
    setIsLoginModalOpen(false);
    setIsSignupModalOpen(true);
  };

  const handleSwitchToLogin = () => {
    setIsSignupModalOpen(false);
    setIsLoginModalOpen(true);
  };

  return (
    <div className="min-h-screen flex flex-col bg-cream">
      {/* Skip to content (WCAG 2.4.1) */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[200] focus:px-4 focus:py-2 focus:bg-emerald-600 focus:text-white focus:rounded-lg focus:shadow-lg"
      >
        Skip to main content
      </a>
      {/* Header */}
      <header className="sticky top-0 z-50 bg-white border-b border-slate-200">
        <div className="mx-auto max-w-[100rem] px-4 sm:px-6 lg:px-8 2xl:px-12">
          <div className="h-16 flex items-center justify-between gap-3">
            {/* Logo — the wordmark is wide (700:123). Below `sm` the badge and
                tagline are dropped so the logo + theme toggle + Signup + menu
                stay inside a 360px header instead of overflowing it. */}
            <Link to="/" className="flex items-center gap-3 group min-w-0">
              <BrandLogo variant="wordmark" className="h-7 sm:h-10 w-auto max-w-full object-contain object-left" />
              <div className="leading-tight hidden sm:block">
                <div className="flex items-center gap-1.5">
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-700 ring-1 ring-amber-200 text-[9px] font-bold uppercase tracking-wide">Beta</span>
                </div>
                <div className="text-[10px] sm:text-xs text-slate-500 -mt-0.5">AI freelancing marketplace</div>
              </div>
            </Link>

            {/* Desktop nav — professional text like Upwork/Fiverr.
                ⚠️ `xl:flex`, NOT `lg:flex`: at the 1024px breakpoint this nav is
                918px wide and the header needs ~1258px total, so between
                1024px and ~1245px (iPad landscape, 11" iPad Pro, small laptop
                windows, split-screen) the nav was cut off AND the Login/Signup
                buttons were pushed off-screen (body overflow-x: clip hides
                them, so they were unclickable). The hamburger menu is complete
                and working, so 1024–1279px now uses it.
                `min-w-0 overflow-x-auto`: on wide-font environments (Linux/
                DejaVu system fonts) even 1280px was borderline — the nav now
                SHRINKS and scrolls inside its own track instead of pushing the
                Login/Signup buttons off-screen. Links are shrink-0 + nowrap so
                they never squish or wrap. */}
            <nav className="hidden xl:flex items-center gap-0.5 text-[11px] text-slate-600 min-w-0 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <Link to={ROUTES.HOW_IT_WORKS} className="px-2.5 py-1.5 rounded-md hover:text-slate-900 hover:bg-slate-50 transition-colors font-medium whitespace-nowrap shrink-0">How it works</Link>
              <Link to={ROUTES.CATEGORIES} className="px-2.5 py-1.5 rounded-md hover:text-slate-900 hover:bg-slate-50 transition-colors font-medium whitespace-nowrap shrink-0">Categories</Link>
              <Link to={ROUTES.FREELANCERS} className="px-2.5 py-1.5 rounded-md hover:text-slate-900 hover:bg-slate-50 transition-colors font-medium whitespace-nowrap shrink-0">Find Talent</Link>
              <Link to={ROUTES.SERVICES} className="px-2.5 py-1.5 rounded-md hover:text-slate-900 hover:bg-slate-50 transition-colors font-medium whitespace-nowrap shrink-0">Services</Link>
              {/* Deferred modules are not advertised — the route still answers
                  with an honest unavailable page for old links. */}
              {isFeatureEnabled('contests') && <Link to={ROUTES.CONTESTS} className="px-2.5 py-1.5 rounded-md hover:text-slate-900 hover:bg-slate-50 transition-colors font-medium whitespace-nowrap shrink-0">Contests</Link>}
              <Link to={ROUTES.FEATURES} className="px-2.5 py-1.5 rounded-md hover:text-slate-900 hover:bg-slate-50 transition-colors font-medium whitespace-nowrap shrink-0">Features</Link>
              <Link to={ROUTES.PRICING} className="px-2.5 py-1.5 rounded-md hover:text-slate-900 hover:bg-slate-50 transition-colors font-medium whitespace-nowrap shrink-0">Pricing</Link>
              <Link to={ROUTES.ABOUT} className="px-2.5 py-1.5 rounded-md hover:text-slate-900 hover:bg-slate-50 transition-colors font-medium whitespace-nowrap shrink-0">About</Link>
              <Link to={ROUTES.CONTACT} className="px-2.5 py-1.5 rounded-md hover:text-slate-900 hover:bg-slate-50 transition-colors font-medium whitespace-nowrap shrink-0">Contact</Link>
              <Link to={ROUTES.HELP_CENTER} className="px-2.5 py-1.5 rounded-md hover:text-slate-900 hover:bg-slate-50 transition-colors font-medium whitespace-nowrap shrink-0">Help</Link>
              {/* Philosophy / Safety / Guidelines / Status live in the footer.
                  Keeping them in the bar too pushed the row past its track at
                  1280px, where the last link was clipped mid-word — that reads
                  as a broken header, not a menu. Nine links fit with room to
                  spare on every font stack. */}
            </nav>

            {/* Right actions */}
            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              {isRestoringSession && (
                /* A session exists on this device and is still being restored:
                   reserve the space instead of flashing Login/Signup. */
                <div
                  className="h-10 w-[7.5rem] rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse"
                  aria-hidden="true"
                />
              )}
              {!isAuthenticated && !isRestoringSession && (
                <>
                  <button onClick={handleOpenLogin} className="hidden sm:inline-flex items-center justify-center h-10 px-3 rounded-lg text-sm font-medium text-slate-700 ring-1 ring-slate-200 bg-white hover:text-slate-900 hover:bg-slate-50 hover:ring-slate-300 transition-colors">Login</button>
                  {/* Below 360px the header cannot hold the wordmark, the theme
                      toggle, this CTA and the menu at once — the CTA moves into
                      the menu ("Sign Up Free") instead of squeezing the logo. */}
                  <button onClick={() => handleOpenSignup()} className="inline-flex items-center justify-center h-10 px-3 rounded-lg text-sm font-semibold text-emerald-700 ring-2 ring-emerald-500 bg-white hover:bg-emerald-50 hover:ring-emerald-600 transition-colors shadow-sm max-[359px]:hidden">Signup</button>
                </>
              )}
              {isAuthenticated && (
                <Link 
                  to={role === 'client' ? '/client' : role === 'admin' ? '/admin' : '/dashboard'} 
                  className="inline-flex items-center justify-center h-10 px-4 rounded-lg text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 transition-colors shadow-sm"
                >
                  <LayoutDashboard className="mr-2 w-4 h-4" />
                  Dashboard
                </Link>
              )}

              {/* Mobile menu button */}
              {/* 44×44 touch target (Apple HIG / WCAG 2.5.5). The negative
                  margin keeps the extra 4px from widening the header row at
                  320px, and the icon stays visually the same size. */}
              <button
                onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                className="xl:hidden inline-flex items-center justify-center h-11 w-11 -mr-1 rounded-lg ring-1 ring-slate-200 bg-white hover:bg-slate-50 transition-colors"
                aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
                aria-expanded={mobileMenuOpen}
                aria-controls="mobile-nav-panel"
              >
                {mobileMenuOpen ? <X className="text-slate-700 w-5 h-5" /> : <Menu className="text-slate-700 w-5 h-5" />}
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Mobile Menu Panel */}
      {mobileMenuOpen && (
        <div id="mobile-nav-panel" className="xl:hidden fixed inset-x-0 top-16 z-40 bg-white border-b border-slate-200 shadow-lg max-h-[calc(100vh-4rem)] overflow-y-auto">
          <nav className="px-4 py-4 space-y-1">
            {/* Main Navigation */}
            <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider px-4 pb-1 pt-2">Browse</div>
            <Link to={ROUTES.HOW_IT_WORKS} onClick={() => setMobileMenuOpen(false)} className="flex items-center gap-3 px-4 py-3 rounded-lg text-base font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors">
              <Zap className="w-4 h-4 text-slate-500" />
              How it works
            </Link>
            <Link to={ROUTES.CATEGORIES} onClick={() => setMobileMenuOpen(false)} className="flex items-center gap-3 px-4 py-3 rounded-lg text-base font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors">
              <LayoutGrid className="w-4 h-4 text-slate-500" />
              Categories
            </Link>
            <Link to={ROUTES.SERVICES} onClick={() => setMobileMenuOpen(false)} className="flex items-center gap-3 px-4 py-3 rounded-lg text-base font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors">
              <Package className="w-4 h-4 text-slate-500" />
              Services
            </Link>
            <Link to={ROUTES.FREELANCERS} onClick={() => setMobileMenuOpen(false)} className="flex items-center gap-3 px-4 py-3 rounded-lg text-base font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors">
              <Users className="w-4 h-4 text-slate-500 flex-shrink-0" />
              Freelancers
            </Link>
            {isFeatureEnabled('contests') && (
              <Link to={ROUTES.CONTESTS} onClick={() => setMobileMenuOpen(false)} className="flex items-center gap-3 px-4 py-3 rounded-lg text-base font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors">
                <Trophy className="w-4 h-4 text-amber-500 flex-shrink-0" />
                Contests
              </Link>
            )}
            <Link to={ROUTES.FEATURES} onClick={() => setMobileMenuOpen(false)} className="flex items-center gap-3 px-4 py-3 rounded-lg text-base font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors">
              <LayoutGrid className="w-4 h-4 text-slate-500" />
              Features
            </Link>
            <Link to={ROUTES.PRICING} onClick={() => setMobileMenuOpen(false)} className="flex items-center gap-3 px-4 py-3 rounded-lg text-base font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors">
              <CircleDollarSign className="w-4 h-4 text-slate-500" />
              Pricing
            </Link>

            <div className="border-t border-slate-100 my-3"></div>

            {/* Company */}
            <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider px-4 pb-1 pt-2">Company</div>
            <Link to={ROUTES.ABOUT} onClick={() => setMobileMenuOpen(false)} className="flex items-center gap-3 px-4 py-3 rounded-lg text-base font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors">
              <Info className="w-4 h-4 text-slate-500" />
              About
            </Link>
            <Link to={ROUTES.CONTACT} onClick={() => setMobileMenuOpen(false)} className="flex items-center gap-3 px-4 py-3 rounded-lg text-base font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors">
              <Mail className="w-4 h-4 text-slate-500" />
              Contact
            </Link>              <Link to={ROUTES.HELP_CENTER} onClick={() => setMobileMenuOpen(false)} className="flex items-center gap-3 px-4 py-3 rounded-lg text-base font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors">
              <HelpCircle className="w-4 h-4 text-slate-500" />
              Help Center
            </Link>
            <Link to="/report" onClick={() => setMobileMenuOpen(false)} className="flex items-center gap-3 px-4 py-3 rounded-lg text-base font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors">
              <AlertTriangle className="w-4 h-4 text-slate-500" />
              Report a Bug / Feedback
            </Link>

            <div className="border-t border-slate-100 my-3"></div>

            {/* Auth */}
            {isRestoringSession ? (
              <div className="flex items-center gap-3 px-4 py-3 rounded-lg text-base font-medium text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin" />
                Restoring your session…
              </div>
            ) : !isAuthenticated ? (
              <>
                <button onClick={handleOpenLogin} className="flex items-center gap-3 w-full text-left px-4 py-3 rounded-lg text-base font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors">
                  <LogIn className="w-4 h-4 text-slate-500" />
                  Login
                </button>
                <button onClick={() => handleOpenSignup()} className="flex items-center gap-2 w-full text-left px-4 py-3 rounded-lg text-base font-semibold text-white bg-emerald-600 hover:bg-emerald-700 transition-colors mt-2">
                  <UserPlus className="w-4 h-4" />
                  Sign Up Free
                </button>
              </>
            ) : (
              <Link to={role === 'client' ? '/client' : role === 'admin' ? '/admin' : '/dashboard'} onClick={() => setMobileMenuOpen(false)} className="flex items-center gap-3 px-4 py-3 rounded-lg text-base font-semibold text-white bg-emerald-600 hover:bg-emerald-700 transition-colors">
                <LayoutDashboard className="w-4 h-4" />
                Dashboard
              </Link>
            )}
          </nav>
        </div>
      )}

      <main id="main-content" className="flex-1" tabIndex={-1}>
        <Outlet />
      </main>

      <SiteFooter onOpenSignup={handleOpenSignup} />

      {/* Modals */}
      <LoginModal 
        isOpen={isLoginModalOpen} 
        onClose={handleCloseLogin} 
        onSwitchToSignup={handleSwitchToSignup}
      />
      <SignupModal 
        isOpen={isSignupModalOpen} 
        onClose={handleCloseSignup} 
        onSwitchToLogin={handleSwitchToLogin}
        initialRole={signupRole}
      />
    </div>
  );
}
