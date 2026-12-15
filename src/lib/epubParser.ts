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

interface TocEntry {
  path: string; // Normalized archive path without fragment (case-preserved)
  pathKey: string; // Lowercase normalized archive path for lookup
  fragment: string; // Optional decoded fragment ID (without '#')
  label: string; // Cleaned chapter title from TOC
  parentLabel?: string; // Parent section/part label if nested
  depth: number;
  order: number;
}

interface RawExtractedChapter {
  title: string;
  usedFallbackTitle: boolean;
  content: string;
  wordCount: number;
}

const GENERIC_TITLES = new Set([
  'unknown',
  'untitled',
  'untitled document',
  'document',
  'book',
  'ebook',
  'e-book',
  'index',
  'main',
  'text',
  'body',
  'content',
  'contents',
  'table of contents',
  'toc',
  'page',
  'section',
  'xhtml',
  'html',
  'calibre',
]);

const FILENAME_LIKE_TITLE = /^(?:part|ch|chap|chapter|sec|section|text|split|index|page|file|calibre)[_\-\s]?\d*(?:\.(?:x?html?|xml))?$/i;
const PURE_FILENAME_PATTERN = /\.(?:x?html?|xml|htm)$/i;
const PURE_NUMBER_OR_ROMAN = /^(?:\d+|[IVXLCDM]+)\.?$/i;
const CHAPTER_LABEL_ONLY =
  /^(?:(?:chapter|chap\.?|ch\.?|part|book|section|act|scene|letter|canto|volume|vol\.?)\s*(?:\d+|[IVXLCDM]+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)?|\d+|[IVXLCDM]+)\.?\s*[:—–-]?$/i;
const FIRST_LINE_HEADING_PATTERN =
  /^(?:(?:chapter|chap\.?|part|book|volume|act|scene|letter|canto|section)\s+[a-z0-9ivxlcdm.,:\-–—'’" ]{1,60}|prologue|epilogue|preface|foreword|introduction|afterword|postscript|appendix(?:\s+[a-z0-9ivxlcdm.: -]{1,40})?|acknowledgments?|acknowledgements?|dedication|interlude|notes|glossary|bibliography|[IVXLCDM]{1,7}\.?)$/i;

function safeDecodePath(p: string): string {
  try {
    return decodeURIComponent(p);
  } catch {
    return p;
  }
}

function splitHrefAndFragment(href: string): { rawPath: string; fragment: string } {
  const trimmed = href.trim();
  const hashIdx = trimmed.indexOf('#');
  const beforeHash = hashIdx === -1 ? trimmed : trimmed.slice(0, hashIdx);
  const rawFragment = hashIdx === -1 ? '' : trimmed.slice(hashIdx + 1);
  const rawPath = beforeHash.split('?')[0];
  return {
    rawPath,
    fragment: safeDecodePath(rawFragment).trim(),
  };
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

function normalizeText(text: string): string {
  return text.replace(/[\u00A0\u200B\uFEFF]/g, ' ').replace(/\s+/g, ' ').trim();
}

function normalizeCompareKey(text: string): string {
  return normalizeText(text)
    .toLowerCase()
    .replace(/['’"`.,:;!?—–\-()[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanChapterTitle(raw: string): string {
  const cleaned = normalizeText(raw)
    .replace(/^[\s•·|—–\-:]+/, '')
    .replace(/[\s•·|]+$/, '')
    .trim();
  return cleaned.slice(0, SCHEMA_LIMITS.TITLE_MAX);
}

function isUsableTitleCandidate(candidate: string, bookTitle: string, allowBookTitle = false): boolean {
  const cleaned = cleanChapterTitle(candidate);
  if (!cleaned || cleaned.length > 160) return false;
  const lower = cleaned.toLowerCase();
  if (GENERIC_TITLES.has(lower)) return false;
  if (PURE_FILENAME_PATTERN.test(cleaned)) return false;
  if (FILENAME_LIKE_TITLE.test(cleaned) && /[_\-.]/.test(cleaned)) return false;
  if (!allowBookTitle && bookTitle) {
    const candKey = normalizeCompareKey(cleaned);
    const bookKey = normalizeCompareKey(bookTitle);
    if (candKey && bookKey && candKey === bookKey) {
      return false;
    }
  }
  return true;
}

function formatTocLabel(entry: TocEntry): string {
  const label = cleanChapterTitle(entry.label);
  if (!label) return '';
  if (
    entry.parentLabel &&
    PURE_NUMBER_OR_ROMAN.test(label) &&
    entry.parentLabel.length <= 60
  ) {
    const parent = cleanChapterTitle(entry.parentLabel);
    if (parent && normalizeCompareKey(parent) !== normalizeCompareKey(label)) {
      return cleanChapterTitle(`${parent} — ${label}`);
    }
  }
  return label;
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

function getLocalName(el: Element): string {
  return (el.localName || el.nodeName.split(':').pop() || '').toLowerCase();
}

function getElementsByLocalName(root: Document | Element, localName: string): Element[] {
  const target = localName.toLowerCase();
  const all = root.getElementsByTagName('*');
  const matches: Element[] = [];
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    if (getLocalName(el) === target) {
      matches.push(el);
    }
  }
  return matches;
}

function getDirectChildrenByLocalName(parent: Element, localName: string): Element[] {
  const target = localName.toLowerCase();
  const matches: Element[] = [];
  for (let i = 0; i < parent.children.length; i++) {
    const child = parent.children[i];
    if (getLocalName(child) === target) {
      matches.push(child);
    }
  }
  return matches;
}

function getFirstTextByLocalName(doc: Document, localNames: string[]): string {
  const all = doc.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    if (localNames.includes(getLocalName(el))) {
      const text = normalizeText(el.textContent || '');
      if (text) return text;
    }
  }
  return '';
}

function getAttributeIgnoreNamespace(el: Element, attrLocalName: string): string {
  const target = attrLocalName.toLowerCase();
  for (let i = 0; i < el.attributes.length; i++) {
    const attr = el.attributes[i];
    const local = (attr.localName || attr.name.split(':').pop() || '').toLowerCase();
    if (local === target) {
      return attr.value;
    }
  }
  return '';
}

/**
 * Extracts Table of Contents entries from an EPUB 3 Navigation Document (`nav.xhtml`).
 * Follows the W3C EPUB 3 spec: locates `<nav epub:type="toc">` (or `role="doc-toc"`)
 * and resolves every `<a href>` relative to the nav document's directory.
 */
function parseEpub3NavToc(navRaw: string, navFilePath: string): TocEntry[] {
  const parser = new DOMParser();
  const cleaned = navRaw.replace(/^\uFEFF/, '');
  let doc = parser.parseFromString(cleaned, 'application/xhtml+xml');
  if (doc.getElementsByTagName('parsererror').length > 0) {
    doc = parser.parseFromString(cleaned, 'text/html');
  }

  const navDir = getDirName(navFilePath);
  const navEls = getElementsByLocalName(doc, 'nav');

  // Prefer <nav epub:type="toc"> or <nav role="doc-toc">
  let tocNav =
    navEls.find((nav) => {
      const epubType = getAttributeIgnoreNamespace(nav, 'type').toLowerCase();
      const role = (nav.getAttribute('role') || '').toLowerCase();
      return /\btoc\b/.test(epubType) || role === 'doc-toc';
    }) ||
    navEls.find((nav) => getElementsByLocalName(nav, 'ol').length > 0) ||
    null;

  if (!tocNav) return [];

  const entries: TocEntry[] = [];
  let order = 0;

  const walkList = (listEl: Element, depth: number, parentLabel?: string) => {
    const listItems = getDirectChildrenByLocalName(listEl, 'li');
    for (const li of listItems) {
      const directAnchor = getDirectChildrenByLocalName(li, 'a')[0];
      const directSpan = getDirectChildrenByLocalName(li, 'span')[0];
      let currentLabel = parentLabel;

      if (directAnchor) {
        const href = directAnchor.getAttribute('href') || '';
        const label = cleanChapterTitle(directAnchor.textContent || '');
        if (href && label) {
          const { rawPath, fragment } = splitHrefAndFragment(href);
          const resolvedPath = rawPath
            ? resolveZipPath(navDir, rawPath)
            : normalizeArchivePath(navFilePath);
          if (resolvedPath) {
            entries.push({
              path: resolvedPath,
              pathKey: resolvedPath.toLowerCase(),
              fragment,
              label,
              parentLabel,
              depth,
              order: order++,
            });
            currentLabel = label;
          }
        }
      } else if (directSpan) {
        const spanText = cleanChapterTitle(directSpan.textContent || '');
        if (spanText) currentLabel = spanText;
      } else {
        // Handle nested inline wrappers like <li><p><a href="...">Title</a></p></li>
        const nestedAnchor = getElementsByLocalName(li, 'a').find((a) => {
          let cur: Element | null = a.parentElement;
          while (cur && cur !== li) {
            if (getLocalName(cur) === 'ol' || getLocalName(cur) === 'ul') return false;
            cur = cur.parentElement;
          }
          return true;
        });
        if (nestedAnchor) {
          const href = nestedAnchor.getAttribute('href') || '';
          const label = cleanChapterTitle(nestedAnchor.textContent || '');
          if (href && label) {
            const { rawPath, fragment } = splitHrefAndFragment(href);
            const resolvedPath = rawPath
              ? resolveZipPath(navDir, rawPath)
              : normalizeArchivePath(navFilePath);
            if (resolvedPath) {
              entries.push({
                path: resolvedPath,
                pathKey: resolvedPath.toLowerCase(),
                fragment,
                label,
                parentLabel,
                depth,
                order: order++,
              });
              currentLabel = label;
            }
          }
        }
      }

      const childLists = [
        ...getDirectChildrenByLocalName(li, 'ol'),
        ...getDirectChildrenByLocalName(li, 'ul'),
      ];
      for (const childList of childLists) {
        walkList(childList, depth + 1, currentLabel);
      }
    }
  };

  const rootLists = [
    ...getDirectChildrenByLocalName(tocNav, 'ol'),
    ...getDirectChildrenByLocalName(tocNav, 'ul'),
  ];
  if (rootLists.length > 0) {
    for (const ol of rootLists) {
      walkList(ol, 0, undefined);
    }
  } else {
    const firstOl = getElementsByLocalName(tocNav, 'ol')[0];
    if (firstOl) walkList(firstOl, 0, undefined);
  }

  return entries;
}

/**
 * Extracts Table of Contents entries from an EPUB 2 NCX file (`toc.ncx`).
 * Recursively traverses `<navMap><navPoint>` and resolves `<content src>` relative to the NCX file.
 */
function parseEpub2NcxToc(ncxRaw: string, ncxFilePath: string): TocEntry[] {
  const doc = parseXmlResilient(ncxRaw);
  const ncxDir = getDirName(ncxFilePath);
  const navMap = getElementsByLocalName(doc, 'navmap')[0];
  if (!navMap) return [];

  const entries: TocEntry[] = [];
  let order = 0;

  const walkNavPoints = (container: Element, depth: number, parentLabel?: string) => {
    const navPoints = getDirectChildrenByLocalName(container, 'navpoint');
    for (const np of navPoints) {
      const navLabel = getDirectChildrenByLocalName(np, 'navlabel')[0];
      const textEl = navLabel ? getElementsByLocalName(navLabel, 'text')[0] : null;
      const contentEl = getDirectChildrenByLocalName(np, 'content')[0];

      const label = cleanChapterTitle(textEl?.textContent || '');
      const src = contentEl?.getAttribute('src') || '';
      let nextParent = parentLabel;

      if (label && src) {
        const { rawPath, fragment } = splitHrefAndFragment(src);
        const resolvedPath = resolveZipPath(ncxDir, rawPath);
        if (resolvedPath) {
          entries.push({
            path: resolvedPath,
            pathKey: resolvedPath.toLowerCase(),
            fragment,
            label,
            parentLabel,
            depth,
            order: order++,
          });
          nextParent = label;
        }
      } else if (label) {
        nextParent = label;
      }

      walkNavPoints(np, depth + 1, nextParent);
    }
  };

  walkNavPoints(navMap, 0, undefined);
  return entries;
}

/**
 * Extracts secondary landmark titles from OPF `<guide><reference ... />` (EPUB 2).
 */
function parseOpfGuideTitles(opfDoc: Document, opfDir: string): Map<string, string> {
  const map = new Map<string, string>();
  const refEls = getElementsByLocalName(opfDoc, 'reference');
  for (const ref of refEls) {
    const href = ref.getAttribute('href') || '';
    const title = cleanChapterTitle(ref.getAttribute('title') || '');
    if (!href || !title) continue;
    const { rawPath } = splitHrefAndFragment(href);
    const resolved = resolveZipPath(opfDir, rawPath).toLowerCase();
    if (resolved && !map.has(resolved)) {
      map.set(resolved, title);
    }
  }
  return map;
}

/**
 * Combines a short chapter number/label heading (e.g. "Chapter 1" or "I") with an
 * immediately following subtitle/heading (e.g. "Loomings") when an EPUB splits them across elements.
 */
function combineHeadingPair(first: string, second: string | null): string {
  const a = cleanChapterTitle(first);
  if (!second) return a;
  const b = cleanChapterTitle(second);
  if (!b || b.length > 95) return a;
  if (normalizeCompareKey(a) === normalizeCompareKey(b)) return a;
  // Don't combine if the second block looks like a full narrative sentence
  if (/[.!?]["'”’)]*$/.test(b) && b.split(/\s+/).length > 8) return a;

  if (CHAPTER_LABEL_ONLY.test(a)) {
    const strippedA = a.replace(/[:—–\-.\s]+$/, '');
    return cleanChapterTitle(`${strippedA}: ${b}`);
  }
  return a;
}

/**
 * Inspects an HTML document or chapter fragment BEFORE stripping `<header>` so EPUB 3
 * `<header><h1>Chapter 1</h1><p class="subtitle">...</p></header>` structures are preserved,
 * and evaluates semantic headings in strict priority order rather than DOM order (preventing
 * `<head><title>` from shadowing `<body><h1>`).
 */
function extractHeadingFromContainer(
  container: ParentNode,
  docTitle: string,
  bookTitle: string
): { title: string | null; consumedHeadingTexts: Set<string> } {
  const consumedHeadingTexts = new Set<string>();

  const tryElement = (el: Element | null, nextCandidate?: Element | null): string | null => {
    if (!el) return null;
    const primaryText = cleanChapterTitle(el.textContent || '');
    if (!isUsableTitleCandidate(primaryText, bookTitle)) return null;

    let combined = primaryText;
    if (nextCandidate && CHAPTER_LABEL_ONLY.test(primaryText)) {
      const secondaryText = cleanChapterTitle(nextCandidate.textContent || '');
      if (isUsableTitleCandidate(secondaryText, bookTitle)) {
        const merged = combineHeadingPair(primaryText, secondaryText);
        if (merged !== primaryText) {
          combined = merged;
          consumedHeadingTexts.add(normalizeCompareKey(secondaryText));
        }
      }
    }
    consumedHeadingTexts.add(normalizeCompareKey(primaryText));
    return combined;
  };

  // Priority 1: Explicit EPUB 3 semantic chapter/section title attributes
  const semanticCandidates = Array.from(
    container.querySelectorAll('[role="doc-title"], [epub\\:type~="title"], [epub\\:type~="fulltitle"]')
  );
  for (const el of semanticCandidates) {
    const nextEl = el.nextElementSibling;
    const found = tryElement(el, nextEl);
    if (found) return { title: found, consumedHeadingTexts };
  }

  // Priority 2: Body heading hierarchy (h1 -> h2 -> h3) — includes headings inside <header>
  for (const tag of ['h1', 'h2', 'h3'] as const) {
    const headings = Array.from(container.querySelectorAll(tag));
    for (const h of headings) {
      // Skip headings inside <nav> (embedded mini-TOCs)
      if (h.closest('nav')) continue;
      const nextEl = h.nextElementSibling;
      const nextIsSubtitle =
        nextEl &&
        (nextEl.matches('h2, h3, h4, p, div, span') &&
          !nextEl.closest('nav') &&
          (nextEl.matches('h2, h3, h4') ||
            /sub|title|head|chap|name/i.test(nextEl.className || '') ||
            CHAPTER_LABEL_ONLY.test(cleanChapterTitle(h.textContent || ''))));
      const found = tryElement(h, nextIsSubtitle ? nextEl : null);
      if (found) return { title: found, consumedHeadingTexts };
    }
  }

  // Priority 3: Common publisher/Calibre/InDesign/Vellum CSS classes on early blocks
  const styledTitleSelectors = [
    '[class*="chapter-title"]',
    '[class*="chaptertitle"]',
    '[class*="chaptitle"]',
    '[class*="chap-title"]',
    '[class*="chapter_title"]',
    '[class*="chap_title"]',
    '[class*="chapter-heading"]',
    '[class*="chapter-name"]',
    '[class*="chapter-number"]',
    '[class*="chapnum"]',
    'p.chapter',
    'p.ct',
    'p.cn',
    'p.h1',
    'p.title',
    'div.chapter-title',
    'div.title',
  ].join(', ');

  const styledMatches = Array.from(container.querySelectorAll(styledTitleSelectors)).slice(0, 6);
  for (const el of styledMatches) {
    if (el.closest('nav')) continue;
    const found = tryElement(el, el.nextElementSibling);
    if (found) return { title: found, consumedHeadingTexts };
  }

  // Priority 4: Meaningful <head><title> ONLY if it isn't generic or identical to the book title
  if (docTitle && isUsableTitleCandidate(docTitle, bookTitle)) {
    return { title: cleanChapterTitle(docTitle), consumedHeadingTexts };
  }

  return { title: null, consumedHeadingTexts };
}

function extractParagraphsFromContainer(
  container: Element,
  resolvedTitle: string,
  consumedHeadingTexts: Set<string>
): string[] {
  const clone = container.cloneNode(true) as Element;
  clone.querySelectorAll('script, style, noscript, nav, svg, footer').forEach((n) => n.remove());

  const titleKey = normalizeCompareKey(resolvedTitle);
  const blockEls = Array.from(clone.querySelectorAll('p, blockquote, h1, h2, h3, h4, li, div'));
  // Only keep leaf-level text blocks (avoid duplicating parent <div> and child <p>)
  const leafBlocks = blockEls.filter((el) => {
    if (el.tagName.toLowerCase() !== 'div') return true;
    return !el.querySelector('p, blockquote, h1, h2, h3, h4, li, div');
  });

  const paragraphs: string[] = [];

  if (leafBlocks.length > 0) {
    for (const el of leafBlocks) {
      const text = normalizeText(el.textContent || '');
      if (text.length < 2) continue;

      const textKey = normalizeCompareKey(text);
      // Avoid repeating the chapter heading/number at the very start of the body
      if (paragraphs.length === 0) {
        const isHeadingTag = el.matches('h1, h2, h3, h4') || Boolean(el.closest('header'));
        if (
          textKey === titleKey ||
          (isHeadingTag && consumedHeadingTexts.has(textKey)) ||
          (consumedHeadingTexts.size > 0 && consumedHeadingTexts.has(textKey))
        ) {
          continue;
        }
      }
      paragraphs.push(text);
    }
  } else {
    const bodyText = (clone.textContent || '').replace(/\r\n/g, '\n');
    bodyText
      .split(/\n{2,}/)
      .map((s) => normalizeText(s))
      .filter((s) => s.length >= 2)
      .forEach((p) => paragraphs.push(p));
  }

  return paragraphs;
}

function inferTitleFromFirstParagraph(
  paragraphs: string[],
  bookTitle: string
): { title: string | null; strippedParagraphs: string[] } {
  if (paragraphs.length === 0) return { title: null, strippedParagraphs: paragraphs };
  const first = paragraphs[0];
  if (
    first.length <= 85 &&
    FIRST_LINE_HEADING_PATTERN.test(first) &&
    isUsableTitleCandidate(first, bookTitle)
  ) {
    // Check if the second line is a short subtitle paired with a "Chapter N" first line
    if (
      paragraphs.length > 1 &&
      CHAPTER_LABEL_ONLY.test(first) &&
      paragraphs[1].length <= 85 &&
      !/[.!?]["'”’)]*$/.test(paragraphs[1]) &&
      isUsableTitleCandidate(paragraphs[1], bookTitle)
    ) {
      const combined = combineHeadingPair(first, paragraphs[1]);
      return {
        title: combined,
        strippedParagraphs: paragraphs.length > 2 ? paragraphs.slice(2) : paragraphs,
      };
    }
    return {
      title: cleanChapterTitle(first),
      strippedParagraphs: paragraphs.length > 1 ? paragraphs.slice(1) : paragraphs,
    };
  }
  return { title: null, strippedParagraphs: paragraphs };
}

function resolveAnchorElement(doc: Document, fragment: string): Element | null {
  if (!fragment) return null;
  const byId = doc.getElementById(fragment);
  if (byId) return byId;
  // Fallback for EPUB 2 <a name="ch1"> anchors or special chars in id
  const all = doc.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    if (el.getAttribute('id') === fragment || el.getAttribute('name') === fragment) {
      return el;
    }
  }
  return null;
}

/**
 * Checks whether an XHTML document is purely a navigation/TOC link page (no substantial prose).
 */
function isNavigationOnlyDocument(doc: Document, isManifestNav: boolean): boolean {
  if (!doc.body) return true;
  if (isManifestNav) {
    const bodyClone = doc.body.cloneNode(true) as Element;
    bodyClone.querySelectorAll('nav, script, style').forEach((n) => n.remove());
    const nonNavWords = normalizeText(bodyClone.textContent || '')
      .split(/\s+/)
      .filter(Boolean).length;
    return nonNavWords < 40;
  }
  return false;
}

/**
 * Extracts one or more chapters from a single spine HTML/XHTML file.
 * - Uses authoritative EPUB 3 `nav.xhtml` / EPUB 2 `toc.ncx` chapter names when available.
 * - Automatically splits multi-chapter spine files at TOC `#fragment` anchor boundaries.
 * - Falls back to in-document semantic headings (preserving `<header>`), OPF `<guide>`,
 *   filtered `<title>`, or first-line chapter heuristics.
 */
function extractChaptersFromSpineHtml(params: {
  htmlString: string;
  tocEntriesForFile: TocEntry[];
  guideTitle?: string;
  bookTitle: string;
  isManifestNav: boolean;
}): RawExtractedChapter[] {
  const { htmlString, tocEntriesForFile, guideTitle, bookTitle, isManifestNav } = params;
  const parser = new DOMParser();
  const doc = parser.parseFromString(htmlString.replace(/^\uFEFF/, ''), 'text/html');

  if (!doc.body || isNavigationOnlyDocument(doc, isManifestNav)) {
    return [];
  }

  const headTitle = normalizeText(doc.querySelector('head > title')?.textContent || '');

  // Check if multiple distinct TOC fragment anchors point into this single XHTML file
  const fragmentTargets: Array<{ entry: TocEntry; element: Element }> = [];
  const seenElements = new Set<Element>();
  for (const entry of tocEntriesForFile) {
    if (!entry.fragment) continue;
    const targetEl = resolveAnchorElement(doc, entry.fragment);
    if (targetEl && doc.body.contains(targetEl) && !seenElements.has(targetEl)) {
      seenElements.add(targetEl);
      fragmentTargets.push({ entry, element: targetEl });
    }
  }

  // Ensure fragment targets are in true document order
  fragmentTargets.sort((a, b) => {
    const pos = a.element.compareDocumentPosition(b.element);
    if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
    if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1;
    return a.entry.order - b.entry.order;
  });

  // Multi-chapter split within a single XHTML file (common in Project Gutenberg & Calibre EPUBs)
  if (fragmentTargets.length >= 2) {
    const results: RawExtractedChapter[] = [];
    const fileLevelToc = tocEntriesForFile.find((e) => !e.fragment);

    const extractSlice = (
      startNode: Node | null,
      endNode: Node | null,
      preferredTitle: string | null
    ) => {
      try {
        const range = doc.createRange();
        if (startNode) {
          range.setStartBefore(startNode);
        } else {
          range.setStart(doc.body, 0);
        }
        if (endNode) {
          range.setEndBefore(endNode);
        } else {
          range.setEnd(doc.body, doc.body.childNodes.length);
        }

        const wrapper = doc.createElement('div');
        wrapper.appendChild(range.cloneContents());

        const headingProbe = extractHeadingFromContainer(wrapper, '', bookTitle);
        const rawTitle = preferredTitle || headingProbe.title || '';
        const paragraphs = extractParagraphsFromContainer(
          wrapper,
          rawTitle,
          headingProbe.consumedHeadingTexts
        );

        let finalTitle = rawTitle;
        let finalParagraphs = paragraphs;
        if (!finalTitle) {
          const inferred = inferTitleFromFirstParagraph(paragraphs, bookTitle);
          if (inferred.title) {
            finalTitle = inferred.title;
            finalParagraphs = inferred.strippedParagraphs;
          }
        }

        const content = finalParagraphs.join('\n\n');
        const wordCount = content.split(/\s+/).filter(Boolean).length;
        if (wordCount > 0) {
          results.push({
            title: finalTitle || '',
            usedFallbackTitle: !finalTitle,
            content,
            wordCount,
          });
        }
      } catch {
        // Ignore malformed range slices and fall back cleanly below if nothing extracted
      }
    };

    // Preserve substantial intro content before the first fragment anchor (if any)
    extractSlice(null, fragmentTargets[0].element, fileLevelToc ? formatTocLabel(fileLevelToc) : null);
    if (results.length === 1 && results[0].wordCount < 25) {
      results.pop();
    }

    for (let i = 0; i < fragmentTargets.length; i++) {
      const current = fragmentTargets[i];
      const next = fragmentTargets[i + 1] ?? null;
      const tocLabel = formatTocLabel(current.entry);
      extractSlice(current.element, next ? next.element : null, tocLabel || null);
    }

    if (results.length > 0) {
      return results;
    }
  }

  // Standard single-chapter spine file:
  // Priority 1: Authoritative TOC entry (EPUB 3 nav.xhtml or EPUB 2 toc.ncx)
  const primaryTocEntry =
    tocEntriesForFile.find((e) => !e.fragment) ?? tocEntriesForFile[0] ?? null;
  const tocTitle = primaryTocEntry ? formatTocLabel(primaryTocEntry) : '';

  // Priority 2: In-document semantic heading (preserving <header>) & filtered <title>
  const headingProbe = extractHeadingFromContainer(doc.body, headTitle, bookTitle);

  // Priority 3: OPF <guide> landmark title
  const usableGuideTitle =
    guideTitle && isUsableTitleCandidate(guideTitle, bookTitle) ? cleanChapterTitle(guideTitle) : '';

  let resolvedTitle = tocTitle || headingProbe.title || usableGuideTitle || '';
  let paragraphs = extractParagraphsFromContainer(
    doc.body,
    resolvedTitle,
    headingProbe.consumedHeadingTexts
  );

  // Priority 4: First-line chapter pattern heuristic
  if (!resolvedTitle) {
    const inferred = inferTitleFromFirstParagraph(paragraphs, bookTitle);
    if (inferred.title) {
      resolvedTitle = inferred.title;
      paragraphs = inferred.strippedParagraphs;
    }
  }

  const content = paragraphs.join('\n\n');
  const wordCount = content.split(/\s+/).filter(Boolean).length;
  if (wordCount === 0) return [];

  return [
    {
      title: resolvedTitle,
      usedFallbackTitle: !resolvedTitle,
      content,
      wordCount,
    },
  ];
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

export async function parseEpubFile(file: File | Blob, fileNameOverride?: string): Promise<ParsedEpubResult> {
  const rawBuffer = await file.arrayBuffer();
  const rawBytes = new Uint8Array(rawBuffer);
  const archive = await resolveEpubArchive(rawBytes);
  const allPaths = archive.listPaths();
  const resolvedFileName =
    fileNameOverride || ('name' in file && typeof file.name === 'string' ? file.name : 'book.epub');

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
  const fallbackName = resolvedFileName.replace(/\.epub$/i, '').replace(/[_-]+/g, ' ').trim();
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

  // 4. Authoritative Table of Contents extraction (EPUB 3 nav.xhtml -> EPUB 2 toc.ncx -> OPF guide)
  let navTocEntries: TocEntry[] = [];
  let ncxTocEntries: TocEntry[] = [];
  let navManifestPathKey = '';

  // 4a. EPUB 3 Navigation Document (`properties="nav"`)
  for (const entry of manifest.values()) {
    if (/\bnav\b/i.test(entry.properties)) {
      const navPath = resolveZipPath(opfDir, entry.href);
      const navFile = archive.findFile(navPath) || archive.findFile(entry.href, rootPrefix);
      if (navFile) {
        navManifestPathKey = normalizeArchivePath(navFile.path).toLowerCase();
        try {
          const navRaw = await navFile.getText();
          navTocEntries = parseEpub3NavToc(navRaw, navFile.path);
        } catch {
          navTocEntries = [];
        }
      }
      break;
    }
  }

  // 4b. EPUB 2 NCX Table of Contents (`<spine toc="...">` or `application/x-dtbncx+xml`)
  const spineEl = getElementsByLocalName(opfDoc, 'spine')[0];
  const spineTocId = spineEl?.getAttribute('toc') || '';
  let ncxHref = spineTocId ? manifest.get(spineTocId)?.href || '' : '';
  if (!ncxHref) {
    for (const entry of manifest.values()) {
      if (
        entry.mediaType.toLowerCase().includes('dtbncx') ||
        entry.href.toLowerCase().endsWith('.ncx')
      ) {
        ncxHref = entry.href;
        break;
      }
    }
  }
  let ncxFile = ncxHref
    ? archive.findFile(resolveZipPath(opfDir, ncxHref)) || archive.findFile(ncxHref, rootPrefix)
    : null;
  if (!ncxFile) {
    const fallbackNcxPath = allPaths.find((p) => p.toLowerCase().endsWith('.ncx'));
    if (fallbackNcxPath) ncxFile = archive.findFile(fallbackNcxPath);
  }
  if (ncxFile) {
    try {
      const ncxRaw = await ncxFile.getText();
      ncxTocEntries = parseEpub2NcxToc(ncxRaw, ncxFile.path);
    } catch {
      ncxTocEntries = [];
    }
  }

  // Build path -> TocEntry[] lookup map (prefer EPUB 3 nav, supplement missing files from EPUB 2 NCX)
  const tocByPath = new Map<string, TocEntry[]>();
  const registerTocEntries = (list: TocEntry[], onlyIfPathMissing: boolean) => {
    const grouped = new Map<string, TocEntry[]>();
    for (const entry of list) {
      const arr = grouped.get(entry.pathKey) ?? [];
      // Deduplicate identical path + fragment pairs
      if (!arr.some((existing) => existing.fragment === entry.fragment)) {
        arr.push(entry);
      }
      grouped.set(entry.pathKey, arr);
    }
    for (const [key, entries] of grouped.entries()) {
      if (onlyIfPathMissing && tocByPath.has(key)) continue;
      tocByPath.set(key, entries);
    }
  };

  registerTocEntries(navTocEntries, false);
  registerTocEntries(ncxTocEntries, navTocEntries.length > 0);

  // 4c. OPF <guide> landmark titles (secondary fallback for Preface, Dedication, Appendix, etc.)
  const guideTitles = parseOpfGuideTitles(opfDoc, opfDir);

  // 5. Cover image extraction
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

  // 6. Spine chapters (with resilient fallback to manifest HTML files)
  const itemrefEls = getElementsByLocalName(opfDoc, 'itemref');
  const candidateHrefs: Array<{ href: string; mediaType: string; properties: string }> = [];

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
    candidateHrefs.push({
      href: item.href,
      mediaType: item.mediaType,
      properties: item.properties,
    });
  }

  // Fallback if spine was empty or had unmapped idrefs
  if (candidateHrefs.length === 0) {
    for (const item of manifest.values()) {
      if (item.mediaType.includes('html') || /\.(x?html?)$/i.test(item.href)) {
        candidateHrefs.push({
          href: item.href,
          mediaType: item.mediaType,
          properties: item.properties,
        });
      }
    }
  }

  // Final fallback: all HTML/XHTML files inside archive sorted naturally
  if (candidateHrefs.length === 0) {
    const htmlPaths = allPaths
      .filter((p) => /\.(x?html?)$/i.test(p) && !p.toLowerCase().includes('nav.xhtml'))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    for (const p of htmlPaths) {
      candidateHrefs.push({ href: p, mediaType: 'application/xhtml+xml', properties: '' });
    }
  }

  const extractedDocs: RawExtractedChapter[] = [];
  for (const item of candidateHrefs) {
    const chapterPath = resolveZipPath(opfDir, item.href);
    const chapterFile =
      archive.findFile(chapterPath) || archive.findFile(item.href, rootPrefix);
    if (!chapterFile) continue;

    const normalizedFileKey = normalizeArchivePath(chapterFile.path).toLowerCase();
    const resolvedKey = chapterPath.toLowerCase();
    const tocEntriesForFile =
      tocByPath.get(normalizedFileKey) || tocByPath.get(resolvedKey) || [];
    const guideTitle = guideTitles.get(normalizedFileKey) || guideTitles.get(resolvedKey);
    const isManifestNav =
      /\bnav\b/i.test(item.properties) ||
      (Boolean(navManifestPathKey) && normalizedFileKey === navManifestPathKey);

    try {
      const rawHtml = await chapterFile.getText();
      const extractedList = extractChaptersFromSpineHtml({
        htmlString: rawHtml,
        tocEntriesForFile,
        guideTitle,
        bookTitle: title,
        isManifestNav,
      });
      for (const ch of extractedList) {
        if (ch.wordCount > 0) {
          extractedDocs.push(ch);
        }
      }
    } catch {
      // Skip individual unreadable entries without failing the entire book
    }
  }

  const chapters: Array<{ title: string; content: string; wordCount: number }> = [];
  // Prefer chapters with >= 12 words to skip tiny cover/divider stubs; fall back to >= 1 word if all are short
  const substantialDocs = extractedDocs.filter((d) => d.wordCount >= 12);
  const docsToUse = substantialDocs.length > 0 ? substantialDocs : extractedDocs;

  let sequentialChapterNumber = 1;
  for (const docItem of docsToUse) {
    const resolvedTitle =
      docItem.title && !docItem.usedFallbackTitle
        ? docItem.title
        : `Chapter ${sequentialChapterNumber}`;
    sequentialChapterNumber += 1;

    const splitParts = splitOversizedChapter(resolvedTitle, docItem.content);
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
      `Imported from ${resolvedFileName} (${chapters.length} ${chapters.length === 1 ? 'chapter' : 'chapters'}, ${totalWords.toLocaleString()} words).`,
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
