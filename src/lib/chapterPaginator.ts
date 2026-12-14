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

export interface PageTypographyConfig {
  fontSizePx: number;
  lineHeightPx: number;
  paragraphGapPx: number;
  maxColumnWidthPx: number;
}

export function getPageTypography(fontSizeLevel: number): PageTypographyConfig {
  if (fontSizeLevel === 0) {
    return {
      fontSizePx: 16,
      lineHeightPx: 28,
      paragraphGapPx: 14,
      maxColumnWidthPx: 620,
    };
  }
  if (fontSizeLevel === 2) {
    return {
      fontSizePx: 21,
      lineHeightPx: 36,
      paragraphGapPx: 18,
      maxColumnWidthPx: 660,
    };
  }
  return {
    fontSizePx: 18,
    lineHeightPx: 32,
    paragraphGapPx: 16,
    maxColumnWidthPx: 640,
  };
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
 * Divides a chapter into screen-fitted pages by measuring words against the
 * active viewport dimensions and typography scale so every page fits comfortably
 * without vertical scrolling.
 */
export function paginateChapterByViewport(params: {
  chapterTitle: string;
  chapterContent: string;
  chapterStartWordIndex: number;
  containerWidth: number;
  containerHeight: number;
  fontSizeLevel: number;
}): ChapterPage[] {
  const {
    chapterTitle,
    chapterContent,
    chapterStartWordIndex,
    containerWidth,
    containerHeight,
    fontSizeLevel,
  } = params;

  const typo = getPageTypography(fontSizeLevel);
  // Matches ReaderStudio page stage gutters (px-14 = 112px on mobile, sm:px-20 = 160px on desktop)
  const horizontalPadding = containerWidth < 640 ? 112 : 160;
  const textWidth = Math.max(200, Math.min(containerWidth - horizontalPadding, typo.maxColumnWidthPx));
  const verticalPadding = containerHeight < 520 ? 64 : 96;
  const maxPageHeight = Math.max(160, containerHeight - verticalPadding);

  const fontSpec = `400 ${typo.fontSizePx}px Fraunces, Georgia, Cambria, serif`;
  const ctx = getMeasureContext(fontSpec);
  const measureWidth = (text: string): number => {
    if (ctx) {
      // Small safety buffer accounts for optical font sizing & browser kerning differences
      return ctx.measureText(text).width * 1.05;
    }
    return text.length * typo.fontSizePx * 0.54;
  };
  const spaceWidth = measureWidth(' ');

  // Reserve header height on Page 1 of the chapter
  const headingFontSize = containerWidth < 640 ? 22 : 28;
  const headingCharsPerLine = Math.max(18, Math.floor(textWidth / (headingFontSize * 0.56)));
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
        // Need a new line's vertical height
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
        // Wrap to next line — check if next line fits on this page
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
