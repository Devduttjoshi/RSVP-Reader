export type StorageType = 'cloud' | 'device';
export type BookStatus = 'unread' | 'reading' | 'completed';
export type ReaderMode = 'rsvp' | 'sentence' | 'page';
export type AppTheme = 'paper' | 'sepia' | 'dark' | 'obsidian' | 'forest' | 'custom';
export type ReaderTheme = AppTheme;
export type AppTab = 'library' | 'statistics' | 'reviews' | 'shared' | 'settings';
export type LibrarySortOption = 'recent' | 'title' | 'progress' | 'rating';
export type FontSizeLevel = 0 | 1 | 2;
export type ReaderFontFamily = 'serif' | 'sans' | 'mono' | 'custom';

export interface CustomFontInfo {
  name: string;
  fileName: string;
  sizeBytes: number;
  uploadedAt: number;
}

export const READER_FONT_OPTIONS: ReadonlyArray<{
  id: Exclude<ReaderFontFamily, 'custom'>;
  label: string;
}> = [
  { id: 'serif', label: 'Serif' },
  { id: 'sans', label: 'Sans' },
  { id: 'mono', label: 'Mono' },
];

export function isValidFontFamily(value: unknown): value is ReaderFontFamily {
  return value === 'serif' || value === 'sans' || value === 'mono' || value === 'custom';
}

export interface CustomThemeColors {
  bg: string;
  surface: string;
  surface2: string;
  border: string;
  text: string;
  muted: string;
  accent: string;
  orp: string;
}

export const DEFAULT_CUSTOM_THEME: CustomThemeColors = {
  bg: '#0C0F14',
  surface: '#151A23',
  surface2: '#1F2633',
  border: '#2B3445',
  text: '#F1F5F9',
  muted: '#94A3B8',
  accent: '#F59E0B',
  orp: '#FB7185',
};

export interface ThemeOption {
  id: Exclude<AppTheme, 'custom'>;
  label: string;
  isDark: boolean;
  swatchBg: string;
  swatchSurface: string;
  swatchAccent: string;
  themeColor: string;
}

export const THEME_OPTIONS: ThemeOption[] = [
  {
    id: 'paper',
    label: 'Paper',
    isDark: false,
    swatchBg: '#FAF8F4',
    swatchSurface: '#FFFFFF',
    swatchAccent: '#1D4ED8',
    themeColor: '#FAF8F4',
  },
  {
    id: 'sepia',
    label: 'Sepia',
    isDark: false,
    swatchBg: '#F4ECD8',
    swatchSurface: '#FBF6EA',
    swatchAccent: '#9A5B13',
    themeColor: '#F4ECD8',
  },
  {
    id: 'dark',
    label: 'Slate Dark',
    isDark: true,
    swatchBg: '#0B1120',
    swatchSurface: '#0F172A',
    swatchAccent: '#3B82F6',
    themeColor: '#0B1120',
  },
  {
    id: 'obsidian',
    label: 'Obsidian',
    isDark: true,
    swatchBg: '#050507',
    swatchSurface: '#111116',
    swatchAccent: '#A78BFA',
    themeColor: '#050507',
  },
  {
    id: 'forest',
    label: 'Forest',
    isDark: true,
    swatchBg: '#0D1512',
    swatchSurface: '#14201C',
    swatchAccent: '#10B981',
    themeColor: '#0D1512',
  },
];

export function isValidTheme(value: unknown): value is AppTheme {
  return (
    value === 'paper' ||
    value === 'sepia' ||
    value === 'dark' ||
    value === 'obsidian' ||
    value === 'forest' ||
    value === 'custom'
  );
}

export function isDarkTheme(theme: AppTheme): boolean {
  return theme === 'dark' || theme === 'obsidian' || theme === 'forest';
}

export const SCHEMA_LIMITS = {
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  ID_MAX: 128,
  DISPLAY_NAME_MAX: 80,
  PHOTO_URL_MAX: 500,
  TITLE_MAX: 200,
  AUTHOR_MAX: 120,
  GENRE_MAX: 60,
  DESCRIPTION_MAX: 2000,
  COVER_URL_MAX: 180000,
  CHAPTER_CONTENT_MAX: 350000,
  REVIEW_HEADLINE_MAX: 140,
  REVIEW_BODY_MAX: 3000,
  QUOTE_MAX: 600,
  SHARE_NOTE_MAX: 600,
  DAILY_GOAL_MIN: 1,
  DAILY_GOAL_MAX: 600,
  WPM_MIN: 100,
  WPM_MAX: 1000,
} as const;

export interface BookChapter {
  id: string;
  bookId: string;
  chapterIndex: number;
  title: string;
  content: string;
  wordCount: number;
}

export interface BookRecord {
  id: string;
  ownerId: string;
  title: string;
  author: string;
  genre: string;
  description: string;
  coverUrl: string;
  storageType: StorageType;
  totalWords: number;
  totalChapters: number;
  currentChapterIndex: number;
  currentWordIndex: number;
  progressPercent: number;
  status: BookStatus;
  isFavorite: boolean;
  isShared: boolean;
  rating: number;
  createdAt: number;
  updatedAt: number;
}

export interface ReadingSession {
  id: string;
  ownerId: string;
  bookId: string;
  bookTitle: string;
  genre: string;
  mode: ReaderMode;
  wordsRead: number;
  durationSeconds: number;
  wpm: number;
  dateKey: string; // YYYY-MM-DD
  createdAt: number;
}

export interface BookReview {
  id: string;
  authorId: string;
  authorName: string;
  bookId: string;
  bookTitle: string;
  bookAuthor: string;
  bookGenre: string;
  coverUrl: string;
  rating: number;
  headline: string;
  body: string;
  favoriteQuote: string;
  isPublic: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface SharedFavorite {
  id: string;
  sharerId: string;
  sharerName: string;
  bookId: string;
  bookTitle: string;
  bookAuthor: string;
  bookGenre: string;
  coverUrl: string;
  note: string;
  rating: number;
  isPublic: true;
  createdAt: number;
  updatedAt: number;
}

export interface ParsedEpubResult {
  title: string;
  author: string;
  genre: string;
  description: string;
  coverUrl: string;
  chapters: Array<{
    title: string;
    content: string;
    wordCount: number;
  }>;
  totalWords: number;
  fileSizeBytes: number;
}

export interface TokenizedWord {
  globalIndex: number;
  word: string;
  chapterIndex: number;
  sentenceIndex: number;
  wordIndexInSentence: number;
  orpIndex: number;
  pauseMultiplier: number;
  pauseMinExtraMs: number;
  isParagraphEnd: boolean;
}

export interface TokenizedSentence {
  sentenceIndex: number;
  chapterIndex: number;
  text: string;
  words: TokenizedWord[];
  startWordGlobalIndex: number;
  endWordGlobalIndex: number;
}

export interface TokenizedBook {
  words: TokenizedWord[];
  sentences: TokenizedSentence[];
  chapterStartWordIndices: number[];
}

export function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, SCHEMA_LIMITS.ID_MAX);
  return cleaned || `id_${Date.now()}`;
}

export function clampString(val: string, max: number): string {
  return val.trim().slice(0, max);
}

export function getLocalDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
