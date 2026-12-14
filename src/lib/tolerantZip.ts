import JSZip from 'jszip';
import {
  gunzipSync,
  Inflate,
  inflateSync,
  Unzip,
  UnzipInflate,
  UnzipPassThrough,
  unzipSync,
} from 'fflate';

export interface TolerantArchiveEntry {
  path: string;
  getBytes: () => Promise<Uint8Array>;
  getText: () => Promise<string>;
  getBlob: (mimeType?: string) => Promise<Blob>;
}

export interface TolerantArchive {
  entries: TolerantArchiveEntry[];
  findFile: (targetPath: string, rootPrefix?: string) => TolerantArchiveEntry | null;
  listPaths: () => string[];
}

const textDecoderUtf8 = new TextDecoder('utf-8', { fatal: false });
const textDecoderLatin1 = new TextDecoder('iso-8859-1');

const SIG_LFH = 0x04034b50; // PK\x03\x04
const SIG_CD = 0x02014b50; // PK\x01\x02
const SIG_EOCD = 0x06054b50; // PK\x05\x06
const SIG_DD = 0x08074b50; // PK\x07\x08

function readUint16LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readUint32LE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

function decodeZipFilename(raw: Uint8Array, isUtf8: boolean): string {
  if (isUtf8) {
    return textDecoderUtf8.decode(raw);
  }
  const utf8 = textDecoderUtf8.decode(raw);
  // If UTF-8 produced replacement characters, fall back to Latin-1
  if (utf8.includes('\uFFFD')) {
    return textDecoderLatin1.decode(raw);
  }
  return utf8;
}

export function normalizeArchivePath(rawPath: string): string {
  return rawPath
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '')
    .replace(/\/{2,}/g, '/');
}

function safeDecodeUri(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

function safeEncodeUriPath(path: string): string {
  try {
    return path
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
  } catch {
    return path;
  }
}

function bytesToBlob(bytes: Uint8Array, mimeType = ''): Blob {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy], mimeType ? { type: mimeType } : undefined);
}

function createArchive(entries: TolerantArchiveEntry[]): TolerantArchive {
  const exactMap = new Map<string, TolerantArchiveEntry>();
  const lowerMap = new Map<string, TolerantArchiveEntry>();
  const decodedLowerMap = new Map<string, TolerantArchiveEntry>();
  const basenameMap = new Map<string, TolerantArchiveEntry[]>();

  for (const entry of entries) {
    const norm = normalizeArchivePath(entry.path);
    if (!norm || norm.endsWith('/')) continue;

    if (!exactMap.has(norm)) exactMap.set(norm, entry);

    const lower = norm.toLowerCase();
    if (!lowerMap.has(lower)) lowerMap.set(lower, entry);

    const decodedLower = safeDecodeUri(norm).toLowerCase();
    if (!decodedLowerMap.has(decodedLower)) decodedLowerMap.set(decodedLower, entry);

    const slashIdx = lower.lastIndexOf('/');
    const base = slashIdx === -1 ? lower : lower.slice(slashIdx + 1);
    const list = basenameMap.get(base) || [];
    list.push(entry);
    basenameMap.set(base, list);
  }

  const findFile = (targetPath: string, rootPrefix = ''): TolerantArchiveEntry | null => {
    const candidates: string[] = [];
    const cleaned = normalizeArchivePath(targetPath);
    const cleanPrefix = normalizeArchivePath(rootPrefix).replace(/\/+$/, '');

    if (cleanPrefix) {
      candidates.push(`${cleanPrefix}/${cleaned}`);
      candidates.push(`${cleanPrefix}/${safeDecodeUri(cleaned)}`);
      candidates.push(`${cleanPrefix}/${safeEncodeUriPath(cleaned)}`);
    }
    candidates.push(cleaned);
    candidates.push(safeDecodeUri(cleaned));
    candidates.push(safeEncodeUriPath(cleaned));

    for (const c of candidates) {
      const hit = exactMap.get(c);
      if (hit) return hit;
    }
    for (const c of candidates) {
      const hit = lowerMap.get(c.toLowerCase());
      if (hit) return hit;
    }
    for (const c of candidates) {
      const hit = decodedLowerMap.get(safeDecodeUri(c).toLowerCase());
      if (hit) return hit;
    }

    // Last-resort suffix match (handles slightly mismatched root dirs in malformed OPFs)
    const targetLower = safeDecodeUri(cleaned).toLowerCase();
    for (const [k, entry] of decodedLowerMap.entries()) {
      if (k.endsWith(`/${targetLower}`)) {
        return entry;
      }
    }

    // Unique basename fallback
    const slashIdx = targetLower.lastIndexOf('/');
    const base = slashIdx === -1 ? targetLower : targetLower.slice(slashIdx + 1);
    const byBase = basenameMap.get(base);
    if (byBase && byBase.length === 1) {
      return byBase[0];
    }

    return null;
  };

  return {
    entries: Array.from(exactMap.values()),
    findFile,
    listPaths: () => Array.from(exactMap.keys()),
  };
}

function wrapJSZip(zip: JSZip): TolerantArchive {
  const entries: TolerantArchiveEntry[] = [];
  zip.forEach((relativePath, file) => {
    if (file.dir) return;
    const norm = normalizeArchivePath(relativePath);
    if (!norm) return;
    entries.push({
      path: norm,
      getBytes: () => file.async('uint8array'),
      getText: () => file.async('text'),
      getBlob: async (mimeType?: string) => {
        if (!mimeType) return file.async('blob');
        const b = await file.async('uint8array');
        return bytesToBlob(b, mimeType);
      },
    });
  });
  return createArchive(entries);
}

function wrapByteMap(files: Record<string, Uint8Array>): TolerantArchive {
  const entries: TolerantArchiveEntry[] = [];
  for (const [rawPath, data] of Object.entries(files)) {
    const norm = normalizeArchivePath(rawPath);
    if (!norm || norm.endsWith('/')) continue;
    entries.push({
      path: norm,
      getBytes: async () => data,
      getText: async () => textDecoderUtf8.decode(data),
      getBlob: async (mimeType?: string) => bytesToBlob(data, mimeType),
    });
  }
  return createArchive(entries);
}

function createLazyEntry(
  rawPath: string,
  method: number,
  compressedSlice: Uint8Array
): TolerantArchiveEntry {
  const norm = normalizeArchivePath(rawPath);
  let cached: Uint8Array | null = null;

  const decompress = async (): Promise<Uint8Array> => {
    if (cached) return cached;
    if (method === 0) {
      cached = compressedSlice;
      return cached;
    }
    if (method === 8) {
      try {
        cached = inflateSync(compressedSlice);
        return cached;
      } catch {
        // Fallback: streaming Inflate tolerates trailing bytes after final DEFLATE block
        const chunks: Uint8Array[] = [];
        const inflator = new Inflate((chunk) => {
          if (chunk.length > 0) chunks.push(chunk);
        });
        try {
          inflator.push(compressedSlice, true);
        } catch {
          // Keep whatever valid chunks were inflated before EOF/trailing bytes
        }
        if (chunks.length > 0) {
          const total = chunks.reduce((sum, c) => sum + c.length, 0);
          const merged = new Uint8Array(total);
          let pos = 0;
          for (const c of chunks) {
            merged.set(c, pos);
            pos += c.length;
          }
          cached = merged;
          return cached;
        }
        throw new Error(`Unable to decompress entry "${norm}".`);
      }
    }
    throw new Error(`Unsupported ZIP compression method (${method}) for "${norm}".`);
  };

  return {
    path: norm,
    getBytes: decompress,
    getText: async () => textDecoderUtf8.decode(await decompress()),
    getBlob: async (mimeType?: string) => bytesToBlob(await decompress(), mimeType),
  };
}

/**
 * Locate the first plausible Local File Header (PK\x03\x04) in case the file
 * has a leading preamble / BOM / self-extracting header before the ZIP stream.
 */
function findFirstLocalFileHeader(bytes: Uint8Array): number {
  const limit = Math.min(bytes.length - 30, 1024 * 1024); // scan up to 1 MB preamble
  for (let i = 0; i <= limit; i++) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x03 &&
      bytes[i + 3] === 0x04
    ) {
      const method = readUint16LE(bytes, i + 8);
      const nameLen = readUint16LE(bytes, i + 26);
      const extraLen = readUint16LE(bytes, i + 28);
      if (
        (method === 0 || method === 8) &&
        nameLen > 0 &&
        nameLen <= 1024 &&
        i + 30 + nameLen + extraLen <= bytes.length
      ) {
        return i;
      }
    }
  }
  return -1;
}

/**
 * Find all candidate EOCD (PK\x05\x06) positions scanning backwards across the entire buffer
 * (unlike standard readers that stop at 64 KB or accept only the very last match).
 */
function findEocdCandidates(bytes: Uint8Array): number[] {
  const candidates: number[] = [];
  for (let i = bytes.length - 22; i >= 0; i--) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      candidates.push(i);
      if (candidates.length >= 16) break;
    }
  }
  return candidates;
}

/**
 * Stage 2: Repair common EOCD issues (trailing garbage bytes after EOCD, truncated/wrong comment
 * length, or leading prefix bytes) and load via JSZip.
 */
async function tryRepairedJSZip(bytes: Uint8Array, firstLfh: number): Promise<TolerantArchive | null> {
  const candidates = findEocdCandidates(bytes);

  for (const eocdPos of candidates) {
    // Trim everything after EOCD + 22 and zero out the 2-byte comment length field
    const startOffset = firstLfh > 0 ? firstLfh : 0;
    const buffersToTry: Uint8Array[] = [];

    if (eocdPos + 22 <= bytes.length) {
      const trimmed = bytes.slice(0, eocdPos + 22);
      trimmed[eocdPos + 20] = 0;
      trimmed[eocdPos + 21] = 0;
      buffersToTry.push(trimmed);

      if (startOffset > 0 && eocdPos > startOffset) {
        const prefixTrimmed = bytes.slice(startOffset, eocdPos + 22);
        const relEocd = eocdPos - startOffset;
        prefixTrimmed[relEocd + 20] = 0;
        prefixTrimmed[relEocd + 21] = 0;
        buffersToTry.push(prefixTrimmed);
      }
    }

    for (const buf of buffersToTry) {
      try {
        const zip = await JSZip.loadAsync(buf);
        const archive = wrapJSZip(zip);
        if (archive.entries.length > 0) return archive;
      } catch {
        // Try next candidate
      }
    }
  }

  return null;
}

/**
 * Stage 4: Direct Central Directory (PK\x01\x02) parser.
 * Works even when EOCD is completely missing, record counts disagree, or JSZip's
 * extraBytes padding bug breaks central directory offset calculations.
 */
function tryDirectCentralDirectory(bytes: Uint8Array, firstLfh: number): TolerantArchive | null {
  const cdStartOffsets: Array<{ cdStart: number; localOffsetDelta: number }> = [];

  // 1) Derive CD start from any valid EOCD candidate
  const eocds = findEocdCandidates(bytes);
  for (const eocdPos of eocds) {
    const cdSize = readUint32LE(bytes, eocdPos + 12);
    const cdOffset = readUint32LE(bytes, eocdPos + 16);

    // Try exact cdOffset
    if (cdOffset + 46 <= bytes.length && readUint32LE(bytes, cdOffset) === SIG_CD) {
      cdStartOffsets.push({ cdStart: cdOffset, localOffsetDelta: 0 });
    }
    // Try shifted by prefix (if archive had prepended bytes)
    const computedDelta = eocdPos - (cdOffset + cdSize);
    if (
      computedDelta > 0 &&
      cdOffset + computedDelta + 46 <= bytes.length &&
      readUint32LE(bytes, cdOffset + computedDelta) === SIG_CD
    ) {
      cdStartOffsets.push({ cdStart: cdOffset + computedDelta, localOffsetDelta: computedDelta });
    }
    if (
      firstLfh > 0 &&
      cdOffset + firstLfh + 46 <= bytes.length &&
      readUint32LE(bytes, cdOffset + firstLfh) === SIG_CD
    ) {
      cdStartOffsets.push({ cdStart: cdOffset + firstLfh, localOffsetDelta: firstLfh });
    }
  }

  // 2) If EOCD is completely missing/corrupted, scan backwards for the Central Directory itself
  if (cdStartOffsets.length === 0) {
    let firstCdHit = -1;
    // Scan from the start of the last 2 MB (or whole file if smaller) for PK\x01\x02
    const scanStart = Math.max(0, bytes.length - 4 * 1024 * 1024);
    for (let i = scanStart; i <= bytes.length - 46; i++) {
      if (readUint32LE(bytes, i) === SIG_CD) {
        const method = readUint16LE(bytes, i + 10);
        const nameLen = readUint16LE(bytes, i + 28);
        const localOffset = readUint32LE(bytes, i + 42);
        const lfhOk =
          (localOffset + 30 <= bytes.length && readUint32LE(bytes, localOffset) === SIG_LFH) ||
          (firstLfh > 0 &&
            localOffset + firstLfh + 30 <= bytes.length &&
            readUint32LE(bytes, localOffset + firstLfh) === SIG_LFH);
        if ((method === 0 || method === 8) && nameLen > 0 && nameLen <= 1024 && lfhOk) {
          firstCdHit = i;
          const delta =
            localOffset + 30 <= bytes.length && readUint32LE(bytes, localOffset) === SIG_LFH
              ? 0
              : Math.max(0, firstLfh);
          cdStartOffsets.push({ cdStart: firstCdHit, localOffsetDelta: delta });
          break;
        }
      }
    }
  }

  for (const { cdStart, localOffsetDelta } of cdStartOffsets) {
    const entries: TolerantArchiveEntry[] = [];
    let pos = cdStart;

    while (pos + 46 <= bytes.length && readUint32LE(bytes, pos) === SIG_CD) {
      const flags = readUint16LE(bytes, pos + 8);
      const method = readUint16LE(bytes, pos + 10);
      const compSize = readUint32LE(bytes, pos + 20);
      const nameLen = readUint16LE(bytes, pos + 28);
      const extraLen = readUint16LE(bytes, pos + 30);
      const commentLen = readUint16LE(bytes, pos + 32);
      const rawLocalOffset = readUint32LE(bytes, pos + 42);

      const nameStart = pos + 46;
      const nextPos = nameStart + nameLen + extraLen + commentLen;
      if (nextPos > bytes.length) break;

      const fileName = decodeZipFilename(
        bytes.subarray(nameStart, nameStart + nameLen),
        Boolean(flags & 0x0800)
      );

      if (fileName && !fileName.endsWith('/') && (method === 0 || method === 8)) {
        // Resolve local header position (try adjusted offset first, then raw offset)
        let lfhPos = rawLocalOffset + localOffsetDelta;
        if (lfhPos + 30 > bytes.length || readUint32LE(bytes, lfhPos) !== SIG_LFH) {
          lfhPos = rawLocalOffset;
        }

        if (lfhPos + 30 <= bytes.length && readUint32LE(bytes, lfhPos) === SIG_LFH) {
          const lfhNameLen = readUint16LE(bytes, lfhPos + 26);
          const lfhExtraLen = readUint16LE(bytes, lfhPos + 28);
          const dataStart = lfhPos + 30 + lfhNameLen + lfhExtraLen;
          const dataEnd = Math.min(bytes.length, dataStart + compSize);
          if (dataStart <= dataEnd) {
            entries.push(createLazyEntry(fileName, method, bytes.subarray(dataStart, dataEnd)));
          }
        }
      }

      pos = nextPos;
    }

    if (entries.length > 0) {
      return createArchive(entries);
    }
  }

  return null;
}

/**
 * Stage 5: fflate streaming Unzip — reads purely from Local File Headers (PK\x03\x04)
 * and Data Descriptors (PK\x07\x08) without ever requiring an EOCD or Central Directory.
 */
function tryFflateStreamingUnzip(bytes: Uint8Array): TolerantArchive | null {
  try {
    const fileChunks = new Map<string, Uint8Array[]>();
    const unzipper = new Unzip((file) => {
      if (!file.name || file.name.endsWith('/')) return;
      const chunks: Uint8Array[] = [];
      fileChunks.set(file.name, chunks);
      file.ondata = (err, chunk) => {
        if (!err && chunk && chunk.length > 0) {
          chunks.push(chunk);
        }
      };
      try {
        file.start();
      } catch {
        // Skip entries with unsupported methods while preserving all others
      }
    });
    unzipper.register(UnzipPassThrough);
    unzipper.register(UnzipInflate);

    try {
      unzipper.push(bytes, true);
    } catch {
      // Even if trailing bytes or a truncated tail throw at the end, keep all files already extracted
    }

    const extracted: Record<string, Uint8Array> = {};
    for (const [name, chunks] of fileChunks.entries()) {
      if (chunks.length === 0) {
        extracted[name] = new Uint8Array(0);
        continue;
      }
      if (chunks.length === 1) {
        extracted[name] = chunks[0];
        continue;
      }
      const total = chunks.reduce((sum, c) => sum + c.length, 0);
      const merged = new Uint8Array(total);
      let offset = 0;
      for (const c of chunks) {
        merged.set(c, offset);
        offset += c.length;
      }
      extracted[name] = merged;
    }

    const archive = wrapByteMap(extracted);
    return archive.entries.length > 0 ? archive : null;
  } catch {
    return null;
  }
}

/**
 * Locate the next ZIP structural signature (PK\x03\x04, PK\x01\x02, PK\x05\x06, or PK\x07\x08)
 * starting at `fromOffset` for data-descriptor / unknown-size entry recovery.
 */
function findNextZipBoundary(bytes: Uint8Array, fromOffset: number): { pos: number; sig: number } {
  for (let i = fromOffset; i <= bytes.length - 4; i++) {
    if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b) {
      const sig = readUint32LE(bytes, i);
      if (sig === SIG_DD) {
        // Verify data descriptor: [PK\x07\x08][crc32:4][compSize:4][uncompSize:4]
        if (i + 16 <= bytes.length) {
          const ddCompSize = readUint32LE(bytes, i + 8);
          if (ddCompSize === i - fromOffset) {
            return { pos: i, sig };
          }
        }
      } else if (sig === SIG_LFH) {
        if (i + 30 <= bytes.length) {
          const method = readUint16LE(bytes, i + 8);
          const nameLen = readUint16LE(bytes, i + 26);
          if ((method === 0 || method === 8) && nameLen > 0 && nameLen <= 1024) {
            return { pos: i, sig };
          }
        }
      } else if (sig === SIG_CD || sig === SIG_EOCD) {
        return { pos: i, sig };
      }
    }
  }
  return { pos: bytes.length, sig: 0 };
}

/**
 * Stage 6: Resilient Local File Header (PK\x03\x04) Resync Scanner.
 * Walks the entire binary recovering every intact entry even when EOCD & Central Directory
 * are completely missing, truncated, or corrupted.
 */
function tryLocalFileHeaderScan(bytes: Uint8Array, startAt: number): TolerantArchive | null {
  const entries: TolerantArchiveEntry[] = [];
  let pos = Math.max(0, startAt);

  while (pos <= bytes.length - 30) {
    if (readUint32LE(bytes, pos) !== SIG_LFH) {
      pos += 1;
      continue;
    }

    const flags = readUint16LE(bytes, pos + 6);
    const method = readUint16LE(bytes, pos + 8);
    const compSize = readUint32LE(bytes, pos + 18);
    const nameLen = readUint16LE(bytes, pos + 26);
    const extraLen = readUint16LE(bytes, pos + 28);

    if (
      (method !== 0 && method !== 8) ||
      nameLen === 0 ||
      nameLen > 1024 ||
      pos + 30 + nameLen + extraLen > bytes.length
    ) {
      pos += 4;
      continue;
    }

    const fileName = decodeZipFilename(
      bytes.subarray(pos + 30, pos + 30 + nameLen),
      Boolean(flags & 0x0800)
    );
    const dataStart = pos + 30 + nameLen + extraLen;
    const hasDataDescriptor = Boolean(flags & 0x0008);

    let dataEnd: number;
    let nextPos: number;

    if (!hasDataDescriptor && compSize > 0 && dataStart + compSize <= bytes.length) {
      dataEnd = dataStart + compSize;
      nextPos = dataEnd;
    } else if (!hasDataDescriptor && compSize === 0 && method === 0) {
      dataEnd = dataStart;
      nextPos = dataStart;
    } else {
      // Streaming entry (bit 3) or truncated size — locate boundary cleanly
      const boundary = findNextZipBoundary(bytes, dataStart);
      dataEnd = boundary.pos;
      if (boundary.sig === SIG_DD) {
        nextPos = boundary.pos + 16;
      } else {
        // Check if there is an un-prefixed 12-byte data descriptor right before the next header
        if (boundary.pos - dataStart >= 12) {
          const maybeCompSize = readUint32LE(bytes, boundary.pos - 8);
          if (maybeCompSize === boundary.pos - 12 - dataStart) {
            dataEnd = boundary.pos - 12;
          }
        }
        nextPos = boundary.pos;
      }
    }

    if (fileName && !fileName.endsWith('/') && dataEnd >= dataStart) {
      entries.push(createLazyEntry(fileName, method, bytes.subarray(dataStart, dataEnd)));
    }

    pos = Math.max(pos + 30, nextPos);
  }

  return entries.length > 0 ? createArchive(entries) : null;
}

/**
 * Inspect file magic bytes to give clear, actionable errors when a file is genuinely
 * NOT a ZIP/EPUB archive at all (e.g., PDF, MOBI, RAR, 7z, empty macOS bundle, HTML error page).
 */
function diagnoseNonZipFormat(bytes: Uint8Array): string {
  if (bytes.length === 0) {
    return 'This file is empty (0 bytes). On macOS, Apple Books sometimes stores .epub books as folder packages rather than standard .epub files.';
  }

  const headAscii = textDecoderLatin1.decode(bytes.subarray(0, Math.min(bytes.length, 256)));
  if (headAscii.startsWith('%PDF-')) {
    return 'This file is a PDF document renamed to .epub. Please import a DRM-free EPUB file.';
  }
  if (headAscii.startsWith('Rar!')) {
    return 'This file is a RAR archive, not a standard ZIP-based EPUB file.';
  }
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x37 &&
    bytes[1] === 0x7a &&
    bytes[2] === 0xbc &&
    bytes[3] === 0xaf &&
    bytes[4] === 0x27 &&
    bytes[5] === 0x1c
  ) {
    return 'This file is a 7-Zip archive, not a standard ZIP-based EPUB file.';
  }
  if (bytes.length >= 68) {
    const mobiIdent = textDecoderLatin1.decode(bytes.subarray(60, 68));
    if (mobiIdent === 'BOOKMOBI' || mobiIdent === 'TEXtREAd') {
      return 'This file is a Kindle MOBI/AZW e-book renamed to .epub. Convert it to EPUB first.';
    }
  }
  const trimmedHead = headAscii.trimStart().toLowerCase();
  if (trimmedHead.startsWith('<!doctype html') || trimmedHead.startsWith('<html')) {
    return 'This file contains an HTML web page instead of an EPUB archive (the file download may have failed or expired).';
  }

  return 'Could not open this EPUB archive — the file does not appear to contain a valid ZIP structure or may be corrupted.';
}

/**
 * Opens an EPUB/ZIP archive using a 6-stage tolerant extraction pipeline so real-world
 * EPUB files with trailing bytes, leading preambles, JSZip padding quirks, missing/damaged
 * End of Central Directory records, or gzip transfer wrappers open reliably.
 */
export async function openTolerantEpubArchive(rawBytes: Uint8Array): Promise<TolerantArchive> {
  if (rawBytes.length === 0) {
    throw new Error(diagnoseNonZipFormat(rawBytes));
  }

  // Stage 0: Unwrap GZIP-compressed .epub files (0x1F 0x8B magic bytes)
  let bytes = rawBytes;
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
    try {
      bytes = gunzipSync(bytes);
    } catch {
      // Continue with original bytes if not a valid gzip stream
    }
  }

  const firstLfh = findFirstLocalFileHeader(bytes);

  // Stage 1: Standard JSZip on raw Uint8Array (fast, lazy, ZIP64 support)
  try {
    const zip = await JSZip.loadAsync(bytes);
    const archive = wrapJSZip(zip);
    if (archive.entries.length > 0) return archive;
  } catch {
    // Fall through to tolerant recovery stages
  }

  // Stage 2: Repair EOCD trailing bytes / comment length / leading preamble and retry JSZip
  const repairedZip = await tryRepairedJSZip(bytes, firstLfh);
  if (repairedZip && repairedZip.entries.length > 0) {
    return repairedZip;
  }

  // Stage 3: fflate.unzipSync (handles padding between entries & central dir that breaks JSZip)
  const fflateCandidates =
    firstLfh > 0 ? [bytes, bytes.subarray(firstLfh)] : [bytes];
  for (const candidate of fflateCandidates) {
    try {
      const files = unzipSync(candidate);
      const archive = wrapByteMap(files);
      if (archive.entries.length > 0) return archive;
    } catch {
      // Fall through
    }
  }

  // Stage 4: Direct Central Directory parser (works with missing/corrupt EOCD or shifted offsets)
  const directCd = tryDirectCentralDirectory(bytes, firstLfh);
  if (directCd && directCd.entries.length > 0) {
    return directCd;
  }

  // Stage 5: fflate streaming Unzip (parses Local File Headers + Data Descriptors, zero EOCD needed)
  for (const candidate of fflateCandidates) {
    const streamed = tryFflateStreamingUnzip(candidate);
    if (streamed && streamed.entries.length > 0) {
      return streamed;
    }
  }

  // Stage 6: Resilient Local File Header (PK\x03\x04) resync scanner
  if (firstLfh >= 0) {
    const scanned = tryLocalFileHeaderScan(bytes, firstLfh);
    if (scanned && scanned.entries.length > 0) {
      return scanned;
    }
  }

  throw new Error(diagnoseNonZipFormat(bytes));
}
