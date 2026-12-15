import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, FileText, List, Loader2, Upload, X } from 'lucide-react';
import {
  formatPageRange,
  formatReadingDuration,
  getEstimatedPageViewport,
  paginateBookChapters,
} from '../lib/chapterPaginator';
import { parseEpubFile } from '../lib/epubParser';
import { haptic } from '../lib/haptics';
import {
  SCHEMA_LIMITS,
  type FontSizeLevel,
  type ParsedEpubResult,
  type ReaderFontFamily,
} from '../types/library';
import { BookCoverArt } from './BookCoverArt';
import { Sheet } from './ios/Sheet';

interface UploadEpubModalProps {
  isOpen: boolean;
  initialFile?: File | null;
  defaultWpm: number;
  defaultFontSizeLevel: FontSizeLevel;
  defaultFontFamily: ReaderFontFamily;
  customFontVersion?: number;
  onClose: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  onConfirmImport: (params: {
    file: File;
    parsed: ParsedEpubResult;
    title: string;
    author: string;
    genre: string;
    description: string;
  }) => Promise<void>;
}

const GENRE_SUGGESTIONS = [
  'Fiction',
  'Classic Fiction',
  'Science Fiction',
  'Philosophy',
  'History',
  'Biography',
  'Essays & Nature',
  'Strategy',
  'Science & Tech',
  'Poetry',
];

export function UploadEpubModal({
  isOpen,
  initialFile,
  defaultWpm,
  defaultFontSizeLevel,
  defaultFontFamily,
  customFontVersion = 0,
  onClose,
  onDirtyChange,
  onConfirmImport,
}: UploadEpubModalProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [parsed, setParsed] = useState<ParsedEpubResult | null>(null);
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [genre, setGenre] = useState('Fiction');
  const [description, setDescription] = useState('');
  const [showChapterPreview, setShowChapterPreview] = useState(false);

  const paginatedPreview = useMemo(() => {
    void customFontVersion;
    if (!parsed || parsed.chapters.length === 0) return null;
    const viewport = getEstimatedPageViewport();
    return paginateBookChapters({
      chapters: parsed.chapters,
      containerWidth: viewport.width,
      containerHeight: viewport.height,
      fontSizeLevel: defaultFontSizeLevel,
      fontFamily: defaultFontFamily,
    });
  }, [customFontVersion, defaultFontFamily, defaultFontSizeLevel, parsed]);

  const resetForm = useCallback(() => {
    setSelectedFile(null);
    setParsed(null);
    setTitle('');
    setAuthor('');
    setGenre('Fiction');
    setDescription('');
    setShowChapterPreview(false);
    setError(null);
    setParsing(false);
    setSaving(false);
  }, []);

  const handleClose = useCallback(() => {
    if (saving) return;
    resetForm();
    onClose();
  }, [onClose, resetForm, saving]);

  const processFile = useCallback(async (file: File) => {
    setError(null);
    const isEpub =
      file.name.toLowerCase().endsWith('.epub') ||
      file.type === 'application/epub+zip';
    if (!isEpub) {
      setError('Please select a valid .epub file.');
      return;
    }
    if (file.size > 100 * 1024 * 1024) {
      setError('File exceeds the 100 MB limit.');
      return;
    }

    setParsing(true);
    try {
      const result = await parseEpubFile(file);
      haptic.selection();
      setSelectedFile(file);
      setParsed(result);
      setTitle(result.title);
      setAuthor(result.author);
      setGenre(result.genre);
      setDescription(result.description);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to parse this EPUB file.');
    } finally {
      setParsing(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen && initialFile) {
      void processFile(initialFile);
    }
  }, [initialFile, isOpen, processFile]);

  useEffect(() => {
    onDirtyChange?.(Boolean(isOpen && parsed && !saving));
    return () => {
      onDirtyChange?.(false);
    };
  }, [isOpen, onDirtyChange, parsed, saving]);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void processFile(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile || !parsed) return;

    setSaving(true);
    setError(null);
    try {
      await onConfirmImport({
        file: selectedFile,
        parsed,
        title: title.trim() || parsed.title,
        author: author.trim() || parsed.author,
        genre: genre.trim() || 'Fiction',
        description: description.trim(),
      });
      resetForm();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to store book.');
      setSaving(false);
    }
  };

  return (
    <Sheet
      isOpen={isOpen}
      onClose={handleClose}
      variant="dialog"
      maxWidthClassName="sm:max-w-2xl"
      ariaLabelledBy="upload-epub-title"
    >
      <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-[var(--app-border)] shrink-0">
        <h2
          id="upload-epub-title"
          className="font-serif text-xl font-semibold text-[var(--app-text)]"
        >
          Import EPUB
        </h2>
        <button
          type="button"
          onClick={handleClose}
          aria-label="Close import dialog"
          className="ios-press w-9 h-9 rounded-full flex items-center justify-center bg-[var(--app-surface-2)] text-[var(--app-muted)] hover:text-[var(--app-text)] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-5 sm:p-6 overflow-y-auto overscroll-contain">
        {error && (
          <div className="mb-5 px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/30 text-sm text-red-500">
            {error}
          </div>
        )}

        {!parsed ? (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`border-2 border-dashed rounded-2xl p-9 sm:p-10 text-center transition-colors ${
              isDragging
                ? 'border-[var(--app-accent)] bg-[var(--app-accent-soft)]'
                : 'border-[var(--app-border)] bg-[var(--app-bg)] hover:border-[var(--app-accent)]'
            }`}
          >
            <input
              ref={inputRef}
              type="file"
              accept=".epub,application/epub+zip"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void processFile(file);
              }}
            />

            {parsing ? (
              <div className="flex flex-col items-center py-4">
                <Loader2 className="w-7 h-7 text-[var(--app-accent)] animate-spin mb-3" />
                <p className="text-sm font-medium text-[var(--app-text)]">Reading EPUB…</p>
              </div>
            ) : (
              <div className="flex flex-col items-center">
                <div className="w-12 h-12 rounded-2xl bg-[var(--app-surface)] border border-[var(--app-border)] flex items-center justify-center text-[var(--app-text)] mb-3.5">
                  <Upload className="w-5 h-5" />
                </div>
                <p className="font-serif text-lg font-medium text-[var(--app-text)]">
                  Drop an EPUB file
                </p>
                <p className="text-xs text-[var(--app-muted)] mt-1 mb-5">
                  DRM-free .epub up to 100 MB
                </p>
                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  className="ios-press px-5 py-2.5 min-h-[42px] text-sm font-medium text-white bg-[var(--app-accent)] hover:bg-[var(--app-accent-hover)] rounded-xl whitespace-nowrap cursor-pointer"
                >
                  Choose File
                </button>
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="flex flex-col sm:flex-row gap-5 sm:gap-6">
              <div className="w-28 sm:w-32 shrink-0 mx-auto sm:mx-0">
                <div className="rounded-xl overflow-hidden border border-[var(--app-border)] shadow-sm">
                  <BookCoverArt
                    title={title || parsed.title}
                    author={author || parsed.author}
                    coverUrl={parsed.coverUrl}
                  />
                </div>
                <div className="mt-2.5 text-center sm:text-left text-[11px] font-mono tabular-nums text-[var(--app-muted)] space-y-0.5">
                  <p>{parsed.chapters.length} chapters</p>
                  {paginatedPreview && <p>{paginatedPreview.totalPages.toLocaleString()} pages</p>}
                  <p>{formatReadingDuration(parsed.totalWords, defaultWpm)} @ {defaultWpm}wpm</p>
                </div>
              </div>

              <div className="flex-1 space-y-3.5">
                <div>
                  <label
                    htmlFor="epub-title"
                    className="block text-xs font-medium text-[var(--app-muted)] mb-1"
                  >
                    Title
                  </label>
                  <input
                    id="epub-title"
                    type="text"
                    required
                    maxLength={SCHEMA_LIMITS.TITLE_MAX}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[var(--app-bg)] text-[var(--app-text)] border border-[var(--app-border)] rounded-xl focus:outline-none focus:border-[var(--app-accent)]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="epub-author"
                      className="block text-xs font-medium text-[var(--app-muted)] mb-1"
                    >
                      Author
                    </label>
                    <input
                      id="epub-author"
                      type="text"
                      required
                      maxLength={SCHEMA_LIMITS.AUTHOR_MAX}
                      value={author}
                      onChange={(e) => setAuthor(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-[var(--app-bg)] text-[var(--app-text)] border border-[var(--app-border)] rounded-xl focus:outline-none focus:border-[var(--app-accent)]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="epub-genre"
                      className="block text-xs font-medium text-[var(--app-muted)] mb-1"
                    >
                      Genre
                    </label>
                    <input
                      id="epub-genre"
                      type="text"
                      list="folio-genres"
                      required
                      maxLength={SCHEMA_LIMITS.GENRE_MAX}
                      value={genre}
                      onChange={(e) => setGenre(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-[var(--app-bg)] text-[var(--app-text)] border border-[var(--app-border)] rounded-xl focus:outline-none focus:border-[var(--app-accent)]"
                    />
                    <datalist id="folio-genres">
                      {GENRE_SUGGESTIONS.map((g) => (
                        <option key={g} value={g} />
                      ))}
                    </datalist>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="epub-desc"
                    className="block text-xs font-medium text-[var(--app-muted)] mb-1"
                  >
                    Synopsis (optional)
                  </label>
                  <textarea
                    id="epub-desc"
                    rows={2}
                    maxLength={SCHEMA_LIMITS.DESCRIPTION_MAX}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[var(--app-bg)] text-[var(--app-text)] border border-[var(--app-border)] rounded-xl focus:outline-none focus:border-[var(--app-accent)] resize-none"
                  />
                </div>
              </div>
            </div>

            {/* Extracted Chapter Index Preview */}
            <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-bg)] overflow-hidden">
              <button
                type="button"
                aria-expanded={showChapterPreview}
                onClick={() => {
                  haptic.selection();
                  setShowChapterPreview((prev) => !prev);
                }}
                className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--app-surface-2)]/60 transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-2 text-xs font-medium text-[var(--app-text)] min-w-0">
                  <List className="w-3.5 h-3.5 text-[var(--app-accent)] shrink-0" />
                  <span className="truncate">
                    Chapter Index ({parsed.chapters.length}{' '}
                    {parsed.chapters.length === 1 ? 'chapter' : 'chapters'}
                    {paginatedPreview ? ` · ${paginatedPreview.totalPages.toLocaleString()} pages` : ''})
                  </span>
                </span>
                <ChevronDown
                  className={`w-4 h-4 text-[var(--app-muted)] shrink-0 transition-transform duration-200 ${
                    showChapterPreview ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {showChapterPreview && (
                <div className="max-h-44 overflow-y-auto border-t border-[var(--app-border)] divide-y divide-[var(--app-border)]">
                  {parsed.chapters.map((ch, idx) => {
                    const meta = paginatedPreview?.chapterIndex[idx];
                    return (
                      <div
                        key={`${idx}-${ch.title}`}
                        className="px-3.5 py-2 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="flex items-baseline gap-2.5 min-w-0">
                          <span className="font-mono tabular-nums text-[11px] text-[var(--app-muted)] w-6 shrink-0">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <span className="text-[var(--app-text)] truncate">{ch.title}</span>
                        </div>
                        <span className="font-mono tabular-nums text-[11px] text-[var(--app-muted)] whitespace-nowrap shrink-0">
                          {meta ? `${formatPageRange(meta.startPage, meta.endPage)} · ` : ''}
                          {formatReadingDuration(meta?.wordCount ?? ch.wordCount, defaultWpm)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between pt-4 border-t border-[var(--app-border)]">
              <button
                type="button"
                onClick={resetForm}
                disabled={saving}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--app-muted)] hover:text-[var(--app-text)] whitespace-nowrap cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                Different file
              </button>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleClose}
                  disabled={saving}
                  className="ios-press px-4 py-2 min-h-[40px] text-sm font-medium text-[var(--app-muted)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-2)] rounded-xl whitespace-nowrap cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="ios-press inline-flex items-center gap-2 px-4 py-2 min-h-[40px] text-sm font-medium text-white bg-[var(--app-accent)] hover:bg-[var(--app-accent-hover)] disabled:opacity-50 rounded-xl whitespace-nowrap cursor-pointer"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  {saving ? 'Adding…' : 'Add to Library'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </Sheet>
  );
}
