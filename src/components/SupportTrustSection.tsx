import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Star, ShieldCheck, Sparkles, Users } from 'lucide-react';
import {
  supportReviewService,
  type SupportReview,
  type SupportStats,
} from '../lib/supportReviewService';

function Stars({ value }: { value: number }) {
  return (
    <div className="flex items-center gap-0.5" aria-label={`${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          className={`h-3.5 w-3.5 ${
            n <= Math.round(value) ? 'fill-amber-400 text-amber-400' : 'text-[#E6E3DB]'
          }`}
        />
      ))}
    </div>
  );
}

function ReviewCard({ review }: { review: SupportReview }) {
  const name = review.author?.name || 'Growlanzo member';
  return (
    <figure className="gz-glass flex h-full flex-col rounded-2xl p-5">
      <div className="flex items-center justify-between gap-3">
        <Stars value={review.stars} />
        {review.resolved && (
          <span className="inline-flex items-center gap-1 rounded-full bg-[#EAF5EA] px-2 py-0.5 text-[11px] font-semibold text-[#14861F] ring-1 ring-[#EAF5EA]">
            <ShieldCheck className="h-3 w-3" /> Solved in app
          </span>
        )}
      </div>
      <blockquote className="mt-3 flex-1 text-sm leading-relaxed text-[#6A716B]">
        {review.comment || 'Issue solved in the in-app AI support chat.'}
      </blockquote>
      <figcaption className="mt-4 flex items-center gap-3 border-t border-[#F7F6F2] pt-3">
        {review.author?.avatar ? (
          <img src={review.author.avatar} alt="" className="h-9 w-9 rounded-full object-cover" />
        ) : (
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#EAF5EA] text-sm font-bold text-[#14861F]">
            {name.charAt(0).toUpperCase()}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-[#0B0F0C]">{name}</p>
          <p className="text-xs capitalize text-[#6A716B]">
            {review.role} · {new Date(review.created_at).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}
          </p>
        </div>
      </figcaption>
    </figure>
  );
}

/**
 * Homepage support trust section — live, unfiltered support ratings.
 *
 * Numbers come from the database aggregate (published rows only). A review
 * needs a real in-app support session, one per member, so the section never
 * shows invented testimonials.
 */
export function SupportTrustSection() {
  const [reviews, setReviews] = useState<SupportReview[]>([]);
  const [stats, setStats] = useState<SupportStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    const [list, aggregate] = await Promise.all([
      supportReviewService.listPublished(9),
      supportReviewService.stats(),
    ]);
    if (list.error) {
      setFailed(true);
      setLoading(false);
      return;
    }
    setFailed(false);
    setReviews(list.reviews);
    setStats(aggregate);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
    const channel = supportReviewService.subscribe(() => void load());
    return () => { void channel.unsubscribe(); };
  }, [load]);

  const solvedPct =
    stats && stats.review_count > 0
      ? Math.round((stats.solved_count / stats.review_count) * 100)
      : 0;

  return (
    <section className="py-6 sm:py-8 lg:py-10" aria-labelledby="support-trust-heading">
      <div className="mx-auto max-w-[100rem] px-4 sm:px-6 lg:px-8 2xl:px-12">
        <div className="mb-5 max-w-2xl">
          <div className="gz-eyebrow mb-3">
            Support you can check
          </div>
          <h2
            id="support-trust-heading"
            className="font-display text-2xl font-bold tracking-tight text-[#0B0F0C] sm:text-3xl lg:text-4xl"
          >
            Support that answers in the app
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[#6A716B] sm:text-base">
            AI support reads your problem, checks the real Growlanzo page and fixes it with you — no ticket needed.
            Every member can rate that help once. Ratings appear here live, in the member’s own words.
          </p>
        </div>

        {failed ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            Support ratings are temporarily unavailable. Please refresh in a moment.
          </div>
        ) : (
          <>
            <div className="mb-4 grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-[#E6E3DB] bg-white p-4 ">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#6A716B]">
                  <Star className="h-4 w-4 text-amber-400" /> Average rating
                </div>
                <p className="mt-2 font-display text-2xl font-bold text-[#0B0F0C]">
                  {stats && stats.review_count > 0 ? `${Number(stats.average_stars).toFixed(1)} / 5` : '—'}
                </p>
                <p className="text-xs text-[#6A716B]">
                  {stats?.review_count || 0} published review{(stats?.review_count || 0) === 1 ? '' : 's'}
                </p>
              </div>
              <div className="rounded-xl border border-[#E6E3DB] bg-white p-4 ">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#6A716B]">
                  <ShieldCheck className="h-4 w-4 text-[#14861F]" /> Solved in the app
                </div>
                <p className="mt-2 font-display text-2xl font-bold text-[#0B0F0C]">
                  {stats && stats.review_count > 0 ? `${solvedPct}%` : '—'}
                </p>
                <p className="text-xs text-[#6A716B]">of published ratings</p>
              </div>
              <div className="rounded-xl border border-[#E6E3DB] bg-white p-4 ">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#6A716B]">
                  <Users className="h-4 w-4 text-[#14861F]" /> Who can rate
                </div>
                <p className="mt-2 font-display text-2xl font-bold text-[#0B0F0C]">Members</p>
                <p className="text-xs text-[#6A716B]">one honest rating each, after real support</p>
              </div>
            </div>

            {loading ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-40 animate-pulse rounded-xl bg-white ring-1 ring-[#E6E3DB]" />
                ))}
              </div>
            ) : reviews.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#E6E3DB] bg-white/60 p-8 text-center">
                <Sparkles className="mx-auto mb-2 h-6 w-6 text-[#E6E3DB]" />
                <p className="text-sm text-[#6A716B]">
                  No support ratings yet. The first honest rating appears here as soon as a member uses in-app support.
                </p>
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {reviews.map((review) => <ReviewCard key={review.id} review={review} />)}
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-[#E6E3DB] bg-[#F7F6F2] p-4">
              <p className="flex-1 text-xs leading-relaxed text-[#6A716B]">
                <strong className="font-semibold text-[#0B0F0C]">Transparent by design:</strong>{' '}
                ratings are stored as written, never edited or deleted to look better. One review per member.
                The database accepts a rating only after a real support conversation.
              </p>
              <Link
                to="/help-center#support-channels"
                className="inline-flex items-center gap-2 rounded-lg bg-[#0B0F0C] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0B0F0C]"
              >
                Get help now
              </Link>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
