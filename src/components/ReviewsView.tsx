import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, PenLine, Search, Star, Trash2 } from 'lucide-react';
import { haptic } from '../lib/haptics';
import { SCHEMA_LIMITS, type BookRecord, type BookReview } from '../types/library';
import { BookCoverArt } from './BookCoverArt';

interface ReviewsViewProps {
  books: BookRecord[];
  reviews: BookReview[];
  onDirtyChange?: (dirty: boolean) => void;
  onSaveReview: (input: {
    id?: string;
    book: BookRecord;
    rating: number;
    headline: string;
    body: string;
    favoriteQuote: string;
  }) => Promise<void>;
  onDeleteReview: (reviewId: string) => Promise<void>;
  onOpenBook: (book: BookRecord) => void;
}

export function ReviewsView({
  books,
  reviews,
  onDirtyChange,
  onSaveReview,
  onDeleteReview,
  onOpenBook,
}: ReviewsViewProps) {
  const [queryText, setQueryText] = useState('');
  const [minRating, setMinRating] = useState<number>(0);

  const [showComposer, setShowComposer] = useState(false);
  const [selectedBookId, setSelectedBookId] = useState<string>(books[0]?.id || '');
  const [rating, setRating] = useState(5);
  const [headline, setHeadline] = useState('');
  const [body, setBody] = useState('');
  const [favoriteQuote, setFavoriteQuote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!selectedBookId && books[0]) {
      setSelectedBookId(books[0].id);
    }
  }, [books, selectedBookId]);

  useEffect(() => {
    const hasDraft = Boolean(
      showComposer && (headline.trim() || body.trim() || favoriteQuote.trim())
    );
    onDirtyChange?.(hasDraft);
    return () => {
      onDirtyChange?.(false);
    };
  }, [body, favoriteQuote, headline, onDirtyChange, showComposer]);

  const filteredReviews = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    return reviews.filter((rev) => {
      if (minRating > 0 && rev.rating < minRating) return false;
      if (!q) return true;
      return (
        rev.bookTitle.toLowerCase().includes(q) ||
        rev.bookAuthor.toLowerCase().includes(q) ||
        rev.headline.toLowerCase().includes(q) ||
        rev.body.toLowerCase().includes(q)
      );
    });
  }, [minRating, queryText, reviews]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetBook = books.find((b) => b.id === selectedBookId) || books[0];
    if (!targetBook || !headline.trim() || !body.trim()) return;
    setSubmitting(true);
    try {
      await onSaveReview({
        book: targetBook,
        rating,
        headline: headline.trim(),
        body: body.trim(),
        favoriteQuote: favoriteQuote.trim(),
      });
      setHeadline('');
      setBody('');
      setFavoriteQuote('');
      setShowComposer(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-7">
      {/* Header */}
      <div className="flex items-center justify-between gap-4">
        <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-[var(--app-text)] tracking-tight">
          Reviews
        </h1>

        {books.length > 0 && (
          <button
            type="button"
            onClick={() => {
              haptic.selection();
              if (!selectedBookId && books[0]) setSelectedBookId(books[0].id);
              setShowComposer((prev) => !prev);
            }}
            className="ios-press inline-flex items-center gap-2 px-3.5 py-2 min-h-[38px] text-xs font-medium text-white bg-[var(--app-accent)] hover:bg-[var(--app-accent-hover)] rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
          >
            <PenLine className="w-3.5 h-3.5" />
            {showComposer ? 'Close' : 'Write Review'}
          </button>
        )}
      </div>

      {/* Inline Review Composer */}
      {showComposer && books.length > 0 && (
        <form
          onSubmit={handleSubmit}
          className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-5 sm:p-6 space-y-4"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="rev-book"
                className="block text-xs font-medium text-[var(--app-muted)] mb-1"
              >
                Book
              </label>
              <select
                id="rev-book"
                value={selectedBookId}
                onChange={(e) => setSelectedBookId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[var(--app-bg)] text-[var(--app-text)] border border-[var(--app-border)] rounded-xl focus:outline-none focus:border-[var(--app-accent)]"
              >
                {books.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title} — {b.author}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <span className="block text-xs font-medium text-[var(--app-muted)] mb-1">Rating</span>
              <div className="flex items-center gap-1 h-[38px]">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => {
                      haptic.selection();
                      setRating(star);
                    }}
                    aria-label={`Rate ${star} stars`}
                    className="ios-press p-1 cursor-pointer"
                  >
                    <Star
                      className={`w-5 h-5 ${
                        star <= rating
                          ? 'fill-amber-400 text-amber-500'
                          : 'text-[var(--app-muted)]/40'
                      }`}
                    />
                  </button>
                ))}
                <span className="ml-2 text-xs font-mono tabular-nums text-[var(--app-muted)]">
                  {rating}/5
                </span>
              </div>
            </div>
          </div>

          <div>
            <label
              htmlFor="rev-head"
              className="block text-xs font-medium text-[var(--app-muted)] mb-1"
            >
              Headline
            </label>
            <input
              id="rev-head"
              type="text"
              required
              maxLength={SCHEMA_LIMITS.REVIEW_HEADLINE_MAX}
              placeholder="One-line takeaway"
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-[var(--app-bg)] text-[var(--app-text)] placeholder:text-[var(--app-muted)]/60 border border-[var(--app-border)] rounded-lg focus:outline-none focus:border-[var(--app-accent)]"
            />
          </div>

          <div>
            <label
              htmlFor="rev-body"
              className="block text-xs font-medium text-[var(--app-muted)] mb-1"
            >
              Notes
            </label>
            <textarea
              id="rev-body"
              rows={3}
              required
              maxLength={SCHEMA_LIMITS.REVIEW_BODY_MAX}
              placeholder="Your thoughts…"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-[var(--app-bg)] text-[var(--app-text)] placeholder:text-[var(--app-muted)]/60 border border-[var(--app-border)] rounded-lg focus:outline-none focus:border-[var(--app-accent)]"
            />
          </div>

          <div>
            <label
              htmlFor="rev-quote"
              className="block text-xs font-medium text-[var(--app-muted)] mb-1"
            >
              Quote (optional)
            </label>
            <input
              id="rev-quote"
              type="text"
              maxLength={SCHEMA_LIMITS.QUOTE_MAX}
              placeholder="Favorite passage"
              value={favoriteQuote}
              onChange={(e) => setFavoriteQuote(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-[var(--app-bg)] text-[var(--app-text)] placeholder:text-[var(--app-muted)]/60 border border-[var(--app-border)] rounded-lg focus:outline-none focus:border-[var(--app-accent)]"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowComposer(false)}
              className="px-3.5 py-2 text-xs font-medium text-[var(--app-muted)] hover:text-[var(--app-text)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[var(--app-accent)] hover:bg-[var(--app-accent-hover)] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Save Review
            </button>
          </div>
        </form>
      )}

      {/* Search & Rating Filter (shown only when reviews exist) */}
      {reviews.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-[var(--app-border)]">
          <span className="text-xs font-mono tabular-nums text-[var(--app-muted)]">
            {filteredReviews.length} {filteredReviews.length === 1 ? 'review' : 'reviews'}
          </span>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-[var(--app-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={queryText}
                onChange={(e) => setQueryText(e.target.value)}
                placeholder="Search reviews…"
                className="pl-9 pr-3 py-1.5 text-sm bg-[var(--app-surface)] text-[var(--app-text)] placeholder:text-[var(--app-muted)]/60 border border-[var(--app-border)] rounded-lg focus:outline-none focus:border-[var(--app-accent)] w-52"
              />
            </div>

            <select
              value={minRating}
              onChange={(e) => setMinRating(Number(e.target.value))}
              aria-label="Filter by minimum rating"
              className="px-3 py-1.5 text-xs font-medium bg-[var(--app-surface)] text-[var(--app-text)] border border-[var(--app-border)] rounded-lg focus:outline-none focus:border-[var(--app-accent)]"
            >
              <option value={0}>Any rating</option>
              <option value={5}>5 stars</option>
              <option value={4}>4+ stars</option>
              <option value={3}>3+ stars</option>
            </select>
          </div>
        </div>
      )}

      {/* Reviews List */}
      {filteredReviews.length === 0 ? (
        <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-xl p-12 text-center">
          <p className="font-serif text-lg font-medium text-[var(--app-text)]">
            {reviews.length === 0 ? 'No reviews yet' : 'No matching reviews'}
          </p>
          {reviews.length === 0 && books.length > 0 && !showComposer && (
            <button
              type="button"
              onClick={() => setShowComposer(true)}
              className="mt-4 inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[var(--app-accent)] hover:bg-[var(--app-accent-hover)] rounded-lg transition-colors cursor-pointer"
            >
              <PenLine className="w-3.5 h-3.5" />
              Write your first review
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {filteredReviews.map((rev) => {
            const matchedBook = books.find((b) => b.id === rev.bookId);

            return (
              <article
                key={rev.id}
                className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-xl p-5 flex gap-4"
              >
                <div className="w-16 shrink-0">
                  <div className="rounded-md overflow-hidden border border-[var(--app-border)]">
                    <BookCoverArt
                      title={rev.bookTitle}
                      author={rev.bookAuthor}
                      coverUrl={rev.coverUrl}
                      compact
                    />
                  </div>
                </div>

                <div className="flex-1 min-w-0 flex flex-col">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      {matchedBook ? (
                        <button
                          type="button"
                          onClick={() => onOpenBook(matchedBook)}
                          className="text-left font-serif text-base font-semibold text-[var(--app-text)] hover:text-[var(--app-accent)] transition-colors truncate block max-w-full cursor-pointer"
                        >
                          {rev.bookTitle}
                        </button>
                      ) : (
                        <h3 className="font-serif text-base font-semibold text-[var(--app-text)] truncate">
                          {rev.bookTitle}
                        </h3>
                      )}
                      <div className="flex items-center gap-1.5 text-xs text-[var(--app-muted)] mt-0.5 truncate">
                        <span>{rev.bookAuthor}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-amber-500 font-medium">
                          {rev.rating}/5
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => void onDeleteReview(rev.id)}
                      aria-label={`Delete review for ${rev.bookTitle}`}
                      className="p-1.5 text-[var(--app-muted)] hover:text-red-500 rounded transition-colors shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <h4 className="text-sm font-semibold text-[var(--app-text)] mt-2.5">
                    {rev.headline}
                  </h4>
                  <p className="text-sm text-[var(--app-muted)] leading-relaxed mt-1 whitespace-pre-line">
                    {rev.body}
                  </p>

                  {rev.favoriteQuote && (
                    <p className="mt-3 px-3 py-2 rounded-lg bg-[var(--app-surface-2)] font-serif italic text-xs text-[var(--app-text)]">
                      “{rev.favoriteQuote}”
                    </p>
                  )}

                  <span className="mt-auto pt-3 text-[11px] text-[var(--app-muted)] font-mono tabular-nums">
                    {new Date(rev.updatedAt).toLocaleDateString()}
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
