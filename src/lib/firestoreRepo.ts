import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  clampString,
  getLocalDateKey,
  sanitizeId,
  SCHEMA_LIMITS,
  type BookChapter,
  type BookRecord,
  type BookReview,
  type BookStatus,
  type ReadingSession,
  type SharedFavorite,
} from '../types/library';

function toMillis(value: unknown, fallback = Date.now()): number {
  if (value instanceof Timestamp) return value.toMillis();
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value && typeof (value as { toMillis?: () => number }).toMillis === 'function') {
    return (value as { toMillis: () => number }).toMillis();
  }
  return fallback;
}

function clampNum(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function safeDisplayName(user: User): string {
  const raw = user.displayName?.trim() || user.email?.split('@')[0] || 'Reader';
  return clampString(raw, SCHEMA_LIMITS.DISPLAY_NAME_MAX) || 'Reader';
}

/**
 * Checks whether a book's chapters fit safely within Firestore rules & document limits.
 * Limits from firestore.rules: <= 500 chapters, content 1..350000 chars, wordCount 0..100000.
 */
export function canStoreChaptersInCloud(chapters: BookChapter[]): boolean {
  if (chapters.length === 0 || chapters.length > 500) return false;
  let totalChars = 0;
  for (const ch of chapters) {
    if (!ch.content || ch.content.length > SCHEMA_LIMITS.CHAPTER_CONTENT_MAX) return false;
    if (ch.wordCount > 100000) return false;
    totalChars += ch.content.length;
  }
  // Keep single book cloud payload under ~18M chars for fast sync and quota efficiency
  return totalChars <= 18_000_000;
}

export interface CloudUserProfilePrefs {
  dailyGoalMinutes: number;
  defaultWpm: number;
}

/**
 * Ensures /users/{uid} exists (required by firestore.rules parent-existence invariants)
 * and returns the stored profile reading preferences.
 */
export async function ensureUserProfile(
  user: User,
  fallbackPrefs: CloudUserProfilePrefs
): Promise<CloudUserProfilePrefs> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      return {
        dailyGoalMinutes:
          typeof data.dailyGoalMinutes === 'number'
            ? clampNum(data.dailyGoalMinutes, SCHEMA_LIMITS.DAILY_GOAL_MIN, SCHEMA_LIMITS.DAILY_GOAL_MAX)
            : fallbackPrefs.dailyGoalMinutes,
        defaultWpm:
          typeof data.defaultWpm === 'number'
            ? clampNum(data.defaultWpm, SCHEMA_LIMITS.WPM_MIN, SCHEMA_LIMITS.WPM_MAX)
            : fallbackPrefs.defaultWpm,
      };
    }

    const payload: Record<string, unknown> = {
      uid: user.uid,
      displayName: safeDisplayName(user),
      dailyGoalMinutes: clampNum(
        fallbackPrefs.dailyGoalMinutes,
        SCHEMA_LIMITS.DAILY_GOAL_MIN,
        SCHEMA_LIMITS.DAILY_GOAL_MAX
      ),
      defaultWpm: clampNum(fallbackPrefs.defaultWpm, SCHEMA_LIMITS.WPM_MIN, SCHEMA_LIMITS.WPM_MAX),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    const photo = user.photoURL?.trim();
    if (photo && photo.length <= SCHEMA_LIMITS.PHOTO_URL_MAX) {
      payload.photoURL = photo;
    }

    await setDoc(ref, payload);
    return {
      dailyGoalMinutes: payload.dailyGoalMinutes as number,
      defaultWpm: payload.defaultWpm as number,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateCloudUserPrefs(
  uid: string,
  patch: Partial<CloudUserProfilePrefs>
): Promise<void> {
  const path = `users/${uid}`;
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (typeof patch.dailyGoalMinutes === 'number') {
    payload.dailyGoalMinutes = clampNum(
      patch.dailyGoalMinutes,
      SCHEMA_LIMITS.DAILY_GOAL_MIN,
      SCHEMA_LIMITS.DAILY_GOAL_MAX
    );
  }
  if (typeof patch.defaultWpm === 'number') {
    payload.defaultWpm = clampNum(patch.defaultWpm, SCHEMA_LIMITS.WPM_MIN, SCHEMA_LIMITS.WPM_MAX);
  }
  try {
    await updateDoc(doc(db, 'users', uid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeUserBooks(
  uid: string,
  onData: (books: BookRecord[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `users/${uid}/books`;
  const q = query(collection(db, 'users', uid, 'books'), where('ownerId', '==', uid), limit(100));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: BookRecord[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          ownerId: String(data.ownerId || uid),
          title: String(data.title || 'Untitled Book'),
          author: String(data.author || 'Unknown Author'),
          genre: String(data.genre || 'Fiction'),
          description: String(data.description || ''),
          coverUrl: String(data.coverUrl || ''),
          storageType: data.storageType === 'cloud' ? 'cloud' : 'device',
          totalWords: Number(data.totalWords || 0),
          totalChapters: Number(data.totalChapters || 1),
          currentChapterIndex: Number(data.currentChapterIndex || 0),
          currentWordIndex: Number(data.currentWordIndex || 0),
          progressPercent: Number(data.progressPercent || 0),
          status:
            data.status === 'reading' || data.status === 'completed' || data.status === 'unread'
              ? data.status
              : 'unread',
          isFavorite: Boolean(data.isFavorite),
          isShared: Boolean(data.isShared),
          rating: Number(data.rating || 0),
          createdAt: toMillis(data.createdAt),
          updatedAt: toMillis(data.updatedAt),
        };
      });
      items.sort((a, b) => b.updatedAt - a.updatedAt);
      onData(items);
    },
    (error) => {
      if (onError) onError(error);
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeUserSessions(
  uid: string,
  onData: (sessions: ReadingSession[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `users/${uid}/sessions`;
  const q = query(
    collection(db, 'users', uid, 'sessions'),
    where('ownerId', '==', uid),
    limit(300)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: ReadingSession[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          ownerId: String(data.ownerId || uid),
          bookId: String(data.bookId || ''),
          bookTitle: String(data.bookTitle || 'Untitled Book'),
          genre: String(data.genre || 'Fiction'),
          mode:
            data.mode === 'rsvp' || data.mode === 'sentence' || data.mode === 'page'
              ? data.mode
              : 'rsvp',
          wordsRead: Number(data.wordsRead || 0),
          durationSeconds: Number(data.durationSeconds || 1),
          wpm: Number(data.wpm || 300),
          dateKey: String(data.dateKey || getLocalDateKey()),
          createdAt: toMillis(data.createdAt),
        };
      });
      items.sort((a, b) => b.createdAt - a.createdAt);
      onData(items);
    },
    (error) => {
      if (onError) onError(error);
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeUserReviews(
  uid: string,
  onData: (reviews: BookReview[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = 'reviews';
  const q = query(collection(db, 'reviews'), where('authorId', '==', uid), limit(100));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: BookReview[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          authorId: String(data.authorId || uid),
          authorName: String(data.authorName || 'You'),
          bookId: String(data.bookId || ''),
          bookTitle: String(data.bookTitle || 'Untitled Book'),
          bookAuthor: String(data.bookAuthor || 'Unknown Author'),
          bookGenre: String(data.bookGenre || 'Fiction'),
          coverUrl: String(data.coverUrl || ''),
          rating: Number(data.rating || 5),
          headline: String(data.headline || ''),
          body: String(data.body || ''),
          favoriteQuote: String(data.favoriteQuote || ''),
          isPublic: Boolean(data.isPublic),
          createdAt: toMillis(data.createdAt),
          updatedAt: toMillis(data.updatedAt),
        };
      });
      items.sort((a, b) => b.updatedAt - a.updatedAt);
      onData(items);
    },
    (error) => {
      if (onError) onError(error);
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeUserSharedFavorites(
  uid: string,
  onData: (items: SharedFavorite[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = 'sharedFavorites';
  const q = query(collection(db, 'sharedFavorites'), where('sharerId', '==', uid), limit(100));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: SharedFavorite[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          sharerId: String(data.sharerId || uid),
          sharerName: String(data.sharerName || 'You'),
          bookId: String(data.bookId || ''),
          bookTitle: String(data.bookTitle || 'Untitled Book'),
          bookAuthor: String(data.bookAuthor || 'Unknown Author'),
          bookGenre: String(data.bookGenre || 'Fiction'),
          coverUrl: String(data.coverUrl || ''),
          note: String(data.note || ''),
          rating: Number(data.rating || 0),
          isPublic: true,
          createdAt: toMillis(data.createdAt),
          updatedAt: toMillis(data.updatedAt),
        };
      });
      items.sort((a, b) => b.updatedAt - a.updatedAt);
      onData(items);
    },
    (error) => {
      if (onError) onError(error);
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function createCloudBook(
  uid: string,
  book: BookRecord,
  chapters?: BookChapter[]
): Promise<'cloud' | 'device'> {
  const safeBookId = sanitizeId(book.id);
  const uploadChapters = Boolean(chapters && canStoreChaptersInCloud(chapters));
  const storageType: 'cloud' | 'device' = uploadChapters ? 'cloud' : 'device';
  const path = `users/${uid}/books/${safeBookId}`;

  const safeCoverUrl =
    book.coverUrl.length <= SCHEMA_LIMITS.COVER_URL_MAX ? book.coverUrl : '';

  const payload = {
    id: safeBookId,
    ownerId: uid,
    title: clampString(book.title, SCHEMA_LIMITS.TITLE_MAX) || 'Untitled Book',
    author: clampString(book.author, SCHEMA_LIMITS.AUTHOR_MAX) || 'Unknown Author',
    genre: clampString(book.genre, SCHEMA_LIMITS.GENRE_MAX) || 'Fiction',
    description: clampString(book.description, SCHEMA_LIMITS.DESCRIPTION_MAX),
    coverUrl: safeCoverUrl,
    storageType,
    totalWords: clampNum(book.totalWords, 0, 5_000_000),
    totalChapters: clampNum(book.totalChapters, 1, 500),
    currentChapterIndex: clampNum(book.currentChapterIndex, 0, 500),
    currentWordIndex: clampNum(book.currentWordIndex, 0, 5_000_000),
    progressPercent: clampNum(book.progressPercent, 0, 100),
    status: book.status,
    isFavorite: Boolean(book.isFavorite),
    isShared: Boolean(book.isShared),
    rating: clampNum(book.rating, 0, 5),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    // Commit parent book first so chapter rule exists(/users/{uid}/books/{bookId}) passes
    await setDoc(doc(db, 'users', uid, 'books', safeBookId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  if (uploadChapters && chapters) {
    const chaptersPath = `users/${uid}/books/${safeBookId}/chapters`;
    try {
      const BATCH_SIZE = 15;
      for (let i = 0; i < chapters.length; i += BATCH_SIZE) {
        const batch = writeBatch(db);
        const slice = chapters.slice(i, i + BATCH_SIZE);
        for (const ch of slice) {
          const safeChId = sanitizeId(ch.id || `ch_${ch.chapterIndex}`);
          const chRef = doc(db, 'users', uid, 'books', safeBookId, 'chapters', safeChId);
          batch.set(chRef, {
            id: safeChId,
            ownerId: uid,
            bookId: safeBookId,
            chapterIndex: clampNum(ch.chapterIndex, 0, 500),
            title: clampString(ch.title, SCHEMA_LIMITS.TITLE_MAX) || `Chapter ${ch.chapterIndex + 1}`,
            content: ch.content.slice(0, SCHEMA_LIMITS.CHAPTER_CONTENT_MAX),
            wordCount: clampNum(ch.wordCount, 0, 100_000),
            createdAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, chaptersPath);
    }
  }

  return storageType;
}

export async function loadChaptersFromCloud(
  uid: string,
  bookId: string
): Promise<BookChapter[]> {
  const safeBookId = sanitizeId(bookId);
  const path = `users/${uid}/books/${safeBookId}/chapters`;
  try {
    const q = query(
      collection(db, 'users', uid, 'books', safeBookId, 'chapters'),
      where('ownerId', '==', uid),
      limit(500)
    );
    const snap = await getDocs(q);
    const list: BookChapter[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id || d.id),
        bookId: String(data.bookId || safeBookId),
        chapterIndex: Number(data.chapterIndex || 0),
        title: String(data.title || 'Chapter'),
        content: String(data.content || ''),
        wordCount: Number(data.wordCount || 0),
      };
    });
    list.sort((a, b) => a.chapterIndex - b.chapterIndex);
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateCloudBookProgress(
  uid: string,
  update: {
    bookId: string;
    currentChapterIndex: number;
    currentWordIndex: number;
    progressPercent: number;
    status: BookStatus;
  }
): Promise<void> {
  const safeBookId = sanitizeId(update.bookId);
  const path = `users/${uid}/books/${safeBookId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'books', safeBookId), {
      currentChapterIndex: clampNum(update.currentChapterIndex, 0, 500),
      currentWordIndex: clampNum(update.currentWordIndex, 0, 5_000_000),
      progressPercent: clampNum(update.progressPercent, 0, 100),
      status: update.status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateCloudBookSocial(
  uid: string,
  bookId: string,
  patch: { isFavorite?: boolean; isShared?: boolean; rating?: number }
): Promise<void> {
  const safeBookId = sanitizeId(bookId);
  const path = `users/${uid}/books/${safeBookId}`;
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (typeof patch.isFavorite === 'boolean') payload.isFavorite = patch.isFavorite;
  if (typeof patch.isShared === 'boolean') payload.isShared = patch.isShared;
  if (typeof patch.rating === 'number') payload.rating = clampNum(patch.rating, 0, 5);

  try {
    await updateDoc(doc(db, 'users', uid, 'books', safeBookId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCloudBook(uid: string, bookId: string): Promise<void> {
  const safeBookId = sanitizeId(bookId);
  const chaptersPath = `users/${uid}/books/${safeBookId}/chapters`;
  try {
    const chQuery = query(
      collection(db, 'users', uid, 'books', safeBookId, 'chapters'),
      where('ownerId', '==', uid),
      limit(500)
    );
    const snap = await getDocs(chQuery);
    if (!snap.empty) {
      const BATCH_SIZE = 200;
      for (let i = 0; i < snap.docs.length; i += BATCH_SIZE) {
        const batch = writeBatch(db);
        for (const d of snap.docs.slice(i, i + BATCH_SIZE)) {
          batch.delete(d.ref);
        }
        await batch.commit();
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, chaptersPath);
  }

  const bookPath = `users/${uid}/books/${safeBookId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'books', safeBookId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, bookPath);
  }
}

/**
 * Replaces a cloud book's chapter documents (e.g. after re-indexing chapter names from EPUB TOC)
 * while strictly adhering to firestore.rules (chapters are create/delete only; book metadata updates allowed keys).
 */
export async function replaceCloudBookChapters(
  uid: string,
  bookId: string,
  chapters: BookChapter[],
  totalWords: number
): Promise<'cloud' | 'device'> {
  const safeBookId = sanitizeId(bookId);
  const chaptersPath = `users/${uid}/books/${safeBookId}/chapters`;
  const uploadChapters = canStoreChaptersInCloud(chapters);
  const storageType: 'cloud' | 'device' = uploadChapters ? 'cloud' : 'device';

  // 1. Delete existing cloud chapter docs
  try {
    const chQuery = query(
      collection(db, 'users', uid, 'books', safeBookId, 'chapters'),
      where('ownerId', '==', uid),
      limit(500)
    );
    const snap = await getDocs(chQuery);
    if (!snap.empty) {
      const BATCH_SIZE = 200;
      for (let i = 0; i < snap.docs.length; i += BATCH_SIZE) {
        const batch = writeBatch(db);
        for (const d of snap.docs.slice(i, i + BATCH_SIZE)) {
          batch.delete(d.ref);
        }
        await batch.commit();
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, chaptersPath);
  }

  // 2. Upload refreshed chapter docs if within cloud payload bounds
  if (uploadChapters) {
    try {
      const BATCH_SIZE = 15;
      for (let i = 0; i < chapters.length; i += BATCH_SIZE) {
        const batch = writeBatch(db);
        const slice = chapters.slice(i, i + BATCH_SIZE);
        for (const ch of slice) {
          const safeChId = sanitizeId(ch.id || `ch_${ch.chapterIndex}`);
          const chRef = doc(db, 'users', uid, 'books', safeBookId, 'chapters', safeChId);
          batch.set(chRef, {
            id: safeChId,
            ownerId: uid,
            bookId: safeBookId,
            chapterIndex: clampNum(ch.chapterIndex, 0, 500),
            title:
              clampString(ch.title, SCHEMA_LIMITS.TITLE_MAX) || `Chapter ${ch.chapterIndex + 1}`,
            content: ch.content.slice(0, SCHEMA_LIMITS.CHAPTER_CONTENT_MAX),
            wordCount: clampNum(ch.wordCount, 0, 100_000),
            createdAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, chaptersPath);
    }
  }

  // 3. Update parent book's totalChapters, totalWords, and storageType (matches rule allowedKeys)
  const bookPath = `users/${uid}/books/${safeBookId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'books', safeBookId), {
      storageType,
      totalWords: clampNum(totalWords, 0, 5_000_000),
      totalChapters: clampNum(chapters.length, 1, 500),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, bookPath);
  }

  return storageType;
}

export async function createCloudSession(uid: string, session: ReadingSession): Promise<void> {
  const safeSessionId = sanitizeId(session.id);
  const path = `users/${uid}/sessions/${safeSessionId}`;
  const safeDateKey = /^\d{4}-\d{2}-\d{2}$/.test(session.dateKey)
    ? session.dateKey
    : getLocalDateKey();

  try {
    await setDoc(doc(db, 'users', uid, 'sessions', safeSessionId), {
      id: safeSessionId,
      ownerId: uid,
      bookId: sanitizeId(session.bookId),
      bookTitle: clampString(session.bookTitle, SCHEMA_LIMITS.TITLE_MAX) || 'Untitled Book',
      genre: clampString(session.genre, SCHEMA_LIMITS.GENRE_MAX) || 'Fiction',
      mode: session.mode,
      wordsRead: clampNum(session.wordsRead, 1, 500_000),
      durationSeconds: clampNum(session.durationSeconds, 1, 86_400),
      wpm: clampNum(session.wpm, 30, 1500),
      dateKey: safeDateKey,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function saveCloudReview(
  user: User,
  input: {
    id: string;
    isEdit: boolean;
    book: BookRecord;
    rating: number;
    headline: string;
    body: string;
    favoriteQuote: string;
    isPublic?: boolean;
  }
): Promise<void> {
  const safeReviewId = sanitizeId(input.id);
  const path = `reviews/${safeReviewId}`;
  const ref = doc(db, 'reviews', safeReviewId);
  const authorName = safeDisplayName(user);
  const rating = clampNum(input.rating, 1, 5);
  const headline = clampString(input.headline, SCHEMA_LIMITS.REVIEW_HEADLINE_MAX) || 'Review';
  const body = clampString(input.body, SCHEMA_LIMITS.REVIEW_BODY_MAX) || ' ';
  const favoriteQuote = clampString(input.favoriteQuote, SCHEMA_LIMITS.QUOTE_MAX);
  const isPublic = Boolean(input.isPublic);

  try {
    if (input.isEdit) {
      await updateDoc(ref, {
        authorName,
        rating,
        headline,
        body,
        favoriteQuote,
        isPublic,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: safeReviewId,
        authorId: user.uid,
        authorName,
        bookId: sanitizeId(input.book.id),
        bookTitle: clampString(input.book.title, SCHEMA_LIMITS.TITLE_MAX) || 'Untitled Book',
        bookAuthor: clampString(input.book.author, SCHEMA_LIMITS.AUTHOR_MAX) || 'Unknown Author',
        bookGenre: clampString(input.book.genre, SCHEMA_LIMITS.GENRE_MAX) || 'Fiction',
        coverUrl:
          input.book.coverUrl.length <= SCHEMA_LIMITS.COVER_URL_MAX ? input.book.coverUrl : '',
        rating,
        headline,
        body,
        favoriteQuote,
        isPublic,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, input.isEdit ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteCloudReview(reviewId: string): Promise<void> {
  const safeId = sanitizeId(reviewId);
  const path = `reviews/${safeId}`;
  try {
    await deleteDoc(doc(db, 'reviews', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveCloudSharedFavorite(
  user: User,
  book: BookRecord,
  note: string,
  options: { shareId: string; isEdit: boolean }
): Promise<string> {
  const safeBookId = sanitizeId(book.id);
  const shareId = sanitizeId(options.shareId);
  const path = `sharedFavorites/${shareId}`;
  const ref = doc(db, 'sharedFavorites', shareId);
  const sharerName = safeDisplayName(user);
  const safeNote = clampString(note, SCHEMA_LIMITS.SHARE_NOTE_MAX) || 'Recommended';
  const safeRating = clampNum(book.rating, 0, 5);

  try {
    if (options.isEdit) {
      await updateDoc(ref, {
        sharerName,
        note: safeNote,
        rating: safeRating,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: shareId,
        sharerId: user.uid,
        sharerName,
        bookId: safeBookId,
        bookTitle: clampString(book.title, SCHEMA_LIMITS.TITLE_MAX) || 'Untitled Book',
        bookAuthor: clampString(book.author, SCHEMA_LIMITS.AUTHOR_MAX) || 'Unknown Author',
        bookGenre: clampString(book.genre, SCHEMA_LIMITS.GENRE_MAX) || 'Fiction',
        coverUrl: book.coverUrl.length <= SCHEMA_LIMITS.COVER_URL_MAX ? book.coverUrl : '',
        note: safeNote,
        rating: safeRating,
        isPublic: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return shareId;
  } catch (error) {
    handleFirestoreError(error, options.isEdit ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteCloudSharedFavorite(shareId: string): Promise<void> {
  const safeId = sanitizeId(shareId);
  const path = `sharedFavorites/${safeId}`;
  try {
    await deleteDoc(doc(db, 'sharedFavorites', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface FreshCloudSnapshot {
  prefs: CloudUserProfilePrefs | null;
  books: BookRecord[];
  sessions: ReadingSession[];
  reviews: BookReview[];
  sharedFavorites: SharedFavorite[];
}

/**
 * Fetches a fresh server-authoritative snapshot of the signed-in user's Firestore collections
 * (bypassing local Firestore memory cache) during critical updates that require a database refresh.
 */
export async function fetchFreshCloudSnapshot(uid: string): Promise<FreshCloudSnapshot> {
  let prefs: CloudUserProfilePrefs | null = null;
  try {
    const profileSnap = await getDocFromServer(doc(db, 'users', uid));
    if (profileSnap.exists()) {
      const data = profileSnap.data();
      if (typeof data.dailyGoalMinutes === 'number' && typeof data.defaultWpm === 'number') {
        prefs = {
          dailyGoalMinutes: clampNum(
            data.dailyGoalMinutes,
            SCHEMA_LIMITS.DAILY_GOAL_MIN,
            SCHEMA_LIMITS.DAILY_GOAL_MAX
          ),
          defaultWpm: clampNum(data.defaultWpm, SCHEMA_LIMITS.WPM_MIN, SCHEMA_LIMITS.WPM_MAX),
        };
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}`);
  }

  let books: BookRecord[] = [];
  try {
    const booksSnap = await getDocsFromServer(
      query(collection(db, 'users', uid, 'books'), where('ownerId', '==', uid), limit(100))
    );
    books = booksSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          ownerId: String(data.ownerId || uid),
          title: String(data.title || 'Untitled Book'),
          author: String(data.author || 'Unknown Author'),
          genre: String(data.genre || 'Fiction'),
          description: String(data.description || ''),
          coverUrl: String(data.coverUrl || ''),
          storageType: data.storageType === 'cloud' ? ('cloud' as const) : ('device' as const),
          totalWords: Number(data.totalWords || 0),
          totalChapters: Number(data.totalChapters || 1),
          currentChapterIndex: Number(data.currentChapterIndex || 0),
          currentWordIndex: Number(data.currentWordIndex || 0),
          progressPercent: Number(data.progressPercent || 0),
          status:
            data.status === 'reading' || data.status === 'completed' || data.status === 'unread'
              ? (data.status as BookStatus)
              : ('unread' as const),
          isFavorite: Boolean(data.isFavorite),
          isShared: Boolean(data.isShared),
          rating: Number(data.rating || 0),
          createdAt: toMillis(data.createdAt),
          updatedAt: toMillis(data.updatedAt),
        };
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${uid}/books`);
  }

  let sessions: ReadingSession[] = [];
  try {
    const sessionsSnap = await getDocsFromServer(
      query(collection(db, 'users', uid, 'sessions'), where('ownerId', '==', uid), limit(300))
    );
    sessions = sessionsSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          ownerId: String(data.ownerId || uid),
          bookId: String(data.bookId || ''),
          bookTitle: String(data.bookTitle || 'Untitled Book'),
          genre: String(data.genre || 'Fiction'),
          mode:
            data.mode === 'rsvp' || data.mode === 'sentence' || data.mode === 'page'
              ? (data.mode as ReadingSession['mode'])
              : ('rsvp' as const),
          wordsRead: Number(data.wordsRead || 0),
          durationSeconds: Number(data.durationSeconds || 1),
          wpm: Number(data.wpm || 300),
          dateKey: String(data.dateKey || getLocalDateKey()),
          createdAt: toMillis(data.createdAt),
        };
      })
      .sort((a, b) => b.createdAt - a.createdAt);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${uid}/sessions`);
  }

  let reviews: BookReview[] = [];
  try {
    const reviewsSnap = await getDocsFromServer(
      query(collection(db, 'reviews'), where('authorId', '==', uid), limit(100))
    );
    reviews = reviewsSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          authorId: String(data.authorId || uid),
          authorName: String(data.authorName || 'You'),
          bookId: String(data.bookId || ''),
          bookTitle: String(data.bookTitle || 'Untitled Book'),
          bookAuthor: String(data.bookAuthor || 'Unknown Author'),
          bookGenre: String(data.bookGenre || 'Fiction'),
          coverUrl: String(data.coverUrl || ''),
          rating: Number(data.rating || 5),
          headline: String(data.headline || ''),
          body: String(data.body || ''),
          favoriteQuote: String(data.favoriteQuote || ''),
          isPublic: Boolean(data.isPublic),
          createdAt: toMillis(data.createdAt),
          updatedAt: toMillis(data.updatedAt),
        };
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'reviews');
  }

  let sharedFavorites: SharedFavorite[] = [];
  try {
    const sharedSnap = await getDocsFromServer(
      query(collection(db, 'sharedFavorites'), where('sharerId', '==', uid), limit(100))
    );
    sharedFavorites = sharedSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          sharerId: String(data.sharerId || uid),
          sharerName: String(data.sharerName || 'You'),
          bookId: String(data.bookId || ''),
          bookTitle: String(data.bookTitle || 'Untitled Book'),
          bookAuthor: String(data.bookAuthor || 'Unknown Author'),
          bookGenre: String(data.bookGenre || 'Fiction'),
          coverUrl: String(data.coverUrl || ''),
          note: String(data.note || ''),
          rating: Number(data.rating || 0),
          isPublic: true as const,
          createdAt: toMillis(data.createdAt),
          updatedAt: toMillis(data.updatedAt),
        };
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'sharedFavorites');
  }

  return { prefs, books, sessions, reviews, sharedFavorites };
}

