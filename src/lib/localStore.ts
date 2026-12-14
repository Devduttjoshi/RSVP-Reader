import {
  isValidTheme,
  type AppTheme,
  type BookChapter,
  type BookRecord,
  type BookReview,
  type ReadingSession,
  type SharedFavorite,
} from '../types/library';
import {
  clearDeviceVault,
  exportAllChaptersFromVault,
  importChaptersToVault,
} from './indexedDbVault';

const KEYS = {
  BOOKS: 'folio_local_books_v1',
  SESSIONS: 'folio_local_sessions_v1',
  REVIEWS: 'folio_local_reviews_v1',
  SHARED: 'folio_local_shared_v1',
  PREFS: 'folio_local_prefs_v1',
};

export interface LocalPrefs {
  dailyGoalMinutes: number;
  defaultWpm: number;
  dynamicWpm: boolean;
  theme: AppTheme;
}

export interface LibraryBackupPayload {
  app: 'RSVP Reader';
  version: 1;
  exportedAt: string;
  prefs: LocalPrefs;
  books: BookRecord[];
  chaptersByBookId: Record<string, BookChapter[]>;
  sessions: ReadingSession[];
  reviews: BookReview[];
  sharedFavorites: SharedFavorite[];
}

function isLegacySampleBook(book: BookRecord): boolean {
  const storage = (book as unknown as { storageType?: string }).storageType;
  return book.id.startsWith('curated_') || storage === 'curated';
}

export function loadLocalBooks(): BookRecord[] {
  try {
    const raw = localStorage.getItem(KEYS.BOOKS);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as BookRecord[];
    if (!Array.isArray(parsed)) return [];
    const cleaned = parsed
      .filter((book) => book && typeof book.id === 'string' && !isLegacySampleBook(book))
      .map((book) => ({ ...book, storageType: 'device' as const }));
    if (cleaned.length !== parsed.length) {
      saveLocalBooks(cleaned);
    }
    return cleaned;
  } catch {
    return [];
  }
}

export function saveLocalBooks(books: BookRecord[]): void {
  try {
    localStorage.setItem(KEYS.BOOKS, JSON.stringify(books));
  } catch {
    // Ignore storage quota errors on local cache
  }
}

export function loadLocalSessions(): ReadingSession[] {
  try {
    const raw = localStorage.getItem(KEYS.SESSIONS);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ReadingSession[];
    if (!Array.isArray(parsed)) return [];
    const cleaned = parsed.filter(
      (session) =>
        session &&
        typeof session.id === 'string' &&
        !session.id.startsWith('starter_') &&
        !session.bookId?.startsWith('curated_')
    );
    if (cleaned.length !== parsed.length) {
      saveLocalSessions(cleaned);
    }
    return cleaned;
  } catch {
    return [];
  }
}

export function saveLocalSessions(sessions: ReadingSession[]): void {
  try {
    localStorage.setItem(KEYS.SESSIONS, JSON.stringify(sessions.slice(0, 500)));
  } catch {
    // ignore
  }
}

export function loadLocalReviews(): BookReview[] {
  try {
    const raw = localStorage.getItem(KEYS.REVIEWS);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as BookReview[];
    if (!Array.isArray(parsed)) return [];
    const cleaned = parsed.filter(
      (review) =>
        review &&
        typeof review.id === 'string' &&
        !review.id.startsWith('starter_') &&
        !review.bookId?.startsWith('curated_')
    );
    if (cleaned.length !== parsed.length) {
      saveLocalReviews(cleaned);
    }
    return cleaned;
  } catch {
    return [];
  }
}

export function saveLocalReviews(reviews: BookReview[]): void {
  try {
    localStorage.setItem(KEYS.REVIEWS, JSON.stringify(reviews));
  } catch {
    // ignore
  }
}

export function loadLocalSharedFavorites(): SharedFavorite[] {
  try {
    const raw = localStorage.getItem(KEYS.SHARED);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SharedFavorite[];
    if (!Array.isArray(parsed)) return [];
    const cleaned = parsed.filter(
      (item) => item && typeof item.id === 'string' && !item.bookId?.startsWith('curated_')
    );
    if (cleaned.length !== parsed.length) {
      saveLocalSharedFavorites(cleaned);
    }
    return cleaned;
  } catch {
    return [];
  }
}

export function saveLocalSharedFavorites(items: SharedFavorite[]): void {
  try {
    localStorage.setItem(KEYS.SHARED, JSON.stringify(items));
  } catch {
    // ignore
  }
}

export function loadLocalPrefs(): LocalPrefs {
  try {
    const raw = localStorage.getItem(KEYS.PREFS);
    if (!raw) return { dailyGoalMinutes: 25, defaultWpm: 320, dynamicWpm: false, theme: 'obsidian' };
    const parsed = JSON.parse(raw) as Partial<LocalPrefs>;
    return {
      dailyGoalMinutes:
        typeof parsed.dailyGoalMinutes === 'number' ? parsed.dailyGoalMinutes : 25,
      defaultWpm: typeof parsed.defaultWpm === 'number' ? parsed.defaultWpm : 320,
      dynamicWpm: typeof parsed.dynamicWpm === 'boolean' ? parsed.dynamicWpm : false,
      theme: isValidTheme(parsed.theme) ? parsed.theme : 'obsidian',
    };
  } catch {
    return { dailyGoalMinutes: 25, defaultWpm: 320, dynamicWpm: false, theme: 'obsidian' };
  }
}

export function saveLocalPrefs(prefs: LocalPrefs): void {
  try {
    localStorage.setItem(KEYS.PREFS, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

export async function exportLibraryBackup(): Promise<LibraryBackupPayload> {
  const chaptersByBookId = await exportAllChaptersFromVault();
  return {
    app: 'RSVP Reader',
    version: 1,
    exportedAt: new Date().toISOString(),
    prefs: loadLocalPrefs(),
    books: loadLocalBooks(),
    chaptersByBookId,
    sessions: loadLocalSessions(),
    reviews: loadLocalReviews(),
    sharedFavorites: loadLocalSharedFavorites(),
  };
}

function mergeById<T extends { id: string; updatedAt?: number; createdAt?: number }>(
  existing: T[],
  incoming: T[]
): T[] {
  const map = new Map<string, T>();
  for (const item of existing) {
    map.set(item.id, item);
  }
  for (const item of incoming) {
    if (!item || typeof item.id !== 'string') continue;
    const prev = map.get(item.id);
    if (!prev || (item.updatedAt ?? item.createdAt ?? 0) >= (prev.updatedAt ?? prev.createdAt ?? 0)) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values()).sort(
    (a, b) => (b.updatedAt ?? b.createdAt ?? 0) - (a.updatedAt ?? a.createdAt ?? 0)
  );
}

function toSafeFiniteInt(value: unknown, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

function sanitizeBackupCoverUrl(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 200000) return '';
  if (/^data:image\/(?:png|jpe?g|webp|gif|avif);base64,[a-z0-9+/=\s]+$/i.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' ? trimmed : '';
  } catch {
    return '';
  }
}

function sanitizeBookRecord(raw: unknown): BookRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const b = raw as Partial<BookRecord>;
  if (typeof b.id !== 'string' || !b.id.trim()) return null;
  if (isLegacySampleBook(b as BookRecord)) return null;

  const totalWords = toSafeFiniteInt(b.totalWords, 0, 0, 50_000_000);
  const currentWordIndex = toSafeFiniteInt(b.currentWordIndex, 0, 0, Math.max(0, totalWords));
  const status =
    b.status === 'unread' || b.status === 'reading' || b.status === 'completed'
      ? b.status
      : currentWordIndex > 0
        ? 'reading'
        : 'unread';
  const now = Date.now();

  return {
    id: b.id.slice(0, 128),
    ownerId: typeof b.ownerId === 'string' ? b.ownerId.slice(0, 128) : 'local_device',
    title: typeof b.title === 'string' && b.title.trim() ? b.title.trim().slice(0, 200) : 'Untitled Book',
    author: typeof b.author === 'string' && b.author.trim() ? b.author.trim().slice(0, 120) : 'Unknown Author',
    genre: typeof b.genre === 'string' && b.genre.trim() ? b.genre.trim().slice(0, 60) : 'Fiction',
    description: typeof b.description === 'string' ? b.description.trim().slice(0, 2000) : '',
    coverUrl: sanitizeBackupCoverUrl(b.coverUrl),
    storageType: 'device',
    totalWords,
    totalChapters: toSafeFiniteInt(b.totalChapters, 1, 0, 2000),
    currentChapterIndex: toSafeFiniteInt(b.currentChapterIndex, 0, 0, 2000),
    currentWordIndex,
    progressPercent: toSafeFiniteInt(b.progressPercent, 0, 0, 100),
    status,
    isFavorite: Boolean(b.isFavorite),
    isShared: Boolean(b.isShared),
    rating: toSafeFiniteInt(b.rating, 0, 0, 5),
    createdAt: toSafeFiniteInt(b.createdAt, now, 0),
    updatedAt: toSafeFiniteInt(b.updatedAt, now, 0),
  };
}

function sanitizeSession(raw: unknown): ReadingSession | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Partial<ReadingSession>;
  if (typeof s.id !== 'string' || !s.id.trim()) return null;
  const mode = s.mode === 'rsvp' || s.mode === 'sentence' || s.mode === 'page' ? s.mode : 'rsvp';
  const now = Date.now();
  return {
    id: s.id.slice(0, 128),
    ownerId: typeof s.ownerId === 'string' ? s.ownerId.slice(0, 128) : 'local_device',
    bookId: typeof s.bookId === 'string' ? s.bookId.slice(0, 128) : '',
    bookTitle: typeof s.bookTitle === 'string' ? s.bookTitle.slice(0, 200) : 'Untitled Book',
    genre: typeof s.genre === 'string' ? s.genre.slice(0, 60) : 'Fiction',
    mode,
    wordsRead: toSafeFiniteInt(s.wordsRead, 0, 0, 5_000_000),
    durationSeconds: toSafeFiniteInt(s.durationSeconds, 1, 1, 86400),
    wpm: toSafeFiniteInt(s.wpm, 300, 30, 2000),
    dateKey:
      typeof s.dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.dateKey)
        ? s.dateKey
        : new Date(now).toISOString().slice(0, 10),
    createdAt: toSafeFiniteInt(s.createdAt, now, 0),
  };
}

function sanitizeReview(raw: unknown): BookReview | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<BookReview>;
  if (typeof r.id !== 'string' || !r.id.trim()) return null;
  const now = Date.now();
  return {
    id: r.id.slice(0, 128),
    authorId: typeof r.authorId === 'string' ? r.authorId.slice(0, 128) : 'local_device',
    authorName: typeof r.authorName === 'string' ? r.authorName.slice(0, 80) : 'Reader',
    bookId: typeof r.bookId === 'string' ? r.bookId.slice(0, 128) : '',
    bookTitle: typeof r.bookTitle === 'string' ? r.bookTitle.slice(0, 200) : 'Untitled Book',
    bookAuthor: typeof r.bookAuthor === 'string' ? r.bookAuthor.slice(0, 120) : 'Unknown Author',
    bookGenre: typeof r.bookGenre === 'string' ? r.bookGenre.slice(0, 60) : 'Fiction',
    coverUrl: sanitizeBackupCoverUrl(r.coverUrl),
    rating: toSafeFiniteInt(r.rating, 5, 1, 5),
    headline: typeof r.headline === 'string' ? r.headline.slice(0, 140) : '',
    body: typeof r.body === 'string' ? r.body.slice(0, 3000) : '',
    favoriteQuote: typeof r.favoriteQuote === 'string' ? r.favoriteQuote.slice(0, 600) : '',
    isPublic: Boolean(r.isPublic),
    createdAt: toSafeFiniteInt(r.createdAt, now, 0),
    updatedAt: toSafeFiniteInt(r.updatedAt, now, 0),
  };
}

function sanitizeSharedFavorite(raw: unknown): SharedFavorite | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Partial<SharedFavorite>;
  if (typeof item.id !== 'string' || !item.id.trim()) return null;
  const now = Date.now();
  return {
    id: item.id.slice(0, 128),
    sharerId: typeof item.sharerId === 'string' ? item.sharerId.slice(0, 128) : 'local_device',
    sharerName: typeof item.sharerName === 'string' ? item.sharerName.slice(0, 80) : 'Reader',
    bookId: typeof item.bookId === 'string' ? item.bookId.slice(0, 128) : '',
    bookTitle: typeof item.bookTitle === 'string' ? item.bookTitle.slice(0, 200) : 'Untitled Book',
    bookAuthor: typeof item.bookAuthor === 'string' ? item.bookAuthor.slice(0, 120) : 'Unknown Author',
    bookGenre: typeof item.bookGenre === 'string' ? item.bookGenre.slice(0, 60) : 'Fiction',
    coverUrl: sanitizeBackupCoverUrl(item.coverUrl),
    note: typeof item.note === 'string' ? item.note.slice(0, 600) : '',
    rating: toSafeFiniteInt(item.rating, 0, 0, 5),
    isPublic: true,
    createdAt: toSafeFiniteInt(item.createdAt, now, 0),
    updatedAt: toSafeFiniteInt(item.updatedAt, now, 0),
  };
}

export async function importLibraryBackup(
  jsonText: string,
  mode: 'merge' | 'replace'
): Promise<{
  books: BookRecord[];
  sessions: ReadingSession[];
  reviews: BookReview[];
  sharedFavorites: SharedFavorite[];
  prefs: LocalPrefs;
  importedCounts: { books: number; sessions: number; reviews: number; shared: number };
}> {
  let parsed: Partial<LibraryBackupPayload>;
  try {
    parsed = JSON.parse(jsonText) as Partial<LibraryBackupPayload>;
  } catch {
    throw new Error('Could not parse JSON file. Make sure you selected a valid backup.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Backup file structure is invalid.');
  }

  const incomingBooks = Array.isArray(parsed.books)
    ? parsed.books.map(sanitizeBookRecord).filter((b): b is BookRecord => b !== null)
    : [];

  const incomingSessions = Array.isArray(parsed.sessions)
    ? parsed.sessions.map(sanitizeSession).filter((s): s is ReadingSession => s !== null)
    : [];

  const incomingReviews = Array.isArray(parsed.reviews)
    ? parsed.reviews.map(sanitizeReview).filter((r): r is BookReview => r !== null)
    : [];

  const incomingShared = Array.isArray(parsed.sharedFavorites)
    ? parsed.sharedFavorites
        .map(sanitizeSharedFavorite)
        .filter((item): item is SharedFavorite => item !== null)
    : [];

  const incomingChapters: Record<string, BookChapter[]> = {};
  if (parsed.chaptersByBookId && typeof parsed.chaptersByBookId === 'object') {
    for (const [bookId, rawChapters] of Object.entries(parsed.chaptersByBookId)) {
      if (!bookId || !Array.isArray(rawChapters)) continue;
      const validChapters = rawChapters
        .filter(
          (ch): ch is BookChapter =>
            Boolean(ch && typeof ch === 'object' && typeof ch.content === 'string')
        )
        .map((ch, idx) => ({
          id: typeof ch.id === 'string' && ch.id ? ch.id.slice(0, 128) : `${bookId}_ch_${idx}`,
          bookId,
          chapterIndex: toSafeFiniteInt(ch.chapterIndex, idx, 0, 2000),
          title:
            typeof ch.title === 'string' && ch.title.trim()
              ? ch.title.trim().slice(0, 200)
              : `Chapter ${idx + 1}`,
          content: ch.content,
          wordCount: toSafeFiniteInt(
            ch.wordCount,
            ch.content.split(/\s+/).filter(Boolean).length,
            0,
            5_000_000
          ),
        }));
      if (validChapters.length > 0) {
        incomingChapters[bookId] = validChapters;
      }
    }
  }

  if (mode === 'replace') {
    await clearDeviceVault();
  }

  if (Object.keys(incomingChapters).length > 0) {
    await importChaptersToVault(incomingChapters);
  }

  const nextBooks = mode === 'replace' ? incomingBooks : mergeById(loadLocalBooks(), incomingBooks);
  const nextSessions =
    mode === 'replace' ? incomingSessions : mergeById(loadLocalSessions(), incomingSessions);
  const nextReviews =
    mode === 'replace' ? incomingReviews : mergeById(loadLocalReviews(), incomingReviews);
  const nextShared =
    mode === 'replace'
      ? incomingShared
      : mergeById(loadLocalSharedFavorites(), incomingShared);

  const currentPrefs = loadLocalPrefs();
  const nextPrefs: LocalPrefs = {
    dailyGoalMinutes: toSafeFiniteInt(
      parsed.prefs?.dailyGoalMinutes,
      currentPrefs.dailyGoalMinutes,
      1,
      600
    ),
    defaultWpm: toSafeFiniteInt(parsed.prefs?.defaultWpm, currentPrefs.defaultWpm, 100, 900),
    dynamicWpm:
      typeof parsed.prefs?.dynamicWpm === 'boolean'
        ? parsed.prefs.dynamicWpm
        : currentPrefs.dynamicWpm,
    theme: isValidTheme(parsed.prefs?.theme) ? parsed.prefs.theme : currentPrefs.theme,
  };

  saveLocalBooks(nextBooks);
  saveLocalSessions(nextSessions);
  saveLocalReviews(nextReviews);
  saveLocalSharedFavorites(nextShared);
  saveLocalPrefs(nextPrefs);

  return {
    books: nextBooks,
    sessions: nextSessions,
    reviews: nextReviews,
    sharedFavorites: nextShared,
    prefs: nextPrefs,
    importedCounts: {
      books: incomingBooks.length,
      sessions: incomingSessions.length,
      reviews: incomingReviews.length,
      shared: incomingShared.length,
    },
  };
}
