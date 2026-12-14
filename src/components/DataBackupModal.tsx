import React, { useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, Upload, X } from 'lucide-react';
import { SegmentedControl } from './ios/SegmentedControl';
import { Sheet } from './ios/Sheet';

interface DataBackupModalProps {
  isOpen: boolean;
  onClose: () => void;
  stats: {
    books: number;
    sessions: number;
    reviews: number;
    shared: number;
  };
  onExportJson: () => Promise<void>;
  onImportJson: (
    file: File,
    mode: 'merge' | 'replace'
  ) => Promise<{ books: number; sessions: number; reviews: number; shared: number }>;
}

const IMPORT_MODES = [
  { id: 'merge', label: 'Merge' },
  { id: 'replace', label: 'Replace all' },
] as const;

export const DataBackupModal: React.FC<DataBackupModalProps> = ({
  isOpen,
  onClose,
  stats,
  onExportJson,
  onImportJson,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [busy, setBusy] = useState<'export' | 'import' | null>(null);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const handleExport = async () => {
    setBusy('export');
    setStatusMessage(null);
    try {
      await onExportJson();
      setStatusMessage({
        type: 'success',
        text: 'Backup downloaded.',
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to export backup.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setBusy('import');
    setStatusMessage(null);
    try {
      const counts = await onImportJson(file, importMode);
      setStatusMessage({
        type: 'success',
        text: `Imported ${counts.books} books, ${counts.sessions} sessions, ${counts.reviews} reviews.`,
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Invalid backup file.',
      });
    } finally {
      setBusy(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      variant="dialog"
      maxWidthClassName="sm:max-w-md"
      ariaLabelledBy="backup-modal-title"
    >
      <div className="px-5 sm:px-6 py-4 border-b border-[var(--app-border)] flex items-center justify-between gap-4 shrink-0">
        <h2 id="backup-modal-title" className="font-serif text-lg font-semibold tracking-tight">
          Backup &amp; Restore
        </h2>
        <button
          type="button"
          onClick={onClose}
          className="ios-press w-9 h-9 rounded-full flex items-center justify-center bg-[var(--app-surface-2)] text-[var(--app-muted)] hover:text-[var(--app-text)] cursor-pointer"
          aria-label="Close backup modal"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-5 sm:p-6 space-y-5 overflow-y-auto overscroll-contain">
        {/* Compact summary */}
        <div className="grid grid-cols-4 gap-2 text-center rounded-2xl bg-[var(--app-bg)] border border-[var(--app-border)] py-3 px-2 font-mono tabular-nums">
          <div>
            <p className="text-sm font-semibold text-[var(--app-text)]">{stats.books}</p>
            <p className="text-[11px] text-[var(--app-muted)] font-sans">Books</p>
          </div>
          <div>
            <p className="text-sm font-semibold text-[var(--app-text)]">{stats.sessions}</p>
            <p className="text-[11px] text-[var(--app-muted)] font-sans">Sessions</p>
          </div>
          <div>
            <p className="text-sm font-semibold text-[var(--app-text)]">{stats.reviews}</p>
            <p className="text-[11px] text-[var(--app-muted)] font-sans">Reviews</p>
          </div>
          <div>
            <p className="text-sm font-semibold text-[var(--app-text)]">{stats.shared}</p>
            <p className="text-[11px] text-[var(--app-muted)] font-sans">Notes</p>
          </div>
        </div>

        {/* Inset Grouped Backup Actions */}
        <div className="rounded-2xl border border-[var(--app-border)] bg-[var(--app-bg)] divide-y divide-[var(--app-border)] overflow-hidden">
          <div className="p-4 flex items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-medium">Export</h3>
              <p className="text-xs text-[var(--app-muted)] mt-0.5">Save library as JSON</p>
            </div>
            <button
              type="button"
              disabled={busy !== null}
              onClick={handleExport}
              className="ios-press inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-xl text-xs font-medium bg-[var(--app-accent)] text-white hover:bg-[var(--app-accent-hover)] disabled:opacity-50 shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{busy === 'export' ? 'Exporting…' : 'Export'}</span>
            </button>
          </div>

          <div className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-medium">Restore</h3>
                <p className="text-xs text-[var(--app-muted)] mt-0.5">Import JSON backup</p>
              </div>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => fileInputRef.current?.click()}
                className="ios-press inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-xl text-xs font-medium border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)] hover:border-[var(--app-accent)] hover:text-[var(--app-accent)] disabled:opacity-50 shrink-0 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{busy === 'import' ? 'Importing…' : 'Choose File'}</span>
              </button>
            </div>

            <SegmentedControl
              options={IMPORT_MODES}
              value={importMode}
              onChange={setImportMode}
              layoutId="backup-import-mode"
              ariaLabel="Restore mode"
              size="sm"
              fullWidth
            />

            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleFileChange}
              className="hidden"
            />
          </div>
        </div>

        {statusMessage && (
          <div
            className={`rounded-xl px-3.5 py-2.5 text-xs flex items-start gap-2 border ${
              statusMessage.type === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-600 dark:text-red-300'
            }`}
          >
            {statusMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{statusMessage.text}</span>
          </div>
        )}
      </div>
    </Sheet>
  );
};
