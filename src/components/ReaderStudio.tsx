import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlignLeft,
  ArrowLeft,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Gauge,
  List,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SkipBack,
  SkipForward,
  Timer,
  Zap,
} from 'lucide-react';
import { computeDynamicWordDelayMs, tokenizeBookChapters } from '../lib/epubParser';
import {
  formatPageRange,
  formatReadingDuration,
  getEstimatedPageViewport,
  getFontFamilyClass,
  getFontFamilyLabel,
  getFontSizeLabel,
  getPageTypography,
  measureTextWidthPx,
  paginateBookChapters,
} from '../lib/chapterPaginator';
import { useCongestedView } from '../hooks/useCongestedView';
import { ThemePicker } from './ThemePicker';
import { TypographyPicker } from './TypographyPicker';
import type {
  AppTheme,
  BookChapter,
  BookRecord,
  BookStatus,
  CustomFontInfo,
  CustomThemeColors,
  FontSizeLevel,
  ReaderFontFamily,
  ReaderMode,
} from '../types/library';

interface ReaderStudioProps {
  book: BookRecord;
  chapters: BookChapter[];
  initialMode: ReaderMode;
  initialChapterIndex?: number;
  defaultWpm: number;
  defaultDynamicWpm?: boolean;
  defaultSmartPauses?: boolean;
  defaultFontSizeLevel?: FontSizeLevel;
  defaultFontFamily?: ReaderFontFamily;
  customFont?: CustomFontInfo | null;
  customFontVersion?: number;
  theme: AppTheme;
  customTheme?: CustomThemeColors;
  onThemeChange: (theme: AppTheme) => void;
  onWpmChange: (wpm: number) => void;
  onDynamicWpmChange?: (enabled: boolean) => void;
  onSmartPausesChange?: (enabled: boolean) => void;
  onFontSizeLevelChange?: (level: FontSizeLevel) => void;
  onFontFamilyChange?: (fontFamily: ReaderFontFamily) => void;
  onUploadCustomFont?: (file: File) => Promise<CustomFontInfo>;
  onClearCustomFont?: () => Promise<void>;
  onSaveProgress: (update: {
    bookId: string;
    currentChapterIndex: number;
    currentWordIndex: number;
    progressPercent: number;
    status: BookStatus;
  }) => void;
  onLogSession: (session: {
    bookId: string;
    bookTitle: string;
    genre: string;
    mode: ReaderMode;
    wordsRead: number;
    durationSeconds: number;
    wpm: number;
  }) => void;
  onClose: () => void;
}

const THEME_STYLES: Record<
  AppTheme,
  {
    root: string;
    bar: string;
    dock: string;
    track: string;
    activeSegment: string;
    muted: string;
    primary: string;
    ghostHover: string;
    border: string;
    reticleLine: string;
    reticleTick: string;
    highlightWord: string;
    activeSentenceWord: string;
    orpColor: string;
    progressTrack: string;
    progressFill: string;
    primaryBtn: string;
  }
> = {
  paper: {
    root: 'bg-[#FAF8F4] text-[#18181B]',
    bar: 'bg-[#FAF8F4]/95 border-[#E6E0D4]',
    dock: 'bg-white/95 border-[#E6E0D4] shadow-[0_8px_30px_rgba(24,24,27,0.06)]',
    track: 'bg-[#EFEAE0]',
    activeSegment: 'bg-white text-[#18181B] shadow-xs',
    muted: 'text-[#71717A]',
    primary: 'text-[#18181B]',
    ghostHover: 'hover:bg-black/[0.045] active:bg-black/[0.08]',
    border: 'border-[#E6E0D4]',
    reticleLine: 'border-[#E5DFD3]',
    reticleTick: 'bg-[#DC2626]/70',
    highlightWord: 'bg-[#18181B] text-[#FAF8F4]',
    activeSentenceWord: 'text-[#DC2626] opacity-100',
    orpColor: 'text-[#DC2626]',
    progressTrack: 'bg-black/[0.06]',
    progressFill: 'bg-[#18181B]/40',
    primaryBtn: 'bg-[#18181B] text-[#FAF8F4] hover:bg-[#27272A]',
  },
  sepia: {
    root: 'bg-[#F4ECD8] text-[#3B2F23]',
    bar: 'bg-[#F4ECD8]/95 border-[#DFD3B8]',
    dock: 'bg-[#FBF6EA]/95 border-[#DFD3B8] shadow-[0_8px_30px_rgba(59,47,35,0.08)]',
    track: 'bg-[#E9DEC5]',
    activeSegment: 'bg-[#FBF6EA] text-[#3B2F23] shadow-xs',
    muted: 'text-[#766450]',
    primary: 'text-[#3B2F23]',
    ghostHover: 'hover:bg-[#3B2F23]/[0.06] active:bg-[#3B2F23]/[0.11]',
    border: 'border-[#DFD3B8]',
    reticleLine: 'border-[#D9CBB0]',
    reticleTick: 'bg-[#B91C1C]/75',
    highlightWord: 'bg-[#3B2F23] text-[#FBF6EA]',
    activeSentenceWord: 'text-[#B91C1C] opacity-100',
    orpColor: 'text-[#B91C1C]',
    progressTrack: 'bg-[#3B2F23]/[0.08]',
    progressFill: 'bg-[#9A5B13]/65',
    primaryBtn: 'bg-[#3B2F23] text-[#FBF6EA] hover:bg-[#4F3F2F]',
  },
  dark: {
    root: 'bg-[#0B1120] text-[#F1F5F9]',
    bar: 'bg-[#0B1120]/95 border-[#1E293B]',
    dock: 'bg-[#0F172A]/95 border-[#1E293B] shadow-[0_12px_36px_rgba(0,0,0,0.45)]',
    track: 'bg-[#1E293B]',
    activeSegment: 'bg-[#334155] text-[#F8FAFC] shadow-xs',
    muted: 'text-[#94A3B8]',
    primary: 'text-[#F1F5F9]',
    ghostHover: 'hover:bg-white/[0.06] active:bg-white/[0.1]',
    border: 'border-[#1E293B]',
    reticleLine: 'border-[#1E293B]',
    reticleTick: 'bg-[#F87171]/80',
    highlightWord: 'bg-[#F1F5F9] text-[#0B1120]',
    activeSentenceWord: 'text-[#60A5FA] opacity-100',
    orpColor: 'text-[#F87171]',
    progressTrack: 'bg-white/[0.08]',
    progressFill: 'bg-[#3B82F6]/70',
    primaryBtn: 'bg-[#F1F5F9] text-[#0B1120] hover:bg-[#E2E8F0]',
  },
  obsidian: {
    root: 'bg-[#050507] text-[#ECECF1]',
    bar: 'bg-[#050507]/95 border-[#23232D]',
    dock: 'bg-[#111116]/95 border-[#23232D] shadow-[0_14px_40px_rgba(0,0,0,0.65)]',
    track: 'bg-[#1A1A22]',
    activeSegment: 'bg-[#2A2A36] text-[#ECECF1] shadow-xs',
    muted: 'text-[#8E8E9E]',
    primary: 'text-[#ECECF1]',
    ghostHover: 'hover:bg-white/[0.06] active:bg-white/[0.11]',
    border: 'border-[#23232D]',
    reticleLine: 'border-[#23232D]',
    reticleTick: 'bg-[#EF4444]/85',
    highlightWord: 'bg-[#8B5CF6] text-white',
    activeSentenceWord: 'text-[#A78BFA] opacity-100',
    orpColor: 'text-[#EF4444]',
    progressTrack: 'bg-white/[0.07]',
    progressFill: 'bg-[#8B5CF6]/75',
    primaryBtn: 'bg-[#8B5CF6] text-white hover:bg-[#7C3AED]',
  },
  forest: {
    root: 'bg-[#0D1512] text-[#E6EFEA]',
    bar: 'bg-[#0D1512]/95 border-[#24352F]',
    dock: 'bg-[#14201C]/95 border-[#24352F] shadow-[0_12px_36px_rgba(0,0,0,0.5)]',
    track: 'bg-[#1C2D27]',
    activeSegment: 'bg-[#284037] text-[#E6EFEA] shadow-xs',
    muted: 'text-[#8FA89D]',
    primary: 'text-[#E6EFEA]',
    ghostHover: 'hover:bg-white/[0.06] active:bg-white/[0.1]',
    border: 'border-[#24352F]',
    reticleLine: 'border-[#24352F]',
    reticleTick: 'bg-[#F87171]/80',
    highlightWord: 'bg-[#10B981] text-[#052E16]',
    activeSentenceWord: 'text-[#34D399] opacity-100',
    orpColor: 'text-[#F87171]',
    progressTrack: 'bg-white/[0.07]',
    progressFill: 'bg-[#10B981]/75',
    primaryBtn: 'bg-[#10B981] text-[#042117] hover:bg-[#34D399]',
  },
  custom: {
    root: 'bg-[var(--app-bg)] text-[var(--app-text)]',
    bar: 'bg-[var(--app-bg)]/95 border-[var(--app-border)]',
    dock: 'bg-[var(--app-surface)]/95 border-[var(--app-border)] shadow-xl',
    track: 'bg-[var(--app-surface-2)]',
    activeSegment: 'bg-[var(--app-surface)] text-[var(--app-text)] shadow-xs',
    muted: 'text-[var(--app-muted)]',
    primary: 'text-[var(--app-text)]',
    ghostHover: 'hover:bg-[var(--app-surface-2)]/70 active:bg-[var(--app-surface-2)]',
    border: 'border-[var(--app-border)]',
    reticleLine: 'border-[var(--app-border)]',
    reticleTick: 'bg-[var(--app-orp)]',
    highlightWord: 'bg-[var(--app-accent)] text-[var(--app-accent-fg)]',
    activeSentenceWord: 'text-[var(--app-orp)] opacity-100',
    orpColor: 'text-[var(--app-orp)]',
    progressTrack: 'bg-[var(--app-surface-2)]',
    progressFill: 'bg-[var(--app-accent)]',
    primaryBtn:
      'bg-[var(--app-accent)] text-[var(--app-accent-fg)] hover:bg-[var(--app-accent-hover)]',
  },
};

export function ReaderStudio({
  book,
  chapters,
  initialMode,
  initialChapterIndex,
  defaultWpm,
  defaultDynamicWpm = false,
  defaultSmartPauses = true,
  defaultFontSizeLevel = 1,
  defaultFontFamily = 'serif',
  customFont = null,
  customFontVersion = 0,
  theme,
  customTheme,
  onThemeChange,
  onWpmChange,
  onDynamicWpmChange,
  onSmartPausesChange,
  onFontSizeLevelChange,
  onFontFamilyChange,
  onUploadCustomFont,
  onClearCustomFont,
  onSaveProgress,
  onLogSession,
  onClose,
}: ReaderStudioProps) {
  const tokenized = useMemo(() => tokenizeBookChapters(chapters), [chapters]);
  const totalWords = tokenized.words.length;

  const startingWordIndex = useMemo(() => {
    if (totalWords === 0) return 0;
    if (
      typeof initialChapterIndex === 'number' &&
      initialChapterIndex >= 0 &&
      initialChapterIndex < tokenized.chapterStartWordIndices.length
    ) {
      return tokenized.chapterStartWordIndices[initialChapterIndex];
    }
    return Math.min(Math.max(0, book.currentWordIndex), totalWords - 1);
  }, [book.currentWordIndex, initialChapterIndex, tokenized.chapterStartWordIndices, totalWords]);

  const [mode, setMode] = useState<ReaderMode>(initialMode);
  const [wpm, setWpm] = useState<number>(Math.max(100, Math.min(900, defaultWpm || 320)));
  const [smartPauses, setSmartPauses] = useState<boolean>(defaultSmartPauses);
  const [dynamicWpm, setDynamicWpm] = useState<boolean>(defaultDynamicWpm);
  const [showToc, setShowToc] = useState<boolean>(false);
  const [typographyMenuOpen, setTypographyMenuOpen] = useState<boolean>(false);
  const [fontSizeLevel, setFontSizeLevel] = useState<FontSizeLevel>(defaultFontSizeLevel);
  const [fontFamily, setFontFamily] = useState<ReaderFontFamily>(defaultFontFamily);
  const [pageChromeVisible, setPageChromeVisible] = useState<boolean>(true);

  const readerHeaderRef = useRef<HTMLDivElement | null>(null);
  const readerDockRef = useRef<HTMLDivElement | null>(null);
  const isHeaderCongested = useCongestedView(readerHeaderRef, 560);
  const isDockCongested = useCongestedView(readerDockRef, 520);

  const [wordIndex, setWordIndex] = useState<number>(startingWordIndex);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [chapterAnnouncement, setChapterAnnouncement] = useState<{
    chapterIndex: number;
    title: string;
  } | null>(null);
  const announcedChapterRef = useRef<number | null>(null);
  const dynamicClockStartRef = useRef<number | null>(null);
  const dynamicWordsElapsedRef = useRef<number>(0);

  const showChrome =
    mode === 'page'
      ? pageChromeVisible || showToc || typographyMenuOpen
      : !isPlaying || showToc || typographyMenuOpen;

  // Dynamic viewport dimensions for full-book word-fitted pagination across all modes
  const pageStageRef = useRef<HTMLDivElement | null>(null);
  const [pageViewport, setPageViewport] = useState<{ width: number; height: number }>(() =>
    getEstimatedPageViewport()
  );

  // Sentence-mode horizontal centering refs (keeps highlighted word dead-center with zero vertical shift)
  const sentenceRailRef = useRef<HTMLDivElement | null>(null);
  const activeSentenceWordRef = useRef<HTMLSpanElement | null>(null);
  const prevSentenceIdxRef = useRef<number>(-1);
  const [sentenceOffset, setSentenceOffset] = useState<{ x: number; animate: boolean }>({
    x: 0,
    animate: false,
  });

  // RSVP rail width measurement so long words adjust center & never bleed out of the canvas
  const rsvpRailRef = useRef<HTMLDivElement | null>(null);
  const [rsvpRailWidth, setRsvpRailWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? Math.min(768, Math.max(280, window.innerWidth - 32)) : 680
  );

  useLayoutEffect(() => {
    if (mode !== 'rsvp') return;
    const el = rsvpRailRef.current;
    if (!el) return;

    const updateWidth = () => {
      const nextW = Math.round(el.clientWidth);
      if (nextW > 0) {
        setRsvpRailWidth((prev) => (Math.abs(prev - nextW) > 2 ? nextW : prev));
      }
    };

    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, [mode]);

  useEffect(() => {
    if (mode === 'page') {
      const el = pageStageRef.current;
      if (!el) return;

      const updateSize = () => {
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          setPageViewport((prev) =>
            Math.abs(prev.width - rect.width) > 4 || Math.abs(prev.height - rect.height) > 4
              ? { width: Math.round(rect.width), height: Math.round(rect.height) }
              : prev
          );
        }
      };

      updateSize();
      const observer = new ResizeObserver(updateSize);
      observer.observe(el);
      return () => observer.disconnect();
    }

    const handleWindowResize = () => {
      const next = getEstimatedPageViewport();
      setPageViewport((prev) =>
        Math.abs(prev.width - next.width) > 4 || Math.abs(prev.height - next.height) > 4
          ? next
          : prev
      );
    };

    handleWindowResize();
    window.addEventListener('resize', handleWindowResize);
    return () => window.removeEventListener('resize', handleWindowResize);
  }, [mode]);

  // Session telemetry refs (accurate without triggering re-renders)
  const sessionStartRef = useRef<number | null>(null);
  const sessionAccumSecRef = useRef<number>(0);
  const sessionWordsAdvancedRef = useRef<number>(0);
  const lastSavedWordRef = useRef<number>(startingWordIndex);
  const activeModeRef = useRef<ReaderMode>(mode);
  const wpmRef = useRef<number>(wpm);
  const wordIndexRef = useRef<number>(wordIndex);

  useEffect(() => {
    activeModeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    wpmRef.current = wpm;
  }, [wpm]);

  useEffect(() => {
    wordIndexRef.current = wordIndex;
  }, [wordIndex]);

  const currentToken = tokenized.words[wordIndex] ?? null;
  const currentSentence = currentToken ? tokenized.sentences[currentToken.sentenceIndex] : null;
  const prevSentence =
    currentToken && currentToken.sentenceIndex > 0
      ? tokenized.sentences[currentToken.sentenceIndex - 1]
      : null;
  const nextSentence =
    currentToken && currentToken.sentenceIndex < tokenized.sentences.length - 1
      ? tokenized.sentences[currentToken.sentenceIndex + 1]
      : null;
  const currentChapterIndex = currentToken?.chapterIndex ?? 0;
  const currentChapter = chapters[currentChapterIndex] ?? chapters[0];
  const currentChapterLabel = currentChapter?.title || `Chapter ${currentChapterIndex + 1}`;
  const currentChapterStartWord = tokenized.chapterStartWordIndices[currentChapterIndex] ?? 0;

  // Parse the entire loaded book into screen-fitted pages based on selected font type & font size,
  // and build the book-wide chapter page index so page numbers stay accurate across all modes.
  const paginatedBook = useMemo(() => {
    void customFontVersion;
    return paginateBookChapters({
      chapters,
      chapterStartWordIndices: tokenized.chapterStartWordIndices,
      containerWidth: pageViewport.width,
      containerHeight: pageViewport.height,
      fontSizeLevel,
      fontFamily,
    });
  }, [
    chapters,
    customFontVersion,
    fontFamily,
    fontSizeLevel,
    pageViewport.height,
    pageViewport.width,
    tokenized.chapterStartWordIndices,
  ]);

  const chapterPages = paginatedBook.pagesByChapter[currentChapterIndex] ?? [];
  const currentChapterPageMeta = paginatedBook.chapterIndex[currentChapterIndex] ?? null;

  const currentPageIndex = useMemo(() => {
    if (chapterPages.length === 0) return 0;
    const found = chapterPages.findIndex(
      (p) => wordIndex >= p.startWordGlobalIndex && wordIndex <= p.endWordGlobalIndex
    );
    if (found !== -1) return found;
    if (wordIndex < chapterPages[0].startWordGlobalIndex) return 0;
    return chapterPages.length - 1;
  }, [chapterPages, wordIndex]);

  const activePage = chapterPages[currentPageIndex] ?? null;
  const currentBookPageNumber = (currentChapterPageMeta?.startPage ?? 1) + currentPageIndex;
  const totalBookPages = Math.max(1, paginatedBook.totalPages);
  const pageTypo = useMemo(
    () => getPageTypography(fontSizeLevel, fontFamily),
    [fontFamily, fontSizeLevel]
  );
  const readerFontClass = getFontFamilyClass(fontFamily);

  const wordsReadCount = totalWords > 0 ? Math.min(totalWords, wordIndex + 1) : 0;
  const progressPercent =
    totalWords > 0 ? Math.min(100, Math.round((wordsReadCount / totalWords) * 100)) : 0;

  const remainingWords = Math.max(0, totalWords - wordIndex - 1);
  const remainingDurationLabel = formatReadingDuration(remainingWords, wpm);
  const totalBookDurationLabel = formatReadingDuration(totalWords, wpm);

  const persistProgressNow = useCallback(
    (idx: number, force = false) => {
      if (totalWords === 0) return;
      const safeIdx = Math.min(Math.max(0, idx), totalWords - 1);
      if (!force && safeIdx === lastSavedWordRef.current) return;
      const token = tokenized.words[safeIdx];
      const pct = Math.min(100, Math.round(((safeIdx + 1) / totalWords) * 100));
      const status: BookStatus = pct >= 99 ? 'completed' : safeIdx > 0 ? 'reading' : 'unread';
      lastSavedWordRef.current = safeIdx;
      onSaveProgress({
        bookId: book.id,
        currentChapterIndex: token?.chapterIndex ?? 0,
        currentWordIndex: safeIdx,
        progressPercent: pct,
        status,
      });
    },
    [book.id, onSaveProgress, tokenized.words, totalWords]
  );

  const flushReadingSession = useCallback(() => {
    if (sessionStartRef.current !== null) {
      sessionAccumSecRef.current += (Date.now() - sessionStartRef.current) / 1000;
      sessionStartRef.current = null;
    }

    const totalSec = Math.round(sessionAccumSecRef.current);
    const wordsAdvanced = sessionWordsAdvancedRef.current;

    if (wordsAdvanced >= 10 || totalSec >= 6) {
      const effectiveWords = Math.max(
        wordsAdvanced,
        Math.round((totalSec / 60) * wpmRef.current * 0.7)
      );
      const effectiveSec = Math.max(3, totalSec);
      const effectiveWpm = Math.max(
        60,
        Math.min(1200, Math.round((effectiveWords / effectiveSec) * 60))
      );

      onLogSession({
        bookId: book.id,
        bookTitle: book.title,
        genre: book.genre,
        mode: activeModeRef.current,
        wordsRead: Math.max(1, effectiveWords),
        durationSeconds: effectiveSec,
        wpm: effectiveWpm,
      });

      sessionAccumSecRef.current = 0;
      sessionWordsAdvancedRef.current = 0;
    }
  }, [book.genre, book.id, book.title, onLogSession]);

  const persistProgressRef = useRef(persistProgressNow);
  const flushSessionRef = useRef(flushReadingSession);
  const didFlushOnCloseRef = useRef(false);

  useEffect(() => {
    persistProgressRef.current = persistProgressNow;
  }, [persistProgressNow]);

  useEffect(() => {
    flushSessionRef.current = flushReadingSession;
  }, [flushReadingSession]);

  // Track active reading time when playing or reading in page flow
  useEffect(() => {
    if (isPlaying || mode === 'page') {
      if (sessionStartRef.current === null) {
        sessionStartRef.current = Date.now();
      }
    } else if (sessionStartRef.current !== null) {
      sessionAccumSecRef.current += (Date.now() - sessionStartRef.current) / 1000;
      sessionStartRef.current = null;
    }
  }, [isPlaying, mode]);

  const resetDynamicClock = useCallback(() => {
    dynamicClockStartRef.current = null;
    dynamicWordsElapsedRef.current = 0;
  }, []);

  // Reset dynamic strict-WPM clock whenever playback pauses or pacing parameters change
  useEffect(() => {
    resetDynamicClock();
  }, [dynamicWpm, isPlaying, mode, resetDynamicClock, smartPauses, wpm]);

  // Clear part/chapter title pause when playback stops or mode switches to page view
  useEffect(() => {
    if (!isPlaying || mode === 'page') {
      setChapterAnnouncement(null);
    }
  }, [isPlaying, mode]);

  // Hold playback briefly when a new part/chapter begins so the bold underlined title is easy to read
  useEffect(() => {
    if (!chapterAnnouncement || !isPlaying || mode === 'page') return;

    const pauseMs = dynamicWpm
      ? Math.min(1800, Math.max(1200, 950 + chapterAnnouncement.title.length * 18))
      : Math.min(2600, Math.max(1500, 1100 + chapterAnnouncement.title.length * 25));
    const timer = window.setTimeout(() => {
      setChapterAnnouncement(null);
    }, pauseMs);

    return () => window.clearTimeout(timer);
  }, [chapterAnnouncement, dynamicWpm, isPlaying, mode]);

  // Core RSVP & Sentence-Guided WPM engine with WarpRead-style punctuation, paragraph,
  // chapter pauses, and optional strict Dynamic WPM (exact WPM including all pauses)
  useEffect(() => {
    if (!isPlaying || mode === 'page' || totalWords === 0 || chapterAnnouncement !== null) return;

    const token = tokenized.words[wordIndex];
    if (!token) {
      setIsPlaying(false);
      return;
    }

    // Start monotonic pacing clock before any chapter announcement so chapter pauses are also
    // strictly accounted for inside the target words-per-minute budget.
    if (dynamicWpm && dynamicClockStartRef.current === null) {
      dynamicClockStartRef.current = performance.now();
      dynamicWordsElapsedRef.current = 0;
    }

    // Trigger a dedicated bold + underlined part/chapter title pause whenever entering a new part
    if (
      wordIndex === currentChapterStartWord &&
      announcedChapterRef.current !== currentChapterIndex
    ) {
      announcedChapterRef.current = currentChapterIndex;
      setChapterAnnouncement({
        chapterIndex: currentChapterIndex,
        title: currentChapterLabel,
      });
      return;
    }

    const baseDelayMs = 60000 / Math.max(100, wpm);
    let delayMs: number;

    if (dynamicWpm) {
      const now = performance.now();
      const startedAt = dynamicClockStartRef.current ?? now;
      const idealElapsedMs = dynamicWordsElapsedRef.current * baseDelayMs;
      const actualElapsedMs = now - startedAt;
      const driftMs = actualElapsedMs - idealElapsedMs;

      delayMs = computeDynamicWordDelayMs({
        words: tokenized.words,
        wordIndex,
        targetWpm: wpm,
        smartPauses,
        driftMs,
      });
    } else {
      delayMs = smartPauses
        ? Math.max(baseDelayMs * token.pauseMultiplier, baseDelayMs + token.pauseMinExtraMs)
        : baseDelayMs;
    }

    const timer = window.setTimeout(() => {
      if (wordIndex + 1 >= totalWords) {
        setIsPlaying(false);
        persistProgressRef.current(totalWords - 1);
        flushSessionRef.current();
      } else {
        sessionWordsAdvancedRef.current += 1;
        if (dynamicWpm) {
          dynamicWordsElapsedRef.current += 1;
        }
        setWordIndex((prev) => prev + 1);
      }
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [
    chapterAnnouncement,
    currentChapterIndex,
    currentChapterLabel,
    currentChapterStartWord,
    dynamicWpm,
    isPlaying,
    mode,
    smartPauses,
    tokenized.words,
    totalWords,
    wordIndex,
    wpm,
  ]);

  // Periodic background progress sync every 40 words while reading
  useEffect(() => {
    if (Math.abs(wordIndex - lastSavedWordRef.current) >= 40) {
      persistProgressRef.current(wordIndex);
    }
  }, [wordIndex]);

  // Flush session & progress strictly on true unmount
  useEffect(() => {
    return () => {
      if (!didFlushOnCloseRef.current) {
        persistProgressRef.current(wordIndexRef.current);
        flushSessionRef.current();
      }
    };
  }, []);

  const handleSpeedUpdate = useCallback(
    (nextWpm: number) => {
      const clamped = Math.max(100, Math.min(900, Math.round(nextWpm / 10) * 10));
      setWpm(clamped);
      onWpmChange(clamped);
    },
    [onWpmChange]
  );

  const handleToggleDynamicWpm = useCallback(() => {
    const next = !dynamicWpm;
    setDynamicWpm(next);
    onDynamicWpmChange?.(next);
  }, [dynamicWpm, onDynamicWpmChange]);

  const jumpToSentence = useCallback(
    (delta: number) => {
      if (!currentToken) return;
      const targetSentIdx = Math.max(
        0,
        Math.min(tokenized.sentences.length - 1, currentToken.sentenceIndex + delta)
      );
      const targetSentence = tokenized.sentences[targetSentIdx];
      if (targetSentence) {
        resetDynamicClock();
        setWordIndex(targetSentence.startWordGlobalIndex);
      }
    },
    [currentToken, resetDynamicClock, tokenized.sentences]
  );

  const jumpToChapter = useCallback(
    (chIdx: number) => {
      const startWord = tokenized.chapterStartWordIndices[chIdx] ?? 0;
      announcedChapterRef.current = null;
      setChapterAnnouncement(null);
      setWordIndex(startWord);
      setIsPlaying(false);
      setShowToc(false);
      persistProgressRef.current(startWord, true);
    },
    [tokenized.chapterStartWordIndices]
  );

  const turnPage = useCallback(
    (delta: -1 | 1) => {
      if (totalWords === 0) return;

      if (delta === 1) {
        if (currentPageIndex < chapterPages.length - 1) {
          const nextPage = chapterPages[currentPageIndex + 1];
          sessionWordsAdvancedRef.current += Math.max(1, activePage?.wordCount ?? 0);
          setWordIndex(nextPage.startWordGlobalIndex);
          persistProgressRef.current(nextPage.startWordGlobalIndex, true);
        } else if (currentChapterIndex < chapters.length - 1) {
          const nextChapterStart = tokenized.chapterStartWordIndices[currentChapterIndex + 1];
          if (typeof nextChapterStart === 'number') {
            sessionWordsAdvancedRef.current += Math.max(1, activePage?.wordCount ?? 0);
            setWordIndex(nextChapterStart);
            persistProgressRef.current(nextChapterStart, true);
          }
        }
      } else {
        if (currentPageIndex > 0) {
          const prevPage = chapterPages[currentPageIndex - 1];
          setWordIndex(prevPage.startWordGlobalIndex);
          persistProgressRef.current(prevPage.startWordGlobalIndex, true);
        } else if (currentChapterIndex > 0) {
          const prevChapterLastWord = Math.max(0, currentChapterStartWord - 1);
          setWordIndex(prevChapterLastWord);
          persistProgressRef.current(prevChapterLastWord, true);
        }
      }
    },
    [
      activePage?.wordCount,
      chapterPages,
      chapters.length,
      currentChapterIndex,
      currentChapterStartWord,
      currentPageIndex,
      tokenized.chapterStartWordIndices,
      totalWords,
    ]
  );

  const canGoPrevPage = currentPageIndex > 0 || currentChapterIndex > 0;
  const canGoNextPage =
    currentPageIndex < chapterPages.length - 1 || currentChapterIndex < chapters.length - 1;

  const handlePageStageTap = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const container = pageStageRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const relX = (e.clientX - rect.left) / Math.max(1, rect.width);

      if (relX < 0.36) {
        turnPage(-1);
      } else if (relX > 0.64) {
        turnPage(1);
      } else {
        setPageChromeVisible((prev) => !prev);
      }
    },
    [turnPage]
  );

  const handleSpeedStageTap = useCallback(() => {
    if (showToc) {
      setShowToc(false);
      return;
    }
    setIsPlaying((prev) => !prev);
  }, [showToc]);

  const handleCloseReader = useCallback(() => {
    didFlushOnCloseRef.current = true;
    setIsPlaying(false);
    persistProgressRef.current(wordIndexRef.current);
    flushSessionRef.current();
    onClose();
  }, [onClose]);

  // Keyboard shortcuts for ergonomic reading across all modes
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (mode !== 'page') {
          setIsPlaying((prev) => !prev);
        } else {
          turnPage(1);
        }
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        if (mode === 'page') {
          turnPage(1);
        } else if (mode === 'sentence') {
          jumpToSentence(1);
        } else {
          resetDynamicClock();
          setWordIndex((prev) => Math.min(totalWords - 1, prev + 10));
        }
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        if (mode === 'page') {
          turnPage(-1);
        } else if (mode === 'sentence') {
          jumpToSentence(-1);
        } else {
          resetDynamicClock();
          setWordIndex((prev) => Math.max(0, prev - 10));
        }
      } else if (e.code === 'ArrowUp' && mode !== 'page') {
        e.preventDefault();
        handleSpeedUpdate(wpmRef.current + 20);
      } else if (e.code === 'ArrowDown' && mode !== 'page') {
        e.preventDefault();
        handleSpeedUpdate(wpmRef.current - 20);
      } else if (e.code === 'Escape') {
        e.preventDefault();
        if (showToc) {
          setShowToc(false);
        } else {
          handleCloseReader();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleCloseReader,
    handleSpeedUpdate,
    jumpToSentence,
    mode,
    resetDynamicClock,
    showToc,
    totalWords,
    turnPage,
  ]);

  const styles = THEME_STYLES[theme];

  // Split current RSVP word into exact monospace prefix | ORP pivot | suffix
  const rsvpParts = useMemo(() => {
    if (!currentToken) return { left: '', pivot: '', right: '' };
    const w = currentToken.word;
    const p = Math.min(Math.max(0, currentToken.orpIndex), Math.max(0, w.length - 1));
    return {
      left: w.slice(0, p),
      pivot: w.charAt(p),
      right: w.slice(p + 1),
    };
  }, [currentToken]);

  // Adaptive RSVP geometry: anchors ORP ergonomically (~36% from left) and scales cleanly for the
  // active font family so no character ever bleeds outside the canvas or shifts vertically.
  const rsvpLayout = useMemo(() => {
    void customFontVersion;
    const railW = Math.max(220, rsvpRailWidth);
    const padX = railW < 480 ? 16 : 24;
    const usableW = Math.max(160, railW - padX * 2);

    const baseFontPx =
      fontSizeLevel === 0
        ? Math.min(44, Math.max(26, railW * 0.056))
        : fontSizeLevel === 2
          ? Math.min(68, Math.max(38, railW * 0.088))
          : Math.min(56, Math.max(32, railW * 0.072));

    const safetyFactor = 1.06;
    const rawLeftW = measureTextWidthPx(rsvpParts.left, baseFontPx, fontFamily, 500) * safetyFactor;
    const rawPivotW = Math.max(
      baseFontPx * 0.45,
      measureTextWidthPx(rsvpParts.pivot || 'm', baseFontPx, fontFamily, 500) * safetyFactor
    );
    const rawRightW = measureTextWidthPx(rsvpParts.right, baseFontPx, fontFamily, 500) * safetyFactor;
    const rawWordW = Math.max(rawPivotW, rawLeftW + rawPivotW + rawRightW);

    const scale = rawWordW > usableW ? usableW / rawWordW : 1;
    const fontPx = Math.max(16, Math.floor(baseFontPx * scale * 10) / 10);

    const leftHalfW = (rawLeftW + rawPivotW * 0.5) * scale;
    const rightHalfW = (rawRightW + rawPivotW * 0.5) * scale;

    const defaultAnchor = usableW * 0.36;
    const minAnchor = leftHalfW;
    const maxAnchor = usableW - rightHalfW;
    const anchorX =
      minAnchor >= maxAnchor
        ? (minAnchor + maxAnchor) / 2
        : Math.min(Math.max(defaultAnchor, minAnchor), maxAnchor);

    return {
      tickLeftPx: Math.round((padX + anchorX) * 10) / 10,
      fontPx,
      railHeightPx: Math.round(baseFontPx * 1.45),
    };
  }, [
    customFontVersion,
    fontFamily,
    fontSizeLevel,
    rsvpParts.left,
    rsvpParts.pivot,
    rsvpParts.right,
    rsvpRailWidth,
  ]);

  const sentenceFontSize =
    fontSizeLevel === 0
      ? 'text-xl sm:text-2xl'
      : fontSizeLevel === 2
        ? 'text-3xl sm:text-4xl'
        : 'text-2xl sm:text-3xl';

  // Keep the highlighted word dead-center horizontally in Sentence mode on word, font, or viewport changes
  const activeSentenceIndex = currentSentence?.sentenceIndex ?? -1;
  useLayoutEffect(() => {
    if (mode !== 'sentence') return;

    const updateCenter = (allowAnimate: boolean) => {
      const rail = sentenceRailRef.current;
      const activeEl = activeSentenceWordRef.current;
      if (!rail || !activeEl) return;
      const targetX = rail.clientWidth / 2 - (activeEl.offsetLeft + activeEl.offsetWidth / 2);
      setSentenceOffset({ x: targetX, animate: allowAnimate });
    };

    const sameSentence =
      prevSentenceIdxRef.current !== -1 && prevSentenceIdxRef.current === activeSentenceIndex;
    prevSentenceIdxRef.current = activeSentenceIndex;
    updateCenter(sameSentence);

    const rail = sentenceRailRef.current;
    if (!rail) return;
    const observer = new ResizeObserver(() => updateCenter(false));
    observer.observe(rail);
    return () => observer.disconnect();
  }, [activeSentenceIndex, customFontVersion, fontFamily, fontSizeLevel, mode, wordIndex]);

  const chromeVisibilityClass = showChrome
    ? 'opacity-100 pointer-events-auto'
    : 'opacity-0 pointer-events-none';

  const topChromePositionClass =
    mode === 'page'
      ? showChrome
        ? 'relative shrink-0 z-40'
        : 'hidden'
      : 'absolute inset-x-0 top-0 z-40';

  const bottomChromePositionClass =
    mode === 'page'
      ? showChrome
        ? 'relative shrink-0 z-30 pb-safe px-safe'
        : 'hidden'
      : 'absolute inset-x-0 bottom-0 z-30 px-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] sm:pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))]';

  return (
    <div className={`fixed inset-0 z-[60] flex flex-col ${styles.root} transition-colors duration-200`}>
      {/* Ultra-minimal Notch-Safe Top Bar (100% crisp when paused, hidden completely during full-screen playback) */}
      <div
        aria-hidden={!showChrome}
        className={`${topChromePositionClass} transition-opacity duration-200 ${chromeVisibilityClass}`}
      >
        <header className={`border-b backdrop-blur-md pt-safe px-safe ${styles.bar}`}>
          <div
            ref={readerHeaderRef}
            className="h-14 px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4 min-w-0 max-w-full overflow-hidden"
          >
          {/* Left: Back + Title (flex-1 min-w-0 ensures title always gets space and is never hidden) */}
          <div className="flex-1 flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={handleCloseReader}
              title="Back to Library"
              aria-label="Back to Library"
              className={`inline-flex items-center justify-center gap-1.5 h-8 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isHeaderCongested ? 'w-8 px-0' : 'px-2.5'
              } ${styles.ghostHover} ${styles.primary}`}
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              {!isHeaderCongested && <span>Library</span>}
            </button>
            {!isHeaderCongested && (
              <span aria-hidden="true" className={`text-xs shrink-0 ${styles.muted}`}>
                /
              </span>
            )}
            <div className="min-w-0 flex-1">
              <h1 className={`text-sm font-medium truncate ${styles.primary}`}>
                {book.title}
              </h1>
            </div>
          </div>

          {/* Center: Clean Segmented Mode Switcher (lg+ so medium viewports never squish the title) */}
          <div
            className={`hidden lg:flex items-center gap-0.5 p-1 rounded-xl shrink-0 ${styles.track}`}
            role="tablist"
            aria-label="Reading mode"
          >
            {(
              [
                { id: 'rsvp', label: 'RSVP', icon: Zap },
                { id: 'sentence', label: 'Sentence', icon: AlignLeft },
                { id: 'page', label: 'Pages', icon: BookOpen },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={mode === id}
                onClick={() => {
                  if (id === 'page') setIsPlaying(false);
                  setMode(id);
                }}
                className={`inline-flex items-center gap-1.5 h-7 px-3 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  mode === id ? styles.activeSegment : `${styles.muted} ${styles.ghostHover}`
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>

          {/* Right: Quiet Single-Action Controls (Theme, Typography, Chapters) */}
          <div className="flex items-center gap-1 shrink-0">
            <ThemePicker
              theme={theme}
              customTheme={customTheme}
              onChange={onThemeChange}
              compact={isHeaderCongested}
              triggerClassName={`inline-flex items-center justify-center gap-1.5 h-8 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                isHeaderCongested ? 'w-8 px-0' : 'px-2.5'
              } ${styles.muted} ${styles.ghostHover}`}
            />

            <TypographyPicker
              fontFamily={fontFamily}
              fontSizeLevel={fontSizeLevel}
              customFont={customFont}
              onFontFamilyChange={(next) => {
                setFontFamily(next);
                onFontFamilyChange?.(next);
              }}
              onFontSizeLevelChange={(next) => {
                setFontSizeLevel(next);
                onFontSizeLevelChange?.(next);
              }}
              onUploadCustomFont={onUploadCustomFont}
              onClearCustomFont={onClearCustomFont}
              onOpenChange={setTypographyMenuOpen}
              summaryText={`${totalBookPages.toLocaleString()} pages · ${totalBookDurationLabel} at ${wpm} WPM`}
              compact={isHeaderCongested}
              triggerClassName={`inline-flex items-center justify-center gap-1.5 h-8 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                isHeaderCongested ? 'w-8 px-0' : 'px-2.5'
              } ${styles.muted} ${styles.ghostHover}`}
            />

            <button
              type="button"
              onClick={() => setShowToc((prev) => !prev)}
              aria-expanded={showToc}
              title="Chapters"
              aria-label="Toggle chapters"
              className={`inline-flex items-center justify-center gap-1.5 h-8 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                isHeaderCongested ? 'w-8 px-0' : 'px-2.5'
              } ${styles.primary} ${styles.ghostHover}`}
            >
              <List className="w-4 h-4 shrink-0" />
              {!isHeaderCongested && <span>Chapters</span>}
            </button>
          </div>
          </div>
        </header>

        {/* Compact Mobile / Tablet Mode Bar */}
        <div className={`lg:hidden border-b px-4 py-1.5 backdrop-blur-md ${styles.bar}`}>
          <div className={`flex items-center gap-0.5 p-1 rounded-xl ${styles.track}`}>
            {(
              [
                { id: 'rsvp', label: 'RSVP' },
                { id: 'sentence', label: 'Sentence' },
                { id: 'page', label: 'Pages' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  if (m.id === 'page') setIsPlaying(false);
                  setMode(m.id);
                }}
                className={`flex-1 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  mode === m.id ? styles.activeSegment : styles.muted
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Reading Stage */}
      <div className="relative z-10 flex-1 flex overflow-hidden">
        {/* MODE 1: FAST RSVP (EXACT VIEWPORT CENTER, ZERO VERTICAL SHIFT, CLAMPED PAUSED SENTENCE ZONE) */}
        {mode === 'rsvp' && (
          <main
            onClick={handleSpeedStageTap}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSpeedStageTap();
            }}
            aria-label={isPlaying ? 'Tap screen to pause playback' : 'Tap screen to start playback'}
            className="relative flex-1 overflow-hidden select-none cursor-pointer focus-visible:outline-none"
          >
            {/* Reticle locked strictly to 50% vertical center — never moves when sentence shows/changes */}
            <div className="absolute inset-x-4 sm:inset-x-8 top-1/2 -translate-y-1/2 max-w-3xl mx-auto z-10">
              <div
                ref={rsvpRailRef}
                className={`relative py-7 sm:py-10 border-y ${styles.reticleLine}`}
              >
                {chapterAnnouncement ? (
                  <div
                    className="flex items-center justify-center w-full px-4 text-center"
                    style={{ minHeight: `${rsvpLayout.railHeightPx}px` }}
                    role="status"
                    aria-live="polite"
                  >
                    <span className={`${readerFontClass} text-xl sm:text-3xl font-bold underline underline-offset-4 decoration-2 leading-snug text-balance`}>
                      {chapterAnnouncement.title}
                    </span>
                  </div>
                ) : (
                  <>
                    {/* Precision Alignment Ticks synced to the adaptive focal center */}
                    <div
                      aria-hidden="true"
                      style={{ left: `${rsvpLayout.tickLeftPx}px` }}
                      className={`pointer-events-none absolute top-0 -translate-x-1/2 w-[1.5px] h-3 ${styles.reticleTick}`}
                    />
                    <div
                      aria-hidden="true"
                      style={{ left: `${rsvpLayout.tickLeftPx}px` }}
                      className={`pointer-events-none absolute bottom-0 -translate-x-1/2 w-[1.5px] h-3 ${styles.reticleTick}`}
                    />

                    {/* Fixed-height word track keeps vertical baseline & pivot center locked for any font family */}
                    <div
                      className="relative w-full overflow-hidden"
                      style={{ height: `${rsvpLayout.railHeightPx}px` }}
                      aria-live="off"
                    >
                      <div
                        className={`rsvp-word ${readerFontClass} absolute top-1/2 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap font-medium leading-none`}
                        style={{
                          left: `${rsvpLayout.tickLeftPx}px`,
                          fontSize: `${rsvpLayout.fontPx}px`,
                        }}
                      >
                        {rsvpParts.left && (
                          <span className="absolute right-full top-0 whitespace-nowrap">
                            {rsvpParts.left}
                          </span>
                        )}
                        <span className={styles.orpColor}>{rsvpParts.pivot}</span>
                        {rsvpParts.right && (
                          <span className="absolute left-full top-0 whitespace-nowrap">
                            {rsvpParts.right}
                          </span>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Viewport-clamped Paused Sentence Context — guaranteed clear of reticle above and control dock below */}
            {!isPlaying && currentSentence && (
              <div
                className="pointer-events-none absolute inset-x-4 sm:inset-x-8 top-[calc(50%+4.5rem)] sm:top-[calc(50%+5.75rem)] bottom-[10.5rem] sm:bottom-[9.5rem] z-10 flex items-start justify-center"
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="pointer-events-auto max-w-xl w-full max-h-full overflow-y-auto px-2 py-1 text-center"
                >
                  <p className={`${readerFontClass} text-sm sm:text-base leading-relaxed ${styles.muted}`}>
                    {currentSentence.words.map((tok) => {
                      const isCurrent = tok.globalIndex === wordIndex;
                      return (
                        <span key={tok.globalIndex}>
                          <span
                            onClick={(e) => {
                              e.stopPropagation();
                              setWordIndex(tok.globalIndex);
                            }}
                            className={`inline-block px-0.5 rounded cursor-pointer hover:underline transition-colors ${
                              isCurrent ? styles.highlightWord : ''
                            }`}
                          >
                            {tok.word}
                          </span>{' '}
                        </span>
                      );
                    })}
                  </p>
                </div>
              </div>
            )}
          </main>
        )}

        {/* MODE 2: SENTENCE HIGHLIGHT — HIGHLIGHTED WORD LOCKED DEAD-CENTER WITH ZERO OVERLAP */}
        {mode === 'sentence' && (
          <main
            onClick={handleSpeedStageTap}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSpeedStageTap();
            }}
            aria-label={isPlaying ? 'Tap screen to pause playback' : 'Tap screen to start playback'}
            className="relative flex-1 overflow-hidden cursor-pointer select-none focus-visible:outline-none"
          >
            {/* Previous sentence cue — clamped safely between top bar and center rail */}
            {!isPlaying && prevSentence && prevSentence.chapterIndex === currentChapterIndex && (
              <div className="pointer-events-none absolute inset-x-4 sm:inset-x-8 top-[calc(6.75rem+env(safe-area-inset-top,0px))] lg:top-[calc(4.25rem+env(safe-area-inset-top,0px))] bottom-[calc(50%+4.75rem)] sm:bottom-[calc(50%+5.5rem)] z-10 flex items-end justify-center overflow-hidden">
                <p
                  onClick={(e) => {
                    e.stopPropagation();
                    setWordIndex(prevSentence.startWordGlobalIndex);
                  }}
                  className={`pointer-events-auto max-w-2xl text-center ${readerFontClass} text-sm sm:text-base leading-relaxed opacity-45 hover:opacity-80 transition-opacity cursor-pointer line-clamp-2 ${styles.primary}`}
                >
                  {prevSentence.text}
                </p>
              </div>
            )}

            {/* Active Sentence Rail pinned strictly to exact 50% vertical center */}
            <div className="absolute inset-x-4 sm:inset-x-8 top-1/2 -translate-y-1/2 max-w-4xl mx-auto z-10">
              <div className={`relative py-7 sm:py-9 border-y ${styles.reticleLine}`}>
                {chapterAnnouncement ? (
                  <div
                    className={`flex items-center justify-center w-full min-h-[1.65em] px-4 text-center ${sentenceFontSize}`}
                    role="status"
                    aria-live="polite"
                  >
                    <span className={`${readerFontClass} text-xl sm:text-3xl font-bold underline underline-offset-4 decoration-2 leading-snug text-balance`}>
                      {chapterAnnouncement.title}
                    </span>
                  </div>
                ) : (
                  <>
                    <div
                      aria-hidden="true"
                      className={`pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 w-[1.5px] h-3 ${styles.reticleTick}`}
                    />
                    <div
                      aria-hidden="true"
                      className={`pointer-events-none absolute bottom-0 left-1/2 -translate-x-1/2 w-[1.5px] h-3 ${styles.reticleTick}`}
                    />

                    <div
                      ref={sentenceRailRef}
                      className={`relative w-full overflow-hidden flex items-center h-[1.65em] ${sentenceFontSize}`}
                      style={{
                        maskImage:
                          'linear-gradient(to right, transparent 0%, black 12%, black 88%, transparent 100%)',
                        WebkitMaskImage:
                          'linear-gradient(to right, transparent 0%, black 12%, black 88%, transparent 100%)',
                      }}
                    >
                      {currentSentence ? (
                        <div
                          className={`inline-flex items-baseline whitespace-nowrap ${readerFontClass} font-normal leading-[1.4] will-change-transform ${
                            sentenceOffset.animate ? 'transition-transform duration-150 ease-out' : ''
                          }`}
                          style={{ transform: `translate3d(${sentenceOffset.x}px, 0, 0)` }}
                        >
                          {currentSentence.words.map((tok) => {
                            const isActive = tok.globalIndex === wordIndex;
                            const isRead = tok.globalIndex < wordIndex;
                            return (
                              <span
                                key={tok.globalIndex}
                                ref={isActive ? activeSentenceWordRef : undefined}
                                onClick={(e) => {
                                  if (!isPlaying) {
                                    e.stopPropagation();
                                    setWordIndex(tok.globalIndex);
                                  }
                                }}
                                className={`inline-block px-1 transition-colors duration-100 leading-[1.45] ${
                                  !isPlaying ? 'cursor-pointer' : ''
                                } ${
                                  isActive
                                    ? styles.activeSentenceWord
                                    : isRead
                                      ? 'opacity-45'
                                      : 'opacity-80 hover:opacity-100'
                                }`}
                              >
                                {tok.word}
                              </span>
                            );
                          })}
                        </div>
                      ) : (
                        <p className={`text-center text-sm ${styles.muted}`}>End of book reached.</p>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Next sentence cue — clamped safely between center rail and bottom dock */}
            {!isPlaying && nextSentence && nextSentence.chapterIndex === currentChapterIndex && (
              <div className="pointer-events-none absolute inset-x-4 sm:inset-x-8 top-[calc(50%+4.75rem)] sm:top-[calc(50%+5.5rem)] bottom-[10.5rem] sm:bottom-[9.5rem] z-10 flex items-start justify-center overflow-hidden">
                <p
                  onClick={(e) => {
                    e.stopPropagation();
                    setWordIndex(nextSentence.startWordGlobalIndex);
                  }}
                  className={`pointer-events-auto max-w-2xl text-center ${readerFontClass} text-sm sm:text-base leading-relaxed opacity-45 hover:opacity-80 transition-opacity cursor-pointer line-clamp-2 ${styles.primary}`}
                >
                  {nextSentence.text}
                </p>
              </div>
            )}
          </main>
        )}

        {/* MODE 3: PAGINATED CHAPTER VIEW (SCREEN-FITTED BY WORDS, MARGIN-SAFE PAGE BUTTONS) */}
        {mode === 'page' && (
          <main
            ref={pageStageRef}
            onClick={handlePageStageTap}
            className={`relative flex-1 overflow-hidden flex items-center justify-center px-14 sm:px-20 select-none cursor-pointer ${
              showChrome
                ? 'py-6 sm:py-10'
                : 'pt-[calc(1.5rem+env(safe-area-inset-top,0px))] pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] sm:py-10'
            }`}
          >
            {/* Left Margin Page Control (strictly inside left gutter, never covers text) */}
            <button
              type="button"
              disabled={!canGoPrevPage}
              onClick={(e) => {
                e.stopPropagation();
                turnPage(-1);
              }}
              aria-label="Previous page"
              className={`group absolute inset-y-0 left-0 z-20 w-12 sm:w-16 flex items-center justify-center transition-opacity focus-visible:outline-none ${
                canGoPrevPage ? 'cursor-pointer' : 'pointer-events-none opacity-0'
              }`}
            >
              <span
                className={`w-9 h-9 rounded-full border flex items-center justify-center opacity-60 sm:opacity-0 sm:group-hover:opacity-90 group-focus-visible:opacity-100 transition-opacity duration-150 ${styles.dock}`}
              >
                <ChevronLeft className="w-4 h-4" />
              </span>
            </button>

            {/* Right Margin Page Control (strictly inside right gutter, never covers text) */}
            <button
              type="button"
              disabled={!canGoNextPage}
              onClick={(e) => {
                e.stopPropagation();
                turnPage(1);
              }}
              aria-label="Next page"
              className={`group absolute inset-y-0 right-0 z-20 w-12 sm:w-16 flex items-center justify-center transition-opacity focus-visible:outline-none ${
                canGoNextPage ? 'cursor-pointer' : 'pointer-events-none opacity-0'
              }`}
            >
              <span
                className={`w-9 h-9 rounded-full border flex items-center justify-center opacity-60 sm:opacity-0 sm:group-hover:opacity-90 group-focus-visible:opacity-100 transition-opacity duration-150 ${styles.dock}`}
              >
                <ChevronRight className="w-4 h-4" />
              </span>
            </button>

            {/* Centered Book Page Column */}
            <article
              className="relative z-10 w-full h-full flex flex-col justify-start mx-auto overflow-hidden"
              style={{ maxWidth: `${pageTypo.maxColumnWidthPx}px` }}
            >
              {currentPageIndex === 0 && (
                <div className="mb-6 shrink-0">
                  <p className={`text-xs font-mono tabular-nums mb-1.5 ${styles.muted}`}>
                    Chapter {currentChapterIndex + 1} of {chapters.length}
                    {currentChapterPageMeta
                      ? ` · ${formatReadingDuration(currentChapterPageMeta.wordCount, wpm)}`
                      : ''}
                  </p>
                  <h2 className={`${readerFontClass} text-xl sm:text-[26px] font-semibold leading-snug text-balance`}>
                    {currentChapter?.title}
                  </h2>
                </div>
              )}

              <div
                className={`${readerFontClass} flex-1 overflow-hidden`}
                style={{
                  fontSize: `${pageTypo.fontSizePx}px`,
                  lineHeight: `${pageTypo.lineHeightPx}px`,
                }}
              >
                {activePage && activePage.paragraphs.length > 0 ? (
                  activePage.paragraphs.map((para, idx) => (
                    <p
                      key={`${activePage.pageIndex}_${para.paragraphIndex}_${idx}`}
                      style={{
                        marginBottom:
                          idx < activePage.paragraphs.length - 1
                            ? `${pageTypo.paragraphGapPx}px`
                            : '0px',
                      }}
                    >
                      {para.words.map((w) => {
                        const isCursor = w.globalIndex === wordIndex;
                        return (
                          <span
                            key={w.globalIndex}
                            className={isCursor ? `${styles.highlightWord} rounded px-0.5` : undefined}
                          >
                            {w.word}{' '}
                          </span>
                        );
                      })}
                    </p>
                  ))
                ) : (
                  <p className={`text-sm ${styles.muted}`}>End of chapter.</p>
                )}
              </div>
            </article>
          </main>
        )}
      </div>

      {/* Bottom-Center Part / Chapter Name just above the 2px Progress Hairline during full-screen reading */}
      {!showChrome && (
        <div
          aria-live="polite"
          className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex flex-col items-center"
        >
          <div className="w-full max-w-2xl px-6 pb-2 text-center">
            <p
              className={`font-serif text-xs sm:text-sm truncate transition-all duration-200 ${
                chapterAnnouncement
                  ? `${styles.primary} font-bold underline underline-offset-4 decoration-2`
                  : `${styles.muted} opacity-75`
              }`}
            >
              {currentChapterLabel}
            </p>
          </div>
          <div className={`w-full h-[2px] ${styles.progressTrack}`}>
            <div
              className={`h-full transition-[width] duration-150 ${styles.progressFill}`}
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>
      )}

      {/* Clean Floating Control Dock (100% crisp when paused, hidden completely during playback) */}
      <footer
        aria-hidden={!showChrome}
        className={`${bottomChromePositionClass} transition-opacity duration-200 ${chromeVisibilityClass}`}
      >
        {mode !== 'page' ? (
          <div
            ref={readerDockRef}
            className={`max-w-2xl mx-auto rounded-2xl border backdrop-blur-md px-3.5 sm:px-5 py-3.5 space-y-3 overflow-hidden ${styles.dock}`}
          >
            {/* Part / Chapter Name Centered Just Above the Progress Line */}
            <div className="space-y-1.5">
              <p
                className={`font-serif text-xs sm:text-sm text-center truncate px-2 ${
                  wordIndex === currentChapterStartWord
                    ? `${styles.primary} font-bold underline underline-offset-4`
                    : styles.muted
                }`}
              >
                {currentChapterLabel}
              </p>

              {/* Slim Scrubber Row with Word-Count Progress */}
              <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                <span className={`text-[11px] font-mono tabular-nums whitespace-nowrap shrink-0 ${styles.muted}`}>
                  {isDockCongested
                    ? `p. ${currentBookPageNumber}/${totalBookPages}`
                    : `p. ${currentBookPageNumber} / ${totalBookPages}`}
                </span>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, totalWords - 1)}
                  value={wordIndex}
                  onChange={(e) => {
                    const nextIdx = Number(e.target.value);
                    announcedChapterRef.current = null;
                    setChapterAnnouncement(null);
                    setWordIndex(nextIdx);
                  }}
                  onMouseUp={() => persistProgressNow(wordIndex, true)}
                  onTouchEnd={() => persistProgressNow(wordIndex, true)}
                  aria-label="Reading position in words"
                  className="flex-1 min-w-0 h-1 accent-[var(--app-accent)] cursor-pointer"
                />
                <span className={`text-[11px] font-mono tabular-nums whitespace-nowrap shrink-0 ${styles.muted}`}>
                  {remainingDurationLabel} left
                </span>
              </div>
            </div>

            {/* Clean Single-Row Transport + Unified WPM Control + Punctuation Pauses */}
            <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
              {/* Playback & Navigation Buttons */}
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    announcedChapterRef.current = null;
                    setChapterAnnouncement(null);
                    setIsPlaying(false);
                    setWordIndex(tokenized.chapterStartWordIndices[currentChapterIndex] ?? 0);
                  }}
                  title="Restart chapter"
                  aria-label="Restart chapter"
                  className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors ${styles.muted} ${styles.ghostHover}`}
                >
                  <RotateCcw className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() =>
                    mode === 'sentence'
                      ? jumpToSentence(-1)
                      : setWordIndex((prev) => Math.max(0, prev - 15))
                  }
                  title={mode === 'sentence' ? 'Previous sentence' : 'Back 15 words'}
                  aria-label={mode === 'sentence' ? 'Previous sentence' : 'Back 15 words'}
                  className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors ${styles.primary} ${styles.ghostHover}`}
                >
                  <SkipBack className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => setIsPlaying((prev) => !prev)}
                  title={isPlaying ? 'Pause' : wordIndex > 0 ? 'Resume' : 'Read'}
                  aria-label={isPlaying ? 'Pause' : wordIndex > 0 ? 'Resume' : 'Read'}
                  className={`inline-flex items-center justify-center gap-2 h-9 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    isDockCongested ? 'w-10 px-0' : 'px-5'
                  } ${styles.primaryBtn}`}
                >
                  {isPlaying ? (
                    <>
                      <Pause className="w-3.5 h-3.5" />
                      {!isDockCongested && <span>Pause</span>}
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5 fill-current" />
                      {!isDockCongested && <span>{wordIndex > 0 ? 'Resume' : 'Read'}</span>}
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    mode === 'sentence'
                      ? jumpToSentence(1)
                      : setWordIndex((prev) => Math.min(totalWords - 1, prev + 15))
                  }
                  title={mode === 'sentence' ? 'Next sentence' : 'Forward 15 words'}
                  aria-label={mode === 'sentence' ? 'Next sentence' : 'Forward 15 words'}
                  className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors ${styles.primary} ${styles.ghostHover}`}
                >
                  <SkipForward className="w-4 h-4" />
                </button>
              </div>

              {/* Single Unified WPM Control, Punctuation Pauses & Optional Dynamic Strict-WPM Toggle */}
              <div className="flex items-center gap-1.5">
                <div className={`flex items-center gap-0.5 p-0.5 rounded-xl ${styles.track}`}>
                  <button
                    type="button"
                    onClick={() => handleSpeedUpdate(wpm - 20)}
                    aria-label="Decrease speed by 20 WPM"
                    className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${styles.primary} ${styles.ghostHover}`}
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="font-mono tabular-nums text-xs font-medium px-1.5 min-w-[60px] text-center whitespace-nowrap">
                    {wpm} <span className={styles.muted}>wpm</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => handleSpeedUpdate(wpm + 20)}
                    aria-label="Increase speed by 20 WPM"
                    className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${styles.primary} ${styles.ghostHover}`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const next = !smartPauses;
                    setSmartPauses(next);
                    onSmartPausesChange?.(next);
                  }}
                  aria-pressed={smartPauses}
                  aria-label="Toggle smart punctuation pauses"
                  title="Natural pauses at periods, commas, and paragraph breaks"
                  className={`inline-flex items-center justify-center gap-1.5 h-8 rounded-xl text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    isDockCongested ? 'w-8 px-0' : 'px-2.5'
                  } ${
                    smartPauses
                      ? `${styles.activeSegment} border ${styles.border}`
                      : `${styles.muted} ${styles.ghostHover}`
                  }`}
                >
                  <Timer className="w-3.5 h-3.5 shrink-0" />
                  {!isDockCongested && <span>Pauses</span>}
                </button>

                <button
                  type="button"
                  onClick={handleToggleDynamicWpm}
                  aria-pressed={dynamicWpm}
                  aria-label="Toggle dynamic strict WPM"
                  title={`Dynamic WPM: dynamically adjusts word speed so strictly ${wpm} words are read per minute including all pauses`}
                  className={`inline-flex items-center justify-center gap-1.5 h-8 rounded-xl text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    isDockCongested ? 'w-8 px-0' : 'px-2.5'
                  } ${
                    dynamicWpm
                      ? `${styles.activeSegment} border ${styles.border}`
                      : `${styles.muted} ${styles.ghostHover}`
                  }`}
                >
                  <Gauge className="w-3.5 h-3.5 shrink-0" />
                  {!isDockCongested && <span>Dynamic</span>}
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* Paginated Chapter View Footer with Part / Chapter Name Centered Just Above Progress Line */
          <div className={`border-t px-4 sm:px-6 py-2.5 backdrop-blur-md ${styles.bar}`}>
            <div className="max-w-3xl mx-auto space-y-1.5">
              <p
                className={`font-serif text-xs sm:text-sm text-center truncate px-2 ${
                  currentPageIndex === 0
                    ? `${styles.primary} font-bold underline underline-offset-4`
                    : styles.muted
                }`}
              >
                {currentChapterLabel}
              </p>
              <div className="flex items-center gap-3">
                <span className={`text-[11px] font-mono tabular-nums whitespace-nowrap ${styles.muted}`}>
                  {remainingDurationLabel} left
                </span>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, totalWords - 1)}
                  value={wordIndex}
                  onChange={(e) => {
                    announcedChapterRef.current = null;
                    setChapterAnnouncement(null);
                    setWordIndex(Number(e.target.value));
                  }}
                  onMouseUp={() => persistProgressNow(wordIndex, true)}
                  onTouchEnd={() => persistProgressNow(wordIndex, true)}
                  aria-label="Reading position in words"
                  className="flex-1 h-1 accent-[var(--app-accent)] cursor-pointer"
                />
                <span className={`text-[11px] font-mono tabular-nums whitespace-nowrap ${styles.muted}`}>
                  Page {currentBookPageNumber} / {totalBookPages}
                </span>
              </div>
            </div>
          </div>
        )}
      </footer>

      {/* Table of Contents Slide-Over Drawer (top-level z-50 sibling above z-40 header & z-30 dock) */}
      {showToc && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex justify-end"
          onClick={() => setShowToc(false)}
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            className={`w-80 max-w-full h-full border-l overflow-y-auto pt-safe pb-safe shadow-2xl ${styles.root} ${styles.border}`}
          >
            <div className="p-5">
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="min-w-0">
                <h2 className="font-serif text-base font-semibold">Chapters</h2>
                <p className={`text-[11px] font-mono tabular-nums mt-0.5 ${styles.muted}`}>
                  {totalBookPages.toLocaleString()} pages · {totalBookDurationLabel} @ {wpm} WPM
                </p>
                <p className={`text-[10px] font-mono tabular-nums ${styles.muted} opacity-80`}>
                  {getFontFamilyLabel(fontFamily, customFont?.name)} · {getFontSizeLabel(fontSizeLevel)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowToc(false)}
                className={`text-xs font-medium px-2.5 py-1 rounded-md transition-colors shrink-0 cursor-pointer ${styles.muted} ${styles.ghostHover}`}
              >
                Close
              </button>
            </div>
            <div className="space-y-1">
              {chapters.map((ch, idx) => {
                const pageMeta = paginatedBook.chapterIndex[idx];
                const durationLabel = formatReadingDuration(
                  pageMeta?.wordCount ?? ch.wordCount,
                  wpm
                );
                const pageRangeLabel = pageMeta
                  ? formatPageRange(pageMeta.startPage, pageMeta.endPage)
                  : '';
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => jumpToChapter(idx)}
                    className={`w-full text-left px-3 py-2.5 rounded-xl text-sm transition-colors flex items-start gap-2.5 cursor-pointer ${
                      idx === currentChapterIndex
                        ? styles.primaryBtn
                        : `${styles.ghostHover} ${styles.primary}`
                    }`}
                  >
                    <span
                      className={`font-mono tabular-nums text-xs pt-0.5 w-6 shrink-0 ${
                        idx === currentChapterIndex ? 'opacity-80' : styles.muted
                      }`}
                    >
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <div className="min-w-0 flex-1">
                      <span className="line-clamp-2 font-medium leading-snug">{ch.title}</span>
                      <span
                        className={`flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums mt-0.5 ${
                          idx === currentChapterIndex ? 'opacity-80' : styles.muted
                        }`}
                      >
                        <span>{pageRangeLabel}</span>
                        <span>{durationLabel}</span>
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
