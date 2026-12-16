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
    <section className="relative py-6 sm:py-8">
      <div className="relative max-w-[100rem] mx-auto px-4 sm:px-6 lg:px-8 2xl:px-12">
        <div className="relative overflow-hidden rounded-[32px] bg-gradient-to-br from-emerald-950 via-emerald-900 to-teal-900 text-white px-5 sm:px-8 lg:px-10 py-8 sm:py-10 shadow-[0_28px_70px_rgba(15,23,42,0.25)] ring-1 ring-white/10">
          <div className="absolute -top-24 -right-24 h-72 w-72 rounded-full bg-emerald-400/20 blur-3xl pointer-events-none" aria-hidden="true" />
          <div className="absolute -bottom-24 -left-20 h-64 w-64 rounded-full bg-orange-400/10 blur-3xl pointer-events-none" aria-hidden="true" />

          <div className="relative">
            <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4 mb-8">
              <div>
                <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-amber-400/15 text-amber-200 text-[11px] font-bold uppercase tracking-widest border border-amber-400/25">
                  <Trophy className="w-3.5 h-3.5" /> Contests
                </span>
                <h2 className="mt-3 font-display text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight">
                  Win real prize money, not exposure
                </h2>
                <p className="mt-2 text-emerald-100/80 max-w-2xl text-sm sm:text-base leading-relaxed">
                  Every contest prize is funded into escrow before entries open, so the winner is paid in the same
                  product. Entries and votes stay public.
                </p>
              </div>
              <Link
                to="/contests"
                className="inline-flex items-center justify-center gap-2 h-11 px-5 bg-white text-emerald-900 font-bold rounded-full hover:bg-emerald-50 transition-colors whitespace-nowrap text-sm shadow-lg shrink-0"
              >
                All contests <ArrowRight className="w-4 h-4" />
              </Link>
            </div>

            {contests.length === 0 ? (
              <div className="rounded-2xl border border-white/15 bg-white/[0.07] backdrop-blur-sm p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                  <p className="text-white font-bold text-lg">No contest is open right now</p>
                  <p className="text-emerald-100/75 text-sm mt-1">
                    New design, development and writing contests open through the month — a client funds the prize
                    before anyone competes.
                  </p>
                </div>
                <Link
                  to="/contests"
                  className="inline-flex items-center justify-center gap-2 h-11 px-5 border border-white/25 text-white font-semibold rounded-full hover:bg-white/10 transition-colors whitespace-nowrap text-sm"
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
                    className="group rounded-2xl border border-white/15 bg-white/[0.07] backdrop-blur-sm hover:bg-white/[0.12] hover:border-emerald-300/40 transition-all p-5 flex flex-col hover:-translate-y-0.5"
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
                    <p className="mt-2 text-sm text-emerald-100/75 line-clamp-2">{contest.description}</p>
                    <div className="mt-4 pt-4 border-t border-white/10 flex items-center justify-between">
                      <span className="inline-flex items-center gap-1 text-emerald-200 font-extrabold">
                        <IndianRupee className="w-4 h-4" />
                        {formatCurrency(contestPrizePool(contest))}
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs text-emerald-100/75">
                        <Users className="w-3.5 h-3.5" /> {contest.submission_count}{' '}
                        {contest.submission_count === 1 ? 'entry' : 'entries'}
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            )}

            <p className="mt-5 inline-flex items-center gap-2 text-xs text-emerald-100/70">
              <Sparkles className="w-3.5 h-3.5" />
              Winners keep 95% of every prize — Growlanzo&apos;s flat 5% is the only cut.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
