import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  deleteBookFromDeviceVault,
  downloadEpubFromDeviceVault,
  getDeviceVaultStats,
  loadChaptersFromDeviceVault,
  refreshDeviceVaultIntegrity,
  saveBookToDeviceVault,
} from '../lib/indexedDbVault';
import {
  clearCachedLibraryTables,
  DEFAULT_LOCAL_PREFS,
  exportLibraryBackup,
  importLibraryBackup,
  loadLocalBooks,
  loadLocalPrefs,
  loadLocalReviews,
  loadLocalSessions,
  loadLocalSharedFavorites,
  revalidateLocalDatabase,
  saveLocalBooks,
  saveLocalPrefs,
  saveLocalReviews,
  saveLocalSessions,
  saveLocalSharedFavorites,
} from '../lib/localStore';
import {
  createCloudBook,
  createCloudSession,
  deleteCloudBook,
  deleteCloudReview,
  deleteCloudSharedFavorite,
  ensureUserProfile,
  fetchFreshCloudSnapshot,
  loadChaptersFromCloud,
  replaceCloudBookChapters,
  saveCloudReview,
  saveCloudSharedFavorite,
  subscribeUserBooks,
  subscribeUserReviews,
  subscribeUserSessions,
  subscribeUserSharedFavorites,
  updateCloudBookProgress,
  updateCloudBookSocial,
  updateCloudUserPrefs,
} from '../lib/firestoreRepo';
import { parseEpubFile } from '../lib/epubParser';
import {
  hydrateCustomFontFromVault,
  installCustomFontFile,
  removeCustomFont,
} from '../lib/customFontManager';
import { haptic } from '../lib/haptics';
import { applyThemeToDocument, sanitizeCustomTheme } from '../lib/themeEngine';
import {
  getLocalDateKey,
  sanitizeId,
  type AppTheme,
  type BookChapter,
  type BookRecord,
  type BookReview,
  type BookStatus,
  type CustomFontInfo,
  type CustomThemeColors,
  type FontSizeLevel,
  type LibrarySortOption,
  type ParsedEpubResult,
  type ReaderFontFamily,
  type ReaderMode,
  type ReadingSession,
  type SharedFavorite,
} from '../types/library';

interface UseLibraryStoreParams {
  user: User | null;
  authReady: boolean;
}

/**
 * MVVM Observable Store for RSVP Reader.
 * Works offline-first via localStorage + IndexedDB, and syncs live with Firestore
 * whenever a Google user is signed in.
 */
export function useLibraryStore({ user, authReady }: UseLibraryStoreParams) {
  const [books, setBooks] = useState<BookRecord[]>(() => loadLocalBooks());
  const [sessions, setSessions] = useState<ReadingSession[]>(() => loadLocalSessions());
  const [reviews, setReviews] = useState<BookReview[]>(() => loadLocalReviews());
  const [sharedFavorites, setSharedFavorites] = useState<SharedFavorite[]>(() =>
    loadLocalSharedFavorites()
  );
  const [prefs, setPrefs] = useState(() => loadLocalPrefs());
  const [customFont, setCustomFont] = useState<CustomFontInfo | null>(null);
  const [customFontVersion, setCustomFontVersion] = useState(0);
  const [deviceVaultStats, setDeviceVaultStats] = useState({ bookCount: 0, totalBytes: 0 });
  const [cloudReady, setCloudReady] = useState(false);
  const [cloudBooksLoaded, setCloudBooksLoaded] = useState(false);
  const [syncingLocal, setSyncingLocal] = useState(false);
  const [unsyncedLocalCount, setUnsyncedLocalCount] = useState(0);

  // Snapshot of local-only records captured before Firestore listeners overwrite localStorage cache
  const preSignInLocalRef = useRef<{
    books: BookRecord[];
    sessions: ReadingSession[];
    reviews: BookReview[];
    sharedFavorites: SharedFavorite[];
  }>({
    books: [],
    sessions: [],
    reviews: [],
    sharedFavorites: [],
  });
  const pendingProgressRef = useRef<
    Map<
      string,
      {
        bookId: string;
        currentChapterIndex: number;
        currentWordIndex: number;
        progressPercent: number;
        status: BookStatus;
      }
    >
  >(new Map());
  const cloudIdsRef = useRef<{
    books: Set<string>;
    sessions: Set<string>;
    reviews: Set<string>;
    sharedFavorites: Set<string>;
  }>({
    books: new Set(),
    sessions: new Set(),
    reviews: new Set(),
    sharedFavorites: new Set(),
  });
  const syncingRef = useRef(false);
  const autoSyncedUidRef = useRef<string | null>(null);

  // Toast feedback state
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const booksRef = useRef(books);
  booksRef.current = books;
  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;
  const reviewsRef = useRef(reviews);
  reviewsRef.current = reviews;
  const sharedRef = useRef(sharedFavorites);
  sharedRef.current = sharedFavorites;
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;

  const uid = user?.uid ?? null;
  const isCloudConnected = Boolean(authReady && user && uid && cloudReady);
  const isCloudActive = Boolean(isCloudConnected && prefs.autoSync);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast(null);
  }, []);

  // Synchronize active theme (including custom theme tokens) with <html> and mobile status bar
  useEffect(() => {
    applyThemeToDocument(prefs.theme, prefs.customTheme);
  }, [prefs.customTheme, prefs.theme]);

  const refreshVaultStats = useCallback(async () => {
    const stats = await getDeviceVaultStats();
    setDeviceVaultStats(stats);
  }, []);

  useEffect(() => {
    void refreshVaultStats();
  }, [refreshVaultStats]);

  // Hydrate any user-uploaded custom .ttf font from IndexedDB on startup
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const loaded = await hydrateCustomFontFromVault();
      if (cancelled) return;
      if (loaded) {
        setCustomFont(loaded);
        setCustomFontVersion((v) => v + 1);
      } else if (prefsRef.current.defaultFontFamily === 'custom') {
        setPrefs((prev) => {
          const next = { ...prev, defaultFontFamily: 'serif' as const };
          saveLocalPrefs(next);
          return next;
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Firestore real-time sync gated strictly on Auth Readiness Gate (authReady && uid)
  useEffect(() => {
    if (!authReady) return;

    if (!user || !uid) {
      setCloudReady(false);
      setCloudBooksLoaded(false);
      setUnsyncedLocalCount(0);
      autoSyncedUidRef.current = null;
      pendingProgressRef.current.clear();
      cloudIdsRef.current = {
        books: new Set(),
        sessions: new Set(),
        reviews: new Set(),
        sharedFavorites: new Set(),
      };
      // Fall back to local cache when signed out
      setBooks(loadLocalBooks());
      setSessions(loadLocalSessions());
      setReviews(loadLocalReviews());
      setSharedFavorites(loadLocalSharedFavorites());
      return;
    }

    // Preserve any local library records created before sign-in so cloud sync can upload them
    const localBooksBeforeSignIn = loadLocalBooks();
    preSignInLocalRef.current = {
      books: localBooksBeforeSignIn,
      sessions: loadLocalSessions(),
      reviews: loadLocalReviews(),
      sharedFavorites: loadLocalSharedFavorites(),
    };
    setCloudBooksLoaded(false);

    let cancelled = false;
    let unsubBooks: (() => void) | null = null;
    let unsubSessions: (() => void) | null = null;
    let unsubReviews: (() => void) | null = null;
    let unsubShared: (() => void) | null = null;

    void (async () => {
      try {
        const cloudPrefs = await ensureUserProfile(user, {
          dailyGoalMinutes: prefsRef.current.dailyGoalMinutes,
          defaultWpm: prefsRef.current.defaultWpm,
        });
        if (cancelled) return;

        setPrefs((prev) => {
          const next = {
            ...prev,
            dailyGoalMinutes: cloudPrefs.dailyGoalMinutes,
            defaultWpm: cloudPrefs.defaultWpm,
          };
          saveLocalPrefs(next);
          return next;
        });

        setCloudReady(true);

        unsubBooks = subscribeUserBooks(uid, (cloudBooks) => {
          if (cancelled) return;
          const cloudIds = new Set(cloudBooks.map((b) => b.id));
          cloudIdsRef.current.books = cloudIds;
          const unsyncedLocalBooks = preSignInLocalRef.current.books.filter(
            (b) => !cloudIds.has(b.id)
          );
          // Keep locally added unsynced books visible in the UI until synced
          const mergedBooks =
            unsyncedLocalBooks.length > 0 ? [...unsyncedLocalBooks, ...cloudBooks] : cloudBooks;
          setBooks(mergedBooks);
          saveLocalBooks(mergedBooks);
          setUnsyncedLocalCount(unsyncedLocalBooks.length);
          setCloudBooksLoaded(true);
        });

        unsubSessions = subscribeUserSessions(uid, (cloudSessions) => {
          if (cancelled) return;
          cloudIdsRef.current.sessions = new Set(cloudSessions.map((s) => s.id));
          setSessions(cloudSessions);
          saveLocalSessions(cloudSessions);
        });

        unsubReviews = subscribeUserReviews(uid, (cloudReviews) => {
          if (cancelled) return;
          cloudIdsRef.current.reviews = new Set(cloudReviews.map((r) => r.id));
          setReviews(cloudReviews);
          saveLocalReviews(cloudReviews);
        });

        unsubShared = subscribeUserSharedFavorites(uid, (cloudShared) => {
          if (cancelled) return;
          cloudIdsRef.current.sharedFavorites = new Set(cloudShared.map((s) => s.id));
          setSharedFavorites(cloudShared);
          saveLocalSharedFavorites(cloudShared);
        });
      } catch (err) {
        if (!cancelled) {
          console.error('Failed to initialize Firestore sync:', err);
          showToast('Cloud sync unavailable — using local library');
        }
      }
    })();

    return () => {
      cancelled = true;
      unsubBooks?.();
      unsubSessions?.();
      unsubReviews?.();
      unsubShared?.();
    };
  }, [authReady, showToast, uid, user]);

  // Resolve chapters: local IndexedDB first (instant/offline), then Firestore cloud fallback + cache
  const resolveBookChapters = useCallback(
    async (book: BookRecord): Promise<BookChapter[]> => {
      const localChapters = await loadChaptersFromDeviceVault(book.id);
      if (localChapters && localChapters.length > 0) {
        return localChapters;
      }
      if (uid && book.storageType === 'cloud') {
        const cloudChapters = await loadChaptersFromCloud(uid, book.id);
        if (cloudChapters.length > 0) {
          await saveBookToDeviceVault(book.id, cloudChapters);
          void refreshVaultStats();
          return cloudChapters;
        }
      }
      return [];
    },
    [refreshVaultStats, uid]
  );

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
      let newBook: BookRecord = {
        id: bookId,
        ownerId: uid || 'local',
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

      // Always store locally for instant offline playback and .epub export
      await saveBookToDeviceVault(bookId, chapters, params.file, params.file.name);

      if (isCloudActive && uid) {
        const storageType = await createCloudBook(uid, newBook, chapters);
        newBook = { ...newBook, storageType };
      } else if (isCloudConnected) {
        preSignInLocalRef.current.books = [newBook, ...preSignInLocalRef.current.books];
        setUnsyncedLocalCount(
          preSignInLocalRef.current.books.filter((b) => !cloudIdsRef.current.books.has(b.id)).length
        );
      }

      upsertBook(newBook);
      await refreshVaultStats();
      haptic.success();
      showToast(
        isCloudActive ? `Added "${newBook.title}" to cloud library` : `Added "${newBook.title}"`
      );
      return newBook;
    },
    [isCloudActive, isCloudConnected, refreshVaultStats, showToast, uid, upsertBook]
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

      if (isCloudActive && uid) {
        void updateCloudBookProgress(uid, update).catch((err) => {
          console.error('Failed to sync progress to Firestore:', err);
        });
      } else if (isCloudConnected) {
        pendingProgressRef.current.set(update.bookId, update);
      }
    },
    [isCloudActive, isCloudConnected, uid, upsertBook]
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
        ownerId: uid || 'local',
        bookId: input.bookId,
        bookTitle: input.bookTitle,
        genre: input.genre,
        mode: input.mode,
        wordsRead: Math.max(1, Math.round(input.wordsRead)),
        durationSeconds: Math.max(1, Math.round(input.durationSeconds)),
        wpm: Math.max(30, Math.min(1500, Math.round(input.wpm))),
        dateKey: getLocalDateKey(),
        createdAt: Date.now(),
      };

      setSessions((prev) => {
        const next = [localSess, ...prev];
        saveLocalSessions(next);
        return next;
      });

      if (isCloudActive && uid) {
        void createCloudSession(uid, localSess).catch((err) => {
          console.error('Failed to log reading session to Firestore:', err);
        });
      } else if (isCloudConnected) {
        preSignInLocalRef.current.sessions = [localSess, ...preSignInLocalRef.current.sessions];
      }
    },
    [isCloudActive, isCloudConnected, uid]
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

      if (isCloudActive && uid) {
        await updateCloudBookSocial(uid, book.id, patch);
      }
    },
    [isCloudActive, uid, upsertBook]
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
      const isEdit = Boolean(input.id && reviewsRef.current.some((r) => r.id === input.id));
      const revId = input.id || sanitizeId(`rev_${now}_${Math.random().toString(36).slice(2, 6)}`);
      const newReview: BookReview = {
        id: revId,
        authorId: uid || 'local',
        authorName: user?.displayName?.trim() || 'You',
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

      if (isCloudActive && user) {
        await saveCloudReview(user, {
          id: revId,
          isEdit,
          book: input.book,
          rating: input.rating,
          headline: input.headline,
          body: input.body,
          favoriteQuote: input.favoriteQuote,
          isPublic: false,
        });
      } else if (isCloudConnected) {
        preSignInLocalRef.current.reviews = [
          newReview,
          ...preSignInLocalRef.current.reviews.filter((r) => r.id !== revId),
        ];
      }

      haptic.success();
      showToast(isEdit ? 'Review updated' : 'Review saved');
    },
    [isCloudActive, isCloudConnected, showToast, uid, updateBookSocial, user]
  );

  const deleteReview = useCallback(
    async (reviewId: string) => {
      setReviews((prev) => {
        const next = prev.filter((r) => r.id !== reviewId);
        saveLocalReviews(next);
        return next;
      });
      if (isCloudActive) {
        await deleteCloudReview(reviewId);
      }
      haptic.warning();
      showToast('Review deleted');
    },
    [isCloudActive, showToast]
  );

  const shareFavorite = useCallback(
    async (book: BookRecord, note: string) => {
      await updateBookSocial(book, { isFavorite: true, isShared: true });

      const now = Date.now();
      const existing = sharedRef.current.find((i) => i.bookId === book.id);
      const shareId = existing?.id || sanitizeId(`fav_${(uid || 'local').slice(0, 8)}_${book.id}`);
      const item: SharedFavorite = {
        id: shareId,
        sharerId: uid || 'local',
        sharerName: user?.displayName?.trim() || 'You',
        bookId: book.id,
        bookTitle: book.title,
        bookAuthor: book.author,
        bookGenre: book.genre,
        coverUrl: book.coverUrl,
        note,
        rating: book.rating,
        isPublic: true,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      setSharedFavorites((prev) => {
        const next = [item, ...prev.filter((i) => i.id !== item.id)];
        saveLocalSharedFavorites(next);
        return next;
      });

      if (isCloudActive && user) {
        await saveCloudSharedFavorite(user, book, note, {
          shareId,
          isEdit: Boolean(existing),
        });
      } else if (isCloudConnected) {
        preSignInLocalRef.current.sharedFavorites = [
          item,
          ...preSignInLocalRef.current.sharedFavorites.filter((i) => i.id !== item.id),
        ];
      }

      haptic.success();
      showToast(`Saved note for "${book.title}"`);
    },
    [isCloudActive, isCloudConnected, showToast, uid, updateBookSocial, user]
  );

  const deleteSharedFavorite = useCallback(
    async (shareId: string) => {
      setSharedFavorites((prev) => {
        const next = prev.filter((i) => i.id !== shareId);
        saveLocalSharedFavorites(next);
        return next;
      });
      if (isCloudActive) {
        await deleteCloudSharedFavorite(shareId);
      }
      haptic.warning();
      showToast('Removed note');
    },
    [isCloudActive, showToast]
  );

  const downloadLocalEpub = useCallback(
    async (book: BookRecord) => {
      const bin = await downloadEpubFromDeviceVault(book.id);
      if (!bin) {
        showToast('Original .epub file not available on this device.');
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

  const reindexBookChapters = useCallback(
    async (book: BookRecord): Promise<BookChapter[] | null> => {
      const bin = await downloadEpubFromDeviceVault(book.id);
      if (!bin) {
        showToast('Original .epub file is not cached on this device.');
        return null;
      }

      const parsed = await parseEpubFile(bin.blob, bin.fileName);
      const refreshedChapters: BookChapter[] = parsed.chapters.map((ch, idx) => ({
        id: sanitizeId(`ch_${idx}`),
        bookId: book.id,
        chapterIndex: idx,
        title: ch.title,
        content: ch.content,
        wordCount: ch.wordCount,
      }));

      await saveBookToDeviceVault(book.id, refreshedChapters, bin.blob, bin.fileName);

      // Preserve user's reading position across the refreshed chapter index
      const safeWordIndex = Math.min(
        Math.max(0, book.currentWordIndex),
        Math.max(0, parsed.totalWords - 1)
      );
      let nextChapterIdx = 0;
      let accWords = 0;
      for (let i = 0; i < refreshedChapters.length; i++) {
        const endWords = accWords + refreshedChapters[i].wordCount;
        if (safeWordIndex < endWords || i === refreshedChapters.length - 1) {
          nextChapterIdx = i;
          break;
        }
        accWords = endWords;
      }

      let nextStorageType: 'cloud' | 'device' = book.storageType;
      if (isCloudActive && uid) {
        try {
          nextStorageType = await replaceCloudBookChapters(
            uid,
            book.id,
            refreshedChapters,
            parsed.totalWords
          );
          if (nextChapterIdx !== book.currentChapterIndex) {
            await updateCloudBookProgress(uid, {
              bookId: book.id,
              currentChapterIndex: nextChapterIdx,
              currentWordIndex: safeWordIndex,
              progressPercent: book.progressPercent,
              status: book.status,
            });
          }
        } catch (err) {
          console.error('Failed to sync re-indexed chapters to Firestore:', err);
        }
      }

      upsertBook({
        ...book,
        storageType: nextStorageType,
        totalChapters: refreshedChapters.length,
        totalWords: parsed.totalWords,
        currentChapterIndex: nextChapterIdx,
        currentWordIndex: safeWordIndex,
        updatedAt: Date.now(),
      });

      await refreshVaultStats();
      haptic.success();
      showToast(`Extracted ${refreshedChapters.length} chapter names`);
      return refreshedChapters;
    },
    [isCloudActive, refreshVaultStats, showToast, uid, upsertBook]
  );

  const deleteBook = useCallback(
    async (book: BookRecord) => {
      await deleteBookFromDeviceVault(book.id);
      setBooks((prev) => {
        const next = prev.filter((b) => b.id !== book.id);
        saveLocalBooks(next);
        return next;
      });
      if (isCloudActive && uid) {
        await deleteCloudBook(uid, book.id);
      }
      await refreshVaultStats();
      haptic.warning();
      showToast(`Removed "${book.title}"`);
    },
    [isCloudActive, refreshVaultStats, showToast, uid]
  );

  const updateDailyGoal = useCallback(
    async (minutes: number) => {
      setPrefs((prev) => {
        const next = { ...prev, dailyGoalMinutes: minutes };
        saveLocalPrefs(next);
        return next;
      });
      if (isCloudActive && uid) {
        await updateCloudUserPrefs(uid, { dailyGoalMinutes: minutes });
      }
      haptic.success();
      showToast(`Daily goal set to ${minutes}m`);
    },
    [isCloudActive, showToast, uid]
  );

  const updateWpmPreference = useCallback(
    (nextWpm: number) => {
      setPrefs((prev) => {
        const next = { ...prev, defaultWpm: nextWpm };
        saveLocalPrefs(next);
        return next;
      });
      if (isCloudActive && uid) {
        void updateCloudUserPrefs(uid, { defaultWpm: nextWpm }).catch((err) => {
          console.error('Failed to sync WPM preference:', err);
        });
      }
    },
    [isCloudActive, uid]
  );

  const updateDynamicWpm = useCallback((nextDynamicWpm: boolean) => {
    setPrefs((prev) => {
      const next = { ...prev, dynamicWpm: nextDynamicWpm };
      saveLocalPrefs(next);
      return next;
    });
  }, []);

  const updateSmartPauses = useCallback((nextSmartPauses: boolean) => {
    setPrefs((prev) => {
      const next = { ...prev, smartPauses: nextSmartPauses };
      saveLocalPrefs(next);
      return next;
    });
  }, []);

  const updateDefaultReaderMode = useCallback((mode: ReaderMode) => {
    haptic.selection();
    setPrefs((prev) => {
      const next = { ...prev, defaultReaderMode: mode };
      saveLocalPrefs(next);
      return next;
    });
  }, []);

  const updateDefaultFontSizeLevel = useCallback((level: FontSizeLevel) => {
    haptic.selection();
    setPrefs((prev) => {
      const next = { ...prev, defaultFontSizeLevel: level };
      saveLocalPrefs(next);
      return next;
    });
  }, []);

  const updateDefaultFontFamily = useCallback((fontFamily: ReaderFontFamily) => {
    haptic.selection();
    setPrefs((prev) => {
      const next = { ...prev, defaultFontFamily: fontFamily };
      saveLocalPrefs(next);
      return next;
    });
  }, []);

  const uploadCustomFont = useCallback(
    async (file: File): Promise<CustomFontInfo> => {
      const installed = await installCustomFontFile(file);
      setCustomFont(installed);
      setCustomFontVersion((v) => v + 1);
      setPrefs((prev) => {
        const next = { ...prev, defaultFontFamily: 'custom' as const };
        saveLocalPrefs(next);
        return next;
      });
      haptic.success();
      showToast(`Custom font "${installed.name}" enabled`);
      return installed;
    },
    [showToast]
  );

  const clearCustomFont = useCallback(async () => {
    await removeCustomFont();
    setCustomFont(null);
    setCustomFontVersion((v) => v + 1);
    setPrefs((prev) => {
      if (prev.defaultFontFamily !== 'custom') return prev;
      const next = { ...prev, defaultFontFamily: 'serif' as const };
      saveLocalPrefs(next);
      return next;
    });
    haptic.selection();
    showToast('Custom font removed');
  }, [showToast]);

  const updateDefaultLibrarySort = useCallback((sort: LibrarySortOption) => {
    haptic.selection();
    setPrefs((prev) => {
      const next = { ...prev, defaultLibrarySort: sort };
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

  const updateCustomTheme = useCallback(
    (colors: CustomThemeColors, activateCustom = false) => {
      const safe = sanitizeCustomTheme(colors);
      setPrefs((prev) => {
        const next = {
          ...prev,
          customTheme: safe,
          theme: activateCustom ? ('custom' as const) : prev.theme,
        };
        saveLocalPrefs(next);
        return next;
      });
    },
    []
  );

  const resetDefaultPrefs = useCallback(async () => {
    const fresh = {
      ...DEFAULT_LOCAL_PREFS,
      customTheme: { ...DEFAULT_LOCAL_PREFS.customTheme },
    };
    setPrefs(fresh);
    saveLocalPrefs(fresh);
    if (isCloudActive && uid) {
      await updateCloudUserPrefs(uid, {
        dailyGoalMinutes: fresh.dailyGoalMinutes,
        defaultWpm: fresh.defaultWpm,
      });
    }
    haptic.success();
    showToast('Settings reset to defaults');
  }, [isCloudActive, showToast, uid]);

  const updateAutoSync = useCallback((enabled: boolean) => {
    haptic.selection();
    setPrefs((prev) => {
      const next = { ...prev, autoSync: enabled };
      saveLocalPrefs(next);
      return next;
    });
    if (enabled) {
      // Allow auto-sync to push any local changes made while auto-sync was paused
      autoSyncedUidRef.current = null;
    }
    showToast(enabled ? 'Auto sync enabled' : 'Auto sync paused');
  }, [showToast]);

  /**
   * Pushes any unsynced local books/sessions/reviews/favorites up to Firestore.
   * Called automatically when Auto Sync is enabled (once per sign-in / reconnect) or manually by the user.
   */
  const syncLocalDataToCloud = useCallback(
    async (options?: { silentIfUpToDate?: boolean }) => {
      if (!isCloudConnected || !uid || !user || syncingRef.current) return;
      syncingRef.current = true;
      setSyncingLocal(true);
      try {
        const snap = preSignInLocalRef.current;
        const localBooks = snap.books.length > 0 ? snap.books : loadLocalBooks();
        const localSessions = snap.sessions.length > 0 ? snap.sessions : loadLocalSessions();
        const localReviews = snap.reviews.length > 0 ? snap.reviews : loadLocalReviews();
        const localShared =
          snap.sharedFavorites.length > 0 ? snap.sharedFavorites : loadLocalSharedFavorites();

        const cloudBookIds = cloudIdsRef.current.books;
        const cloudSessionIds = cloudIdsRef.current.sessions;
        const cloudReviewIds = cloudIdsRef.current.reviews;
        const cloudSharedIds = cloudIdsRef.current.sharedFavorites;

        let uploadedBooks = 0;
        let uploadedOther = 0;

        for (const b of localBooks) {
          if (cloudBookIds.has(b.id)) continue;
          const chs = await loadChaptersFromDeviceVault(b.id);
          await createCloudBook(uid, b, chs ?? undefined);
          uploadedBooks += 1;
        }

        for (const update of pendingProgressRef.current.values()) {
          if (cloudBookIds.has(update.bookId)) {
            await updateCloudBookProgress(uid, update);
            uploadedOther += 1;
          }
        }
        pendingProgressRef.current.clear();

        for (const s of localSessions) {
          if (cloudSessionIds.has(s.id)) continue;
          await createCloudSession(uid, s);
          uploadedOther += 1;
        }

        const allBooksById = new Map([...localBooks, ...booksRef.current].map((b) => [b.id, b]));
        for (const r of localReviews) {
          if (cloudReviewIds.has(r.id)) continue;
          const book = allBooksById.get(r.bookId);
          if (!book) continue;
          await saveCloudReview(user, {
            id: r.id,
            isEdit: false,
            book,
            rating: r.rating,
            headline: r.headline,
            body: r.body,
            favoriteQuote: r.favoriteQuote,
            isPublic: r.isPublic,
          });
          uploadedOther += 1;
        }

        for (const item of localShared) {
          if (cloudSharedIds.has(item.id)) continue;
          const book = allBooksById.get(item.bookId);
          if (!book) continue;
          await saveCloudSharedFavorite(user, book, item.note, {
            shareId: item.id,
            isEdit: false,
          });
          uploadedOther += 1;
        }

        preSignInLocalRef.current = {
          books: [],
          sessions: [],
          reviews: [],
          sharedFavorites: [],
        };
        setUnsyncedLocalCount(0);

        if (uploadedBooks > 0 || uploadedOther > 0) {
          haptic.success();
          showToast(
            uploadedBooks > 0
              ? `Auto-synced ${uploadedBooks} ${uploadedBooks === 1 ? 'book' : 'books'} to cloud`
              : 'Synced local activity to cloud'
          );
        } else if (!options?.silentIfUpToDate) {
          haptic.success();
          showToast('Cloud library is up to date');
        }
      } catch (err) {
        console.error('Failed to sync local library to Firestore:', err);
        if (!options?.silentIfUpToDate) {
          showToast('Could not complete cloud sync right now');
        }
      } finally {
        syncingRef.current = false;
        setSyncingLocal(false);
      }
    },
    [isCloudConnected, showToast, uid, user]
  );

  // Automatic background sync once initial Firestore snapshot arrives (never writes inside onSnapshot)
  useEffect(() => {
    if (!isCloudActive || !cloudBooksLoaded || !uid) return;
    if (autoSyncedUidRef.current === uid) return;

    const snap = preSignInLocalRef.current;
    const hasPendingSnapshot =
      snap.books.length > 0 ||
      snap.sessions.length > 0 ||
      snap.reviews.length > 0 ||
      snap.sharedFavorites.length > 0 ||
      pendingProgressRef.current.size > 0;

    autoSyncedUidRef.current = uid;
    if (hasPendingSnapshot) {
      void syncLocalDataToCloud({ silentIfUpToDate: true });
    }
  }, [cloudBooksLoaded, isCloudActive, syncLocalDataToCloud, uid]);

  // Re-sync automatically when device reconnects to the internet while Auto Sync is enabled
  useEffect(() => {
    if (!isCloudActive || !uid) return;
    const handleOnline = () => {
      const snap = preSignInLocalRef.current;
      const hasPending =
        snap.books.length > 0 ||
        snap.sessions.length > 0 ||
        snap.reviews.length > 0 ||
        snap.sharedFavorites.length > 0 ||
        pendingProgressRef.current.size > 0;
      if (hasPending) {
        void syncLocalDataToCloud({ silentIfUpToDate: true });
      }
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [isCloudActive, syncLocalDataToCloud, uid]);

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

      // Push restored backup records to Firestore if signed in
      if (isCloudActive && uid && user) {
        const cloudBookIds = new Set(booksRef.current.map((b) => b.id));
        const cloudSessionIds = new Set(sessionsRef.current.map((s) => s.id));
        const cloudReviewIds = new Set(reviewsRef.current.map((r) => r.id));
        const cloudSharedIds = new Set(sharedRef.current.map((s) => s.id));

        for (const b of restored.books) {
          if (cloudBookIds.has(b.id)) continue;
          const chs = await loadChaptersFromDeviceVault(b.id);
          await createCloudBook(uid, b, chs ?? undefined);
        }

        for (const s of restored.sessions) {
          if (cloudSessionIds.has(s.id)) continue;
          await createCloudSession(uid, s);
        }

        const restoredBooksById = new Map(restored.books.map((b) => [b.id, b]));
        for (const r of restored.reviews) {
          if (cloudReviewIds.has(r.id)) continue;
          const book = restoredBooksById.get(r.bookId);
          if (!book) continue;
          await saveCloudReview(user, {
            id: r.id,
            isEdit: false,
            book,
            rating: r.rating,
            headline: r.headline,
            body: r.body,
            favoriteQuote: r.favoriteQuote,
            isPublic: r.isPublic,
          });
        }

        for (const item of restored.sharedFavorites) {
          if (cloudSharedIds.has(item.id)) continue;
          const book = restoredBooksById.get(item.bookId);
          if (!book) continue;
          await saveCloudSharedFavorite(user, book, item.note, {
            shareId: item.id,
            isEdit: false,
          });
        }
      }

      await refreshVaultStats();
      haptic.success();
      showToast(mode === 'replace' ? 'Library restored' : 'Backup merged');
      return restored.importedCounts;
    },
    [isCloudActive, refreshVaultStats, showToast, uid, user]
  );

  /**
   * Refreshes the application's local database (localStorage + IndexedDB) and, when signed in,
   * re-hydrates fresh records directly from Firestore server. Invoked automatically on Critical updates.
   */
  const refreshDatabaseForCriticalUpdate = useCallback(async (): Promise<void> => {
    if (isCloudConnected && uid && user) {
      // 1. Flush any unsynced local mutations first so user reading progress isn't lost
      try {
        await syncLocalDataToCloud({ silentIfUpToDate: true });
      } catch {
        // Proceed with server refresh even if flush encountered a partial error
      }

      // 2. Fetch fresh authoritative state directly from Firestore server
      try {
        const fresh = await fetchFreshCloudSnapshot(uid);
        clearCachedLibraryTables();

        setBooks(fresh.books);
        setSessions(fresh.sessions);
        setReviews(fresh.reviews);
        setSharedFavorites(fresh.sharedFavorites);

        saveLocalBooks(fresh.books);
        saveLocalSessions(fresh.sessions);
        saveLocalReviews(fresh.reviews);
        saveLocalSharedFavorites(fresh.sharedFavorites);

        if (fresh.prefs) {
          setPrefs((prev) => {
            const next = {
              ...prev,
              dailyGoalMinutes: fresh.prefs!.dailyGoalMinutes,
              defaultWpm: fresh.prefs!.defaultWpm,
            };
            saveLocalPrefs(next);
            return next;
          });
        }

        const validBookIds = new Set(fresh.books.map((b) => b.id));
        const cloudBookIds = new Set(
          fresh.books.filter((b) => b.storageType === 'cloud').map((b) => b.id)
        );
        await refreshDeviceVaultIntegrity(validBookIds, {
          purgeCloudChapters: true,
          cloudBookIds,
        });
        await refreshVaultStats();
        return;
      } catch (err) {
        console.error('Cloud database refresh fell back to local revalidation:', err);
      }
    }

    // Offline or local-only mode: re-sanitize localStorage tables and refresh IndexedDB vault
    const validated = revalidateLocalDatabase();
    setBooks(validated.books);
    setSessions(validated.sessions);
    setReviews(validated.reviews);
    setSharedFavorites(validated.sharedFavorites);
    setPrefs(validated.prefs);
    await refreshDeviceVaultIntegrity(new Set(validated.books.map((b) => b.id)));
    await refreshVaultStats();
  }, [isCloudConnected, refreshVaultStats, syncLocalDataToCloud, uid, user]);

  return {
    // Domain State
    books,
    booksRef,
    sessions,
    reviews,
    sharedFavorites,
    prefs,
    customFont,
    customFontVersion,
    deviceVaultStats,
    toast,
    isCloudActive,
    syncingLocal,
    unsyncedLocalCount,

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
    reindexBookChapters,
    deleteBook,
    updateDailyGoal,
    updateWpmPreference,
    updateDynamicWpm,
    updateSmartPauses,
    updateDefaultReaderMode,
    updateDefaultFontSizeLevel,
    updateDefaultFontFamily,
    uploadCustomFont,
    clearCustomFont,
    updateDefaultLibrarySort,
    updateTheme,
    updateCustomTheme,
    updateAutoSync,
    resetDefaultPrefs,
    syncLocalDataToCloud,
    refreshDatabaseForCriticalUpdate,
    exportJsonBackup,
    importJsonBackup,
  };
}
