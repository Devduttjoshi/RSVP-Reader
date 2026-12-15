import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignLeft,
  BookOpen,
  Check,
  ChevronRight,
  Copy,
  Download,
  Heart,
  Loader2,
  RefreshCw,
  Share2,
  Star,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import {
  formatPageRange,
  formatReadingDuration,
  getEstimatedPageViewport,
  getFontFamilyLabel,
  getFontSizeLabel,
  paginateBookChapters,
} from '../lib/chapterPaginator';
import { haptic } from '../lib/haptics';
import {
  SCHEMA_LIMITS,
  type BookChapter,
  type BookRecord,
  type BookReview,
  type BookStatus,
  type CustomFontInfo,
  type FontSizeLevel,
  type ReaderFontFamily,
  type ReaderMode,
} from '../types/library';
import { BookCoverArt } from './BookCoverArt';
import { SegmentedControl } from './ios/SegmentedControl';
import { Sheet } from './ios/Sheet';

interface BookDetailDrawerProps {
  book: BookRecord | null;
  chapters: BookChapter[];
  loadingChapters: boolean;
  reviews: BookReview[];
  defaultWpm: number;
  defaultFontSizeLevel: FontSizeLevel;
  defaultFontFamily: ReaderFontFamily;
  customFont?: CustomFontInfo | null;
  customFontVersion?: number;
  onClose: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  onLaunchReader: (book: BookRecord, mode: ReaderMode, startChapterIndex?: number) => void;
  onUpdateStatus: (book: BookRecord, status: BookStatus) => Promise<void>;
  onUpdateRating: (book: BookRecord, rating: number) => Promise<void>;
  onToggleFavorite: (book: BookRecord) => Promise<void>;
  onSaveReview: (input: {
    id?: string;
    book: BookRecord;
    rating: number;
    headline: string;
    body: string;
    favoriteQuote: string;
  }) => Promise<void>;
  onDeleteReview: (reviewId: string) => Promise<void>;
  onShareFavorite: (book: BookRecord, note: string) => Promise<void>;
  onDownloadLocalEpub: (book: BookRecord) => Promise<void>;
  onReindexChapters?: (book: BookRecord) => Promise<void>;
  onDeleteBook: (book: BookRecord) => Promise<void>;
}

const STATUS_OPTIONS = [
  { id: 'unread', label: 'Unread' },
  { id: 'reading', label: 'Reading' },
  { id: 'completed', label: 'Completed' },
] as const;

export function BookDetailDrawer({
  book,
  chapters,
  loadingChapters,
  reviews,
  defaultWpm,
  defaultFontSizeLevel,
  defaultFontFamily,
  customFont = null,
  customFontVersion = 0,
  onClose,
  onDirtyChange,
  onLaunchReader,
  onUpdateStatus,
  onUpdateRating,
  onToggleFavorite,
  onSaveReview,
  onDeleteReview,
  onShareFavorite,
  onDownloadLocalEpub,
  onReindexChapters,
  onDeleteBook,
}: BookDetailDrawerProps) {
  // Retain last non-null book briefly so the iOS sheet exit spring never flashes empty
  const lastBookRef = useRef<BookRecord | null>(book);
  if (book) lastBookRef.current = book;
  const activeBook = book ?? lastBookRef.current;

  const [activeSection, setActiveSection] = useState<'overview' | 'reviews' | 'share'>('overview');
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewHeadline, setReviewHeadline] = useState('');
  const [reviewBody, setReviewBody] = useState('');
  const [reviewQuote, setReviewQuote] = useState('');
  const [editingReviewId, setEditingReviewId] = useState<string | undefined>(undefined);
  const [submittingReview, setSubmittingReview] = useState(false);

  const [shareNote, setShareNote] = useState('');
  const [sharing, setSharing] = useState(false);
  const [shareSuccess, setShareSuccess] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [reindexing, setReindexing] = useState(false);
  const [viewport, setViewport] = useState(() => getEstimatedPageViewport());

  useEffect(() => {
    if (!book) return;
    const handleResize = () => {
      const next = getEstimatedPageViewport();
      setViewport((prev) =>
        Math.abs(prev.width - next.width) > 4 || Math.abs(prev.height - next.height) > 4
          ? next
          : prev
      );
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [book]);

  const paginatedBook = useMemo(() => {
    void customFontVersion;
    if (chapters.length === 0) return null;
    return paginateBookChapters({
      chapters,
      containerWidth: viewport.width,
      containerHeight: viewport.height,
      fontSizeLevel: defaultFontSizeLevel,
      fontFamily: defaultFontFamily,
    });
  }, [
    chapters,
    customFontVersion,
    defaultFontFamily,
    defaultFontSizeLevel,
    viewport.height,
    viewport.width,
  ]);

  useEffect(() => {
    setActiveSection('overview');
    setEditingReviewId(undefined);
    setReviewHeadline('');
    setReviewBody('');
    setReviewQuote('');
    setReviewRating(book?.rating && book.rating > 0 ? book.rating : 5);
    setShareNote('');
    setShareSuccess(false);
    setConfirmDelete(false);
  }, [book?.id]);

  useEffect(() => {
    const hasDraft = Boolean(
      book &&
        (reviewHeadline.trim() || reviewBody.trim() || reviewQuote.trim() || shareNote.trim())
    );
    onDirtyChange?.(hasDraft);
    return () => {
      onDirtyChange?.(false);
    };
  }, [book, onDirtyChange, reviewBody, reviewHeadline, reviewQuote, shareNote]);

  const bookReviews = activeBook ? reviews.filter((r) => r.bookId === activeBook.id) : [];
  const myExistingReview = bookReviews[0];

  const handleStartEditReview = (rev: BookReview) => {
    haptic.selection();
    setEditingReviewId(rev.id);
    setReviewRating(rev.rating);
    setReviewHeadline(rev.headline);
    setReviewBody(rev.body);
    setReviewQuote(rev.favoriteQuote);
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBook || !reviewHeadline.trim() || !reviewBody.trim()) return;
    setSubmittingReview(true);
    try {
      await onSaveReview({
        id: editingReviewId,
        book: activeBook,
        rating: reviewRating,
        headline: reviewHeadline.trim(),
        body: reviewBody.trim(),
        favoriteQuote: reviewQuote.trim(),
      });
      setEditingReviewId(undefined);
      setReviewHeadline('');
      setReviewBody('');
      setReviewQuote('');
    } finally {
      setSubmittingReview(false);
    }
  };

  const handleShareSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBook || !shareNote.trim()) return;
    setSharing(true);
    try {
      await onShareFavorite(activeBook, shareNote.trim());
      setShareSuccess(true);
      setShareNote('');
    } finally {
      setSharing(false);
    }
  };

  const handleCopyShareSnippet = async () => {
    if (!activeBook) return;
    const ratingStars = activeBook.rating > 0 ? ` (${activeBook.rating}/5)` : '';
    const snippet = `"${activeBook.title}" by ${activeBook.author}${ratingStars}${
      shareNote.trim() ? ` — ${shareNote.trim()}` : ''
    }`;
    try {
      await navigator.clipboard.writeText(snippet);
      haptic.success();
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Clipboard blocked
    }
  };

  const remainingWords = activeBook
    ? Math.max(0, activeBook.totalWords - activeBook.currentWordIndex)
    : 0;
  const remainingDurationLabel = formatReadingDuration(remainingWords, defaultWpm);

  const sectionOptions = [
    { id: 'overview', label: `Chapters (${activeBook?.totalChapters ?? 0})` },
    { id: 'reviews', label: `Reviews (${bookReviews.length})` },
    { id: 'share', label: 'Manage' },
  ] as const;

  return (
    <Sheet
      isOpen={Boolean(book)}
      onClose={onClose}
      variant="side"
      ariaLabelledBy="book-detail-title"
    >
      {activeBook && (
        <>
          {/* Sticky Frosted Navigation Header */}
          <div className="sticky top-0 z-20 ios-glass border-b border-[var(--app-border)] px-5 sm:px-6 py-3 flex items-center justify-between gap-4 shrink-0">
            <span className="text-xs font-medium text-[var(--app-muted)] truncate">
              {activeBook.genre}
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close book details"
              className="ios-press w-9 h-9 rounded-full flex items-center justify-center bg-[var(--app-surface-2)] text-[var(--app-muted)] hover:text-[var(--app-text)] shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto overscroll-contain">
            {/* Hero Block */}
            <div className="p-5 sm:p-6 border-b border-[var(--app-border)] bg-[var(--app-surface)]">
              <div className="flex flex-col sm:flex-row gap-5 sm:gap-6">
                <div className="w-28 sm:w-32 shrink-0 mx-auto sm:mx-0">
                  <div className="rounded-xl overflow-hidden border border-[var(--app-border)] shadow-sm">
                    <BookCoverArt
                      title={activeBook.title}
                      author={activeBook.author}
                      coverUrl={activeBook.coverUrl}
                    />
                  </div>
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <h2
                        id="book-detail-title"
                        className="font-serif text-2xl font-semibold text-[var(--app-text)] leading-tight text-balance break-words"
                      >
                        {activeBook.title}
                      </h2>
                      <p className="text-sm text-[var(--app-muted)] mt-1">{activeBook.author}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void onToggleFavorite(activeBook)}
                      aria-label={
                        activeBook.isFavorite ? 'Remove from favorites' : 'Mark as favorite'
                      }
                      className={`ios-press w-10 h-10 rounded-full border flex items-center justify-center shrink-0 cursor-pointer ${
                        activeBook.isFavorite
                          ? 'border-red-500/40 bg-red-500/15 text-red-500'
                          : 'border-[var(--app-border)] text-[var(--app-muted)] hover:text-[var(--app-text)] hover:border-[var(--app-accent)]'
                      }`}
                    >
                      <Heart className={`w-4 h-4 ${activeBook.isFavorite ? 'fill-current' : ''}`} />
                    </button>
                  </div>

                  {activeBook.description && (
                    <p className="text-sm text-[var(--app-muted)] leading-relaxed mt-3 line-clamp-3">
                      {activeBook.description}
                    </p>
                  )}

                  {/* Progress bar */}
                  <div className="mt-4 space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-[var(--app-muted)] font-mono tabular-nums">
                      <span className="font-medium text-[var(--app-text)]">
                        {activeBook.progressPercent}%
                      </span>
                      <span>
                        {activeBook.status === 'completed'
                          ? 'Completed'
                          : `${remainingDurationLabel} left`}
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-[var(--app-surface-2)] rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${
                          activeBook.status === 'completed'
                            ? 'bg-emerald-500'
                            : 'bg-[var(--app-accent)]'
                        }`}
                        style={{ width: `${Math.min(100, activeBook.progressPercent)}%` }}
                      />
                    </div>
                  </div>

                  {/* Reader mode launchers */}
                  <div className="mt-5 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onLaunchReader(activeBook, 'rsvp')}
                      className="ios-press inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-medium text-white bg-[var(--app-accent)] hover:bg-[var(--app-accent-hover)] rounded-xl whitespace-nowrap cursor-pointer"
                    >
                      <Zap className="w-3.5 h-3.5" />
                      RSVP
                    </button>
                    <button
                      type="button"
                      onClick={() => onLaunchReader(activeBook, 'sentence')}
                      className="ios-press inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-medium text-[var(--app-text)] bg-[var(--app-surface-2)] hover:opacity-90 rounded-xl whitespace-nowrap cursor-pointer"
                    >
                      <AlignLeft className="w-3.5 h-3.5" />
                      Sentence
                    </button>
                    <button
                      type="button"
                      onClick={() => onLaunchReader(activeBook, 'page')}
                      className="ios-press inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-medium text-[var(--app-text)] border border-[var(--app-border)] hover:bg-[var(--app-surface-2)] rounded-xl whitespace-nowrap cursor-pointer"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      Pages
                    </button>
                  </div>
                </div>
              </div>

              {/* Status Segmented Control & Rating */}
              <div className="mt-5 pt-4 border-t border-[var(--app-border)] flex flex-wrap items-center justify-between gap-4">
                <SegmentedControl
                  options={STATUS_OPTIONS}
                  value={activeBook.status}
                  onChange={(st) => void onUpdateStatus(activeBook, st)}
                  layoutId="book-status-segment"
                  ariaLabel="Reading status"
                  size="sm"
                />

                <div className="flex items-center gap-0.5" role="group" aria-label="Book rating">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => void onUpdateRating(activeBook, star)}
                      aria-label={`Rate ${star} out of 5 stars`}
                      className="ios-press p-1.5 text-amber-500 cursor-pointer"
                    >
                      <Star
                        className={`w-4 h-4 ${
                          star <= activeBook.rating
                            ? 'fill-amber-400 text-amber-500'
                            : 'text-[var(--app-muted)]/40'
                        }`}
                      />
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* iOS Segmented Section Switcher */}
            <div className="px-5 sm:px-6 py-3.5 border-b border-[var(--app-border)] bg-[var(--app-bg)]">
              <SegmentedControl
                options={sectionOptions}
                value={activeSection}
                onChange={setActiveSection}
                layoutId="book-detail-section-segment"
                ariaLabel="Book detail sections"
                fullWidth
              />
            </div>

            {/* Section Body */}
            <div className="p-5 sm:p-6">
              {activeSection === 'overview' && (
                <div className="space-y-3">
                  {loadingChapters ? (
                    <div className="py-10 flex items-center justify-center gap-2 text-sm text-[var(--app-muted)]">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Loading chapters…
                    </div>
                  ) : chapters.length === 0 ? (
                    <p className="text-sm text-[var(--app-muted)] py-6 text-center">
                      Chapters unavailable. Re-import the EPUB or restore a backup.
                    </p>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="block text-xs font-medium text-[var(--app-text)]">
                            {paginatedBook
                              ? `${paginatedBook.totalPages.toLocaleString()} pages · ${formatReadingDuration(
                                  paginatedBook.totalWords,
                                  defaultWpm
                                )}`
                              : 'Table of Contents'}
                          </span>
                          <span className="block text-[11px] font-mono tabular-nums text-[var(--app-muted)]">
                            {getFontFamilyLabel(defaultFontFamily, customFont?.name)} · {getFontSizeLabel(defaultFontSizeLevel)} · {defaultWpm} WPM
                          </span>
                        </div>
                        {onReindexChapters && (
                          <button
                            type="button"
                            disabled={reindexing}
                            onClick={async () => {
                              haptic.selection();
                              setReindexing(true);
                              try {
                                await onReindexChapters(activeBook);
                              } finally {
                                setReindexing(false);
                              }
                            }}
                            className="ios-press inline-flex items-center gap-1.5 text-xs font-medium text-[var(--app-accent)] hover:underline disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${reindexing ? 'animate-spin' : ''}`}
                            />
                            {reindexing ? 'Extracting…' : 'Refresh Index'}
                          </button>
                        )}
                      </div>

                      {/* iOS Inset Grouped Chapter Index with Page Numbers & WPM Duration */}
                      <div className="rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] overflow-hidden divide-y divide-[var(--app-border)]">
                        {chapters.map((ch, idx) => {
                          const isCurrent = idx === activeBook.currentChapterIndex;
                          const pageMeta = paginatedBook?.chapterIndex[idx];
                          const durationText = formatReadingDuration(
                            pageMeta?.wordCount ?? ch.wordCount,
                            defaultWpm
                          );
                          return (
                            <button
                              key={ch.id}
                              type="button"
                              onClick={() => onLaunchReader(activeBook, 'rsvp', idx)}
                              className={`w-full text-left px-4 py-3.5 min-h-[52px] transition-colors flex items-center justify-between gap-3 cursor-pointer active:bg-[var(--app-surface-2)] ${
                                isCurrent
                                  ? 'bg-[var(--app-accent-soft)]'
                                  : 'hover:bg-[var(--app-surface-2)]/60'
                              }`}
                            >
                              <div className="flex items-start gap-3 min-w-0 flex-1">
                                <span
                                  className={`font-mono tabular-nums text-xs font-medium pt-0.5 w-6 shrink-0 ${
                                    isCurrent ? 'text-[var(--app-accent)]' : 'text-[var(--app-muted)]'
                                  }`}
                                >
                                  {String(idx + 1).padStart(2, '0')}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <p
                                    className={`text-sm font-medium leading-snug line-clamp-2 ${
                                      isCurrent ? 'text-[var(--app-accent)]' : 'text-[var(--app-text)]'
                                    }`}
                                  >
                                    {ch.title}
                                  </p>
                                  <p className="text-xs text-[var(--app-muted)] mt-0.5 font-mono tabular-nums">
                                    {pageMeta
                                      ? `${formatPageRange(pageMeta.startPage, pageMeta.endPage)} · `
                                      : ''}
                                    {durationText}
                                    {isCurrent ? ' · Current' : ''}
                                  </p>
                                </div>
                              </div>
                              <ChevronRight className="w-4 h-4 text-[var(--app-muted)]/70 shrink-0" />
                            </button>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>
              )}

              {activeSection === 'reviews' && (
                <div className="space-y-6">
                  <form
                    onSubmit={handleReviewSubmit}
                    className="rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4 sm:p-5 space-y-3.5"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="font-serif text-base font-semibold text-[var(--app-text)]">
                        {editingReviewId
                          ? 'Edit Review'
                          : myExistingReview
                            ? 'Add Note'
                            : 'Write a Review'}
                      </h3>
                      <div className="flex items-center gap-0.5">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <button
                            key={star}
                            type="button"
                            onClick={() => {
                              haptic.selection();
                              setReviewRating(star);
                            }}
                            className="ios-press p-1 cursor-pointer"
                            aria-label={`Set review rating to ${star}`}
                          >
                            <Star
                              className={`w-4 h-4 ${
                                star <= reviewRating
                                  ? 'fill-amber-400 text-amber-500'
                                  : 'text-[var(--app-muted)]/40'
                              }`}
                            />
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="review-headline"
                        className="block text-xs font-medium text-[var(--app-muted)] mb-1"
                      >
                        Headline
                      </label>
                      <input
                        id="review-headline"
                        type="text"
                        required
                        maxLength={SCHEMA_LIMITS.REVIEW_HEADLINE_MAX}
                        placeholder="One-line takeaway"
                        value={reviewHeadline}
                        onChange={(e) => setReviewHeadline(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-[var(--app-bg)] text-[var(--app-text)] placeholder:text-[var(--app-muted)]/60 border border-[var(--app-border)] rounded-xl focus:outline-none focus:border-[var(--app-accent)]"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="review-body"
                        className="block text-xs font-medium text-[var(--app-muted)] mb-1"
                      >
                        Notes
                      </label>
                      <textarea
                        id="review-body"
                        rows={3}
                        required
                        maxLength={SCHEMA_LIMITS.REVIEW_BODY_MAX}
                        placeholder="Your thoughts…"
                        value={reviewBody}
                        onChange={(e) => setReviewBody(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-[var(--app-bg)] text-[var(--app-text)] placeholder:text-[var(--app-muted)]/60 border border-[var(--app-border)] rounded-xl focus:outline-none focus:border-[var(--app-accent)]"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="review-quote"
                        className="block text-xs font-medium text-[var(--app-muted)] mb-1"
                      >
                        Quote (optional)
                      </label>
                      <input
                        id="review-quote"
                        type="text"
                        maxLength={SCHEMA_LIMITS.QUOTE_MAX}
                        placeholder="Favorite passage"
                        value={reviewQuote}
                        onChange={(e) => setReviewQuote(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-[var(--app-bg)] text-[var(--app-text)] placeholder:text-[var(--app-muted)]/60 border border-[var(--app-border)] rounded-xl focus:outline-none focus:border-[var(--app-accent)]"
                      />
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-1">
                      {editingReviewId && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingReviewId(undefined);
                            setReviewHeadline('');
                            setReviewBody('');
                            setReviewQuote('');
                          }}
                          className="px-3 py-2 text-xs font-medium text-[var(--app-muted)] hover:text-[var(--app-text)] cursor-pointer"
                        >
                          Cancel
                        </button>
                      )}
                      <button
                        type="submit"
                        disabled={submittingReview}
                        className="ios-press inline-flex items-center gap-1.5 px-4 py-2 min-h-[38px] text-xs font-medium text-white bg-[var(--app-accent)] hover:bg-[var(--app-accent-hover)] disabled:opacity-50 rounded-xl whitespace-nowrap cursor-pointer"
                      >
                        {submittingReview && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        {editingReviewId ? 'Update' : 'Save Review'}
                      </button>
                    </div>
                  </form>

                  {bookReviews.length > 0 && (
                    <div className="rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] divide-y divide-[var(--app-border)] overflow-hidden">
                      {bookReviews.map((rev) => (
                        <div key={rev.id} className="p-4 sm:p-5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-mono tabular-nums text-amber-500 font-medium">
                              {rev.rating}/5
                            </span>
                            <div className="flex items-center gap-3 text-xs">
                              <button
                                type="button"
                                onClick={() => handleStartEditReview(rev)}
                                className="text-[var(--app-accent)] hover:underline cursor-pointer"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => void onDeleteReview(rev.id)}
                                className="text-red-500 hover:underline cursor-pointer"
                              >
                                Delete
                              </button>
                            </div>
                          </div>
                          <h4 className="font-serif text-base font-semibold text-[var(--app-text)] mt-1">
                            {rev.headline}
                          </h4>
                          <p className="text-sm text-[var(--app-muted)] leading-relaxed mt-1 whitespace-pre-line">
                            {rev.body}
                          </p>
                          {rev.favoriteQuote && (
                            <p className="mt-2.5 px-3.5 py-2 bg-[var(--app-surface-2)] rounded-xl font-serif italic text-xs text-[var(--app-text)]">
                              “{rev.favoriteQuote}”
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {activeSection === 'share' && (
                <div className="space-y-6">
                  {/* Favorite Note Card */}
                  <div className="rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4 sm:p-5">
                    <h3 className="font-serif text-base font-semibold text-[var(--app-text)]">
                      Favorite Note
                    </h3>

                    <form onSubmit={handleShareSubmit} className="mt-3 space-y-3">
                      <textarea
                        rows={3}
                        maxLength={SCHEMA_LIMITS.SHARE_NOTE_MAX}
                        required
                        placeholder="Why it stands out…"
                        value={shareNote}
                        onChange={(e) => {
                          setShareNote(e.target.value);
                          setShareSuccess(false);
                        }}
                        className="w-full px-3 py-2 text-sm bg-[var(--app-bg)] text-[var(--app-text)] placeholder:text-[var(--app-muted)]/60 border border-[var(--app-border)] rounded-xl focus:outline-none focus:border-[var(--app-accent)]"
                      />
                      <div className="flex flex-wrap items-center gap-2.5">
                        <button
                          type="submit"
                          disabled={sharing}
                          className="ios-press inline-flex items-center gap-1.5 px-4 py-2 min-h-[38px] text-xs font-medium text-white bg-[var(--app-accent)] hover:bg-[var(--app-accent-hover)] disabled:opacity-50 rounded-xl whitespace-nowrap cursor-pointer"
                        >
                          {sharing ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : shareSuccess ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Share2 className="w-3.5 h-3.5" />
                          )}
                          {shareSuccess ? 'Saved' : 'Save Note'}
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleCopyShareSnippet()}
                          className="ios-press inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-medium text-[var(--app-text)] border border-[var(--app-border)] hover:bg-[var(--app-surface-2)] rounded-xl whitespace-nowrap cursor-pointer"
                        >
                          {copiedLink ? (
                            <Check className="w-3.5 h-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          {copiedLink ? 'Copied' : 'Copy Citation'}
                        </button>
                      </div>
                    </form>
                  </div>

                  {/* iOS Inset Grouped File Actions */}
                  <div className="rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] divide-y divide-[var(--app-border)] overflow-hidden">
                    <button
                      type="button"
                      onClick={() => void onDownloadLocalEpub(activeBook)}
                      className="w-full px-4 py-3.5 min-h-[50px] flex items-center justify-between gap-4 text-left hover:bg-[var(--app-surface-2)]/60 active:bg-[var(--app-surface-2)] transition-colors cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2.5 text-sm font-medium text-[var(--app-text)]">
                        <Download className="w-4 h-4 text-[var(--app-accent)]" />
                        Export .epub
                      </span>
                      <ChevronRight className="w-4 h-4 text-[var(--app-muted)]/70" />
                    </button>

                    {!confirmDelete ? (
                      <button
                        type="button"
                        onClick={() => {
                          haptic.warning();
                          setConfirmDelete(true);
                        }}
                        className="w-full px-4 py-3.5 min-h-[50px] flex items-center justify-between gap-4 text-left text-red-500 hover:bg-red-500/5 active:bg-red-500/10 transition-colors cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-2.5 text-sm font-medium">
                          <Trash2 className="w-4 h-4" />
                          Remove from library
                        </span>
                      </button>
                    ) : (
                      <div className="px-4 py-3.5 flex items-center gap-3 bg-red-500/10">
                        <span className="text-xs font-medium text-red-500 flex-1">
                          Delete permanently?
                        </span>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(false)}
                          className="text-xs font-medium text-[var(--app-muted)] px-2.5 py-1.5 hover:underline cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDeleteBook(activeBook)}
                          className="ios-press text-xs font-medium text-white bg-red-600 hover:bg-red-700 px-3.5 py-1.5 rounded-lg whitespace-nowrap cursor-pointer"
                        >
                          Delete
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </Sheet>
  );
}
