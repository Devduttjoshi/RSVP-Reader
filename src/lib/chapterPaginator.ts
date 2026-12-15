import type { BookChapter, FontSizeLevel, ReaderFontFamily } from '../types/library';

export interface PageWord {
  globalIndex: number;
  word: string;
}

export interface PageParagraph {
  paragraphIndex: number;
  isContinuation: boolean;
  words: PageWord[];
}

export interface ChapterPage {
  pageIndex: number;
  paragraphs: PageParagraph[];
  startWordGlobalIndex: number;
  endWordGlobalIndex: number;
  wordCount: number;
}

export interface ChapterPageIndexEntry {
  chapterIndex: number;
  chapterId: string;
  title: string;
  wordCount: number;
  /** 1-indexed book-wide starting page number */
  startPage: number;
  /** 1-indexed book-wide ending page number */
  endPage: number;
  pageCount: number;
  startWordGlobalIndex: number;
  endWordGlobalIndex: number;
}

export interface PaginatedBook {
  totalPages: number;
  totalWords: number;
  pagesByChapter: ChapterPage[][];
  chapterIndex: ChapterPageIndexEntry[];
}

export interface PageTypographyConfig {
  fontSizePx: number;
  lineHeightPx: number;
  paragraphGapPx: number;
  maxColumnWidthPx: number;
}

export interface PaginatableChapterInput {
  id?: string;
  title: string;
  content: string;
  wordCount?: number;
}

export function getFontFamilyCss(fontFamily: ReaderFontFamily): string {
  switch (fontFamily) {
    case 'sans':
      return '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    case 'mono':
      return '"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
    case 'custom':
      return '"RSVPReaderCustomFont", "Fraunces", Georgia, Cambria, serif';
    case 'serif':
    default:
      return '"Fraunces", Georgia, Cambria, "Times New Roman", serif';
  }
}

export function getFontFamilyClass(fontFamily: ReaderFontFamily): string {
  switch (fontFamily) {
    case 'sans':
      return 'font-sans';
    case 'mono':
      return 'font-mono';
    case 'custom':
      return 'font-custom';
    case 'serif':
    default:
      return 'font-serif';
  }
}

export function getFontFamilyLabel(
  fontFamily: ReaderFontFamily,
  customFontName?: string | null
): string {
  switch (fontFamily) {
    case 'sans':
      return 'Sans';
    case 'mono':
      return 'Mono';
    case 'custom':
      return customFontName?.trim() ? customFontName.trim() : 'Custom';
    case 'serif':
    default:
      return 'Serif';
  }
}

export function getFontSizeLabel(fontSizeLevel: FontSizeLevel): string {
  if (fontSizeLevel === 0) return 'Compact';
  if (fontSizeLevel === 2) return 'Large';
  return 'Standard';
}

export function getPageTypography(
  fontSizeLevel: number,
  fontFamily: ReaderFontFamily = 'serif'
): PageTypographyConfig {
  // Mono glyphs carry slightly wider horizontal advance; scale gently so line cadence stays balanced
  const monoAdjust = fontFamily === 'mono' ? -1 : 0;

  if (fontSizeLevel === 0) {
    return {
      fontSizePx: 16 + monoAdjust,
      lineHeightPx: 28,
      paragraphGapPx: 14,
      maxColumnWidthPx: 620,
    };
  }
  if (fontSizeLevel === 2) {
    return {
      fontSizePx: 21 + monoAdjust,
      lineHeightPx: 36,
      paragraphGapPx: 18,
      maxColumnWidthPx: 660,
    };
  }
  return {
    fontSizePx: 18 + monoAdjust,
    lineHeightPx: 32,
    paragraphGapPx: 16,
    maxColumnWidthPx: 640,
  };
}

export function getEstimatedPageViewport(): { width: number; height: number } {
  if (typeof window === 'undefined') {
    return { width: 900, height: 560 };
  }
  return {
    width: window.innerWidth,
    height: Math.max(320, window.innerHeight - 170),
  };
}

/**
 * Formats reading duration derived from word count and active WPM.
 */
export function formatReadingDuration(wordCount: number, wpm: number): string {
  if (wordCount <= 0) return '0m';
  const safeWpm = Math.max(60, wpm || 300);
  const totalMinutes = wordCount / safeWpm;
  if (totalMinutes < 0.75) return '< 1m';
  const roundedMinutes = Math.round(totalMinutes);
  if (roundedMinutes < 60) return `${roundedMinutes}m`;
  const hours = Math.floor(roundedMinutes / 60);
  const mins = roundedMinutes % 60;
  return mins === 0 ? `${hours}h` : `${hours}h ${mins}m`;
}

/**
 * Formats a chapter's 1-indexed book-wide page span.
 */
export function formatPageRange(startPage: number, endPage: number): string {
  if (endPage <= startPage) return `p. ${startPage}`;
  return `p. ${startPage}–${endPage}`;
}

let cachedMeasureCanvas: HTMLCanvasElement | null = null;

function getMeasureContext(fontSpec: string): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (!cachedMeasureCanvas) {
    cachedMeasureCanvas = document.createElement('canvas');
  }
  const ctx = cachedMeasureCanvas.getContext('2d');
  if (ctx) {
    ctx.font = fontSpec;
  }
  return ctx;
}

/**
 * Measures a single string's pixel width for a given font family & pixel size.
 */
export function measureTextWidthPx(
  text: string,
  fontSizePx: number,
  fontFamily: ReaderFontFamily,
  weight = 500
): number {
  const fontSpec = `${weight} ${fontSizePx}px ${getFontFamilyCss(fontFamily)}`;
  const ctx = getMeasureContext(fontSpec);
  if (ctx) {
    return ctx.measureText(text).width;
  }
  const fallbackRatio = fontFamily === 'mono' ? 0.62 : fontFamily === 'sans' ? 0.54 : 0.56;
  return text.length * fontSizePx * fallbackRatio;
}

/**
 * Divides a single chapter into screen-fitted pages by measuring words against the
 * active viewport dimensions, font type, and font size so every page fits comfortably
 * without vertical scrolling.
 */
export function paginateChapterByViewport(params: {
  chapterTitle: string;
  chapterContent: string;
  chapterStartWordIndex: number;
  containerWidth: number;
  containerHeight: number;
  fontSizeLevel: number;
  fontFamily?: ReaderFontFamily;
  wordWidthCache?: Map<string, number>;
}): ChapterPage[] {
  const {
    chapterTitle,
    chapterContent,
    chapterStartWordIndex,
    containerWidth,
    containerHeight,
    fontSizeLevel,
    fontFamily = 'serif',
    wordWidthCache,
  } = params;

  const typo = getPageTypography(fontSizeLevel, fontFamily);
  // Matches ReaderStudio page stage gutters (px-14 = 112px on mobile, sm:px-20 = 160px on desktop)
  const horizontalPadding = containerWidth < 640 ? 112 : 160;
  const textWidth = Math.max(200, Math.min(containerWidth - horizontalPadding, typo.maxColumnWidthPx));
  const verticalPadding = containerHeight < 520 ? 64 : 96;
  const maxPageHeight = Math.max(160, containerHeight - verticalPadding);

  const fontSpec = `400 ${typo.fontSizePx}px ${getFontFamilyCss(fontFamily)}`;
  const ctx = getMeasureContext(fontSpec);
  const safetyScale =
    fontFamily === 'mono' ? 1.03 : fontFamily === 'sans' ? 1.04 : fontFamily === 'custom' ? 1.06 : 1.05;
  const fallbackCharRatio = fontFamily === 'mono' ? 0.62 : fontFamily === 'sans' ? 0.52 : 0.54;

  const measureWidth = (text: string): number => {
    if (wordWidthCache) {
      const cached = wordWidthCache.get(text);
      if (cached !== undefined) return cached;
    }
    const width = ctx
      ? ctx.measureText(text).width * safetyScale
      : text.length * typo.fontSizePx * fallbackCharRatio;
    if (wordWidthCache) {
      wordWidthCache.set(text, width);
    }
    return width;
  };
  const spaceWidth = measureWidth(' ');

  // Reserve header height on Page 1 of the chapter
  const headingFontSize = containerWidth < 640 ? 22 : 28;
  const headingCharFactor = fontFamily === 'mono' ? 0.64 : 0.56;
  const headingCharsPerLine = Math.max(16, Math.floor(textWidth / (headingFontSize * headingCharFactor)));
  const headingLines = Math.max(1, Math.ceil((chapterTitle || 'Chapter').length / headingCharsPerLine));
  const firstPageHeaderHeight = 24 + headingLines * (headingFontSize * 1.25) + 26;

  // Extract paragraphs using exact same split/word logic as tokenizeBookChapters so globalIndex matches 1:1
  const rawParagraphs = chapterContent
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const pages: ChapterPage[] = [];
  let currentParagraphs: PageParagraph[] = [];
  let currentStartIdx = -1;
  let currentEndIdx = -1;
  let currentWordCount = 0;

  let usedHeight = firstPageHeaderHeight;
  let currentLineWidth = 0;
  let lineHasWords = false;

  const commitPage = () => {
    if (currentParagraphs.length === 0) return;
    pages.push({
      pageIndex: pages.length,
      paragraphs: currentParagraphs,
      startWordGlobalIndex: currentStartIdx,
      endWordGlobalIndex: currentEndIdx,
      wordCount: currentWordCount,
    });
    currentParagraphs = [];
    currentStartIdx = -1;
    currentEndIdx = -1;
    currentWordCount = 0;
    usedHeight = 0;
    currentLineWidth = 0;
    lineHasWords = false;
  };

  let runningGlobalIdx = chapterStartWordIndex;

  for (let pIdx = 0; pIdx < rawParagraphs.length; pIdx++) {
    const para = rawParagraphs[pIdx];
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;

    // Add paragraph spacing if not the first content on this page
    if (currentParagraphs.length > 0) {
      if (usedHeight + typo.paragraphGapPx + typo.lineHeightPx > maxPageHeight) {
        commitPage();
      } else {
        usedHeight += typo.paragraphGapPx;
        currentLineWidth = 0;
        lineHasWords = false;
      }
    }

    let activeParaBlock: PageParagraph = {
      paragraphIndex: pIdx,
      isContinuation: false,
      words: [],
    };
    let paraStartedOnPage = false;

    for (let wIdx = 0; wIdx < words.length; wIdx++) {
      const word = words[wIdx];
      const globalIndex = runningGlobalIdx++;
      const wWidth = measureWidth(word);

      // Check if word fits on current line
      if (!lineHasWords) {
        if (usedHeight + typo.lineHeightPx > maxPageHeight && currentWordCount > 0) {
          if (activeParaBlock.words.length > 0) {
            currentParagraphs.push(activeParaBlock);
          }
          commitPage();
          activeParaBlock = {
            paragraphIndex: pIdx,
            isContinuation: paraStartedOnPage,
            words: [],
          };
        }
        usedHeight += typo.lineHeightPx;
        currentLineWidth = wWidth;
        lineHasWords = true;
      } else if (currentLineWidth + spaceWidth + wWidth > textWidth) {
        if (usedHeight + typo.lineHeightPx > maxPageHeight && currentWordCount > 0) {
          if (activeParaBlock.words.length > 0) {
            currentParagraphs.push(activeParaBlock);
          }
          commitPage();
          activeParaBlock = {
            paragraphIndex: pIdx,
            isContinuation: true,
            words: [],
          };
          usedHeight = typo.lineHeightPx;
          currentLineWidth = wWidth;
          lineHasWords = true;
        } else {
          usedHeight += typo.lineHeightPx;
          currentLineWidth = wWidth;
          lineHasWords = true;
        }
      } else {
        currentLineWidth += spaceWidth + wWidth;
      }

      activeParaBlock.words.push({ globalIndex, word });
      paraStartedOnPage = true;
      if (currentStartIdx === -1) currentStartIdx = globalIndex;
      currentEndIdx = globalIndex;
      currentWordCount += 1;
    }

    if (activeParaBlock.words.length > 0) {
      currentParagraphs.push(activeParaBlock);
    }
    currentLineWidth = 0;
    lineHasWords = false;
  }

  commitPage();

  if (pages.length === 0) {
    pages.push({
      pageIndex: 0,
      paragraphs: [],
      startWordGlobalIndex: chapterStartWordIndex,
      endWordGlobalIndex: chapterStartWordIndex,
      wordCount: 0,
    });
  }

  return pages;
}

/**
 * Parses an entire loaded book into screen-fitted pages based on the selected font type,
 * font size, and viewport dimensions, then indexes every chapter with 1-based book-wide
 * page numbers and exact word counts for live WPM-based reading duration calculations.
 */
export function paginateBookChapters(params: {
  chapters: ReadonlyArray<BookChapter | PaginatableChapterInput>;
  chapterStartWordIndices?: number[];
  containerWidth: number;
  containerHeight: number;
  fontSizeLevel: number;
  fontFamily: ReaderFontFamily;
}): PaginatedBook {
  const {
    chapters,
    chapterStartWordIndices,
    containerWidth,
    containerHeight,
    fontSizeLevel,
    fontFamily,
  } = params;

  const pagesByChapter: ChapterPage[][] = [];
  const chapterIndex: ChapterPageIndexEntry[] = [];
  const wordWidthCache = new Map<string, number>();

  let runningPageNumber = 1;
  let runningWordIndex = 0;

  for (let idx = 0; idx < chapters.length; idx++) {
    const ch = chapters[idx];
    const startWord = chapterStartWordIndices?.[idx] ?? runningWordIndex;

    const pages = paginateChapterByViewport({
      chapterTitle: ch.title,
      chapterContent: ch.content,
      chapterStartWordIndex: startWord,
      containerWidth,
      containerHeight,
      fontSizeLevel,
      fontFamily,
      wordWidthCache,
    });

    const pageCount = Math.max(1, pages.length);
    const startPage = runningPageNumber;
    const endPage = startPage + pageCount - 1;
    const chapterWords = pages.reduce((sum, p) => sum + p.wordCount, 0);
    const wordCount = chapterWords > 0 ? chapterWords : ch.wordCount ?? 0;
    const lastPage = pages[pages.length - 1];
    const endWord = lastPage ? lastPage.endWordGlobalIndex : startWord;

    pagesByChapter.push(pages);
    chapterIndex.push({
      chapterIndex: idx,
      chapterId: ch.id ?? `ch_${idx}`,
      title: ch.title,
      wordCount,
      startPage,
      endPage,
      pageCount,
      startWordGlobalIndex: startWord,
      endWordGlobalIndex: endWord,
    });

    runningPageNumber = endPage + 1;
    runningWordIndex = startWord + wordCount;
  }

  return {
    totalPages: Math.max(0, runningPageNumber - 1),
    totalWords: runningWordIndex,
    pagesByChapter,
    chapterIndex,
  };
}
