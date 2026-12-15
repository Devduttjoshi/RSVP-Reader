import type { CustomFontInfo } from '../types/library';
import {
  deleteCustomFontFromVault,
  loadCustomFontFromVault,
  saveCustomFontToVault,
} from './indexedDbVault';

export const CUSTOM_FONT_CSS_FAMILY = 'RSVPReaderCustomFont';

const MAX_FONT_BYTES = 15 * 1024 * 1024; // 15 MB

function deriveFontDisplayName(fileName: string): string {
  const withoutExt = fileName.replace(/\.(ttf|otf|woff2?|ttc)$/i, '');
  const cleaned = withoutExt
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'Custom Font';
  return cleaned.slice(0, 36);
}

function detectTiffImageHeader(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  // Little-endian TIFF ("II*\0") or Big-endian TIFF ("MM\0*")
  const isLittleEndianTiff =
    bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00;
  const isBigEndianTiff =
    bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a;
  return isLittleEndianTiff || isBigEndianTiff;
}

function unregisterExistingCustomFaces(): void {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  for (const face of Array.from(document.fonts)) {
    const normalized = face.family.replace(/^['"]|['"]$/g, '');
    if (normalized === CUSTOM_FONT_CSS_FAMILY) {
      document.fonts.delete(face);
    }
  }
}

async function registerCustomFontBuffer(buffer: ArrayBuffer): Promise<void> {
  if (typeof document === 'undefined' || typeof FontFace === 'undefined') return;
  // Copy buffer because FontFace may detach or retain a reference
  const copy = buffer.slice(0);
  const face = new FontFace(CUSTOM_FONT_CSS_FAMILY, copy, {
    style: 'normal',
    weight: '100 900',
    display: 'swap',
  });
  await face.load();
  unregisterExistingCustomFaces();
  document.fonts.add(face);
}

/**
 * Validates, loads via the Browser FontFace API, and persists a user-supplied
 * TrueType (.ttf) / OpenType (.otf) / WOFF / WOFF2 font file offline in IndexedDB.
 */
export async function installCustomFontFile(file: File): Promise<CustomFontInfo> {
  if (!file || file.size === 0) {
    throw new Error('The selected font file is empty.');
  }
  if (file.size > MAX_FONT_BYTES) {
    throw new Error('Font file exceeds the 15 MB size limit.');
  }

  const buffer = await file.arrayBuffer();
  const header = new Uint8Array(buffer.slice(0, 8));

  if (detectTiffImageHeader(header)) {
    throw new Error(
      'This appears to be a TIFF image file rather than a TrueType (.ttf) font. Please select a .ttf, .otf, .woff, or .woff2 font file.'
    );
  }

  try {
    await registerCustomFontBuffer(buffer);
  } catch {
    throw new Error(
      'Could not load this font file. Make sure it is a valid .ttf, .otf, .woff, or .woff2 font.'
    );
  }

  const info: CustomFontInfo = {
    name: deriveFontDisplayName(file.name),
    fileName: file.name.slice(0, 120),
    sizeBytes: file.size,
    uploadedAt: Date.now(),
  };

  await saveCustomFontToVault({
    id: 'active',
    ...info,
    buffer,
  });

  return info;
}

/**
 * Hydrates a previously uploaded custom font from IndexedDB on app startup.
 */
export async function hydrateCustomFontFromVault(): Promise<CustomFontInfo | null> {
  const stored = await loadCustomFontFromVault();
  if (!stored || !stored.buffer) return null;

  try {
    await registerCustomFontBuffer(stored.buffer);
    return {
      name: stored.name,
      fileName: stored.fileName,
      sizeBytes: stored.sizeBytes,
      uploadedAt: stored.uploadedAt,
    };
  } catch {
    return null;
  }
}

/**
 * Removes the stored custom font from IndexedDB and unregisters it from document.fonts.
 */
export async function removeCustomFont(): Promise<void> {
  unregisterExistingCustomFaces();
  await deleteCustomFontFromVault();
}
