import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Clock, IndianRupee, Users } from 'lucide-react';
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
    <section className="py-14 sm:py-16 lg:py-20">
      <div className="mx-auto max-w-[1180px] px-4 sm:px-6 lg:px-8">
        <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl">
            <div className="gz-eyebrow mb-3.5">Contests</div>
            <h2 className="font-display text-2xl font-bold leading-[1.08] tracking-[-0.032em] text-[#0B0F0C] sm:text-3xl lg:text-[40px]">
              Win real prize money, not exposure
            </h2>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-[#6A716B] sm:text-[15px]">
              Every contest prize is funded into escrow before entries open, so the winner is paid in the same
              product. Entries and votes stay public.
            </p>
          </div>
          <Link to="/contests" className="gz-btn-ghost h-10 w-fit shrink-0 px-4 text-sm">
            All contests <ArrowRight className="ml-1.5 w-4 h-4" />
          </Link>
        </div>

        {contests.length === 0 ? (
          <div className="flex flex-col gap-4 rounded-xl border border-[#E6E3DB] bg-white p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
            <div>
              <p className="text-base font-bold text-[#0B0F0C]">No contest is open right now</p>
              <p className="mt-1 max-w-2xl text-sm text-[#6A716B]">
                New design, development and writing contests open through the month — a client funds the prize
                before anyone competes.
              </p>
            </div>
            <Link to="/contests" className="gz-btn-primary h-10 shrink-0 px-4 text-sm">
              See how contests work <ArrowRight className="ml-1.5 w-4 h-4" />
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
            {contests.map((contest) => (
              <Link
                key={contest.id}
                to={`/contests/${contest.id}`}
                className="group flex flex-col rounded-xl border border-[#E6E3DB] bg-white p-5 transition-colors hover:border-[#E6E3DB]"
              >
                <div className="mb-3 flex items-center justify-between gap-3">
                  <span className="rounded-md border border-[#E6E3DB] bg-[#EAF5EA] px-2 py-1 font-mono text-[9.5px] font-medium uppercase tracking-[0.06em] text-[#14861F]">
                    {contestGroupLabel(contest.contest_type)}
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-[#6A716B]">
                    <Clock className="h-3.5 w-3.5" /> {getTimeRemaining(contest.end_date)}
                  </span>
                </div>
                <h3 className="line-clamp-2 text-[17px] font-bold leading-snug text-[#0B0F0C] transition-colors group-hover:text-[#14861F]">
                  {contest.title}
                </h3>
                <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-[#6A716B]">{contest.description}</p>
                <div className="mt-auto flex items-center justify-between border-t border-[#F7F6F2] pt-4 [margin-top:1.25rem]">
                  <span className="inline-flex items-center gap-0.5 text-sm font-bold text-[#0B0F0C]">
                    <IndianRupee className="h-3.5 w-3.5" />
                    {formatCurrency(contestPrizePool(contest))}
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs text-[#6A716B]">
                    <Users className="h-3.5 w-3.5" /> {contest.submission_count}{' '}
                    {contest.submission_count === 1 ? 'entry' : 'entries'}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}

        <p className="mt-5 inline-flex items-center gap-2 font-mono text-[11px] tracking-[0.02em] text-[#6A716B]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#24BA35]" />
          Winners keep 95% of every prize — Growlanzo&apos;s flat 5% is the only cut.
        </p>
      </div>
    </section>
  );
}
