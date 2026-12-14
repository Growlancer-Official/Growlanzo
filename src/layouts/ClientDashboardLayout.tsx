import { Suspense } from 'react';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import { useState, useEffect } from 'react';
import {
  BarChart3,
  Bot,
  Crown,
  LayoutGrid,
  PlusCircle,
  FolderKanban,
  Sparkles,
  Users,
  Gift,
  MailCheck,
  FileText,
  Handshake,
  CreditCard,
  Settings,
  Search,
  User,
  LogOut,
  Home,
  Laptop,
  Menu,
  X,
  Bell,
  Star,
  Trophy,
  HelpCircle,
  LifeBuoy,
  ShieldCheck,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { supabase, realtimeChannels } from '../lib/supabase';
import { notificationService } from '../lib/notifications';
import { NotificationsPanel } from '../components/NotificationsPanel';
import { NotificationToastBridge } from '../components/NotificationToastBridge';
import { GrowCoinBadge } from '../components/GrowCoinBadge';
import { resolveDashboardSection } from '../lib/dashboardSection';
import { isDeferredRoute } from '../lib/featureFlags';
import { BrandLogo } from '../components/BrandLogo';
import { ProBadge } from '../components/ProBadge';
import { useProStatus } from '../hooks/useProStatus';

// ─── Sidebar Link Groups with Section Headers ───────────────────────────
interface SidebarLink {
  id: string;
  path: string;
  icon: LucideIcon;
  label: string;
}

interface SidebarGroup {
  label: string;
  links: SidebarLink[];
}

const sidebarGroups: SidebarGroup[] = [
  {
    label: 'HIRE',
    links: [
      { id: 'overview', path: '/client', icon: LayoutGrid, label: 'Overview' },
      { id: 'matches', path: '/client/matches', icon: Sparkles, label: 'AI Matches' },
      { id: 'invites', path: '/client/invites', icon: MailCheck, label: 'Invites' },
      { id: 'proposals', path: '/client/proposals', icon: FileText, label: 'Proposals' },
      { id: 'contracts', path: '/client/contracts', icon: Handshake, label: 'Contracts' },
      { id: 'workspace', path: '/client/workspace', icon: Laptop, label: 'Workspace' },
    ],
  },
  {
    label: 'PROJECTS',
    links: [
      { id: 'projects', path: '/client/projects', icon: FolderKanban, label: 'My Projects' },
      { id: 'team-projects', path: '/client/team-projects', icon: Users, label: 'Team Projects' },
      { id: 'contests', path: '/client/contests', icon: Trophy, label: 'Contests' },
    ],
  },
  {
    label: 'COMMUNICATION',
    links: [
      { id: 'notifications', path: '/client/notifications', icon: Bell, label: 'Notifications' },
      { id: 'ai-assistant', path: '/client/ai-assistant', icon: Bot, label: 'AI Assistant' },
    ],
  },
  {
    label: 'GROWTH',
    links: [
      { id: 'referrals', path: '/client/referrals', icon: Gift, label: 'Refer & Hire' },
      { id: 'analytics', path: '/client/analytics', icon: BarChart3, label: 'Analytics' },
      { id: 'premium', path: '/client/premium', icon: Crown, label: 'Premium' },
    ],
  },
];

const accountLinks: SidebarLink[] = [
  { id: 'find-talent', path: '/client/find-talent', icon: Search, label: 'Find Talent' },
  { id: 'reviews', path: '/client/reviews', icon: Star, label: 'Reviews' },
  { id: 'payments', path: '/client/payments', icon: CreditCard, label: 'Payments' },
  { id: 'settings', path: '/client/settings', icon: Settings, label: 'Settings' },
  { id: 'verification', path: '/client/verification', icon: ShieldCheck, label: 'Verification' },
];

/**
 * Deferred modules are removed from the sidebar entirely — not routed to an
 * "unavailable" page from the menu — so the release never advertises what it
 * does not ship. The routes themselves still exist for old links.
 */
const visibleSidebarGroups: SidebarGroup[] = sidebarGroups
  .map((group) => ({ ...group, links: group.links.filter((link) => !isDeferredRoute(link.path)) }))
  .filter((group) => group.links.length > 0);

const supportLinks: SidebarLink[] = [
  { id: 'support', path: '/client/support', icon: LifeBuoy, label: 'Support' },
  { id: 'support-tickets', path: '/client/support-tickets', icon: MailCheck, label: 'Support Tickets' },
  { id: 'help-center', path: '/client/help-center', icon: HelpCircle, label: 'Help Center' },
];

export function ClientDashboardLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  // Real-time Premium status: the badge and the sidebar mark appear the second
  // a subscription becomes active, without a page refresh.
  const { isPro } = useProStatus();
  const { logout, user, updateUser } = useAuth();
  const currentPath = location.pathname;
  // Header section name — resolved from the real route, never a hardcoded guess.
  // Searching only the sidebar groups (the old behaviour) labelled every
  // non-sidebar route "Workspace": Post a Project, Post a Team Project,
  // Verification, Support Tickets …
  const sectionLabel = resolveDashboardSection(currentPath, [
    ...visibleSidebarGroups.flatMap((group) => group.links),
    ...accountLinks,
    ...supportLinks,
  ]);
  const [headerSearch, setHeaderSearch] = useState('');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [badgeCounts, setBadgeCounts] = useState({
    invites: 0,
    proposals: 0,
    contracts: 0,
  });
  const [clientStats, setClientStats] = useState<{ rating: number; total_reviews: number } | null>(null);

  const safeUnsubscribe = (channel: { unsubscribe?: () => void } | null | undefined) => {
    if (channel?.unsubscribe) {
      try {
        channel.unsubscribe();
      } catch {
        // Unsubscribe failed silently
      }
    }
  };

  const isActive = (path: string) => {
    if (path === '/client' && currentPath === '/client') return true;
    if (path !== '/client' && (currentPath === path || currentPath.startsWith(path + '/'))) return true;
    return false;
  };

  useEffect(() => {
    if (!user) {
      return;
    }

    // Fetch unread notification count
    const fetchUnreadCount = async () => {
      try {
        const data = await notificationService.getByUser(user.id, { unreadOnly: true, limit: 1, forceRefetch: true });
        setUnreadNotifications(data.unread_count);
      } catch {
        // Unread count fetch failed silently
      }
    };

    const fetchBadgeCounts = async () => {
      try {
        // Find client's projects to get proposals
        const { data: projects } = await supabase.from('projects').select('id').eq('client_id', user.id);
        const projectIds = projects?.map(p => p.id) || [];

        const proposalsPromise = projectIds.length > 0 
          ? supabase.from('proposals').select('id', { count: 'exact' }).in('project_id', projectIds).eq('status', 'pending')
          : Promise.resolve({ count: 0 });

        const [invitesRes, proposalsRes, contractsRes] = await Promise.all([
          supabase.from('invites').select('id', { count: 'exact' }).eq('client_id', user.id).eq('status', 'pending'),
          proposalsPromise,
          supabase.from('contracts').select('id', { count: 'exact' }).eq('client_id', user.id).in('status', ['active', 'pending']),
        ]);

        setBadgeCounts({
          invites: invitesRes.count || 0,
          proposals: proposalsRes.count || 0,
          contracts: contractsRes.count || 0,
        });
      } catch {
        // Badge count fetch failed silently
      }
    };

    fetchUnreadCount();
    fetchBadgeCounts();

    // Fetch client rating + review count (profiles.rating is refreshed by the review trigger)
    const loadClientStats = async () => {
      try {
        const { data } = await supabase
          .from('profiles')
          .select('rating, total_reviews')
          .eq('id', user.id)
          .single();
        setClientStats({
          rating: Number(data?.rating) || 0,
          total_reviews: Number(data?.total_reviews) || 0,
        });
      } catch {
        // Rating fetch failed silently
      }
    };
    void loadClientStats();

    // Subscribe to notifications for real-time badge updates
    const notifSub = notificationService.subscribe(user.id, () => {
      fetchUnreadCount();
    });

    // Set up real-time subscriptions for profile changes
    const profilesChannel = realtimeChannels.profiles('client-layout-profile')
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'profiles',
          filter: `id=eq.${user.id}`
        },
        (payload: { new: Record<string, unknown>; old: Record<string, unknown> }) => {
          if (payload.new.avatar !== payload.old.avatar) {
            updateUser({ avatar: (payload.new.avatar as string | null) || undefined });
          }
          if (payload.new.rating !== payload.old.rating ||
              payload.new.total_reviews !== payload.old.total_reviews) {
            // Real-time rating sync — review trigger refreshed profiles.rating
            setClientStats({
              rating: Number(payload.new.rating) || 0,
              total_reviews: Number(payload.new.total_reviews) || 0,
            });
          }
        }
      )
      .subscribe();

    const invitesChannel = realtimeChannels.invites('client-layout-invites')
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'invites',
        filter: `client_id=eq.${user.id}`,
      }, () => fetchBadgeCounts())
      .subscribe();

    const proposalsChannel = realtimeChannels.proposals('client-layout-proposals')
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'proposals',
      }, () => fetchBadgeCounts())
      .subscribe();

    const contractsChannel = realtimeChannels.contracts('client-layout-contracts')
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'contracts',
        filter: `client_id=eq.${user.id}`,
      }, () => fetchBadgeCounts())
      .subscribe();

    return () => {
      safeUnsubscribe(notifSub);
      safeUnsubscribe(profilesChannel);
      safeUnsubscribe(invitesChannel);
      safeUnsubscribe(proposalsChannel);
      safeUnsubscribe(contractsChannel);
    };
  }, [user, updateUser]);


  return (
    <div className="flex min-h-[100dvh] bg-slate-50">
      <a
        href="#main-content"
        className="fixed left-2 top-2 z-[200] -translate-y-[200%] rounded-lg bg-emerald-600 px-4 py-2 text-white shadow-lg focus:translate-y-0"
      >
        Skip to main content
      </a>
      {/* Mobile Drawer Overlay */}
      <div
        className={`fixed inset-0 bg-slate-900/40 z-40 transition-opacity duration-200 lg:hidden ${mobileNavOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'}`}
        onClick={() => setMobileNavOpen(false)}
      />

      <aside
        className={`fixed inset-y-0 left-0 z-50 w-80 max-w-[85vw] bg-white shadow-2xl border-r border-slate-200 p-5 transform transition-transform duration-300 ease-out lg:hidden ${mobileNavOpen ? 'translate-x-0' : '-translate-x-full'}`}
      >
        <div className="flex h-full flex-col overflow-hidden">
        <div className="flex items-center justify-between mb-4">
          <Link to="/" className="block min-w-0">
            <BrandLogo variant="wordmark" className="h-10 w-auto max-w-full object-contain object-left" />
            <span className="mt-1 block text-[10px] uppercase tracking-widest text-slate-500 font-bold">Client Dashboard</span>
          </Link>
          <button
            onClick={() => setMobileNavOpen(false)}
            className="inline-flex items-center justify-center h-9 w-9 rounded-xl border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 transition-all"
            aria-label="Close navigation"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto">
          <nav className="space-y-1">
            {visibleSidebarGroups.map((group) => (
              <div key={group.label} className="mb-1">
                <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-500">
                  {group.label}
                </div>
                {group.links.map((link) => {
                  const getBadgeCount = () => {
                    switch (link.id) {
                      case 'notifications':
                        return unreadNotifications > 0 ? unreadNotifications : null;
                      case 'invites':
                        return badgeCounts.invites > 0 ? badgeCounts.invites : null;
                      case 'proposals':
                        return badgeCounts.proposals > 0 ? badgeCounts.proposals : null;
                      case 'contracts':
                        return badgeCounts.contracts > 0 ? badgeCounts.contracts : null;
                      default:
                        return null;
                    }
                  };
                  
                  const badgeCount = getBadgeCount();
                  
                  return (
                    <Link
                      key={link.id}
                      to={link.path}
                      onClick={() => setMobileNavOpen(false)}
                      className={`flex items-center gap-2.5 px-3 py-3 rounded-lg transition-all duration-200 ${
                        isActive(link.path)
                          ? 'bg-emerald-50 text-emerald-600 shadow-sm border border-emerald-100'
                          : 'text-slate-700 hover:bg-slate-50 hover:text-emerald-600'
                      }`}
                    >
                      <link.icon className="w-5 h-5 shrink-0" />
                      <span className="font-medium text-sm">{link.label}</span>
                      {badgeCount && (
                        <span className={`ml-auto text-white text-[10px] min-w-[20px] h-5 px-1.5 rounded-full flex items-center justify-center font-bold ${
                          link.id === 'notifications' ? 'bg-emerald-500' : 'bg-orange-500'
                        }`}>
                          {badgeCount}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </div>
            ))}

            <Link
              to="/client/post"
              onClick={() => setMobileNavOpen(false)}
              className={`flex items-center gap-2.5 px-3 py-3 rounded-lg transition-all duration-200 mt-1 ${
                isActive('/client/post')
                  ? 'bg-orange-600 text-white shadow-sm'
                  : 'bg-orange-50 text-orange-600 border border-orange-100 hover:bg-orange-100'
              }`}
            >
              <PlusCircle className="w-4 h-4" />
              <span className="font-bold text-sm">Post a Project</span>
            </Link>

            <div className="mb-1">
              <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-500">
                ACCOUNT
              </div>
              {accountLinks.map((link) => (
                <Link
                  key={link.id}
                  to={link.path}
                  onClick={() => setMobileNavOpen(false)}
                  className={`flex items-center gap-2.5 px-3 py-3 rounded-lg transition-all duration-200 ${
                    isActive(link.path)
                      ? 'bg-emerald-50 text-emerald-600 shadow-sm border border-emerald-100'
                      : 'text-slate-700 hover:bg-slate-50 hover:text-emerald-600'
                  }`}
                >
                  <link.icon className="w-5 h-5 shrink-0" />
                  <span className="font-medium text-sm">{link.label}</span>
                </Link>
              ))}
            </div>            <div className="mb-1">
              <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-500">
                SUPPORT
              </div>
              {supportLinks.map((link) => (
                <Link
                  key={link.id}
                  to={link.path}
                  onClick={() => setMobileNavOpen(false)}
                  className={`flex items-center gap-2.5 px-3 py-3 rounded-lg transition-all duration-200 ${
                    isActive(link.path)
                      ? 'bg-emerald-50 text-emerald-600 shadow-sm border border-emerald-100'
                      : 'text-slate-700 hover:bg-slate-50 hover:text-emerald-600'
                  }`}
                >
                  <link.icon className="w-5 h-5 shrink-0" />
                  <span className="font-medium text-sm">{link.label}</span>
                </Link>
              ))}
            </div>

            <div className="mt-3 pt-3 border-t border-slate-200 space-y-1">
              <Link
                to="/"
                onClick={() => setMobileNavOpen(false)}
                className="flex items-center gap-2.5 px-3 py-3 rounded-lg text-slate-700 hover:bg-slate-50 hover:text-emerald-600 transition-all duration-200"
              >
                <Home className="w-4 h-4" />
                <span className="font-medium text-sm">Homepage</span>
              </Link>
              <button
                onClick={() => {
                  logout();
                  setMobileNavOpen(false);
                }}
                className="w-full flex items-center gap-2.5 px-3 py-3 rounded-lg text-red-500 hover:bg-red-50 hover:text-red-600 transition-all duration-200"
              >
                <LogOut className="w-4 h-4" />
                <span className="font-medium text-sm">Logout</span>
              </button>
            </div>
          </nav>
        </div>
      </div>
      </aside>

      {/* Desktop Sidebar */}
      {
        /* h-screen minus the cookie banner's published height (0px when it is not
           showing), so a first visit never buries Homepage / Logout under it. */
      }
      <aside className="w-64 sticky top-0 h-[calc(100vh-var(--consent-banner-h,0px))] hidden lg:flex flex-col p-4 z-50 overflow-y-auto bg-white border-r border-slate-200">
        {/* Logo */}
        <Link to="/" className="block mb-5 px-2">
          <BrandLogo variant="wordmark" className="h-9 w-auto max-w-full object-contain object-left" />
          <span className="mt-1 block text-[10px] uppercase tracking-widest text-slate-500 font-bold">Client</span>
        </Link>

        
        {/* Navigation */}
        <nav className="flex-1 space-y-1">
          {visibleSidebarGroups.map((group) => (
            <div key={group.label} className="mb-1">
              <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-500">
                {group.label}
              </div>
              {group.links.map((link) => {
                const getBadgeCount = () => {
                  switch (link.id) {
                    case 'notifications':
                      return unreadNotifications > 0 ? unreadNotifications : null;
                    case 'invites':
                      return badgeCounts.invites > 0 ? badgeCounts.invites : null;
                    case 'proposals':
                      return badgeCounts.proposals > 0 ? badgeCounts.proposals : null;
                    case 'contracts':
                      return badgeCounts.contracts > 0 ? badgeCounts.contracts : null;
                    default:
                      return null;
                  }
                };
                
                const badgeCount = getBadgeCount();
                
                return (
                  <Link
                    key={link.id}
                    to={link.path}
                    className={`flex items-center gap-2.5 px-3 py-3 rounded-lg transition-all duration-200 ${
                      isActive(link.path)
                        ? 'bg-emerald-50 text-emerald-600 shadow-sm border border-emerald-100'
                        : 'text-slate-500 hover:bg-slate-50 hover:text-emerald-600'
                    }`}
                  >
                    <link.icon className="w-4 h-4" />
                    <span className="font-medium text-sm">{link.label}</span>
                    {badgeCount && (
                      <span className={`ml-auto text-white text-[10px] min-w-[20px] h-5 px-1.5 rounded-full flex items-center justify-center font-bold ${
                        link.id === 'notifications' ? 'bg-emerald-500' : 'bg-orange-500'
                      }`}>
                        {badgeCount}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          ))}

          {/* Post Project CTA */}
          <Link
            to="/client/post"
            className={`flex items-center gap-2.5 px-3 py-3 rounded-lg transition-all duration-200 mt-1 ${
              isActive('/client/post')
                ? 'bg-orange-600 text-white shadow-sm'
                : 'bg-orange-50 text-orange-600 border border-orange-100 hover:bg-orange-100'
            }`}
          >
            <PlusCircle className="w-4 h-4" />
            <span className="font-bold text-sm">Post a Project</span>
          </Link>

          <div className="mb-1">
            <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-500">
              ACCOUNT
            </div>
            {accountLinks.map((link) => (
              <Link
                key={link.id}
                to={link.path}
                className={`flex items-center gap-2.5 px-3 py-3 rounded-lg transition-all duration-200 ${
                  isActive(link.path)
                    ? 'bg-emerald-50 text-emerald-600 shadow-sm border border-emerald-100'
                    : 'text-slate-500 hover:bg-slate-50 hover:text-emerald-600'
                }`}
              >
                <link.icon className="w-4 h-4" />
                <span className="font-medium text-sm">{link.label}</span>
              </Link>
            ))}
          </div>

          <div className="mb-1">
            <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-500">
              SUPPORT
            </div>
            {supportLinks.map((link) => (
              <Link
                key={link.id}
                to={link.path}
                className={`flex items-center gap-2.5 px-3 py-3 rounded-lg transition-all duration-200 ${
                  isActive(link.path)
                    ? 'bg-emerald-50 text-emerald-600 shadow-sm border border-emerald-100'
                    : 'text-slate-500 hover:bg-slate-50 hover:text-emerald-600'
                }`}
              >
                <link.icon className="w-4 h-4" />
                <span className="font-medium text-sm">{link.label}</span>
              </Link>
            ))}
          </div>
        </nav>


        {/* Logout & Home */}
        <div className="mt-4 pt-3 border-t border-slate-200 space-y-1">
          <Link
            to="/"
            className="flex items-center gap-2.5 px-3 py-3 rounded-lg text-slate-500 hover:bg-slate-50 hover:text-emerald-600 transition-all duration-200"
          >
            <Home className="w-4 h-4" />
            <span className="font-medium text-sm">Homepage</span>
          </Link>
          <button
            onClick={logout}
            className="w-full flex items-center gap-2.5 px-3 py-3 rounded-lg text-red-500 hover:bg-red-50 hover:text-red-600 transition-all duration-200"
          >
            <LogOut className="w-4 h-4" />
            <span className="font-medium text-sm">Logout</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main id="main-content" tabIndex={-1} className="flex-1 flex flex-col min-w-0">          {/* Top Bar */}
        <header className="min-h-16 sm:h-20 bg-white sticky top-0 z-40 border-b border-slate-100 px-4 sm:px-6 lg:px-8 2xl:px-12 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 sm:gap-3 flex-1 min-w-0">
            <button
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden inline-flex items-center justify-center h-9 w-9 sm:h-10 sm:w-10 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 transition-all shrink-0"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="lg:hidden min-w-0 flex-1 px-1">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500 leading-none">Client Dashboard</p>
              <p className="mt-1 text-sm font-bold text-slate-800 truncate">{sectionLabel}</p>
            </div>
            <div className="hidden sm:flex items-center gap-4 flex-1 min-w-0">
              <div className="relative w-full max-w-xs md:max-w-sm group">
                <input
                  type="search"
                  value={headerSearch}
                  onChange={(e) => setHeaderSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      const q = headerSearch.trim();
                      navigate(q ? `/client/find-talent?search=${encodeURIComponent(q)}` : '/client/find-talent');
                    }
                  }}
                  placeholder="Search freelancers..."
                  aria-label="Search freelancers"
                  className="w-full pl-4 pr-10 sm:pr-12 py-2 sm:py-2.5 bg-slate-50 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all text-sm"
                />
                <button
                  onClick={() => {
                    const q = headerSearch.trim();
                    navigate(q ? `/client/find-talent?search=${encodeURIComponent(q)}` : '/client/find-talent');
                  }}
                  aria-label="Search freelancers"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex items-center justify-center h-11 w-11 rounded-lg text-slate-500 hover:text-emerald-600 hover:bg-emerald-50 transition-colors"
                >
                  <Search className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Right Actions */}
          <div className="flex items-center gap-1 sm:gap-2 md:gap-4 shrink-0">
            {/* AI Match Engine Badge - hidden on mobile, shown on md+ */}
            <div className="hidden md:flex items-center gap-2 px-3 py-1.5 bg-emerald-50 rounded-full border border-emerald-100">
              <div className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse"></div>
              <span className="text-[10px] font-bold text-emerald-700 uppercase tracking-widest">
                AI Active
              </span>
            </div>

            {/* Light KYC nudge — disappears in real time once verified. */}

            <GrowCoinBadge userId={user?.id} role={user?.role} />

            {/* Notifications */}
            <NotificationsPanel />

            <div className="hidden sm:block h-8 w-px bg-slate-200"></div>

            {/* User Menu */}
            <button aria-label="Open account menu" className="flex items-center justify-center gap-1 sm:gap-3 min-h-11 min-w-11 pl-1 pr-1 sm:pr-3 py-1 hover:bg-slate-50 rounded-full transition-all group">
              {user?.avatar ? (
                <div className="h-8 w-8 sm:h-9 sm:w-9 rounded-full overflow-hidden border-2 border-emerald-500/20 group-hover:border-emerald-500 transition-all">
                  <img
                    src={user.avatar}
                    alt={user.name || 'Client'}
                    className="w-full h-full object-cover object-top"
                    style={{
                      objectPosition: 'center 20%',
                      filter: 'brightness(1.05) contrast(1.02)'
                    }}
                  />
                </div>
              ) : (
                <div className="h-8 w-8 sm:h-9 sm:w-9 rounded-full bg-slate-100 flex items-center justify-center border-2 border-emerald-500/20">
                  <User className="w-4 h-4 sm:w-5 sm:h-5 text-slate-500" />
                </div>
              )}
              <div className="text-left hidden lg:block">
                <p className="text-sm font-bold leading-tight truncate max-w-[120px] flex items-center gap-1.5">
                  <span className="truncate">{user?.name || 'Client'}</span>
                  {isPro && <ProBadge size="xs" />}
                </p>
                {clientStats && clientStats.rating > 0 && (
                  <div className="flex items-center gap-1 mt-0.5">
                    <span className="text-[10px] text-emerald-600">★</span>
                    <span className="text-[10px] text-slate-500 font-medium">{clientStats.rating.toFixed(1)}</span>
                    <span className="text-[10px] text-slate-500">({clientStats.total_reviews})</span>
                  </div>
                )}
              </div>
            </button>
          </div>
        </header>

        {/* Page Content — overflow-x clip keeps long content from pushing the
            page horizontally on mobile (beige-strip bug); header sticky sits
            outside this wrapper so sticky behavior is unaffected. */}
        <div className="flex-1 flex flex-col p-4 sm:p-6 lg:p-8 max-w-[100rem] mx-auto w-full break-words overflow-x-hidden">
          <Suspense>
            <Outlet />
          </Suspense>
        </div>
        <NotificationToastBridge />
      </main>

    </div>
  );
}
