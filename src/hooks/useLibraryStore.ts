import { useCallback, useEffect, useRef, useState } from 'react';
import {
  deleteBookFromDeviceVault,
  downloadEpubFromDeviceVault,
  getDeviceVaultStats,
  loadChaptersFromDeviceVault,
  saveBookToDeviceVault,
} from '../lib/indexedDbVault';
import {
  exportLibraryBackup,
  importLibraryBackup,
  loadLocalBooks,
  loadLocalPrefs,
  loadLocalReviews,
  loadLocalSessions,
  loadLocalSharedFavorites,
  saveLocalBooks,
  saveLocalPrefs,
  saveLocalReviews,
  saveLocalSessions,
  saveLocalSharedFavorites,
} from '../lib/localStore';
import { haptic } from '../lib/haptics';
import {
  getLocalDateKey,
  isDarkTheme,
  sanitizeId,
  THEME_OPTIONS,
  type AppTheme,
  type BookChapter,
  type BookRecord,
  type BookReview,
  type BookStatus,
  type ParsedEpubResult,
  type ReaderMode,
  type ReadingSession,
  type SharedFavorite,
} from '../types/library';

/**
 * MVVM Observable Store for RSVP Reader.
 * Encapsulates all persistent domain state (localStorage + IndexedDB) and mutations,
 * keeping view components purely declarative.
 */
export function useLibraryStore() {
  const [books, setBooks] = useState<BookRecord[]>(() => loadLocalBooks());
  const [sessions, setSessions] = useState<ReadingSession[]>(() => loadLocalSessions());
  const [reviews, setReviews] = useState<BookReview[]>(() => loadLocalReviews());
  const [sharedFavorites, setSharedFavorites] = useState<SharedFavorite[]>(() =>
    loadLocalSharedFavorites()
  );
  const [prefs, setPrefs] = useState(() => loadLocalPrefs());
  const [deviceVaultStats, setDeviceVaultStats] = useState({ bookCount: 0, totalBytes: 0 });

  // Toast feedback state
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const booksRef = useRef(books);
  booksRef.current = books;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast(null);
  }, []);

  // Synchronize active theme with <html> and mobile status bar theme-color
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', prefs.theme);
    root.classList.toggle('dark', isDarkTheme(prefs.theme));
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    const option = THEME_OPTIONS.find((t) => t.id === prefs.theme);
    if (themeMeta && option) {
      themeMeta.setAttribute('content', option.themeColor);
    }
  }, [prefs.theme]);

  const refreshVaultStats = useCallback(async () => {
    const stats = await getDeviceVaultStats();
    setDeviceVaultStats(stats);
  }, []);

  useEffect(() => {
    void refreshVaultStats();
  }, [refreshVaultStats]);

  const resolveBookChapters = useCallback(async (book: BookRecord): Promise<BookChapter[]> => {
    const localChapters = await loadChaptersFromDeviceVault(book.id);
    if (localChapters && localChapters.length > 0) {
      return localChapters;
    }
    return [];
  }, []);

  const upsertBook = useCallback((updated: BookRecord) => {
    setBooks((prev) => {
      const exists = prev.some((b) => b.id === updated.id);
      const next = exists
        ? prev.map((b) => (b.id === updated.id ? updated : b))
        : [updated, ...prev];
      saveLocalBooks(next);
      return next;
    });
  }, []);

  const importEpub = useCallback(
    async (params: {
      file: File;
      parsed: ParsedEpubResult;
      title: string;
      author: string;
      genre: string;
      description: string;
    }): Promise<BookRecord> => {
      const bookId = sanitizeId(`epub_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
      const chapters: BookChapter[] = params.parsed.chapters.map((ch, idx) => ({
        id: sanitizeId(`ch_${idx}`),
        bookId,
        chapterIndex: idx,
        title: ch.title,
        content: ch.content,
        wordCount: ch.wordCount,
      }));

      const now = Date.now();
      const newBook: BookRecord = {
        id: bookId,
        ownerId: 'local',
        title: params.title,
        author: params.author,
        genre: params.genre,
        description: params.description,
        coverUrl: params.parsed.coverUrl,
        storageType: 'device',
        totalWords: params.parsed.totalWords,
        totalChapters: chapters.length,
        currentChapterIndex: 0,
        currentWordIndex: 0,
        progressPercent: 0,
        status: 'unread',
        isFavorite: false,
        isShared: false,
        rating: 0,
        createdAt: now,
        updatedAt: now,
      };

      await saveBookToDeviceVault(bookId, chapters, params.file, params.file.name);
      upsertBook(newBook);
      await refreshVaultStats();
      haptic.success();
      showToast(`Added "${newBook.title}"`);
      return newBook;
    },
    [refreshVaultStats, showToast, upsertBook]
  );

  const saveProgress = useCallback(
    (update: {
      bookId: string;
      currentChapterIndex: number;
      currentWordIndex: number;
      progressPercent: number;
      status: BookStatus;
    }) => {
      const target = booksRef.current.find((b) => b.id === update.bookId);
      if (!target) return;

      if (
        target.currentChapterIndex === update.currentChapterIndex &&
        target.currentWordIndex === update.currentWordIndex &&
        target.progressPercent === update.progressPercent &&
        target.status === update.status
      ) {
        return;
      }

      upsertBook({
        ...target,
        currentChapterIndex: update.currentChapterIndex,
        currentWordIndex: update.currentWordIndex,
        progressPercent: update.progressPercent,
        status: update.status,
        updatedAt: Date.now(),
      });
    },
    [upsertBook]
  );

  const logSession = useCallback(
    (input: {
      bookId: string;
      bookTitle: string;
      genre: string;
      mode: ReaderMode;
      wordsRead: number;
      durationSeconds: number;
      wpm: number;
    }) => {
      const localSess: ReadingSession = {
        id: sanitizeId(`sess_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`),
        ownerId: 'local',
        bookId: input.bookId,
        bookTitle: input.bookTitle,
        genre: input.genre,
        mode: input.mode,
        wordsRead: input.wordsRead,
        durationSeconds: input.durationSeconds,
        wpm: input.wpm,
        dateKey: getLocalDateKey(),
        createdAt: Date.now(),
      };

      setSessions((prev) => {
        const next = [localSess, ...prev];
        saveLocalSessions(next);
        return next;
      });
    },
    []
  );

  const updateBookStatus = useCallback(
    async (book: BookRecord, status: BookStatus) => {
      const progressPercent =
        status === 'completed'
          ? 100
          : status === 'unread'
            ? 0
            : Math.max(5, book.progressPercent);
      const currentWordIndex =
        status === 'completed'
          ? Math.max(0, book.totalWords - 1)
          : status === 'unread'
            ? 0
            : book.currentWordIndex;
      const currentChapterIndex =
        status === 'completed'
          ? Math.max(0, book.totalChapters - 1)
          : status === 'unread'
            ? 0
            : book.currentChapterIndex;

      haptic.selection();
      saveProgress({
        bookId: book.id,
        currentChapterIndex,
        currentWordIndex,
        progressPercent,
        status,
      });
    },
    [saveProgress]
  );

  const updateBookSocial = useCallback(
    async (
      book: BookRecord,
      patch: { isFavorite?: boolean; isShared?: boolean; rating?: number }
    ) => {
      upsertBook({
        ...book,
        ...patch,
        updatedAt: Date.now(),
      });
    },
    [upsertBook]
  );

  const toggleFavorite = useCallback(
    async (book: BookRecord) => {
      const nextFav = !book.isFavorite;
      haptic.impact('light');
      await updateBookSocial(book, { isFavorite: nextFav });
      showToast(
        nextFav ? `Added "${book.title}" to favorites` : `Removed "${book.title}" from favorites`
      );
    },
    [showToast, updateBookSocial]
  );

  const saveReview = useCallback(
    async (input: {
      id?: string;
      book: BookRecord;
      rating: number;
      headline: string;
      body: string;
      favoriteQuote: string;
    }) => {
      await updateBookSocial(input.book, { rating: input.rating });

      const now = Date.now();
      const revId = input.id || sanitizeId(`local_rev_${now}`);
      const newReview: BookReview = {
        id: revId,
        authorId: 'local',
        authorName: 'You',
        bookId: input.book.id,
        bookTitle: input.book.title,
        bookAuthor: input.book.author,
        bookGenre: input.book.genre,
        coverUrl: input.book.coverUrl,
        rating: input.rating,
        headline: input.headline,
        body: input.body,
        favoriteQuote: input.favoriteQuote,
        isPublic: false,
        createdAt: now,
        updatedAt: now,
      };
      setReviews((prev) => {
        const exists = prev.some((r) => r.id === revId);
        const next = exists ? prev.map((r) => (r.id === revId ? newReview : r)) : [newReview, ...prev];
        saveLocalReviews(next);
        return next;
      });
      haptic.success();
      showToast(input.id ? 'Review updated' : 'Review saved');
    },
    [showToast, updateBookSocial]
  );

  const deleteReview = useCallback(
    async (reviewId: string) => {
      setReviews((prev) => {
        const next = prev.filter((r) => r.id !== reviewId);
        saveLocalReviews(next);
        return next;
      });
      haptic.warning();
      showToast('Review deleted');
    },
    [showToast]
  );

  const shareFavorite = useCallback(
    async (book: BookRecord, note: string) => {
      await updateBookSocial(book, { isFavorite: true, isShared: true });

      const now = Date.now();
      const item: SharedFavorite = {
        id: sanitizeId(`local_fav_${book.id}`),
        sharerId: 'local',
        sharerName: 'You',
        bookId: book.id,
        bookTitle: book.title,
        bookAuthor: book.author,
        bookGenre: book.genre,
        coverUrl: book.coverUrl,
        note,
        rating: book.rating,
        isPublic: true,
        createdAt: now,
        updatedAt: now,
      };
      setSharedFavorites((prev) => {
        const next = [item, ...prev.filter((i) => i.id !== item.id)];
        saveLocalSharedFavorites(next);
        return next;
      });
      haptic.success();
      showToast(`Saved note for "${book.title}"`);
    },
    [showToast, updateBookSocial]
  );

  const deleteSharedFavorite = useCallback(
    async (shareId: string) => {
      setSharedFavorites((prev) => {
        const next = prev.filter((i) => i.id !== shareId);
        saveLocalSharedFavorites(next);
        return next;
      });
      haptic.warning();
      showToast('Removed note');
    },
    [showToast]
  );

  const downloadLocalEpub = useCallback(
    async (book: BookRecord) => {
      const bin = await downloadEpubFromDeviceVault(book.id);
      if (!bin) {
        showToast('Original .epub file not available.');
        return;
      }
      const url = URL.createObjectURL(bin.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = bin.fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      haptic.impact('light');
    },
    [showToast]
  );

  const deleteBook = useCallback(
    async (book: BookRecord) => {
      await deleteBookFromDeviceVault(book.id);
      setBooks((prev) => {
        const next = prev.filter((b) => b.id !== book.id);
        saveLocalBooks(next);
        return next;
      });
      await refreshVaultStats();
      haptic.warning();
      showToast(`Removed "${book.title}"`);
    },
    [refreshVaultStats, showToast]
  );

  const updateDailyGoal = useCallback(
    async (minutes: number) => {
      setPrefs((prev) => {
        const next = { ...prev, dailyGoalMinutes: minutes };
        saveLocalPrefs(next);
        return next;
      });
      haptic.success();
      showToast(`Daily goal set to ${minutes}m`);
    },
    [showToast]
  );

  const updateWpmPreference = useCallback((nextWpm: number) => {
    setPrefs((prev) => {
      const next = { ...prev, defaultWpm: nextWpm };
      saveLocalPrefs(next);
      return next;
    });
  }, []);

  const updateDynamicWpm = useCallback((nextDynamicWpm: boolean) => {
    setPrefs((prev) => {
      const next = { ...prev, dynamicWpm: nextDynamicWpm };
      saveLocalPrefs(next);
      return next;
    });
  }, []);

  const updateTheme = useCallback((nextTheme: AppTheme) => {
    haptic.selection();
    setPrefs((prev) => {
      const next = { ...prev, theme: nextTheme };
      saveLocalPrefs(next);
      return next;
    });
  }, []);

  const exportJsonBackup = useCallback(async () => {
    const payload = await exportLibraryBackup();
    const jsonString = JSON.stringify(payload, null, 2);
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rsvp-reader-backup-${getLocalDateKey()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    haptic.success();
    showToast('Backup exported');
  }, [showToast]);

  const importJsonBackup = useCallback(
    async (file: File, mode: 'merge' | 'replace') => {
      const text = await file.text();
      const restored = await importLibraryBackup(text, mode);
      setBooks(restored.books);
      setSessions(restored.sessions);
      setReviews(restored.reviews);
      setSharedFavorites(restored.sharedFavorites);
      setPrefs(restored.prefs);
      await refreshVaultStats();
      haptic.success();
      showToast(mode === 'replace' ? 'Library restored' : 'Backup merged');
      return restored.importedCounts;
    },
    [refreshVaultStats, showToast]
  );

  return {
    // Domain State
    books,
    booksRef,
    sessions,
    reviews,
    sharedFavorites,
    prefs,
    deviceVaultStats,
    toast,

    // Toast Controls
    showToast,
    dismissToast,

    // Domain Actions
    resolveBookChapters,
    importEpub,
    saveProgress,
    logSession,
    updateBookStatus,
    updateBookSocial,
    toggleFavorite,
    saveReview,
    deleteReview,
    shareFavorite,
    deleteSharedFavorite,
    downloadLocalEpub,
    deleteBook,
    updateDailyGoal,
    updateWpmPreference,
    updateDynamicWpm,
    updateTheme,
    exportJsonBackup,
    importJsonBackup,
  };
}
