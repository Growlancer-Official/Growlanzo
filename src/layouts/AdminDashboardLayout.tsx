import { Suspense, useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  FolderKanban,
  Handshake,
  Banknote,
  AlertOctagon,
  Zap,
  BarChart3,
  ChevronDown,
  ShieldCheck,
  ExternalLink,
  Globe,
  Search,
  Award,
  Star,
  TrendingUp,
  Database,
  Inbox,
  LogOut,
  Mail,
  UserPlus,
  Menu,
  X,
  Home,
} from 'lucide-react';
import { AdminDashboardFallback } from '../components/LoadingSkeleton';
import { NotificationsPanel } from '../components/NotificationsPanel';
import { adminLogout, getAdminSession } from '../components/AdminAuthGuard';
import { isDeferredRoute, isFeatureEnabled } from '../lib/featureFlags';
import { BrandLogo } from '../components/BrandLogo';
import { supabase } from '../lib/supabase';

interface SidebarItem {
  id: string;
  path?: string;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  group: string;
  /** Owner-only entry: hidden from sub-admins (the page gates again itself). */
  superOnly?: boolean;
  children?: { path: string; label: string; icon: React.ComponentType<{ className?: string }> }[];
}

const GROUP_ORDER = ['OVERVIEW', 'MANAGEMENT', 'FINANCE', 'TRUST & SAFETY', 'COMMUNICATION', 'SYSTEM'];

const sidebarSections: SidebarItem[] = [
  { id: 'overview', path: '/admin', icon: LayoutDashboard, label: 'Overview', group: 'OVERVIEW' },
  { id: 'users', path: '/admin/users', icon: Users, label: 'Users', group: 'MANAGEMENT' },
  { id: 'projects', path: '/admin/projects', icon: FolderKanban, label: 'Projects', group: 'MANAGEMENT' },
  { id: 'contracts', path: '/admin/contracts', icon: Handshake, label: 'Contracts', group: 'MANAGEMENT' },
  { id: 'disputes', path: '/admin/disputes', icon: AlertOctagon, label: 'Disputes', group: 'MANAGEMENT' },
  { id: 'subscriptions', path: '/admin/subscriptions', icon: Zap, label: 'Subscriptions', group: 'MANAGEMENT' },
  { id: 'payments', path: '/admin/payments', icon: Banknote, label: 'Payments', group: 'FINANCE' },
  { id: 'finance', path: '/admin/finance', icon: TrendingUp, label: 'Finance', group: 'FINANCE', superOnly: true },
  { id: 'withdrawals', path: '/admin/withdrawals', icon: Banknote, label: 'Withdrawals', group: 'FINANCE', superOnly: true },
  { id: 'identity-verification', path: '/admin/identity-verification', icon: ShieldCheck, label: 'Verification', group: 'TRUST & SAFETY' },
  {
    id: 'certificates',
    icon: Award,
    label: 'Certificates',
    group: 'TRUST & SAFETY',
    children: [
      { path: '/admin/certificates?tab=certs', label: 'All Certificates', icon: Star },
    ],
  },
  { id: 'support-tickets', path: '/admin/support-tickets', icon: AlertOctagon, label: 'Support Tickets', group: 'TRUST & SAFETY' },
  { id: 'user-reports', path: '/admin/user-reports', icon: Inbox, label: 'User Reports', group: 'TRUST & SAFETY' },
  { id: 'emails', path: '/admin/emails', icon: Mail, label: 'Emails', group: 'COMMUNICATION' },
  { id: 'waitlist', path: '/admin/waitlist', icon: Globe, label: 'Waitlist', group: 'COMMUNICATION' },
  { id: 'reports', path: '/admin/reports', icon: BarChart3, label: 'Reports', group: 'SYSTEM' },
  { id: 'admin-team', path: '/admin/team', icon: UserPlus, label: 'Admin Signup', group: 'SYSTEM', superOnly: true },
  { id: 'data-isolation', path: '/admin/data-isolation', icon: Database, label: 'Data Isolation', group: 'SYSTEM', superOnly: true },
];

/**
 * Deferred modules (internships, certificates) are removed from the admin
 * navigation too — the routes still render FeatureUnavailablePage when a stale
 * link is opened, but the shell must never advertise what this release does
 * not ship. Children are filtered individually so a section with mixed
 * visibility keeps only its live entries.
 */
const visibleSidebarSections: SidebarItem[] = sidebarSections
  .map((section) => {
    if (!section.children) return section;
    const children = section.children.filter((child) => !isDeferredRoute(child.path));
    return children.length === section.children.length ? section : { ...section, children };
  })
  .filter((section) => {
    if (section.children) return section.children.length > 0;
    return !isDeferredRoute(section.path);
  });

export function AdminDashboardLayout() {
  const location = useLocation();
  const currentPath = location.pathname;
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<{ label: string; path: string; icon: React.ReactNode }[]>([]);
  const [showSearchResults, setShowSearchResults] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Owner-only navigation entries. The server re-checks this flag on every
  // team mutation; the nav filter is only presentation.
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { data } = await supabase.rpc('is_super_admin' as never);
      if (!cancelled) setIsSuperAdmin(data === true);
    })();
    return () => { cancelled = true; };
  }, []);

  const navSections = useMemo(
    () => visibleSidebarSections.filter((section) => !section.superOnly || isSuperAdmin),
    [isSuperAdmin],
  );

  const groupedNav = useMemo(() => {
    const map = new Map<string, SidebarItem[]>();
    navSections.forEach((item) => {
      const list = map.get(item.group) || [];
      list.push(item);
      map.set(item.group, list);
    });
    return GROUP_ORDER.map((label) => ({ label, items: map.get(label) || [] })).filter((g) => g.items.length > 0);
  }, [navSections]);

  // Track expanded sections for slide-down submenus
  const [expandedSections, setExpandedSections] = useState<Set<string>>(new Set());

  const toggleSection = useCallback((id: string) => {
    setExpandedSections(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  // Auto-expand section if a sub-item is active
  useEffect(() => {
    navSections.forEach(section => {
      if (section.children) {
        const isChildActive = section.children.some(child => {
          const childPath = child.path.split('?')[0];
          return currentPath.startsWith(childPath);
        });
        if (isChildActive) {
          setExpandedSections(prev => {
            if (!prev.has(section.id)) {
              const next = new Set(prev);
              next.add(section.id);
              return next;
            }
            return prev;
          });
        }
      }
    });
  }, [currentPath, navSections]);

  // Close the mobile drawer when the route changes
  useEffect(() => { setMobileNavOpen(false); }, [currentPath]);

  // Get admin session info (set by AdminAuthGuard before rendering)
  const [adminName, setAdminName] = useState('Admin');

  useEffect(() => {
    const session = getAdminSession();
    if (session) {
      setAdminName(session.label || 'Admin');
    }
  }, []);

  // Search functionality — search both parent items and sub-items
  const handleSearch = (query: string) => {
    setSearchQuery(query);
    if (!query.trim()) {
      setSearchResults([]);
      setShowSearchResults(false);
      return;
    }
    const q = query.toLowerCase();
    const results: { label: string; path: string; icon: React.ReactNode }[] = [];

    navSections.forEach(item => {
      const Icon = item.icon;
      if (item.path && (item.label.toLowerCase().includes(q) || item.id.toLowerCase().includes(q))) {
        results.push({ label: item.label, path: item.path, icon: <Icon className="w-4 h-4" /> });
      }
      if (item.children) {
        item.children.forEach(child => {
          if (child.label.toLowerCase().includes(q)) {
            const ChildIcon = child.icon;
            results.push({ label: `${item.label} → ${child.label}`, path: child.path, icon: <ChildIcon className="w-4 h-4" /> });
          }
        });
      }
    });

    setSearchResults(results);
    setShowSearchResults(results.length > 0);
  };

  // Close search on outside click
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setShowSearchResults(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Keyboard shortcut: Ctrl+K to focus search
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        const input = document.querySelector('#admin-search') as HTMLInputElement;
        input?.focus();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const isActive = (path: string) => {
    if (path === '/admin' && currentPath === '/admin') return true;
    if (path !== '/admin' && currentPath.startsWith(path)) return true;
    return false;
  };

  const activeLabel = useMemo(() => {
    const match = navSections.find((item) => item.path && isActive(item.path));
    return match?.label || 'Dashboard';
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navSections, currentPath]);

  const renderNav = (onNavigate?: () => void) => (
    <nav className="flex-1 space-y-1 overflow-y-auto pr-1" style={{ scrollbarWidth: 'thin' }}>
      {groupedNav.map((group) => (
        <div key={group.label} className="mb-1">
          <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-500">
            {group.label}
          </div>
          {group.items.map((item) => {
            const hasChildren = item.children && item.children.length > 0;
            const isExpanded = expandedSections.has(item.id);
            const isChildActive = hasChildren && item.children!.some(child => {
              const childPath = child.path.split('?')[0];
              return currentPath.startsWith(childPath);
            });
            const isSectionActive = item.path ? isActive(item.path) : isChildActive;

            if (hasChildren) {
              return (
                <div key={item.id}>
                  <button
                    onClick={() => toggleSection(item.id)}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg transition-all ${
                      isChildActive || isExpanded
                        ? 'bg-emerald-500/10 text-emerald-400'
                        : 'text-slate-400 hover:text-white hover:bg-white/5'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <item.icon className="w-4 h-4 shrink-0" />
                      <span className="font-medium text-sm truncate">{item.label}</span>
                    </div>
                    <ChevronDown className={`w-4 h-4 shrink-0 transition-transform duration-300 ${isExpanded ? 'rotate-0' : '-rotate-90'}`} />
                  </button>
                  <div className={`overflow-hidden transition-all duration-300 ease-in-out ${isExpanded ? 'max-h-96 opacity-100 mt-1' : 'max-h-0 opacity-0'}`}>
                    <div className="ml-4 space-y-0.5 border-l border-white/5 pl-3">
                      {item.children!.map((child) => {
                        const isChildRouteActive = currentPath.startsWith(child.path.split('?')[0]);
                        return (
                          <Link
                            key={child.path}
                            to={child.path}
                            onClick={onNavigate}
                            className={`flex items-center gap-3 px-3 py-2 rounded-lg transition-all text-sm ${
                              isChildRouteActive
                                ? 'bg-emerald-500/10 text-emerald-400 font-bold'
                                : 'text-slate-400 hover:text-white hover:bg-white/5'
                            }`}
                          >
                            <child.icon className="w-4 h-4 shrink-0" />
                            <span className="truncate">{child.label}</span>
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            }

            return (
              <Link
                key={item.id}
                to={item.path!}
                onClick={onNavigate}
                title={item.label}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all ${
                  isSectionActive
                    ? 'bg-emerald-500/10 text-emerald-400 shadow-sm'
                    : 'text-slate-400 hover:text-white hover:bg-white/5'
                }`}
              >
                <item.icon className="w-4 h-4 shrink-0" />
                <span className="font-medium text-sm truncate">{item.label}</span>
                {isSectionActive && <span className="ml-auto w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );

  return (
    <div className="flex min-h-[100dvh] bg-[#0F172A] text-slate-100">
      <a
        href="#main-content"
        className="fixed left-2 top-2 z-[200] -translate-y-[200%] rounded-lg bg-emerald-600 px-4 py-2 text-white shadow-lg focus:translate-y-0"
      >
        Skip to main content
      </a>

      {/* Mobile Drawer Overlay */}
      <div
        className={`fixed inset-0 bg-black/60 z-40 transition-opacity duration-200 lg:hidden ${mobileNavOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'}`}
        onClick={() => setMobileNavOpen(false)}
      />

      {/* Mobile Drawer Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-80 max-w-[85vw] bg-[#111C33] shadow-2xl border-r border-white/5 p-5 transform transition-transform duration-300 ease-out lg:hidden ${mobileNavOpen ? 'translate-x-0' : '-translate-x-full'}`}
      >
        <div className="flex h-full flex-col overflow-hidden">
          <div className="flex items-center justify-between mb-4">
            <Link to="/" className="block min-w-0" onClick={() => setMobileNavOpen(false)}>
              <BrandLogo variant="wordmark" theme="inverse" className="h-8 w-auto max-w-full object-contain object-left" />
              <span className="mt-1 block text-[10px] uppercase tracking-widest text-emerald-100 font-bold">Admin Console</span>
            </Link>
            <button
              onClick={() => setMobileNavOpen(false)}
              className="inline-flex items-center justify-center h-9 w-9 rounded-xl border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 transition-all"
              aria-label="Close navigation"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          {renderNav(() => setMobileNavOpen(false))}
          <div className="mt-3 pt-3 border-t border-white/5 space-y-1">
            <Link
              to="/"
              onClick={() => setMobileNavOpen(false)}
              className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-all"
            >
              <Home className="w-4 h-4" />
              <span className="font-medium text-sm">Homepage</span>
            </Link>
            <button
              onClick={() => { setMobileNavOpen(false); void adminLogout(); }}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-red-400 hover:bg-red-500/10 hover:text-red-300 transition-all"
            >
              <LogOut className="w-4 h-4" />
              <span className="font-medium text-sm">Logout</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Desktop Sidebar */}
      <aside
        className="w-64 sticky top-0 h-[calc(100vh-var(--consent-banner-h,0px))] hidden lg:flex flex-col p-4 z-50 overflow-y-auto"
        style={{
          background: 'rgba(30, 41, 59, 0.7)',
          backdropFilter: 'blur(16px)',
          borderRight: '1px solid rgba(255, 255, 255, 0.05)',
        }}
      >
        {/* Logo */}
        <Link to="/" className="block mb-5 px-2">
          <BrandLogo variant="wordmark" theme="inverse" className="h-9 w-auto max-w-full object-contain object-left" />
          <span className="mt-1 block text-[10px] uppercase tracking-widest text-emerald-100 font-bold">Admin Console</span>
        </Link>

        {renderNav()}

        {/* System Status Card + footer */}
        <div className="mt-4 pt-3 border-t border-white/5 space-y-3">
          <div className="p-3 bg-emerald-500/5 rounded-xl border border-emerald-500/10">
            <div className="flex items-center gap-2 mb-1">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
              <span className="text-[10px] font-bold text-emerald-500 uppercase tracking-widest">System Secure</span>
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              Platform monitoring active. All systems operational.
            </p>
          </div>
          <Link
            to="/"
            className="flex items-center gap-3 px-3 py-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-all"
          >
            <Home className="w-4 h-4" />
            <span className="font-medium text-sm">Homepage</span>
          </Link>
          <button
            onClick={() => void adminLogout()}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-red-400 hover:bg-red-500/10 hover:text-red-300 transition-all"
          >
            <LogOut className="w-4 h-4" />
            <span className="font-medium text-sm">Logout</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main id="main-content" tabIndex={-1} className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="h-16 md:h-20 bg-slate-900/80 backdrop-blur-md sticky top-0 z-40 border-b border-white/5 px-4 md:px-8 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <button
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden inline-flex items-center justify-center h-10 w-10 rounded-xl border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 transition-all shrink-0"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="lg:hidden min-w-0 flex-1">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500 leading-none">Admin Console</p>
              <p className="mt-1 text-sm font-bold text-slate-100 truncate">{activeLabel}</p>
            </div>

            {/* Search */}
            <div ref={searchRef} className="relative hidden lg:block w-full max-w-lg">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-500" />
              <input
                id="admin-search"
                type="text"
                value={searchQuery}
                onChange={e => handleSearch(e.target.value)}
                onFocus={() => { if (searchResults.length > 0) setShowSearchResults(true); }}
                placeholder="Search sections... (Ctrl+K)"
                className="w-full pl-11 pr-4 py-2.5 bg-slate-800/50 rounded-xl border border-white/5 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all text-sm text-slate-300" aria-label="Search sections... (Ctrl+K)" />
              {/* Search Results Dropdown */}
              {showSearchResults && searchResults.length > 0 && (
                <div className="absolute left-0 right-0 top-full mt-2 bg-slate-800 rounded-xl border border-white/10 shadow-2xl overflow-hidden z-50 animate-in fade-in slide-in-from-top-2">
                  {searchResults.map((result, i) => (
                    <button
                      key={i}
                      onClick={() => { navigate(result.path); setShowSearchResults(false); setSearchQuery(''); }}
                      className="w-full flex items-center gap-3 px-4 py-3 text-sm text-slate-300 hover:bg-white/5 hover:text-white transition-colors"
                    >
                      {result.icon}
                      <span>{result.label}</span>
                      <ExternalLink className="w-3 h-3 ml-auto text-slate-500" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Actions */}
          <div className="flex items-center gap-3 md:gap-5 shrink-0">
            {/* Live Monitoring Badge */}
            <div className="hidden md:flex items-center gap-2 px-3 py-1.5 bg-emerald-500/5 rounded-full border border-emerald-500/10">
              <div className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse"></div>
              <span className="text-[10px] font-bold text-emerald-500 uppercase tracking-widest">Live Monitoring</span>
            </div>

            {/* Notifications Panel - Real-time with Supabase */}
            <NotificationsPanel />

            <div className="hidden md:block h-8 w-px bg-white/5"></div>

            {/* User Menu */}
            <div className="flex items-center gap-2 pl-1 pr-1 md:pr-3 py-1 min-h-11">
              <div className="h-9 w-9 rounded-full overflow-hidden border-2 border-emerald-500/20 shrink-0">
                <div className="w-full h-full bg-slate-700 flex items-center justify-center text-xs font-bold text-white">
                  {adminName.charAt(0).toUpperCase()}
                </div>
              </div>
              <div className="text-left hidden md:block min-w-0">
                <p className="text-sm font-bold leading-tight truncate max-w-[140px]">{adminName}</p>
                <p className="text-[10px] text-emerald-500 font-bold tracking-wide uppercase">{isSuperAdmin ? 'Owner' : 'Administrator'}</p>
              </div>
            </div>

            {/* Logout button */}
            <button
              onClick={() => void adminLogout()}
              className="p-2 hover:bg-red-500/10 rounded-lg text-slate-400 hover:text-red-400 transition-colors min-h-11 min-w-11"
              title="Logout from Admin"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Page Content */}
        <div className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[100rem] mx-auto w-full break-words overflow-x-hidden">
          <Suspense fallback={<AdminDashboardFallback />}>
            <Outlet />
          </Suspense>
        </div>
      </main>
    </div>
  );
}
