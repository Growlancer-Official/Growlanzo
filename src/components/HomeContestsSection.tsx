import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Clock, IndianRupee, Sparkles, Trophy, Users } from 'lucide-react';
import { contestService, contestGroupLabel, contestPrizePool, getTimeRemaining, type Contest } from '../lib/contests';
import { formatCurrency } from '../lib/currency';

/**
 * Homepage contests strip.
 *
 * Contests were only reachable from the top navigation and /contests, which meant
 * a visitor landing on the homepage never saw that a funded contest was open. This
 * section reads the same public rows the contests board reads and links into it.
 */
export function HomeContestsSection() {
  const [contests, setContests] = useState<Contest[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    void contestService.getActiveContests(3).then((rows) => {
      if (alive) {
        setContests(rows);
        setLoading(false);
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  if (loading) return null;

  return (
    <section className="relative py-14 sm:py-16 bg-gradient-to-br from-emerald-950 via-slate-900 to-emerald-900 overflow-hidden">
      <div className="absolute -top-24 -right-24 h-72 w-72 rounded-full bg-emerald-500/10 blur-3xl" aria-hidden="true" />
      <div className="relative max-w-[100rem] mx-auto px-4 sm:px-6 lg:px-8 2xl:px-12">
        <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4 mb-8">
          <div>
            <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-400/15 text-amber-300 text-xs font-bold uppercase tracking-wide border border-amber-400/20">
              <Trophy className="w-3.5 h-3.5" /> Contests
            </span>
            <h2 className="mt-3 font-display text-3xl sm:text-4xl font-extrabold text-white">
              Win real prize money, not exposure
            </h2>
            <p className="mt-2 text-emerald-100/80 max-w-2xl">
              Every contest prize is funded into escrow before entries open, so the winner is paid in the same
              product. Entries and votes stay public.
            </p>
          </div>
          <Link
            to="/contests"
            className="inline-flex items-center gap-2 px-5 py-3 bg-white text-emerald-800 font-bold rounded-xl hover:bg-emerald-50 transition-colors whitespace-nowrap"
          >
            All contests <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        {contests.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-white/5 p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <p className="text-white font-bold text-lg">No contest is open right now</p>
              <p className="text-emerald-100/70 text-sm mt-1">
                New design, development and writing contests open through the month — a client funds the prize
                before anyone competes.
              </p>
            </div>
            <Link
              to="/contests"
              className="inline-flex items-center gap-2 px-5 py-2.5 border border-white/25 text-white font-semibold rounded-xl hover:bg-white/10 transition-colors"
            >
              See how contests work <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {contests.map((contest) => (
              <Link
                key={contest.id}
                to={`/contests/${contest.id}`}
                className="group rounded-2xl border border-white/10 bg-white/[0.06] hover:bg-white/[0.1] hover:border-emerald-300/30 transition-all p-5 flex flex-col"
              >
                <div className="flex items-center justify-between gap-3 mb-3">
                  <span className="px-2.5 py-1 rounded-full bg-emerald-400/15 text-emerald-200 text-[11px] font-bold uppercase tracking-wide">
                    {contestGroupLabel(contest.contest_type)}
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-300">
                    <Clock className="w-3.5 h-3.5" /> {getTimeRemaining(contest.end_date)}
                  </span>
                </div>
                <h3 className="font-bold text-white text-lg leading-snug line-clamp-2 group-hover:text-emerald-200 transition-colors">
                  {contest.title}
                </h3>
                <p className="mt-2 text-sm text-emerald-100/70 line-clamp-2">{contest.description}</p>
                <div className="mt-4 pt-4 border-t border-white/10 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 text-emerald-200 font-extrabold">
                    <IndianRupee className="w-4 h-4" />
                    {formatCurrency(contestPrizePool(contest))}
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs text-emerald-100/70">
                    <Users className="w-3.5 h-3.5" /> {contest.submission_count}{' '}
                    {contest.submission_count === 1 ? 'entry' : 'entries'}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}

        <p className="mt-5 inline-flex items-center gap-2 text-xs text-emerald-100/60">
          <Sparkles className="w-3.5 h-3.5" />
          Winners keep the full prize — the platform's 5% fee is paid by the client on top.
        </p>
      </div>
    </section>
  );
}
