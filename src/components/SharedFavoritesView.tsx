import React, { useEffect, useState } from 'react';
import { BookOpen, Check, Copy, Heart, Loader2, Plus, Trash2 } from 'lucide-react';
import { haptic } from '../lib/haptics';
import {
  SCHEMA_LIMITS,
  type BookRecord,
  type ReaderMode,
  type SharedFavorite,
} from '../types/library';
import { BookCoverArt } from './BookCoverArt';

interface SharedFavoritesViewProps {
  books: BookRecord[];
  sharedFavorites: SharedFavorite[];
  onDirtyChange?: (dirty: boolean) => void;
  onShareFavorite: (book: BookRecord, note: string) => Promise<void>;
  onDeleteSharedFavorite: (shareId: string) => Promise<void>;
  onLaunchReader: (book: BookRecord, mode: ReaderMode) => void;
  onOpenBook?: (book: BookRecord) => void;
}

export function SharedFavoritesView({
  books,
  sharedFavorites,
  onDirtyChange,
  onShareFavorite,
  onDeleteSharedFavorite,
  onLaunchReader,
  onOpenBook,
}: SharedFavoritesViewProps) {
  const favoriteBooks = books.filter((b) => b.isFavorite);
  const selectableBooks = favoriteBooks.length > 0 ? favoriteBooks : books;

  const [showComposer, setShowComposer] = useState(false);
  const [selectedBookId, setSelectedBookId] = useState<string>(selectableBooks[0]?.id || '');
  const [note, setNote] = useState('');
  const [sharing, setSharing] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedBookId && selectableBooks[0]) {
      setSelectedBookId(selectableBooks[0].id);
    }
  }, [selectableBooks, selectedBookId]);

  useEffect(() => {
    onDirtyChange?.(Boolean(showComposer && note.trim()));
    return () => {
      onDirtyChange?.(false);
    };
  }, [note, onDirtyChange, showComposer]);

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = books.find((b) => b.id === selectedBookId) || selectableBooks[0];
    if (!target || !note.trim()) return;
    setSharing(true);
    try {
      await onShareFavorite(target, note.trim());
      setNote('');
      setShowComposer(false);
    } finally {
      setSharing(false);
    }
  };

  const handleCopyCard = async (item: SharedFavorite) => {
    const summary = `"${item.bookTitle}" by ${item.bookAuthor} — "${item.note}"`;
    try {
      await navigator.clipboard.writeText(summary);
      haptic.success();
      setCopiedId(item.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Ignore clipboard error
    }
  };

  const notedBookIds = new Set(sharedFavorites.map((s) => s.bookId));
  const unnotedFavorites = favoriteBooks.filter((b) => !notedBookIds.has(b.id));
  const hasAnyFavorites = sharedFavorites.length > 0 || unnotedFavorites.length > 0;

  return (
    <div className="space-y-7">
      {/* Header */}
      <div className="flex items-center justify-between gap-4">
        <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-[var(--app-text)] tracking-tight">
          Favorites
        </h1>

        {books.length > 0 && (
          <button
            type="button"
            onClick={() => {
              haptic.selection();
              if (!selectedBookId && selectableBooks[0]) setSelectedBookId(selectableBooks[0].id);
              setShowComposer((prev) => !prev);
            }}
            className="ios-press inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-medium text-white bg-[var(--app-accent)] hover:bg-[var(--app-accent-hover)] rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {showComposer ? 'Close' : 'Add Note'}
          </button>
        )}
      </div>

      {/* Collapsible Note Composer */}
      {showComposer && books.length > 0 && (
        <form
          onSubmit={handlePublish}
          className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl p-5 sm:p-6 space-y-4"
        >
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="share-book-select"
                className="block text-xs font-medium text-[var(--app-muted)] mb-1"
              >
                Book
              </label>
              <select
                id="share-book-select"
                value={selectedBookId}
                onChange={(e) => setSelectedBookId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[var(--app-bg)] text-[var(--app-text)] border border-[var(--app-border)] rounded-lg focus:outline-none focus:border-[var(--app-accent)]"
              >
                {selectableBooks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.isFavorite ? '★ ' : ''}
                    {b.title} — {b.author}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label
                htmlFor="share-note-input"
                className="block text-xs font-medium text-[var(--app-muted)] mb-1"
              >
                Note
              </label>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  id="share-note-input"
                  type="text"
                  required
                  maxLength={SCHEMA_LIMITS.SHARE_NOTE_MAX}
                  placeholder="Why it stands out…"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="flex-1 px-3 py-2 text-sm bg-[var(--app-bg)] text-[var(--app-text)] placeholder:text-[var(--app-muted)]/60 border border-[var(--app-border)] rounded-lg focus:outline-none focus:border-[var(--app-accent)]"
                />
                <button
                  type="submit"
                  disabled={sharing}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[var(--app-accent)] hover:bg-[var(--app-accent-hover)] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {sharing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Save
                </button>
              </div>
            </div>
          </div>
        </form>
      )}

      {/* Favorites Gallery */}
      {!hasAnyFavorites ? (
        <div className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-xl p-12 text-center">
          <Heart className="w-5 h-5 text-[var(--app-muted)] mx-auto mb-3" />
          <p className="font-serif text-lg font-medium text-[var(--app-text)]">
            No favorites yet
          </p>
          <p className="text-xs text-[var(--app-muted)] mt-1">
            Heart any book in your library or add a note above.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {sharedFavorites.map((item) => {
            const ownBook = books.find((b) => b.id === item.bookId);

            return (
              <article
                key={item.id}
                className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="flex gap-4">
                  <div className="w-16 shrink-0 rounded-md overflow-hidden border border-[var(--app-border)]">
                    <BookCoverArt
                      title={item.bookTitle}
                      author={item.bookAuthor}
                      coverUrl={item.coverUrl}
                      compact
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      {ownBook && onOpenBook ? (
                        <button
                          type="button"
                          onClick={() => onOpenBook(ownBook)}
                          className="text-left font-serif text-base font-semibold text-[var(--app-text)] hover:text-[var(--app-accent)] leading-snug line-clamp-2 cursor-pointer"
                        >
                          {item.bookTitle}
                        </button>
                      ) : (
                        <h3 className="font-serif text-base font-semibold text-[var(--app-text)] leading-snug line-clamp-2">
                          {item.bookTitle}
                        </h3>
                      )}
                      <button
                        type="button"
                        onClick={() => void onDeleteSharedFavorite(item.id)}
                        aria-label={`Remove note for ${item.bookTitle}`}
                        className="p-1 text-[var(--app-muted)] hover:text-red-500 transition-colors shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <p className="text-xs text-[var(--app-muted)] mt-0.5 truncate">
                      {item.bookAuthor}
                    </p>
                    {item.rating > 0 && (
                      <p className="mt-1 text-[11px] font-mono tabular-nums text-amber-500 font-medium">
                        {item.rating}/5
                      </p>
                    )}
                  </div>
                </div>

                <p className="text-sm text-[var(--app-text)] leading-relaxed bg-[var(--app-surface-2)] rounded-lg px-3.5 py-2.5">
                  “{item.note}”
                </p>

                <div className="pt-3 border-t border-[var(--app-border)] flex items-center justify-between gap-2">
                  <span className="text-[11px] text-[var(--app-muted)] font-mono tabular-nums truncate">
                    {new Date(item.updatedAt).toLocaleDateString()}
                  </span>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleCopyCard(item)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[var(--app-text)] hover:bg-[var(--app-surface-2)] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {copiedId === item.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {copiedId === item.id ? 'Copied' : 'Copy'}
                    </button>

                    {ownBook && (
                      <button
                        type="button"
                        onClick={() => onLaunchReader(ownBook, 'rsvp')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[var(--app-accent)] hover:bg-[var(--app-accent-soft)] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                        Read
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}

          {unnotedFavorites.map((book) => (
            <article
              key={book.id}
              className="bg-[var(--app-surface)] border border-[var(--app-border)] rounded-xl p-5 flex flex-col justify-between gap-4"
            >
              <div className="flex gap-4">
                <div className="w-16 shrink-0 rounded-md overflow-hidden border border-[var(--app-border)]">
                  <BookCoverArt
                    title={book.title}
                    author={book.author}
                    coverUrl={book.coverUrl}
                    compact
                  />
                </div>
                <div className="min-w-0 flex-1">
                  {onOpenBook ? (
                    <button
                      type="button"
                      onClick={() => onOpenBook(book)}
                      className="text-left font-serif text-base font-semibold text-[var(--app-text)] hover:text-[var(--app-accent)] leading-snug line-clamp-2 cursor-pointer"
                    >
                      {book.title}
                    </button>
                  ) : (
                    <h3 className="font-serif text-base font-semibold text-[var(--app-text)] leading-snug line-clamp-2">
                      {book.title}
                    </h3>
                  )}
                  <p className="text-xs text-[var(--app-muted)] mt-0.5 truncate">
                    {book.author}
                  </p>
                  <div className="mt-1 flex items-center gap-1.5 text-[11px] text-[var(--app-muted)] font-mono tabular-nums">
                    <span>{book.progressPercent}%</span>
                    {book.rating > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-500 font-medium">{book.rating}/5</span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-[var(--app-border)] flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedBookId(book.id);
                    setShowComposer(true);
                  }}
                  className="text-xs font-medium text-[var(--app-muted)] hover:text-[var(--app-text)] transition-colors cursor-pointer"
                >
                  + Add note
                </button>
                <button
                  type="button"
                  onClick={() => onLaunchReader(book, 'rsvp')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[var(--app-accent)] hover:bg-[var(--app-accent-soft)] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  Read
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
