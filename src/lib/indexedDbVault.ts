import type { BookChapter } from '../types/library';

const DB_NAME = 'folio_epub_vault';
const DB_VERSION = 2;
const STORE_CHAPTERS = 'book_chapters';
const STORE_FILES = 'epub_binaries';
const STORE_FONTS = 'custom_fonts';

export interface StoredCustomFont {
  id: 'active';
  name: string;
  fileName: string;
  sizeBytes: number;
  uploadedAt: number;
  buffer: ArrayBuffer;
}

interface StoredChapterPack {
  bookId: string;
  chapters: BookChapter[];
  savedAt: number;
  sizeBytes: number;
}

interface StoredEpubBinary {
  bookId: string;
  fileName: string;
  blob: Blob;
  savedAt: number;
  sizeBytes: number;
}

function openVault(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_CHAPTERS)) {
        db.createObjectStore(STORE_CHAPTERS, { keyPath: 'bookId' });
      }
      if (!db.objectStoreNames.contains(STORE_FILES)) {
        db.createObjectStore(STORE_FILES, { keyPath: 'bookId' });
      }
      if (!db.objectStoreNames.contains(STORE_FONTS)) {
        db.createObjectStore(STORE_FONTS, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open device vault'));
  });
}

function awaitTransaction(tx: IDBTransaction, fallbackMessage: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error(fallbackMessage));
    tx.onabort = () => reject(tx.error ?? new Error(fallbackMessage));
  });
}

export async function saveBookToDeviceVault(
  bookId: string,
  chapters: BookChapter[],
  rawFile?: File | Blob,
  fileName?: string
): Promise<void> {
  const db = await openVault();
  try {
    const tx = db.transaction([STORE_CHAPTERS, STORE_FILES], 'readwrite');
    const chapterStore = tx.objectStore(STORE_CHAPTERS);

    const chapterBytes = chapters.reduce((sum, ch) => sum + ch.content.length * 2, 0);
    const pack: StoredChapterPack = {
      bookId,
      chapters,
      savedAt: Date.now(),
      sizeBytes: chapterBytes,
    };
    chapterStore.put(pack);

    if (rawFile) {
      const fileStore = tx.objectStore(STORE_FILES);
      const bin: StoredEpubBinary = {
        bookId,
        fileName: fileName || `${bookId}.epub`,
        blob: rawFile,
        savedAt: Date.now(),
        sizeBytes: rawFile.size,
      };
      fileStore.put(bin);
    }

    await awaitTransaction(tx, 'Device vault write failed (storage quota may be full).');
  } finally {
    db.close();
  }
}

export async function loadChaptersFromDeviceVault(bookId: string): Promise<BookChapter[] | null> {
  const db = await openVault();
  try {
    const tx = db.transaction(STORE_CHAPTERS, 'readonly');
    const store = tx.objectStore(STORE_CHAPTERS);
    const result = await new Promise<StoredChapterPack | undefined>((resolve, reject) => {
      const req = store.get(bookId);
      req.onsuccess = () => resolve(req.result as StoredChapterPack | undefined);
      req.onerror = () => reject(req.error);
    });
    return result?.chapters ?? null;
  } finally {
    db.close();
  }
}

export async function exportAllChaptersFromVault(): Promise<Record<string, BookChapter[]>> {
  let db: IDBDatabase | null = null;
  try {
    db = await openVault();
    const tx = db.transaction(STORE_CHAPTERS, 'readonly');
    const all = await new Promise<StoredChapterPack[]>((resolve, reject) => {
      const req = tx.objectStore(STORE_CHAPTERS).getAll();
      req.onsuccess = () => resolve((req.result as StoredChapterPack[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    const map: Record<string, BookChapter[]> = {};
    for (const pack of all) {
      if (pack?.bookId && Array.isArray(pack.chapters)) {
        map[pack.bookId] = pack.chapters;
      }
    }
    return map;
  } catch {
    return {};
  } finally {
    db?.close();
  }
}

export async function importChaptersToVault(
  chaptersByBookId: Record<string, BookChapter[]>
): Promise<void> {
  const entries = Object.entries(chaptersByBookId);
  if (entries.length === 0) return;

  const db = await openVault();
  try {
    const tx = db.transaction(STORE_CHAPTERS, 'readwrite');
    const store = tx.objectStore(STORE_CHAPTERS);

    for (const [bookId, chapters] of entries) {
      if (!bookId || !Array.isArray(chapters)) continue;
      const chapterBytes = chapters.reduce((sum, ch) => sum + (ch.content?.length ?? 0) * 2, 0);
      const pack: StoredChapterPack = {
        bookId,
        chapters,
        savedAt: Date.now(),
        sizeBytes: chapterBytes,
      };
      store.put(pack);
    }

    await awaitTransaction(tx, 'Failed to import chapters into device vault');
  } finally {
    db.close();
  }
}

export async function clearDeviceVault(): Promise<void> {
  const db = await openVault();
  try {
    const tx = db.transaction([STORE_CHAPTERS, STORE_FILES], 'readwrite');
    tx.objectStore(STORE_CHAPTERS).clear();
    tx.objectStore(STORE_FILES).clear();
    await awaitTransaction(tx, 'Failed to clear device vault');
  } finally {
    db.close();
  }
}

export async function downloadEpubFromDeviceVault(
  bookId: string
): Promise<{ blob: Blob; fileName: string } | null> {
  const db = await openVault();
  try {
    const tx = db.transaction(STORE_FILES, 'readonly');
    const store = tx.objectStore(STORE_FILES);
    const result = await new Promise<StoredEpubBinary | undefined>((resolve, reject) => {
      const req = store.get(bookId);
      req.onsuccess = () => resolve(req.result as StoredEpubBinary | undefined);
      req.onerror = () => reject(req.error);
    });
    if (!result) return null;
    return { blob: result.blob, fileName: result.fileName };
  } finally {
    db.close();
  }
}

export async function deleteBookFromDeviceVault(bookId: string): Promise<void> {
  const db = await openVault();
  try {
    const tx = db.transaction([STORE_CHAPTERS, STORE_FILES], 'readwrite');
    tx.objectStore(STORE_CHAPTERS).delete(bookId);
    tx.objectStore(STORE_FILES).delete(bookId);
    await awaitTransaction(tx, 'Failed to delete book from device vault');
  } finally {
    db.close();
  }
}

export async function getDeviceVaultStats(): Promise<{ bookCount: number; totalBytes: number }> {
  let db: IDBDatabase | null = null;
  try {
    db = await openVault();
    const tx = db.transaction([STORE_CHAPTERS, STORE_FILES], 'readonly');
    const chapters = await new Promise<StoredChapterPack[]>((resolve, reject) => {
      const req = tx.objectStore(STORE_CHAPTERS).getAll();
      req.onsuccess = () => resolve((req.result as StoredChapterPack[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    const files = await new Promise<StoredEpubBinary[]>((resolve, reject) => {
      const req = tx.objectStore(STORE_FILES).getAll();
      req.onsuccess = () => resolve((req.result as StoredEpubBinary[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    const chapterBytes = chapters.reduce((sum, item) => sum + (item.sizeBytes || 0), 0);
    const fileBytes = files.reduce((sum, item) => sum + (item.sizeBytes || 0), 0);
    return {
      bookCount: chapters.length,
      totalBytes: chapterBytes + fileBytes,
    };
  } catch {
    return { bookCount: 0, totalBytes: 0 };
  } finally {
    db?.close();
  }
}

/**
 * Refreshes IndexedDB vault during critical updates:
 * - Removes orphaned chapter/file records whose bookId is no longer in the library
 * - Optionally purges cached copies of cloud-backed chapters so they re-hydrate cleanly from Firestore
 * - Preserves device-only books and raw .epub binaries so offline libraries are never lost
 */
export async function refreshDeviceVaultIntegrity(
  validBookIds: Set<string>,
  options?: { purgeCloudChapters?: boolean; cloudBookIds?: Set<string> }
): Promise<{ prunedEntries: number }> {
  let db: IDBDatabase | null = null;
  let prunedEntries = 0;
  try {
    db = await openVault();
    const tx = db.transaction([STORE_CHAPTERS, STORE_FILES], 'readwrite');
    const chapterStore = tx.objectStore(STORE_CHAPTERS);
    const fileStore = tx.objectStore(STORE_FILES);

    const chapterKeys = await new Promise<IDBValidKey[]>((resolve, reject) => {
      const req = chapterStore.getAllKeys();
      req.onsuccess = () => resolve(req.result ?? []);
      req.onerror = () => reject(req.error);
    });

    for (const key of chapterKeys) {
      const id = String(key);
      const isOrphan = !validBookIds.has(id);
      const shouldPurgeCloud = Boolean(
        options?.purgeCloudChapters && options.cloudBookIds?.has(id)
      );
      if (isOrphan || shouldPurgeCloud) {
        chapterStore.delete(key);
        prunedEntries += 1;
      }
    }

    const fileKeys = await new Promise<IDBValidKey[]>((resolve, reject) => {
      const req = fileStore.getAllKeys();
      req.onsuccess = () => resolve(req.result ?? []);
      req.onerror = () => reject(req.error);
    });

    for (const key of fileKeys) {
      const id = String(key);
      if (!validBookIds.has(id)) {
        fileStore.delete(key);
        prunedEntries += 1;
      }
    }

    await awaitTransaction(tx, 'Failed to refresh device vault');
    return { prunedEntries };
  } catch {
    return { prunedEntries };
  } finally {
    db?.close();
  }
}

export async function saveCustomFontToVault(font: StoredCustomFont): Promise<void> {
  const db = await openVault();
  try {
    const tx = db.transaction(STORE_FONTS, 'readwrite');
    tx.objectStore(STORE_FONTS).put(font);
    await awaitTransaction(tx, 'Failed to store custom font in device vault');
  } finally {
    db.close();
  }
}

export async function loadCustomFontFromVault(): Promise<StoredCustomFont | null> {
  let db: IDBDatabase | null = null;
  try {
    db = await openVault();
    if (!db.objectStoreNames.contains(STORE_FONTS)) return null;
    const tx = db.transaction(STORE_FONTS, 'readonly');
    const result = await new Promise<StoredCustomFont | undefined>((resolve, reject) => {
      const req = tx.objectStore(STORE_FONTS).get('active');
      req.onsuccess = () => resolve(req.result as StoredCustomFont | undefined);
      req.onerror = () => reject(req.error);
    });
    return result ?? null;
  } catch {
    return null;
  } finally {
    db?.close();
  }
}

export async function deleteCustomFontFromVault(): Promise<void> {
  let db: IDBDatabase | null = null;
  try {
    db = await openVault();
    if (!db.objectStoreNames.contains(STORE_FONTS)) return;
    const tx = db.transaction(STORE_FONTS, 'readwrite');
    tx.objectStore(STORE_FONTS).delete('active');
    await awaitTransaction(tx, 'Failed to remove custom font from device vault');
  } finally {
    db?.close();
  }
}

