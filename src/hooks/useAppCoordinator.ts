import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { haptic } from '../lib/haptics';
import type { AppTab, BookChapter, BookRecord, ReaderMode } from '../types/library';

const VALID_TABS: ReadonlySet<string> = new Set([
  'library',
  'statistics',
  'reviews',
  'shared',
  'settings',
]);

function readTabFromHash(): AppTab {
  if (typeof window === 'undefined') return 'library';
  const raw = window.location.hash.replace(/^#\/?/, '').toLowerCase();
  return VALID_TABS.has(raw) ? (raw as AppTab) : 'library';
}

interface UseAppCoordinatorParams {
  books: BookRecord[];
  booksRef: React.RefObject<BookRecord[]>;
  resolveBookChapters: (book: BookRecord) => Promise<BookChapter[]>;
  showToast: (msg: string) => void;
}

/**
 * iOS Coordinator Pattern for tab navigation, modal/sheet presentation,
 * chapter preloading, keyboard shortcuts, and unsaved-draft guards.
 */
export function useAppCoordinator({
  books,
  booksRef,
  resolveBookChapters,
  showToast,
}: UseAppCoordinatorParams) {
  const [activeTab, setActiveTabState] = useState<AppTab>(() => readTabFromHash());
  const [uploadOpen, setUploadOpen] = useState(false);
  const [droppedEpubFile, setDroppedEpubFile] = useState<File | null>(null);
  const [backupOpen, setBackupOpen] = useState(false);
  const [selectedBookId, setSelectedBookId] = useState<string | null>(null);
  const [drawerChapters, setDrawerChapters] = useState<BookChapter[]>([]);
  const [loadingDrawerChapters, setLoadingDrawerChapters] = useState(false);

  const [uploadDirty, setUploadDirty] = useState(false);
  const [drawerDirty, setDrawerDirty] = useState(false);
  const [reviewsDirty, setReviewsDirty] = useState(false);
  const [sharedDirty, setSharedDirty] = useState(false);

  const [readerLaunch, setReaderLaunch] = useState<{
    book: BookRecord;
    chapters: BookChapter[];
    mode: ReaderMode;
    chapterIndex?: number;
  } | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Hash-based tab navigation (zero full-page reloads)
  const navigateTab = useCallback((tab: AppTab) => {
    setActiveTabState((prev) => {
      if (prev !== tab) haptic.selection();
      return tab;
    });
    const nextHash = `#${tab}`;
    if (typeof window !== 'undefined' && window.location.hash !== nextHash) {
      window.history.replaceState(null, '', nextHash);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const onHashChange = () => setActiveTabState(readTabFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Quick "/" shortcut to focus library search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key !== '/' ||
        activeTab !== 'library' ||
        uploadOpen ||
        backupOpen ||
        selectedBookId ||
        readerLaunch
      ) {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (searchInputRef.current) {
        e.preventDefault();
        searchInputRef.current.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab, backupOpen, readerLaunch, selectedBookId, uploadOpen]);

  // Guard against accidental refresh when unsaved drafts or active reading session exist
  const hasUnsavedWork = Boolean(
    uploadDirty || drawerDirty || reviewsDirty || sharedDirty || readerLaunch
  );

  useEffect(() => {
    if (!hasUnsavedWork) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedWork]);

  const selectedBook = useMemo(
    () => books.find((b) => b.id === selectedBookId) ?? null,
    [books, selectedBookId]
  );

  const selectedBookIdKey = selectedBook?.id ?? null;

  // Load chapters from IndexedDB whenever a book sheet opens
  useEffect(() => {
    if (!selectedBookIdKey) {
      setDrawerChapters([]);
      return;
    }
    const targetBook = booksRef.current.find((b) => b.id === selectedBookIdKey);
    if (!targetBook) {
      setDrawerChapters([]);
      return;
    }
    let cancelled = false;
    setLoadingDrawerChapters(true);
    void resolveBookChapters(targetBook)
      .then((chs) => {
        if (!cancelled) setDrawerChapters(chs);
      })
      .finally(() => {
        if (!cancelled) setLoadingDrawerChapters(false);
      });
    return () => {
      cancelled = true;
    };
  }, [booksRef, resolveBookChapters, selectedBookIdKey]);

  const openUpload = useCallback((file: File | null = null) => {
    haptic.impact('light');
    setDroppedEpubFile(file);
    setUploadOpen(true);
  }, []);

  const closeUpload = useCallback(() => {
    setUploadOpen(false);
    setDroppedEpubFile(null);
  }, []);

  const openBookDetail = useCallback((bookId: string) => {
    haptic.selection();
    setSelectedBookId(bookId);
  }, []);

  const closeBookDetail = useCallback(() => {
    setSelectedBookId(null);
  }, []);

  const launchReader = useCallback(
    async (book: BookRecord, mode: ReaderMode, startChapterIndex?: number) => {
      const chs = await resolveBookChapters(book);
      if (chs.length === 0) {
        showToast('Chapters not found. Re-import the EPUB or restore a backup.');
        return;
      }
      haptic.impact('medium');
      setSelectedBookId(null);
      setReaderLaunch({
        book,
        chapters: chs,
        mode,
        chapterIndex: startChapterIndex,
      });
    },
    [resolveBookChapters, showToast]
  );

  const closeReader = useCallback(() => {
    setReaderLaunch(null);
  }, []);

  return {
    activeTab,
    navigateTab,
    searchInputRef,

    // Sheets & Modals
    uploadOpen,
    droppedEpubFile,
    openUpload,
    closeUpload,
    backupOpen,
    setBackupOpen,
    selectedBook,
    selectedBookId,
    openBookDetail,
    closeBookDetail,
    drawerChapters,
    setDrawerChapters,
    loadingDrawerChapters,

    // Reader Presentation
    readerLaunch,
    launchReader,
    closeReader,

    // Unsaved draft callbacks
    setUploadDirty,
    setDrawerDirty,
    setReviewsDirty,
    setSharedDirty,
  };
}
