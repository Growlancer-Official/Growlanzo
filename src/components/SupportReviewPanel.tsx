import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Star } from 'lucide-react';
import { Button } from './Button';
import { useToast } from './Toast';
import {
  supportReviewService,
  type SupportReview,
} from '../lib/supportReviewService';

/**
 * "Was this solved?" — one honest review per member.
 *
 * The rating is saved server-side and published on the homepage in real time.
 * The database rejects a review from a member who never used in-app support.
 */
export function SupportReviewPanel({
  userId,
  sessionId,
}: {
  userId: string | null;
  sessionId: string | null;
}) {
  const toast = useToast();
  const [existing, setExisting] = useState<SupportReview | null>(null);
  const [stars, setStars] = useState(0);
  const [hover, setHover] = useState(0);
  const [comment, setComment] = useState('');
  const [resolved, setResolved] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    if (!userId) return;
    const mine = await supportReviewService.getMyReview(userId);
    if (mine) {
      setExisting(mine);
      setStars(mine.stars);
      setComment(mine.comment || '');
      setResolved(mine.resolved);
    }
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  const trimmed = comment.trim();
  const commentValid = trimmed.length === 0 || trimmed.length >= 10;
  const canSubmit = !!userId && stars > 0 && commentValid && !saving;

  const submit = async () => {
    if (!userId || !canSubmit) return;
    setSaving(true);
    setError(null);
    if (sessionId && resolved) {
      await supportReviewService.markResolved(sessionId);
    }
    const result = await supportReviewService.submitReview({ stars, comment, resolved });
    setSaving(false);
    if (!result.success) {
      setError(result.error || 'Could not save your rating. Please try again.');
      return;
    }
    setSaved(true);
    toast.success(
      existing ? 'Rating updated' : 'Rating published',
      'Your rating is live on the homepage right now.'
    );
    await load();
  };

  if (!userId) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="font-display text-sm font-bold text-slate-900">Rate this support</h2>
        <p className="mt-1 text-xs text-slate-500">
          Sign in to rate the support you received. Ratings appear on the homepage, live.
        </p>
      </div>
    );
  }

  return (
    <section aria-labelledby="rate-support" className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <h2 id="rate-support" className="font-display text-sm font-bold text-slate-900">
        {existing ? 'Update your rating' : 'Was your issue solved?'}
      </h2>
      <p className="mt-1 text-xs text-slate-500">
        Your rating is published on the homepage in real time. One review per member. We never edit it.
      </p>

      <div className="mt-3 flex items-center gap-1" role="group" aria-label="Support rating">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            onMouseEnter={() => setHover(n)}
            onMouseLeave={() => setHover(0)}
            onClick={() => { setStars(n); setSaved(false); }}
            className="p-0.5 transition-transform hover:scale-110 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 rounded"
            aria-label={`${n} star${n > 1 ? 's' : ''}`}
            aria-pressed={stars === n}
          >
            <Star
              className={`h-6 w-6 ${
                (hover || stars) >= n ? 'fill-amber-400 text-amber-400' : 'text-slate-300'
              }`}
            />
          </button>
        ))}
      </div>

      <label className="mt-3 flex items-start gap-2 text-xs text-slate-600">
        <input
          type="checkbox"
          checked={resolved}
          onChange={(event) => { setResolved(event.target.checked); setSaved(false); }}
          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500" aria-label="Checkbox" />
        The AI solved my issue in the app
      </label>

      <label htmlFor="support-review-comment" className="mt-3 block text-xs font-semibold text-slate-700">
        What worked or what should improve? (optional)
      </label>
      <textarea
        id="support-review-comment"
        value={comment}
        onChange={(event) => { setComment(event.target.value); setSaved(false); }}
        rows={3}
        maxLength={600}
        placeholder="Be specific and honest — 10 characters minimum if you write a note."
        className="mt-1 w-full resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20" aria-label="Be specific and honest — 10 characters minimum if you write a note." />
      <p className={`mt-1 text-right text-[11px] ${commentValid ? 'text-slate-400' : 'text-red-600'}`}>
        {comment.length}/600
      </p>

      {error && (
        <p role="alert" className="mt-2 rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-700">
          {error}
        </p>
      )}

      {saved ? (
        <p className="mt-2 flex items-center gap-2 text-xs font-semibold text-emerald-700">
          <CheckCircle2 className="h-4 w-4" /> Thank you. Your rating is live on the homepage.
        </p>
      ) : (
        <Button
          type="button"
          variant="primary"
          size="sm"
          fullWidth
          className="mt-2"
          loading={saving}
          disabled={!canSubmit}
          onClick={() => void submit()}
        >
          {existing ? 'Update rating' : 'Publish rating'}
        </Button>
      )}
      {saving && <Loader2 className="sr-only" />}
    </section>
  );
}
