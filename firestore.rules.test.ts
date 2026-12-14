/**
 * Security Rules Verification Spec for Folio Firestore Rules
 * Verifies all 12 "Dirty Dozen" adversarial payloads from security_spec.md
 * against firestore.rules when executed with @firebase/rules-unit-testing.
 */

export interface DirtyDozenTestCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenTestCase[] = [
  {
    id: 1,
    name: 'Identity Spoofing on UserBook create',
    operation: 'create',
    path: '/users/alice/books/book_1',
    auth: { uid: 'bob', email_verified: true },
    payload: { id: 'book_1', ownerId: 'alice', title: 'Spoofed' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Shadow Field Injection on UserBook create',
    operation: 'create',
    path: '/users/alice/books/book_2',
    auth: { uid: 'alice', email_verified: true },
    payload: { id: 'book_2', ownerId: 'alice', title: 'Valid', isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Unverified Email Write on UserProfile',
    operation: 'create',
    path: '/users/alice',
    auth: { uid: 'alice', email_verified: false },
    payload: { uid: 'alice', displayName: 'Alice', dailyGoalMinutes: 30, defaultWpm: 300 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'ID Poisoning with invalid characters',
    operation: 'create',
    path: '/users/alice/books/bad$id!poison',
    auth: { uid: 'alice', email_verified: true },
    payload: { id: 'bad$id!poison', ownerId: 'alice', title: 'Poison' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Orphaned Chapter Write without parent Book',
    operation: 'create',
    path: '/users/alice/books/missing_book/chapters/ch_0',
    auth: { uid: 'alice', email_verified: true },
    payload: { id: 'ch_0', ownerId: 'alice', bookId: 'missing_book', chapterIndex: 0, title: 'Ch 1', content: 'Hello', wordCount: 1 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Client Timestamp Forgery on ReadingSession',
    operation: 'create',
    path: '/users/alice/sessions/sess_1',
    auth: { uid: 'alice', email_verified: true },
    payload: {
      id: 'sess_1',
      ownerId: 'alice',
      bookId: 'book_1',
      bookTitle: 'Meditations',
      genre: 'Philosophy',
      mode: 'rsvp',
      wordsRead: 400,
      durationSeconds: 60,
      wpm: 400,
      dateKey: '2026-12-08',
      createdAt: '2020-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Immutable Field Tampering on BookReview update',
    operation: 'update',
    path: '/reviews/rev_1',
    auth: { uid: 'alice', email_verified: true },
    payload: { authorId: 'bob', rating: 5 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Cross-User Private Review Read',
    operation: 'get',
    path: '/reviews/rev_private_alice',
    auth: { uid: 'bob', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Blanket Collection Scraping on /users',
    operation: 'list',
    path: '/users',
    auth: { uid: 'alice', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Value Poisoning on UserBook progress update',
    operation: 'update',
    path: '/users/alice/books/book_1',
    auth: { uid: 'alice', email_verified: true },
    payload: { progressPercent: 999, status: 'invalid_state' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Denial-of-Wallet Oversized Review Body',
    operation: 'create',
    path: '/reviews/rev_huge',
    auth: { uid: 'alice', email_verified: true },
    payload: { id: 'rev_huge', authorId: 'alice', body: 'x'.repeat(3500) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Unauthorized SharedFavorite Deletion',
    operation: 'delete',
    path: '/sharedFavorites/sf_alice',
    auth: { uid: 'bob', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
];
