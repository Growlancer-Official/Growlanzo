import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Clock, IndianRupee, Loader2, Search, Sparkles, Trophy, Users } from 'lucide-react';
import { contestService, type Contest, CONTEST_GROUPS, getTimeRemaining, type ContestGroupKey } from '../lib/contests';
import { formatCurrency } from '../lib/currency';
import { TipNote } from '../components/TipNote';
import { safeLower } from '../utils/date';

type ContestGroupFilter = 'all' | ContestGroupKey;

export function ContestsPage() {
  const [contests, setContests] = useState<Contest[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGroup, setSelectedGroup] = useState<ContestGroupFilter>('all');

  useEffect(() => {
    fetchContests();
  }, []);

  const fetchContests = async () => {
    setLoading(true);
    const data = await contestService.getActiveContests(50);
    setContests(data);
    setLoading(false);
  };

  const filteredContests = contests.filter((contest) => {
    const matchesSearch = searchQuery === '' || 
      safeLower(contest.title).includes(safeLower(searchQuery)) ||
      safeLower(contest.description).includes(safeLower(searchQuery));
    
    const matchesGroup = selectedGroup === 'all' || contest.contest_type === selectedGroup;

    return matchesSearch && matchesGroup;
  });

  const getContestTypeColor = (type: string) => {
    switch (type) {
      case 'design': return 'bg-purple-100 text-purple-700';
      case 'development': return 'bg-blue-100 text-blue-700';
      case 'writing': return 'bg-orange-100 text-orange-700';
      case 'marketing': return 'bg-green-100 text-green-700';
      default: return 'bg-slate-100 text-slate-700';
    }
  };

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Hero Section */}
      <section className="relative pt-10 pb-4">
        <div className="max-w-[100rem] mx-auto px-4 sm:px-6 lg:px-8 2xl:px-12">
          <div className="text-center max-w-3xl mx-auto">
            <div className="gz-eyebrow mb-3">
              <Trophy className="w-3.5 h-3.5" />
              Contests &amp; competitions
            </div>
            <h1 className="font-display text-4xl md:text-5xl font-extrabold tracking-tight text-slate-900 mb-3">
              Compete. Create. <span className="gz-grad-text">Win.</span>
            </h1>
            <p className="text-slate-600 text-base sm:text-lg mb-4">
              Join design and development contests to showcase your skills, win prizes, and build your portfolio.
            </p>
            <div className="text-left mb-4">
              <TipNote tone="info" compact className="max-w-2xl mx-auto">
                <strong>How contests work:</strong> clients fund the prize in escrow upfront — the winner is chosen
                fairly from public submissions and paid in real time. No work outside Growlanzo, ever.
              </TipNote>
            </div>

            {/* Search Bar */}
            <div className="relative max-w-2xl mx-auto">
              <Search className="pointer-events-none absolute left-5 top-1/2 z-10 -translate-y-1/2 w-5 h-5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search contests by title, category, or skills"
                placeholder="Search contests by title, category, or skills..."
                className="gz-glass w-full pl-12 pr-4 py-4 rounded-2xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-400"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Stats Banner */}
      <section className="bg-white border-b border-slate-200">
        <div className="max-w-[100rem] mx-auto px-4 sm:px-6 lg:px-8 2xl:px-12 py-3">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="text-center">
              <p className="text-3xl font-extrabold text-emerald-600">{contests.length}</p>
              <p className="text-sm text-slate-500 font-medium">Active Contests</p>
            </div>
            <div className="text-center">
              <p className="text-3xl font-extrabold text-emerald-600">
                {formatCurrency(contests.reduce((sum, c) => sum + c.prize_amount, 0))}
              </p>
              <p className="text-sm text-slate-500 font-medium">Total Prizes</p>
            </div>
            <div className="text-center">
              <p className="text-3xl font-extrabold text-emerald-600">
                {contests.reduce((sum, c) => sum + c.submission_count, 0)}
              </p>
              <p className="text-sm text-slate-500 font-medium">Submissions</p>
            </div>
            <div className="text-center">
              <p className="text-3xl font-extrabold text-emerald-600">
                {CONTEST_GROUPS.length}
              </p>
              <p className="text-sm text-slate-500 font-medium">Overall categories</p>
            </div>
          </div>
        </div>
      </section>

      {/* Overall category board */}
      <section className="bg-white border-b border-slate-200">
        <div className="max-w-[100rem] mx-auto px-4 sm:px-6 lg:px-8 2xl:px-12 py-4">
          <div className="flex gap-2 overflow-x-auto" role="tablist" aria-label="Contest categories">
            <button
              key="all"
              role="tab"
              aria-selected={selectedGroup === 'all'}
              onClick={() => setSelectedGroup('all')}
              className={`px-4 py-2 rounded-xl text-sm font-semibold whitespace-nowrap transition-all ${
                selectedGroup === 'all'
                  ? 'bg-emerald-600 text-white shadow-md'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              Overall ({contests.length})
            </button>
            {CONTEST_GROUPS.map((group) => {
              const count = contests.filter((contest) => contest.contest_type === group.key).length;
              return (
                <button
                  key={group.key}
                  role="tab"
                  aria-selected={selectedGroup === group.key}
                  onClick={() => setSelectedGroup(group.key)}
                  className={`px-4 py-2 rounded-xl text-sm font-semibold whitespace-nowrap transition-all ${
                    selectedGroup === group.key
                      ? 'bg-emerald-600 text-white shadow-md'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {group.label} ({count})
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Contests by overall category */}
      <section className="max-w-[100rem] mx-auto px-4 sm:px-6 lg:px-8 2xl:px-12 py-6">
        {loading ? (
          <div className="flex items-center justify-center py-10">
            <Loader2 className="animate-spin h-12 w-12 text-emerald-600" />
          </div>
        ) : filteredContests.length === 0 ? (
          <div className="text-center py-10">
            <Trophy className="w-16 h-16 text-slate-300 mx-auto mb-2" />
            <h2 className="text-xl font-bold text-slate-900 mb-2">No contests found</h2>
            <p className="text-slate-500">Try another category or check back later for new contests.</p>
          </div>
        ) : (
          CONTEST_GROUPS.filter((group) => selectedGroup === 'all' || group.key === selectedGroup).map((group) => {
            const items = filteredContests.filter((contest) => contest.contest_type === group.key);
            if (items.length === 0) return null;
            return (
              <div key={group.key} className="mb-8 last:mb-0">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mb-3">
                  <h2 className="font-display text-xl font-bold text-slate-900">{group.label}</h2>
                  <span className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-full px-2 py-0.5">
                    {items.length} {items.length === 1 ? 'contest' : 'contests'}
                  </span>
                  <p className="text-sm text-slate-500">{group.blurb}</p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {items.map((contest) => (
              <Link
                key={contest.id}
                to={`/contests/${contest.id}`}
                className="group bg-white rounded-xl border border-slate-200 overflow-hidden hover:shadow-xl hover:border-emerald-200 transition-all duration-300"
              >
                {/* Header */}
                <div className="p-3 pb-4">
                  <div className="flex items-start justify-between mb-2">
                    <span className={`px-3 py-1 rounded-full text-xs font-bold ${getContestTypeColor(contest.contest_type)}`}>
                      {contest.contest_type.charAt(0).toUpperCase() + contest.contest_type.slice(1)}
                    </span>
                    <div className="flex items-center gap-1 text-sm font-semibold text-emerald-600">
                      <Clock className="w-4 h-4" />
                      {getTimeRemaining(contest.end_date)}
                    </div>
                  </div>
                  
                  <h3 className="font-display text-xl font-bold text-slate-900 mb-2 group-hover:text-emerald-600 transition-colors line-clamp-2">
                    {contest.title}
                  </h3>
                  <p className="text-slate-500 text-sm line-clamp-2 mb-2">
                    {contest.description}
                  </p>

                  {/* Skills */}
                  {contest.skills_required && contest.skills_required.length > 0 && (
                    <div className="flex flex-wrap gap-3 mb-2">
                      {contest.skills_required.slice(0, 3).map((skill) => (
                        <span key={skill} className="px-2 py-1 bg-slate-100 text-slate-600 text-xs rounded-lg font-medium">
                          {skill}
                        </span>
                      ))}
                      {contest.skills_required.length > 3 && (
                        <span className="px-2 py-1 bg-slate-100 text-slate-500 text-xs rounded-lg">
                          +{contest.skills_required.length - 3} more
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Footer */}
                <div className="px-6 py-4 bg-slate-50 border-t border-slate-100">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="h-8 w-8 rounded-full bg-emerald-100 text-emerald-700 font-bold flex items-center justify-center text-xs">
                        {contest.client?.name?.charAt(0) || 'C'}
                      </div>
                      <span className="text-sm font-medium text-slate-700">
                        {contest.client?.name || 'Client'}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-sm">
                      <div className="flex items-center gap-1 text-slate-500">
                        <Users className="w-4 h-4" />
                        {contest.submission_count}
                      </div>
                      <div className="flex items-center gap-1 text-emerald-600 font-bold">
                        <IndianRupee className="w-4 h-4" />
                        {contest.prize_amount.toLocaleString()}
                      </div>
                    </div>
                  </div>
                  <p className="mt-2 text-[11px] text-slate-400">
                    Winner keeps 95% · flat 5% platform fee comes out of the prize, never added on top.
                  </p>
                </div>
              </Link>
                  ))}
                </div>
              </div>
            );
          })
        )}
      </section>

      {/* CTA Section */}
      <section className="py-8 pb-12">
        <div className="max-w-[100rem] mx-auto px-4 sm:px-6 lg:px-8 2xl:px-12">
          <div className="relative overflow-hidden rounded-[32px] bg-gradient-to-br from-emerald-950 via-emerald-900 to-teal-900 px-4 py-10 sm:py-12 text-center shadow-[0_28px_70px_rgba(15,23,42,0.25)] ring-1 ring-white/10">
            <div className="absolute -top-20 -right-24 h-64 w-64 rounded-full bg-emerald-400/20 blur-3xl pointer-events-none" aria-hidden="true" />
            <div className="absolute -bottom-24 -left-20 h-64 w-64 rounded-full bg-orange-400/10 blur-3xl pointer-events-none" aria-hidden="true" />
            <div className="relative">
              <h2 className="font-display text-3xl font-extrabold text-white mb-2">
                Ready to Compete?
              </h2>
              <p className="text-emerald-100/85 mb-5 text-base sm:text-lg">
                Join contests to showcase your skills, win prizes, and build your reputation on Growlanzo.
              </p>
              <Link
                to="/signup"
                className="inline-flex items-center gap-3 px-8 py-4 bg-white text-emerald-900 font-bold rounded-full hover:bg-emerald-50 transition-all shadow-xl"
              >
                <Sparkles className="w-5 h-5" />
                Get Started Free
                <ArrowRight className="w-5 h-5" />
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
