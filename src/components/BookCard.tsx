import { Heart, MoreHorizontal, Zap } from 'lucide-react';
import { formatReadingDuration } from '../lib/chapterPaginator';
import type { BookRecord, ReaderMode } from '../types/library';
import { BookCoverArt } from './BookCoverArt';

interface BookCardProps {
  book: BookRecord;
  defaultWpm?: number;
  defaultReaderMode?: ReaderMode;
  onOpenDetail: (book: BookRecord) => void;
  onQuickRead: (book: BookRecord, mode: ReaderMode) => void;
  onToggleFavorite: (book: BookRecord) => void;
}

export function BookCard({
  book,
  defaultWpm = 300,
  defaultReaderMode = 'rsvp',
  onOpenDetail,
  onQuickRead,
  onToggleFavorite,
}: BookCardProps) {
  const isInProgress = book.progressPercent > 0 && book.status !== 'completed';
  const progressLabel =
    book.status === 'completed'
      ? 'Done'
      : book.progressPercent > 0
        ? `${book.progressPercent}%`
        : formatReadingDuration(book.totalWords, defaultWpm);

  const handleContinueReading = () => onQuickRead(book, defaultReaderMode);

  return (
    <article className="group flex flex-col min-w-0">
      {/* Apple Books-Inspired Cover Frame — tapping defaults to Continue Reading */}
      <div className="relative rounded-xl overflow-hidden border border-[var(--app-border)] bg-[var(--app-surface)] shadow-sm transition-transform duration-200 ease-out group-hover:-translate-y-0.5">
        <button
          type="button"
          onClick={handleContinueReading}
          className="ios-press block w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-accent)] focus-visible:ring-inset cursor-pointer"
          aria-label={`${isInProgress ? 'Continue reading' : 'Read'} ${book.title} by ${book.author}`}
        >
          <BookCoverArt title={book.title} author={book.author} coverUrl={book.coverUrl} />
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleFavorite(book);
          }}
          aria-label={
            book.isFavorite
              ? `Remove ${book.title} from favorites`
              : `Add ${book.title} to favorites`
          }
          className={`ios-press absolute top-2 right-2 z-20 w-9 h-9 rounded-full flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-accent)] cursor-pointer ${
            book.isFavorite
              ? 'bg-white/95 text-[#DC2626] shadow-sm'
              : 'bg-black/50 backdrop-blur-md text-white/90 opacity-85 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 hover:bg-black/75'
          }`}
        >
          <Heart className={`w-4 h-4 ${book.isFavorite ? 'fill-current' : ''}`} />
        </button>
      </div>

      {/* Slim progress hairline */}
      {book.progressPercent > 0 && (
        <div className="mt-2 h-1 w-full rounded-full bg-[var(--app-surface-2)] overflow-hidden">
          <div
            className={`h-full transition-all duration-300 ${
              book.status === 'completed' ? 'bg-emerald-500' : 'bg-[var(--app-accent)]'
            }`}
            style={{ width: `${Math.min(100, book.progressPercent)}%` }}
          />
        </div>
      )}

      {/* Clean editorial metadata */}
      <div className="pt-2.5 flex flex-col gap-0.5 min-w-0">
        <button
          type="button"
          onClick={handleContinueReading}
          className="text-left font-serif text-[15px] font-semibold text-[var(--app-text)] leading-snug line-clamp-2 hover:text-[var(--app-accent)] transition-colors focus-visible:outline-none focus-visible:underline cursor-pointer"
        >
          {book.title}
        </button>
        <div className="flex items-center justify-between gap-2 text-xs text-[var(--app-muted)]">
          <span className="truncate">{book.author}</span>
          <span
            className={`font-mono tabular-nums text-[11px] shrink-0 ${
              book.status === 'completed' ? 'text-emerald-500 font-medium' : ''
            }`}
          >
            {progressLabel}
          </span>
        </div>
      </div>

      {/* Tactile Quick Actions: Continue Reading + 3-dot Additional Info Menu */}
      <div className="mt-2.5 flex items-center gap-1.5">
        <button
          type="button"
          onClick={handleContinueReading}
          className="ios-press flex-1 min-w-0 inline-flex items-center justify-center gap-1.5 px-2.5 py-2 min-h-[36px] text-xs font-medium text-[var(--app-text)] bg-[var(--app-surface)] border border-[var(--app-border)] hover:border-[var(--app-accent)] hover:text-[var(--app-accent)] rounded-xl whitespace-nowrap cursor-pointer"
        >
          <Zap className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{isInProgress ? 'Continue' : 'Read'}</span>
        </button>
        <button
          type="button"
          onClick={() => onOpenDetail(book)}
          title="Book details"
          aria-label={`Open additional info for ${book.title}`}
          className="ios-press inline-flex items-center justify-center px-2.5 py-2 min-h-[36px] min-w-[36px] shrink-0 text-xs text-[var(--app-muted)] bg-[var(--app-surface)] border border-[var(--app-border)] hover:border-[var(--app-accent)] hover:text-[var(--app-accent)] rounded-xl whitespace-nowrap cursor-pointer"
        >
          <MoreHorizontal className="w-4 h-4" />
        </button>
      </div>
    </article>
  );
}
