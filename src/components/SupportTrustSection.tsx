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
            n <= Math.round(value) ? 'fill-amber-400 text-amber-400' : 'text-slate-200'
          }`}
        />
      ))}
    </div>
  );
}

function ReviewCard({ review }: { review: SupportReview }) {
  const name = review.author?.name || 'Growlanzo member';
  return (
    <figure className="flex h-full flex-col rounded-xl bg-white p-5 ring-1 ring-slate-200/70 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <Stars value={review.stars} />
        {review.resolved && (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-100">
            <ShieldCheck className="h-3 w-3" /> Solved in app
          </span>
        )}
      </div>
      <blockquote className="mt-3 flex-1 text-sm leading-relaxed text-slate-600">
        {review.comment || 'Issue solved in the in-app AI support chat.'}
      </blockquote>
      <figcaption className="mt-4 flex items-center gap-3 border-t border-slate-100 pt-3">
        {review.author?.avatar ? (
          <img src={review.author.avatar} alt="" className="h-9 w-9 rounded-full object-cover" />
        ) : (
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-100 text-sm font-bold text-emerald-700">
            {name.charAt(0).toUpperCase()}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-slate-900">{name}</p>
          <p className="text-xs capitalize text-slate-400">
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
          <div className="mb-2 text-xs font-sans font-semibold uppercase tracking-widest text-emerald-600">
            Support you can check
          </div>
          <h2
            id="support-trust-heading"
            className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl lg:text-4xl"
          >
            Support that answers in the app
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 sm:text-base">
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
              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <Star className="h-4 w-4 text-amber-400" /> Average rating
                </div>
                <p className="mt-2 font-display text-2xl font-bold text-slate-900">
                  {stats && stats.review_count > 0 ? `${Number(stats.average_stars).toFixed(1)} / 5` : '—'}
                </p>
                <p className="text-xs text-slate-500">
                  {stats?.review_count || 0} published review{(stats?.review_count || 0) === 1 ? '' : 's'}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <ShieldCheck className="h-4 w-4 text-emerald-600" /> Solved in the app
                </div>
                <p className="mt-2 font-display text-2xl font-bold text-slate-900">
                  {stats && stats.review_count > 0 ? `${solvedPct}%` : '—'}
                </p>
                <p className="text-xs text-slate-500">of published ratings</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <Users className="h-4 w-4 text-emerald-600" /> Who can rate
                </div>
                <p className="mt-2 font-display text-2xl font-bold text-slate-900">Members</p>
                <p className="text-xs text-slate-500">one honest rating each, after real support</p>
              </div>
            </div>

            {loading ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-40 animate-pulse rounded-xl bg-white ring-1 ring-slate-200/70" />
                ))}
              </div>
            ) : reviews.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-white/60 p-8 text-center">
                <Sparkles className="mx-auto mb-2 h-6 w-6 text-slate-300" />
                <p className="text-sm text-slate-500">
                  No support ratings yet. The first honest rating appears here as soon as a member uses in-app support.
                </p>
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {reviews.map((review) => <ReviewCard key={review.id} review={review} />)}
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <p className="flex-1 text-xs leading-relaxed text-slate-500">
                <strong className="font-semibold text-slate-700">Transparent by design:</strong>{' '}
                ratings are stored as written, never edited or deleted to look better. One review per member.
                The database accepts a rating only after a real support conversation.
              </p>
              <Link
                to="/help-center#support-channels"
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-700"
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
