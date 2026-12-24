import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Briefcase, CheckCircle2, Clock, CreditCard, IndianRupee, FileText,
  Handshake, Plus, Users, TrendingUp, Sparkles,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { InfoTip } from '../components/InfoTip';
import { PageSkeleton } from '../components/PageSkeleton';
import { formatCurrency } from '../lib/currency';
import { supabase } from '../lib/supabase';
import {
  projectsService,
  contractsService,
  proposalsService,
} from '../lib/dataService';
import { notificationService } from '../lib/notifications';
import { formatBudgetRange, safeFormatDate, safeNumber } from '../utils/date';
import { clientProfileCompletion, type ProfileCompletion } from '../lib/profileCompletion';
import { formatStatusLabel } from '../lib/contractStatuses';

interface ClientStats {
  activeProjects: number;
  activeContracts: number;
  totalSpent: number;
  freelancersHired: number;
  pendingProposals: number;
  unreadNotifications: number;
}

/** One AI match shown on the client dashboard (embedded project + freelancer). */
interface AiRecommendedRow {
  id: string;
  project_id: string;
  match_score: number;
  project?: { id: string; title: string | null; status?: string | null } | null;
  freelancer?: {
    id: string;
    name: string | null;
    avatar: string | null;
    freelancer_profiles?:
      | {
          skills?: string[] | null;
          rating?: number | null;
          hourly_rate?: number | null;
          location?: string | null;
        }
      | Array<{
          skills?: string[] | null;
          rating?: number | null;
          hourly_rate?: number | null;
          location?: string | null;
        }>
      | null;
  } | null;
}

export default function ClientDashboard() {
  const { user, role } = useAuth();
  const [stats, setStats] = useState<ClientStats>({
    activeProjects: 0,
    activeContracts: 0,
    totalSpent: 0,
    freelancersHired: 0,
    pendingProposals: 0,
    unreadNotifications: 0,
  });
  const [recentProjects, setRecentProjects] = useState<any[]>([]);
  const [recentContracts, setRecentContracts] = useState<any[]>([]);
  const [aiRecommended, setAiRecommended] = useState<AiRecommendedRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Profile completeness — identity verification is deferred, so profile depth
  // is the launch trust signal (see lib/profileCompletion.ts).
  const [profileCompletion, setProfileCompletion] = useState<ProfileCompletion | null>(null);

  const fetchDashboardData = useCallback(async () => {
    if (!user || role !== 'client') { setLoading(false); return; }

    try {
      setLoading(true);
      setError(null);

      const [projectsData, contractsData, notificationsData] = await Promise.all([
        projectsService.getClientProjects(user.id, true),
        contractsService.getByUser(user.id, 'client', true),
        notificationService.getByUser(user.id),
      ]);

      // Profile completeness — one read, never blocks the dashboard if it fails.
      const { data: clientProfile } = await supabase
        .from('client_profiles')
        .select('company_logo, industry, location, description, website')
        .eq('user_id', user.id)
        .maybeSingle();
      const cp = (clientProfile || null) as {
        company_logo?: string | null;
        industry?: string | null;
        location?: string | null;
        description?: string | null;
        website?: string | null;
      } | null;
      setProfileCompletion(
        clientProfileCompletion({
          name: user.name,
          avatar: user.avatar,
          companyLogo: cp?.company_logo,
          industry: cp?.industry,
          location: cp?.location,
          description: cp?.description,
          website: cp?.website,
        }),
      );

      // Open projects and ongoing work both count as active for the client.
      const activeProjects = Array.isArray(projectsData)
        ? projectsData.filter((p: any) => ['open', 'in_progress', 'active'].includes(p.status)).length
        : 0;
      const activeContracts = Array.isArray(contractsData)
        ? contractsData.filter((c: any) => c.status === 'active' || c.status === 'pending').length
        : 0;
      const totalSpent = Array.isArray(contractsData)
        ? contractsData
            .filter((c: any) => c.status === 'completed')
            .reduce((sum: number, c: any) => sum + Number(c.amount), 0)
        : 0;
      // A cancelled or declined contract is not a hire — never count it.
      const freelancersHired = Array.isArray(contractsData)
        ? new Set(
            contractsData
              .filter((c: any) => c.status !== 'cancelled' && c.status !== 'declined')
              .map((c: any) => c.freelancer_id)
              .filter(Boolean),
          ).size
        : 0;

      const pendingProposals = await proposalsService.countPendingForClient(user.id);

      setStats({
        activeProjects,
        activeContracts,
        totalSpent,
        freelancersHired,
        pendingProposals,
        unreadNotifications: notificationsData?.unread_count ?? 0,
      });

      setRecentProjects(Array.isArray(projectsData) ? projectsData.slice(0, 4) : []);
      setRecentContracts(Array.isArray(contractsData) ? contractsData.slice(0, 4) : []);
    } catch (err) {
      console.error('Error fetching client dashboard data:', err);
      setError('Failed to load dashboard. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [user, role]);

  /**
   * Live AI freelancer recommendations across the client's own projects.
   * RLS already restricts ai_matches to the client's projects, so one ordered
   * query returns their best matches; the same freelancer is deduped to their
   * single strongest match to keep the card tidy.
   */
  const loadAiRecommended = useCallback(async () => {
    if (!user?.id || role !== 'client') return;
    try {
      const { data } = await supabase
        .from('ai_matches')
        .select(`
          id,
          project_id,
          match_score,
          match_reason,
          created_at,
          project:projects(id, title, status),
          freelancer:profiles!ai_matches_freelancer_id_fkey(
            id,
            name,
            avatar,
            freelancer_profiles(skills, rating, hourly_rate, location)
          )
        `)
        .gte('match_score', 40)
        .order('match_score', { ascending: false })
        .limit(12);

      const rows = (data || []) as AiRecommendedRow[];
      const seen = new Set<string>();
      const best: AiRecommendedRow[] = [];
      for (const row of rows) {
        // Only surface matches for projects that still need talent.
        const projectStatus = row.project?.status;
        if (projectStatus && !['open', 'in_progress', 'active'].includes(projectStatus)) continue;
        if (!row.freelancer?.id || seen.has(row.freelancer.id)) continue;
        seen.add(row.freelancer.id);
        best.push(row);
        if (best.length >= 3) break;
      }
      setAiRecommended(best);
    } catch (err) {
      console.error('Error loading AI recommendations:', err);
    }
  }, [user?.id, role]);

  useEffect(() => {
    void fetchDashboardData();
    void loadAiRecommended();
    if (!user?.id) return;

    const contractSub = contractsService.subscribe(user.id, 'client', fetchDashboardData);
    const proposalSub = proposalsService.subscribeForClient(user.id, fetchDashboardData);
    const projectSub = proposalsService.subscribeForClientProjects(user.id, fetchDashboardData);
    const notifSub = notificationService.subscribe(user.id, () => void fetchDashboardData());

    // Live AI recommendations — RLS limits delivered events to this client's
    // own project matches, so a freelancer appearing (profile completion) or a
    // new match being scored shows up the moment it is written.
    const aiMatchSub = supabase
      .channel(`client-dashboard-ai-${user.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'ai_matches' },
        () => {
          void loadAiRecommended();
        }
      )
      .subscribe();

    return () => {
      contractSub.unsubscribe();
      proposalSub.unsubscribe();
      projectSub.unsubscribe();
      notifSub.unsubscribe();
      void aiMatchSub.unsubscribe();
    };
  }, [fetchDashboardData, loadAiRecommended, user?.id]);

  if (loading) {
    return <PageSkeleton />;
  }

  if (error) {
    return (
      <div className="space-y-4">
        <div className="bg-red-50 border border-red-200 rounded-xl p-6 text-center">
          <p className="text-red-700 font-medium mb-3">{error}</p>
          <button
            onClick={() => fetchDashboardData()}
            className="inline-flex items-center gap-2 px-4 py-2 bg-red-600 text-white rounded-xl text-sm font-medium hover:bg-red-700 transition-colors"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const quickStats = [
    { label: 'Active Projects', value: stats.activeProjects, icon: Briefcase, color: 'bg-[#EAF5EA] text-[#14861F]', link: '/client/projects' },
    { label: 'Total Hired', value: stats.freelancersHired, icon: Users, color: 'bg-[#F7F6F2] text-[#0B0F0C]', link: '/client/matches' },
    { label: 'Active Contracts', value: stats.activeContracts, icon: FileText, color: 'bg-[#EAF5EA] text-[#14861F]', link: '/client/contracts' },
    { label: 'Total Spent', value: formatCurrency(safeNumber(stats.totalSpent)), icon: IndianRupee, color: 'bg-[#F7F6F2] text-[#0B0F0C]', link: '/client/payments' },
  ];

  const quickActions = [
    { label: 'Post a Project', path: '/client/post', icon: Plus, color: 'bg-[#14861F]' },
    { label: 'Find Talent', path: '/client/matches', icon: Sparkles, color: 'bg-[#0B0F0C]' },
    { label: 'View Contracts', path: '/client/contracts', icon: FileText, color: 'bg-[#0B0F0C]' },
    { label: 'Payments', path: '/client/payments', icon: CreditCard, color: 'bg-[#0B0F0C]' },
  ];

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#0B0F0C] flex items-center gap-2 flex-wrap">
            
            Welcome back, {user?.name || 'Client'}!
            <InfoTip title="Your dashboard" text="This is your client command center — contracts, proposals, AI matches and payments all in one place. Everything updates in real time as freelancers respond to your projects." />
          </h1>
          <p className="text-[#6A716B] text-xs sm:text-sm mt-0.5">
            Manage your projects and freelancers all in one place.
          </p>
        </div>
      </div>

      {/* Profile completeness — verification is deferred, so profile depth is the
          trust signal. A fuller profile also sharpens AI freelancer matches. */}
      {profileCompletion && (
        <Link
          to="/client/settings"
          className="block bg-white rounded-xl border border-[#E6E3DB] p-4 hover:border-[#EAF5EA] transition-all"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#0B0F0C] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#14861F]" />
                Profile {profileCompletion.percent}% complete
              </p>
              <p className="text-xs text-[#6A716B] mt-0.5">
                {profileCompletion.percent === 100
                  ? 'Your profile is complete — freelancers see the full picture and AI matches stay sharp.'
                  : `Add ${profileCompletion.missing.slice(0, 3).join(', ')} to reach 100% and improve your matches.`}
              </p>
            </div>
            <span className="text-xs font-bold text-[#14861F] whitespace-nowrap">
              {profileCompletion.percent === 100 ? 'Looks good' : 'Finish →'}
            </span>
          </div>
          <div className="mt-2 h-1.5 bg-[#F7F6F2] rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${profileCompletion.percent === 100 ? 'bg-[#14861F]' : 'bg-[#24BA35]'}`}
              style={{ width: `${profileCompletion.percent}%` }}
            />
          </div>
        </Link>
      )}

      {/* Stats Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {quickStats.map((stat, index) => (
          <Link
            key={index}
            to={stat.link}
            className="bg-white p-3 rounded-xl border border-[#E6E3DB] hover:border-[#C9E6CC] transition-all group"
          >
            <div className="flex items-center justify-between mb-2">
              <div className={`w-8 h-8 rounded-lg ${stat.color} flex items-center justify-center`}>
                <stat.icon className="w-4 h-4" />
              </div>
              <TrendingUp className="w-3.5 h-3.5 text-[#6A716B] group-hover:text-[#14861F] transition-colors" />
            </div>
            <p className="text-xl font-bold text-[#0B0F0C]">{stat.value}</p>
            <p className="text-xs text-[#6A716B]">{stat.label}</p>
          </Link>
        ))}
      </div>

      {/* Quick Actions */}
      <div className="bg-white rounded-xl border border-[#E6E3DB] p-4">
        <h2 className="text-xs font-semibold text-[#0B0F0C] mb-3">Quick Actions</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          {quickActions.map((action) => (
            <Link
              key={action.path}
              to={action.path}
              className="flex flex-col items-center p-3 rounded-xl border border-[#E6E3DB] hover:border-[#14861F] hover:bg-[#EAF5EA] transition-all"
            >
              <div className={`w-9 h-9 ${action.color} rounded-lg flex items-center justify-center mb-2`}>
                <action.icon className="w-4 h-4 text-white" />
              </div>
              <span className="text-xs font-medium text-[#0B0F0C] text-center">{action.label}</span>
            </Link>
          ))}
        </div>
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {/* Recent Projects */}
        <div className="bg-white rounded-xl p-4 border border-[#E6E3DB]">
          <div className="flex items-center justify-between mb-3">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[#0B0F0C]">
              <Briefcase className="w-3.5 h-3.5 text-[#14861F]" />
              Your Projects
            </h3>
            <Link to="/client/projects" className="text-[#14861F] font-medium text-xs hover:underline">
              View All →
            </Link>
          </div>

          {recentProjects.length > 0 ? (
            <div className="space-y-2">
              {recentProjects.map((project) => (
                <Link
                  key={project.id}
                  to={`/client/projects?id=${project.id}`}
                  className="block p-3 rounded-xl border border-[#E6E3DB] hover:border-[#14861F] hover:bg-[#EAF5EA] transition-colors"
                >
                  <div className="flex justify-between items-start mb-1">
                    <h4 className="font-medium text-[#0B0F0C] text-sm line-clamp-2 flex-1">{project.title}</h4>
                    <span className={`ml-2 px-2 py-0.5 text-[10px] font-bold rounded-full whitespace-nowrap ${
                      project.status === 'open' ? 'bg-[#EAF5EA] text-[#14861F]' :
                      (project.status === 'in_progress' || project.status === 'active') ? 'bg-blue-100 text-blue-700' :
                      'bg-[#F7F6F2] text-[#0B0F0C]'
                    }`}>
                      {formatStatusLabel(project.status)}
                    </span>
                  </div>
                  <p className="text-xs text-[#6A716B] line-clamp-2 mb-1.5">{project.description}</p>
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-[#6A716B]">
                      Budget: {formatBudgetRange(project.budget_min, project.budget_max)}
                    </span>
                    <span className="text-[10px] text-[#6A716B]">{safeFormatDate(project.created_at)}</span>
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <div className="text-center py-6">
              <div className="w-10 h-10 bg-[#F7F6F2] rounded-xl flex items-center justify-center mx-auto mb-2">
                <Briefcase className="w-5 h-5 text-[#6A716B]" />
              </div>
              <p className="text-[#6A716B] text-xs mb-2">No projects yet</p>
              <Link
                to="/client/post"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0B0F0C] text-white font-medium text-xs rounded-lg hover:bg-[#202722] transition-colors"
              >
                <Plus className="w-3.5 h-3.5" /> Post Project
              </Link>
            </div>
          )}
        </div>

        {/* Active Contracts */}
        <div className="bg-white rounded-xl p-4 border border-[#E6E3DB]">
          <div className="flex items-center justify-between mb-3">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[#0B0F0C]">
              <Handshake className="w-3.5 h-3.5 text-[#14861F]" />
              Recent Contracts
            </h3>
            <Link to="/client/contracts" className="text-[#14861F] font-medium text-xs hover:underline">
              View All →
            </Link>
          </div>

          {recentContracts.length > 0 ? (
            <div className="space-y-2">
              {recentContracts.map((contract) => (
                <Link
                  key={contract.id}
                  to={`/client/contracts?id=${contract.id}`}
                  className="block p-3 rounded-xl border border-[#E6E3DB] hover:border-[#14861F] hover:bg-[#EAF5EA] transition-colors"
                >
                  <div className="flex justify-between items-start mb-1">
                    <h4 className="font-medium text-[#0B0F0C] text-sm line-clamp-2 flex-1">
                      {contract.projects?.title || 'Project'}
                    </h4>
                    <span className={`ml-2 px-2 py-0.5 text-[10px] font-bold rounded-full whitespace-nowrap ${
                      contract.status === 'active' ? 'bg-[#EAF5EA] text-[#14861F]' :
                      contract.status === 'pending' ? 'bg-yellow-100 text-yellow-700' :
                      contract.status === 'completed' ? 'bg-blue-100 text-blue-700' :
                      'bg-[#F7F6F2] text-[#0B0F0C]'
                    }`}>
                      {formatStatusLabel(contract.status)}
                    </span>
                  </div>
                  <p className="text-xs text-[#6A716B] mb-1.5">
                    Freelancer: {contract.freelancer_profile?.name || 'Unknown'}
                  </p>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[#0B0F0C]">
                      {formatCurrency(safeNumber(contract.amount))}
                    </span>
                    {contract.escrow_funded ? (
                      <span className="flex items-center gap-1 text-[10px] text-[#14861F] font-medium">
                        <CheckCircle2 className="w-3 h-3" /> Escrow Funded
                      </span>
                    ) : contract.status === 'completed' ? (
                      <span className="flex items-center gap-1 text-[10px] text-blue-600 font-medium">
                        <CheckCircle2 className="w-3 h-3" /> Released
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 text-[10px] text-amber-600 font-medium">
                        <Clock className="w-3 h-3" /> Awaiting Payment
                      </span>
                    )}
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <div className="text-center py-6">
              <div className="w-10 h-10 bg-[#F7F6F2] rounded-xl flex items-center justify-center mx-auto mb-2">
                <Handshake className="w-5 h-5 text-[#6A716B]" />
              </div>
              <p className="text-[#6A716B] text-xs mb-2">No active contracts yet</p>
              <div className="flex gap-2 justify-center">
                <Link
                  to="/client/proposals"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0B0F0C] text-white text-xs font-medium rounded-lg hover:bg-[#202722] transition-colors"
                >
                  <FileText className="w-3.5 h-3.5" /> Review Proposals
                </Link>
                <Link
                  to="/client/matches"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#E6E3DB] text-[#0B0F0C] rounded-lg text-xs font-medium hover:bg-[#F7F6F2] transition-colors"
                >
                  <Users className="w-3.5 h-3.5" /> Find Talent
                </Link>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* AI Matching + Proposals */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {/* Live AI Recommended Freelancers — updates the moment a match is written */}
        <div className="bg-[#0B0F0C] rounded-xl p-4 text-white">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 animate-pulse" />
              <h3 className="text-sm font-bold">AI Recommended Freelancers</h3>
            </div>
            <span className="flex items-center gap-1 text-[10px] text-white/70">
              <span className="w-1.5 h-1.5 rounded-full bg-[#EAF5EA] animate-ping" />
              Live
            </span>
          </div>

          {aiRecommended.length > 0 ? (
            <>
              <div className="space-y-1.5 mb-2">
                {aiRecommended.map((row) => {
                  const fp = Array.isArray(row.freelancer?.freelancer_profiles)
                    ? row.freelancer?.freelancer_profiles[0]
                    : row.freelancer?.freelancer_profiles;
                  const skills = Array.isArray(fp?.skills) ? fp.skills : [];
                  return (
                    <Link
                      key={row.id}
                      to={`/client/matches?project_id=${row.project_id}`}
                      className="flex items-center gap-2.5 bg-white/10 hover:bg-white/20 rounded-lg px-2.5 py-2 transition-colors"
                    >
                      {row.freelancer?.avatar ? (
                        <img
                          src={row.freelancer.avatar}
                          alt=""
                          className="w-8 h-8 rounded-full object-cover flex-shrink-0"
                        />
                      ) : (
                        <span className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center text-xs font-bold flex-shrink-0">
                          {(row.freelancer?.name || 'F')[0]}
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold leading-tight truncate">
                          {row.freelancer?.name || 'Freelancer'}
                        </p>
                        <p className="text-[10px] text-white/70 truncate">
                          {skills.length > 0 ? skills.slice(0, 2).join(' · ') : 'Generalist'}
                          {' — for '}
                          {row.project?.title ? `“${row.project.title}”` : 'your project'}
                        </p>
                      </div>
                      <span className="text-[10px] font-bold bg-white text-[#14861F] rounded-full px-1.5 py-0.5 shrink-0">
                        {Math.round(Number(row.match_score) || 0)}% match
                      </span>
                    </Link>
                  );
                })}
              </div>
              <Link
                to="/client/matches"
                className="inline-block text-white/70 text-xs font-medium hover:text-white underline underline-offset-2"
              >
                View all matches →
              </Link>
            </>
          ) : (
            <>
              <p className="text-white/70 text-xs mb-2">
                AI is scoring freelancers for your projects right now. Post a project (or keep its skills
                updated) and the best-fit freelancers appear here instantly.
              </p>
              <Link
                to="/client/matches"
                className="inline-block bg-white text-[#14861F] px-3 py-1 rounded-lg font-medium text-xs hover:bg-[#EAF5EA] transition-all"
              >
                Open Talent Matches
              </Link>
            </>
          )}
        </div>

        <div className="bg-white rounded-xl p-4 border border-[#E6E3DB]">
          <div className="flex items-center gap-2 mb-2">
            <div className="w-8 h-8 rounded-lg bg-[#F7F6F2] flex items-center justify-center">
              <FileText className="w-4 h-4 text-[#14861F]" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#0B0F0C]">Pending Proposals</h3>
              <p className="text-xs text-[#6A716B]">{stats.pendingProposals} awaiting review</p>
            </div>
          </div>
          <Link
            to="/client/proposals"
            className="inline-block text-[#14861F] font-medium text-xs hover:underline mt-1"
          >
            Review Proposals →
          </Link>
        </div>
      </div>
    </div>
  );
}
