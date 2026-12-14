import {
  SCHEMA_LIMITS,
  type BookChapter,
  type ParsedEpubResult,
  type TokenizedBook,
  type TokenizedSentence,
  type TokenizedWord,
} from '../types/library';
import {
  normalizeArchivePath,
  openTolerantEpubArchive,
  type TolerantArchive,
} from './tolerantZip';

function safeDecodePath(p: string): string {
  try {
    return decodeURIComponent(p);
  } catch {
    return p;
  }
}

function resolveZipPath(baseDir: string, relativePath: string): string {
  const cleanRel = safeDecodePath(relativePath.split('#')[0].split('?')[0]).replace(/\\/g, '/');
  if (!baseDir) return normalizeArchivePath(cleanRel);
  const stack = normalizeArchivePath(baseDir).split('/').filter(Boolean);
  for (const part of cleanRel.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      stack.pop();
    } else {
      stack.push(part);
    }
  }
  return stack.join('/');
}

function getDirName(filePath: string): string {
  const norm = normalizeArchivePath(filePath);
  const idx = norm.lastIndexOf('/');
  return idx === -1 ? '' : norm.slice(0, idx);
}

function parseXmlResilient(rawXml: string): Document {
  const cleaned = rawXml.replace(/^\uFEFF/, '').trim();
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(cleaned, 'application/xml');
  if (xmlDoc.getElementsByTagName('parsererror').length === 0) {
    return xmlDoc;
  }
  // Fallback to HTML parser for EPUBs with unescaped ampersands or slightly malformed XML
  return parser.parseFromString(cleaned, 'text/html');
}

function getElementsByLocalName(doc: Document, localName: string): Element[] {
  const target = localName.toLowerCase();
  const all = doc.getElementsByTagName('*');
  const matches: Element[] = [];
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    const local = (el.localName || el.nodeName.split(':').pop() || '').toLowerCase();
    if (local === target) {
      matches.push(el);
    }
  }
  return matches;
}

function getFirstTextByLocalName(doc: Document, localNames: string[]): string {
  const all = doc.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    const local = (el.localName || el.nodeName.split(':').pop() || '').toLowerCase();
    if (localNames.includes(local)) {
      const text = (el.textContent || '').trim();
      if (text) return text;
    }
  }
  return '';
}

async function compressCoverImage(blob: Blob): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(blob);
    img.onload = () => {
      try {
        const maxWidth = 360;
        const maxHeight = 480;
        const scale = Math.min(maxWidth / img.width, maxHeight / img.height, 1);
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          resolve('');
          return;
        }
        ctx.fillStyle = '#F8F9FB';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        let dataUrl = canvas.toDataURL('image/jpeg', 0.78);
        if (dataUrl.length > SCHEMA_LIMITS.COVER_URL_MAX) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.55);
        }
        URL.revokeObjectURL(url);
        resolve(dataUrl.length <= SCHEMA_LIMITS.COVER_URL_MAX ? dataUrl : '');
      } catch {
        URL.revokeObjectURL(url);
        resolve('');
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve('');
    };
    img.src = url;
  });
}

function extractChapterFromHtml(htmlString: string, fallbackTitle: string): { title: string; content: string } {
  const parser = new DOMParser();
  const doc = parser.parseFromString(htmlString.replace(/^\uFEFF/, ''), 'text/html');

  // Remove non-reading elements
  doc.querySelectorAll('script, style, noscript, nav, svg, header, footer').forEach((node) => node.remove());

  const headingEl = doc.querySelector('h1, h2, h3, title');
  const rawTitle = (headingEl?.textContent || '').replace(/\s+/g, ' ').trim();
  const title = rawTitle && rawTitle.length <= 160 ? rawTitle : fallbackTitle;

  const blockEls = Array.from(doc.querySelectorAll('p, blockquote, h1, h2, h3, h4, li'));
  const paragraphs: string[] = [];

  if (blockEls.length > 0) {
    for (const el of blockEls) {
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (text.length >= 2) {
        // Avoid duplicating heading as first paragraph if identical
        if (paragraphs.length === 0 && text === title && el.matches('h1, h2, h3')) {
          continue;
        }
        paragraphs.push(text);
      }
    }
  } else {
    const bodyText = (doc.body?.textContent || '').replace(/\r\n/g, '\n');
    bodyText
      .split(/\n{2,}/)
      .map((s) => s.replace(/\s+/g, ' ').trim())
      .filter((s) => s.length >= 2)
      .forEach((p) => paragraphs.push(p));
  }

  return {
    title,
    content: paragraphs.join('\n\n'),
  };
}

function splitOversizedChapter(
  title: string,
  content: string
): Array<{ title: string; content: string; wordCount: number }> {
  const MAX_CHARS = 240000;
  if (content.length <= MAX_CHARS) {
    const words = content.split(/\s+/).filter(Boolean).length;
    return [{ title, content, wordCount: words }];
  }

  const paragraphs = content.split('\n\n');
  const parts: Array<{ title: string; content: string; wordCount: number }> = [];
  let buffer: string[] = [];
  let bufferLen = 0;

  for (const p of paragraphs) {
    if (bufferLen + p.length + 2 > MAX_CHARS && buffer.length > 0) {
      const chunkText = buffer.join('\n\n');
      parts.push({
        title: `${title} (Part ${parts.length + 1})`,
        content: chunkText,
        wordCount: chunkText.split(/\s+/).filter(Boolean).length,
      });
      buffer = [];
      bufferLen = 0;
    }
    buffer.push(p);
    bufferLen += p.length + 2;
  }

  if (buffer.length > 0) {
    const chunkText = buffer.join('\n\n');
    parts.push({
      title: parts.length > 0 ? `${title} (Part ${parts.length + 1})` : title,
      content: chunkText,
      wordCount: chunkText.split(/\s+/).filter(Boolean).length,
    });
  }

  return parts;
}

async function resolveEpubArchive(rawBytes: Uint8Array, depth = 0): Promise<TolerantArchive> {
  const archive = await openTolerantEpubArchive(rawBytes);
  const paths = archive.listPaths();

  const hasContainerOrOpf = paths.some(
    (p) => p.toLowerCase().endsWith('meta-inf/container.xml') || p.toLowerCase().endsWith('.opf')
  );

  // Unwrap double-zipped EPUBs (e.g. a ZIP archive containing an inner .epub file)
  if (!hasContainerOrOpf && depth < 2) {
    const nestedEpubPath = paths.find((p) => p.toLowerCase().endsWith('.epub'));
    if (nestedEpubPath) {
      const nestedEntry = archive.findFile(nestedEpubPath);
      if (nestedEntry) {
        const innerBytes = await nestedEntry.getBytes();
        return resolveEpubArchive(innerBytes, depth + 1);
      }
    }
  }

  return archive;
}

async function detectContentDrm(archive: TolerantArchive, rootPrefix: string): Promise<boolean> {
  const encEntry = archive.findFile('META-INF/encryption.xml', rootPrefix);
  if (!encEntry) return false;
  try {
    const xml = await encEntry.getText();
    // Font obfuscation (IDPF / Adobe font mangling) is normal and readable;
    // DRM encrypts XHTML/HTML/OPF content files with AES/ADEPT/FairPlay/LCP.
    const encryptedContentRefs =
      /<[^>\s]*CipherReference[^>]*URI=["'][^"']*\.(?:x?html?|xml|opf|ncx)["']/i.test(xml);
    const hasDrmAlgo =
      /xmlenc#(aes|tripledes)|adobe\.com\/adept|readium\.org\/lcp|apple\.com\/fairplay/i.test(xml);
    return encryptedContentRefs && hasDrmAlgo;
  } catch {
    return false;
  }
}

export async function parseEpubFile(file: File): Promise<ParsedEpubResult> {
  const rawBuffer = await file.arrayBuffer();
  const rawBytes = new Uint8Array(rawBuffer);
  const archive = await resolveEpubArchive(rawBytes);
  const allPaths = archive.listPaths();

  // 1. Locate OPF via META-INF/container.xml (handles nested root folder & case differences)
  let rootPrefix = '';
  let opfPath = '';

  const containerMatchPath = allPaths.find((p) =>
    p.toLowerCase().endsWith('meta-inf/container.xml')
  );
  if (containerMatchPath) {
    const lowerContainer = containerMatchPath.toLowerCase();
    const metaIdx = lowerContainer.lastIndexOf('meta-inf/container.xml');
    rootPrefix = metaIdx > 0 ? containerMatchPath.slice(0, metaIdx) : '';

    const containerEntry = archive.findFile(containerMatchPath);
    if (containerEntry) {
      const containerXml = await containerEntry.getText();
      const containerDoc = parseXmlResilient(containerXml);
      const rootfileEls = getElementsByLocalName(containerDoc, 'rootfile');
      opfPath =
        rootfileEls[0]?.getAttribute('full-path') ||
        containerXml.match(/full-path\s*=\s*["']([^"']+)["']/i)?.[1] ||
        '';
    }
  }

  let opfEntry = opfPath ? archive.findFile(opfPath, rootPrefix) : null;

  // Fallback: if container.xml is missing or pointed to a wrong path, locate any .opf file directly
  if (!opfEntry) {
    const fallbackOpfPath = allPaths.find((p) => p.toLowerCase().endsWith('.opf'));
    if (fallbackOpfPath) {
      opfEntry = archive.findFile(fallbackOpfPath);
      if (opfEntry) {
        opfPath = opfEntry.path;
      }
    }
  }

  if (!opfEntry) {
    throw new Error(
      'Invalid EPUB archive: could not locate META-INF/container.xml or an OPF package file.'
    );
  }

  const opfXml = await opfEntry.getText();
  const opfDoc = parseXmlResilient(opfXml);
  const opfDir = getDirName(opfEntry.path);

  // 2. Metadata
  const fallbackName = file.name.replace(/\.epub$/i, '').replace(/[_-]+/g, ' ').trim();
  const title = (getFirstTextByLocalName(opfDoc, ['title']) || fallbackName || 'Untitled Book').slice(
    0,
    SCHEMA_LIMITS.TITLE_MAX
  );
  const author = (getFirstTextByLocalName(opfDoc, ['creator']) || 'Unknown Author').slice(
    0,
    SCHEMA_LIMITS.AUTHOR_MAX
  );
  const genre = (getFirstTextByLocalName(opfDoc, ['subject']) || 'General Fiction').slice(
    0,
    SCHEMA_LIMITS.GENRE_MAX
  );
  const rawDescription = getFirstTextByLocalName(opfDoc, ['description']);
  const description = rawDescription
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, SCHEMA_LIMITS.DESCRIPTION_MAX);

  // 3. Manifest map
  const manifest = new Map<string, { href: string; mediaType: string; properties: string }>();
  const itemEls = getElementsByLocalName(opfDoc, 'item');
  for (const item of itemEls) {
    const id = item.getAttribute('id') || '';
    const href = item.getAttribute('href') || '';
    const mediaType = item.getAttribute('media-type') || '';
    const properties = item.getAttribute('properties') || '';
    if (id && href) {
      manifest.set(id, { href, mediaType, properties });
    }
  }

  // 4. Cover image extraction
  let coverHref = '';
  let coverMediaType = '';
  const metaEls = getElementsByLocalName(opfDoc, 'meta');
  for (const meta of metaEls) {
    if (meta.getAttribute('name')?.toLowerCase() === 'cover') {
      const coverId = meta.getAttribute('content') || '';
      const entry = manifest.get(coverId);
      if (entry) {
        coverHref = entry.href;
        coverMediaType = entry.mediaType;
        break;
      }
    }
  }
  if (!coverHref) {
    for (const [id, entry] of manifest.entries()) {
      if (
        entry.properties.toLowerCase().includes('cover-image') ||
        (entry.mediaType.startsWith('image/') && id.toLowerCase().includes('cover'))
      ) {
        coverHref = entry.href;
        coverMediaType = entry.mediaType;
        break;
      }
    }
  }
  if (!coverHref) {
    for (const entry of manifest.values()) {
      if (entry.mediaType.startsWith('image/') && /cover/i.test(entry.href)) {
        coverHref = entry.href;
        coverMediaType = entry.mediaType;
        break;
      }
    }
  }

  let coverUrl = '';
  if (coverHref) {
    const resolvedCover = resolveZipPath(opfDir, coverHref);
    const coverFile =
      archive.findFile(resolvedCover) || archive.findFile(coverHref, rootPrefix);
    if (coverFile) {
      try {
        const blob = await coverFile.getBlob(coverMediaType || undefined);
        coverUrl = await compressCoverImage(blob);
      } catch {
        coverUrl = '';
      }
    }
  }

  // 5. Spine chapters (with resilient fallback to manifest HTML files)
  const itemrefEls = getElementsByLocalName(opfDoc, 'itemref');
  const candidateHrefs: Array<{ href: string; mediaType: string }> = [];

  for (const ref of itemrefEls) {
    const idref = ref.getAttribute('idref');
    if (!idref) continue;
    const item = manifest.get(idref);
    if (!item) continue;
    if (
      !item.mediaType.includes('html') &&
      !item.mediaType.includes('xml') &&
      !/\.(x?html?|xml)$/i.test(item.href)
    ) {
      continue;
    }
    candidateHrefs.push({ href: item.href, mediaType: item.mediaType });
  }

  // Fallback if spine was empty or had unmapped idrefs
  if (candidateHrefs.length === 0) {
    for (const item of manifest.values()) {
      if (
        item.mediaType.includes('html') ||
        /\.(x?html?)$/i.test(item.href)
      ) {
        candidateHrefs.push({ href: item.href, mediaType: item.mediaType });
      }
    }
  }

  // Final fallback: all HTML/XHTML files inside archive sorted naturally
  if (candidateHrefs.length === 0) {
    const htmlPaths = allPaths
      .filter((p) => /\.(x?html?)$/i.test(p) && !p.toLowerCase().includes('nav.xhtml'))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    for (const p of htmlPaths) {
      candidateHrefs.push({ href: p, mediaType: 'application/xhtml+xml' });
    }
  }

  const extractedDocs: Array<{ title: string; content: string; wordCount: number }> = [];
  for (const item of candidateHrefs) {
    const chapterPath = resolveZipPath(opfDir, item.href);
    const chapterFile =
      archive.findFile(chapterPath) || archive.findFile(item.href, rootPrefix);
    if (!chapterFile) continue;

    try {
      const rawHtml = await chapterFile.getText();
      const extracted = extractChapterFromHtml(rawHtml, `Chapter ${extractedDocs.length + 1}`);
      const wordCount = extracted.content.split(/\s+/).filter(Boolean).length;
      if (wordCount > 0) {
        extractedDocs.push({ ...extracted, wordCount });
      }
    } catch {
      // Skip individual unreadable entries without failing the entire book
    }
  }

  const chapters: Array<{ title: string; content: string; wordCount: number }> = [];
  // Prefer chapters with >= 12 words to skip tiny cover/divider stubs; fall back to >= 1 word if all are short
  const substantialDocs = extractedDocs.filter((d) => d.wordCount >= 12);
  const docsToUse = substantialDocs.length > 0 ? substantialDocs : extractedDocs;

  for (const docItem of docsToUse) {
    const splitParts = splitOversizedChapter(docItem.title, docItem.content);
    for (const part of splitParts) {
      if (chapters.length < 480) {
        chapters.push(part);
      }
    }
  }

  if (chapters.length === 0) {
    const hasDrm = await detectContentDrm(archive, rootPrefix);
    if (hasDrm) {
      throw new Error(
        'This EPUB file is protected with DRM encryption and cannot be opened. Please import a DRM-free EPUB.'
      );
    }
    throw new Error('No readable text chapters were found inside this EPUB file.');
  }

  const totalWords = chapters.reduce((acc, ch) => acc + ch.wordCount, 0);

  return {
    title,
    author,
    genre,
    description:
      description ||
      `Imported from ${file.name} (${chapters.length} ${chapters.length === 1 ? 'chapter' : 'chapters'}, ${totalWords.toLocaleString()} words).`,
    coverUrl,
    chapters,
    totalWords,
    fileSizeBytes: file.size,
  };
}

/**
 * Optimal Recognition Point (ORP) index calculation for RSVP speed reading.
 * Anchors the focal letter slightly left of center for zero-saccade comprehension.
 */
export function computeOrpIndex(word: string): number {
  const letters = word.replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, '');
  const len = letters.length;
  const leadingPunct = word.length - word.replace(/^[^a-zA-Z0-9]+/, '').length;

  let offset = 0;
  if (len <= 1) offset = 0;
  else if (len <= 5) offset = 1;
  else if (len <= 9) offset = 2;
  else if (len <= 13) offset = 3;
  else offset = 4;

  return Math.min(word.length - 1, leadingPunct + offset);
}

const COMMON_ABBREVIATIONS =
  /^(mr|mrs|ms|dr|prof|sr|jr|st|vs|etc|fig|vol|no|ch|approx|inc|ltd|co|e\.g|i\.e)\.$/i;

/**
 * Natural comprehension cadence timing based on punctuation, abbreviations,
 * paragraph boundaries, and word length (modeled on WarpRead RSVP pacing).
 */
export function computePauseTiming(
  word: string,
  isParagraphEnd = false
): { pauseMultiplier: number; pauseMinExtraMs: number } {
  const trimmed = word.trim();
  const cleanLetters = trimmed.replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, '');

  // Avoid false full-sentence pauses on abbreviations like "Mr." or "Dr."
  if (COMMON_ABBREVIATIONS.test(trimmed)) {
    return isParagraphEnd
      ? { pauseMultiplier: 2.5, pauseMinExtraMs: 170 }
      : { pauseMultiplier: 1.15, pauseMinExtraMs: 0 };
  }

  // Ellipsis (... or …) with optional closing quotes/parens
  if (/(\.{2,}|…)["'”’)\]]*$/.test(trimmed)) {
    return isParagraphEnd
      ? { pauseMultiplier: 3.3, pauseMinExtraMs: 240 }
      : { pauseMultiplier: 2.7, pauseMinExtraMs: 165 };
  }

  // Sentence-ending punctuation (. ! ?) with optional closing quotes/brackets
  if (/[.!?]["'”’)\]]*$/.test(trimmed)) {
    return isParagraphEnd
      ? { pauseMultiplier: 3.2, pauseMinExtraMs: 220 }
      : { pauseMultiplier: 2.5, pauseMinExtraMs: 135 };
  }

  // Paragraph break even without terminal punctuation (e.g. headings or short breaks)
  if (isParagraphEnd) {
    return { pauseMultiplier: 2.65, pauseMinExtraMs: 185 };
  }

  // Semicolon or colon
  if (/[;:]["'”’)\]]*$/.test(trimmed)) {
    return { pauseMultiplier: 1.85, pauseMinExtraMs: 80 };
  }

  // Comma, em-dash, en-dash, closing paren/bracket, or internal em-dash clause break
  if (/[,—–)\]][^a-zA-Z0-9]*$/.test(trimmed) || /[—–]/.test(trimmed)) {
    return { pauseMultiplier: 1.5, pauseMinExtraMs: 55 };
  }

  // Opening quote or paren introduces a slight breath
  if (/^[“"'(]/.test(trimmed)) {
    return { pauseMultiplier: 1.15, pauseMinExtraMs: 15 };
  }

  // Longer or hyphenated/numeric words need extra recognition time
  if (cleanLetters.length >= 13) {
    return { pauseMultiplier: 1.35, pauseMinExtraMs: 30 };
  }
  if (cleanLetters.length >= 9 || /[-–]/.test(cleanLetters)) {
    return { pauseMultiplier: 1.18, pauseMinExtraMs: 15 };
  }

  // Short high-frequency words stay crisp
  if (cleanLetters.length <= 3) {
    return { pauseMultiplier: 0.94, pauseMinExtraMs: 0 };
  }

  return { pauseMultiplier: 1.0, pauseMinExtraMs: 0 };
}

/**
 * Computes a dynamic per-word display duration so that the effective reading rate strictly
 * matches `targetWpm` words per minute INCLUDING all punctuation, paragraph, and chapter pauses.
 *
 * Uses two complementary mechanisms:
 * 1. Rolling lookahead normalization: preserves natural pause ratios across punctuation/words
 *    while scaling the window's average word duration to exact `60000 / targetWpm`.
 * 2. Closed-loop schedule drift correction: smoothly absorbs browser timer jitter, irregular
 *    punctuation clusters, and chapter-title pauses over ~16 words so the cumulative rate stays
 *    strictly locked to `targetWpm` (e.g., 400 words strictly per 60 seconds).
 */
export function computeDynamicWordDelayMs(params: {
  words: TokenizedWord[];
  wordIndex: number;
  targetWpm: number;
  smartPauses: boolean;
  driftMs: number;
}): number {
  const { words, wordIndex, targetWpm, smartPauses, driftMs } = params;
  const targetMsPerWord = 60000 / Math.max(100, targetWpm);
  const current = words[wordIndex];
  if (!current) return targetMsPerWord;

  const rawDelay = (tok: TokenizedWord) =>
    smartPauses
      ? Math.max(targetMsPerWord * tok.pauseMultiplier, targetMsPerWord + tok.pauseMinExtraMs)
      : targetMsPerWord;

  const winStart = Math.max(0, wordIndex - 20);
  const winEnd = Math.min(words.length, wordIndex + 80);
  let sumRaw = 0;
  for (let i = winStart; i < winEnd; i++) {
    sumRaw += rawDelay(words[i]);
  }
  const avgRaw = sumRaw / Math.max(1, winEnd - winStart);
  const scale = avgRaw > 0 ? targetMsPerWord / avgRaw : 1;

  const normalizedDelay = rawDelay(current) * scale;
  // Smoothly pay back schedule lag/lead (from chapter pauses, punctuation clusters, or timer jitter)
  const driftAdjustment = -(driftMs / 16);
  const minDelay = Math.max(40, targetMsPerWord * 0.38);
  const maxDelay = Math.max(normalizedDelay * 1.4, targetMsPerWord * 3.5);

  return Math.min(maxDelay, Math.max(minDelay, normalizedDelay + driftAdjustment));
}

/**
 * Tokenizes a book's chapters into synchronized flat word & sentence streams
 * so RSVP, Sentence-Guided Highlighting, and Page modes share the exact word cursor.
 */
export function tokenizeBookChapters(chapters: BookChapter[]): TokenizedBook {
  const words: TokenizedWord[] = [];
  const sentences: TokenizedSentence[] = [];
  const chapterStartWordIndices: number[] = [];

  for (let chIdx = 0; chIdx < chapters.length; chIdx++) {
    chapterStartWordIndices.push(words.length);
    const chapter = chapters[chIdx];
    const paragraphs = chapter.content
      .split(/\n{2,}/)
      .map((p) => p.replace(/\s+/g, ' ').trim())
      .filter(Boolean);

    for (const para of paragraphs) {
      // Split into natural sentences while preserving punctuation
      const rawSentences = para
        .split(/(?<=[.!?]["'”’)\]]*)\s+(?=[A-Z0-9“"'(—–-])/)
        .map((s) => s.trim())
        .filter(Boolean);

      const sentenceList = rawSentences.length > 0 ? rawSentences : [para];

      for (let sIdx = 0; sIdx < sentenceList.length; sIdx++) {
        const sentenceText = sentenceList[sIdx];
        const rawWords = sentenceText.split(/\s+/).filter(Boolean);
        if (rawWords.length === 0) continue;

        const isLastSentenceInPara = sIdx === sentenceList.length - 1;
        const sentenceIndex = sentences.length;
        const startWordGlobalIndex = words.length;
        const sentenceWords: TokenizedWord[] = [];

        for (let wIdx = 0; wIdx < rawWords.length; wIdx++) {
          const w = rawWords[wIdx];
          const isParagraphEnd = isLastSentenceInPara && wIdx === rawWords.length - 1;
          const timing = computePauseTiming(w, isParagraphEnd);
          const token: TokenizedWord = {
            globalIndex: words.length,
            word: w,
            chapterIndex: chIdx,
            sentenceIndex,
            wordIndexInSentence: wIdx,
            orpIndex: computeOrpIndex(w),
            pauseMultiplier: timing.pauseMultiplier,
            pauseMinExtraMs: timing.pauseMinExtraMs,
            isParagraphEnd,
          };
          words.push(token);
          sentenceWords.push(token);
        }

        sentences.push({
          sentenceIndex,
          chapterIndex: chIdx,
          text: sentenceText,
          words: sentenceWords,
          startWordGlobalIndex,
          endWordGlobalIndex: words.length - 1,
        });
      }
    }
  }

  return {
    words,
    sentences,
    chapterStartWordIndices,
  };
}
