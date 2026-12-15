import { useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowUpCircle,
  Cloud,
  CloudUpload,
  Database,
  Download,
  Loader2,
  LogIn,
  LogOut,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Trash2,
  Upload,
  User as UserIcon,
} from 'lucide-react';
import type { LocalPrefs } from '../lib/localStore';
import type { EvaluatedServerUpdate, ReleaseManifest } from '../lib/releaseManager';
import {
  READER_FONT_OPTIONS,
  type AppTheme,
  type CustomFontInfo,
  type CustomThemeColors,
  type FontSizeLevel,
  type LibrarySortOption,
  type ReaderFontFamily,
  type ReaderMode,
} from '../types/library';
import { SegmentedControl } from './ios/SegmentedControl';
import { ThemeBuilder } from './ThemeBuilder';
import { haptic } from '../lib/haptics';

interface SettingsViewProps {
  prefs: LocalPrefs;
  deviceVaultStats: { bookCount: number; totalBytes: number };
  counts: {
    books: number;
    sessions: number;
    reviews: number;
    shared: number;
  };
  user: User | null;
  signingIn: boolean;
  syncingLocal: boolean;
  authError: string | null;
  unsyncedLocalCount: number;
  onUpdateTheme: (theme: AppTheme) => void;
  onUpdateCustomTheme: (colors: CustomThemeColors, activateCustom?: boolean) => void;
  onUpdateDefaultWpm: (wpm: number) => void;
  onUpdateDynamicWpm: (enabled: boolean) => void;
  onUpdateSmartPauses: (enabled: boolean) => void;
  onUpdateDefaultReaderMode: (mode: ReaderMode) => void;
  onUpdateDefaultFontSize: (level: FontSizeLevel) => void;
  onUpdateDefaultFontFamily: (fontFamily: ReaderFontFamily) => void;
  customFont: CustomFontInfo | null;
  onUploadCustomFont: (file: File) => Promise<CustomFontInfo>;
  onClearCustomFont: () => Promise<void>;
  onUpdateDailyGoal: (minutes: number) => Promise<void>;
  onUpdateDefaultLibrarySort: (sort: LibrarySortOption) => void;
  onUpdateAutoSync: (enabled: boolean) => void;
  onResetDefaults: () => Promise<void>;
  onSignIn: () => Promise<unknown>;
  onSignOut: () => Promise<void>;
  onSyncLocalToCloud: () => Promise<void>;
  onOpenBackupModal: () => void;
  onExportJsonBackup: () => Promise<void>;
  currentRelease: ReleaseManifest;
  availableUpdate: EvaluatedServerUpdate | null;
  checkingUpdate: boolean;
  lastCheckedAt: number | null;
  onCheckForUpdates: () => Promise<void>;
  onOpenUpdateSheet: () => void;
}

const READER_MODE_OPTIONS = [
  { id: 'rsvp', label: 'RSVP' },
  { id: 'sentence', label: 'Sentence' },
  { id: 'page', label: 'Pages' },
] as const;

const FONT_SIZE_OPTIONS = [
  { id: '0', label: 'Compact' },
  { id: '1', label: 'Standard' },
  { id: '2', label: 'Large' },
] as const;

const SORT_OPTIONS: ReadonlyArray<{ id: LibrarySortOption; label: string }> = [
  { id: 'recent', label: 'Recent' },
  { id: 'title', label: 'Title A–Z' },
  { id: 'progress', label: 'Progress' },
  { id: 'rating', label: 'Highest Rated' },
];

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb < 0.1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${mb.toFixed(1)} MB`;
}

export function SettingsView({
  prefs,
  deviceVaultStats,
  counts,
  user,
  signingIn,
  syncingLocal,
  authError,
  unsyncedLocalCount,
  onUpdateTheme,
  onUpdateCustomTheme,
  onUpdateDefaultWpm,
  onUpdateDynamicWpm,
  onUpdateSmartPauses,
  onUpdateDefaultReaderMode,
  onUpdateDefaultFontSize,
  onUpdateDefaultFontFamily,
  customFont,
  onUploadCustomFont,
  onClearCustomFont,
  onUpdateDailyGoal,
  onUpdateDefaultLibrarySort,
  onUpdateAutoSync,
  onResetDefaults,
  onSignIn,
  onSignOut,
  onSyncLocalToCloud,
  onOpenBackupModal,
  onExportJsonBackup,
  currentRelease,
  availableUpdate,
  checkingUpdate,
  lastCheckedAt,
  onCheckForUpdates,
  onOpenUpdateSheet,
}: SettingsViewProps) {
  const [confirmReset, setConfirmReset] = useState(false);
  const [uploadingFont, setUploadingFont] = useState(false);
  const [fontError, setFontError] = useState<string | null>(null);
  const fontInputRef = useRef<HTMLInputElement | null>(null);

  const fontSegmentOptions = useMemo(
    () =>
      customFont
        ? ([...READER_FONT_OPTIONS, { id: 'custom', label: 'Custom' }] as const)
        : READER_FONT_OPTIONS,
    [customFont]
  );

  const handleFontFileChange = async (file: File | undefined) => {
    if (!file) return;
    setFontError(null);
    setUploadingFont(true);
    try {
      await onUploadCustomFont(file);
    } catch (err) {
      setFontError(err instanceof Error ? err.message : 'Unable to load custom font file.');
    } finally {
      setUploadingFont(false);
    }
  };

  return (
    <div className="space-y-8 max-w-6xl mx-auto min-w-0">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[var(--app-border)]">
        <div className="min-w-0">
          <h1 className="font-serif text-2xl sm:text-3xl font-semibold tracking-tight text-[var(--app-text)]">
            Settings
          </h1>
          <p className="text-sm text-[var(--app-muted)] mt-1">
            Control app-wide reading defaults, custom themes, cloud sync, and backups.
          </p>
        </div>
      </div>

      {/* Section 1: Appearance & Custom Theme Builder */}
      <section className="rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5 sm:p-6 min-w-0">
        <ThemeBuilder
          activeTheme={prefs.theme}
          customTheme={prefs.customTheme}
          onSelectTheme={onUpdateTheme}
          onChangeCustomTheme={onUpdateCustomTheme}
        />
      </section>

      {/* Section 2 & 3: Reading Defaults + Library & Goals */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Reading Defaults */}
        <section className="rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5 sm:p-6 space-y-5 min-w-0">
          <div>
            <h2 className="font-serif text-lg font-semibold text-[var(--app-text)]">
              Reading Defaults
            </h2>
            <p className="text-xs text-[var(--app-muted)] mt-0.5">
              Applied whenever you open a book from your library.
            </p>
          </div>

          <div className="divide-y divide-[var(--app-border)]">
            {/* Default Reader Mode */}
            <div className="py-3.5 first:pt-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="block text-sm font-medium text-[var(--app-text)]">
                  Default Reader Mode
                </span>
                <span className="block text-xs text-[var(--app-muted)]">
                  Used by Continue Reading &amp; quick open
                </span>
              </div>
              <SegmentedControl
                options={READER_MODE_OPTIONS}
                value={prefs.defaultReaderMode}
                onChange={onUpdateDefaultReaderMode}
                layoutId="settings-reader-mode"
                ariaLabel="Default reader mode"
                size="sm"
              />
            </div>

            {/* Default Speed (WPM) */}
            <div className="py-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-[var(--app-text)]">
                  Default Reading Speed
                </span>
                <span className="font-mono tabular-nums text-sm font-semibold text-[var(--app-accent)]">
                  {prefs.defaultWpm} WPM
                </span>
              </div>
              <input
                type="range"
                min={120}
                max={800}
                step={10}
                value={prefs.defaultWpm}
                onChange={(e) => onUpdateDefaultWpm(Number(e.target.value))}
                aria-label="Default reading speed in words per minute"
                className="w-full accent-[var(--app-accent)] cursor-pointer"
              />
              <div className="flex flex-wrap items-center gap-1.5">
                {[220, 320, 420, 550].map((presetWpm) => (
                  <button
                    key={presetWpm}
                    type="button"
                    onClick={() => {
                      haptic.selection();
                      onUpdateDefaultWpm(presetWpm);
                    }}
                    className={`ios-press px-2.5 py-1 rounded-lg text-xs font-mono tabular-nums border transition-colors cursor-pointer ${
                      prefs.defaultWpm === presetWpm
                        ? 'border-[var(--app-accent)] bg-[var(--app-accent-soft)] text-[var(--app-accent)] font-semibold'
                        : 'border-[var(--app-border)] bg-[var(--app-bg)] text-[var(--app-muted)] hover:text-[var(--app-text)]'
                    }`}
                  >
                    {presetWpm}
                  </button>
                ))}
              </div>
            </div>

            {/* Default Font Type */}
            <div className="py-3.5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <span className="block text-sm font-medium text-[var(--app-text)]">
                    Default Font Type
                  </span>
                  <span className="block text-xs text-[var(--app-muted)]">
                    Controls page layout and chapter pagination
                  </span>
                </div>
                <SegmentedControl
                  options={fontSegmentOptions}
                  value={prefs.defaultFontFamily === 'custom' && !customFont ? 'serif' : prefs.defaultFontFamily}
                  onChange={onUpdateDefaultFontFamily}
                  layoutId="settings-font-family"
                  ariaLabel="Default font type"
                  size="sm"
                />
              </div>

              {/* Custom Font (.ttf) Upload & Preview */}
              <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-bg)] p-3 space-y-2.5">
                <input
                  ref={fontInputRef}
                  type="file"
                  accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    void handleFontFileChange(file);
                  }}
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="block text-xs font-medium text-[var(--app-text)]">
                      {customFont ? customFont.name : 'Custom Typography (.ttf)'}
                    </span>
                    <span className="block text-[11px] text-[var(--app-muted)] font-mono tabular-nums truncate">
                      {customFont
                        ? `${customFont.fileName} · ${formatBytes(customFont.sizeBytes)}`
                        : 'Upload a .ttf, .otf, .woff, or .woff2 font file'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={uploadingFont}
                      onClick={() => fontInputRef.current?.click()}
                      className="ios-press inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)] hover:border-[var(--app-accent)] hover:text-[var(--app-accent)] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                    >
                      {uploadingFont ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Upload className="w-3.5 h-3.5" />
                      )}
                      {customFont ? 'Replace' : 'Upload .ttf'}
                    </button>
                    {customFont && (
                      <button
                        type="button"
                        onClick={() => {
                          setFontError(null);
                          void onClearCustomFont();
                        }}
                        title="Remove custom font"
                        aria-label="Remove custom font"
                        className="ios-press inline-flex items-center justify-center w-8 h-8 rounded-lg border border-[var(--app-border)] text-red-500 hover:bg-red-500/10 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {customFont && (
                  <p className="font-custom text-sm leading-relaxed text-[var(--app-text)] pt-2 border-t border-[var(--app-border)]">
                    The quick brown fox jumps over the lazy dog — 0123456789
                  </p>
                )}

                {fontError && (
                  <p className="text-xs text-red-500 leading-snug">{fontError}</p>
                )}
              </div>
            </div>

            {/* Default Text Size */}
            <div className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="block text-sm font-medium text-[var(--app-text)]">
                  Default Text Size
                </span>
                <span className="block text-xs text-[var(--app-muted)]">
                  Applies to RSVP, sentence, and paged views
                </span>
              </div>
              <SegmentedControl
                options={FONT_SIZE_OPTIONS}
                value={String(prefs.defaultFontSizeLevel) as '0' | '1' | '2'}
                onChange={(v) => onUpdateDefaultFontSize(Number(v) as FontSizeLevel)}
                layoutId="settings-font-size"
                ariaLabel="Default text size"
                size="sm"
              />
            </div>

            {/* Smart Pauses Toggle */}
            <div className="py-3.5 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <span className="block text-sm font-medium text-[var(--app-text)]">
                  Smart Punctuation Pauses
                </span>
                <span className="block text-xs text-[var(--app-muted)]">
                  Brief natural pauses on commas, periods, and paragraphs
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.smartPauses}
                onClick={() => {
                  haptic.selection();
                  onUpdateSmartPauses(!prefs.smartPauses);
                }}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  prefs.smartPauses ? 'bg-[var(--app-accent)]' : 'bg-[var(--app-surface-2)] border border-[var(--app-border)]'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                    prefs.smartPauses ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {/* Dynamic WPM Toggle */}
            <div className="py-3.5 last:pb-0 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <span className="block text-sm font-medium text-[var(--app-text)]">
                  Dynamic Strict WPM
                </span>
                <span className="block text-xs text-[var(--app-muted)]">
                  Compensate pause time so average speed stays exact
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.dynamicWpm}
                onClick={() => {
                  haptic.selection();
                  onUpdateDynamicWpm(!prefs.dynamicWpm);
                }}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  prefs.dynamicWpm ? 'bg-[var(--app-accent)]' : 'bg-[var(--app-surface-2)] border border-[var(--app-border)]'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                    prefs.dynamicWpm ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </div>
        </section>

        {/* Library, Goals, Cloud & Backup Column */}
        <div className="space-y-6 min-w-0">
          {/* Library & Daily Goal */}
          <section className="rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5 sm:p-6 space-y-5 min-w-0">
            <div>
              <h2 className="font-serif text-lg font-semibold text-[var(--app-text)]">
                Library &amp; Goals
              </h2>
              <p className="text-xs text-[var(--app-muted)] mt-0.5">
                Configure your daily reading target and default shelf ordering.
              </p>
            </div>

            <div className="divide-y divide-[var(--app-border)]">
              <div className="pb-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-[var(--app-text)]">
                    Daily Reading Goal
                  </span>
                  <span className="font-mono tabular-nums text-sm font-semibold text-[var(--app-accent)]">
                    {prefs.dailyGoalMinutes} min
                  </span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={120}
                  step={5}
                  value={Math.min(120, prefs.dailyGoalMinutes)}
                  onChange={(e) => void onUpdateDailyGoal(Number(e.target.value))}
                  aria-label="Daily reading goal in minutes"
                  className="w-full accent-[var(--app-accent)] cursor-pointer"
                />
                <div className="flex flex-wrap items-center gap-1.5">
                  {[15, 25, 45, 60].map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => void onUpdateDailyGoal(mins)}
                      className={`ios-press px-2.5 py-1 rounded-lg text-xs font-mono tabular-nums border transition-colors cursor-pointer ${
                        prefs.dailyGoalMinutes === mins
                          ? 'border-[var(--app-accent)] bg-[var(--app-accent-soft)] text-[var(--app-accent)] font-semibold'
                          : 'border-[var(--app-border)] bg-[var(--app-bg)] text-[var(--app-muted)] hover:text-[var(--app-text)]'
                      }`}
                    >
                      {mins}m
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <span className="block text-sm font-medium text-[var(--app-text)]">
                    Default Shelf Sort
                  </span>
                  <span className="block text-xs text-[var(--app-muted)]">
                    Initial sort order in Library
                  </span>
                </div>
                <select
                  value={prefs.defaultLibrarySort}
                  onChange={(e) =>
                    onUpdateDefaultLibrarySort(e.target.value as LibrarySortOption)
                  }
                  aria-label="Default library sort"
                  className="px-3 py-2 text-xs font-medium text-[var(--app-text)] bg-[var(--app-bg)] border border-[var(--app-border)] rounded-xl focus:outline-none focus:border-[var(--app-accent)]"
                >
                  {SORT_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          {/* Cloud Sync */}
          <section className="rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5 sm:p-6 space-y-4 min-w-0">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-serif text-lg font-semibold text-[var(--app-text)]">
                  Cloud Sync
                </h2>
                <p className="text-xs text-[var(--app-muted)] mt-0.5">
                  Sync books, progress, stats, and reviews with Firestore.
                </p>
              </div>
              <Cloud className="w-5 h-5 text-[var(--app-muted)] shrink-0" />
            </div>

            {authError && (
              <div className="px-3 py-2 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-500">
                {authError}
              </div>
            )}

            {user ? (
              <div className="space-y-3">
                <div className="flex items-center gap-3 p-3 rounded-xl bg-[var(--app-bg)] border border-[var(--app-border)]">
                  {user.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt={user.displayName || 'Account'}
                      referrerPolicy="no-referrer"
                      className="w-9 h-9 rounded-full object-cover border border-[var(--app-border)] shrink-0"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-full bg-[var(--app-accent-soft)] text-[var(--app-accent)] flex items-center justify-center shrink-0">
                      <UserIcon className="w-4 h-4" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-[var(--app-text)] truncate">
                      {user.displayName || 'Reader'}
                    </p>
                    <p className="text-xs text-[var(--app-muted)] truncate">{user.email}</p>
                  </div>
                </div>

                {/* Auto Sync Switch */}
                <div className="flex items-center justify-between gap-4 py-1">
                  <div className="min-w-0">
                    <span className="block text-sm font-medium text-[var(--app-text)]">
                      Auto Sync
                    </span>
                    <span className="block text-xs text-[var(--app-muted)]">
                      Automatically sync local books, progress, and reviews on sign-in &amp; changes
                    </span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={prefs.autoSync}
                    onClick={() => onUpdateAutoSync(!prefs.autoSync)}
                    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                      prefs.autoSync
                        ? 'bg-[var(--app-accent)]'
                        : 'bg-[var(--app-surface-2)] border border-[var(--app-border)]'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                        prefs.autoSync ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={syncingLocal}
                    onClick={() => void onSyncLocalToCloud()}
                    className="ios-press inline-flex items-center gap-2 h-10 px-3.5 rounded-xl text-xs font-medium bg-[var(--app-accent)] text-[var(--app-accent-fg)] hover:bg-[var(--app-accent-hover)] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                  >
                    {syncingLocal ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CloudUpload className="w-3.5 h-3.5" />
                    )}
                    {syncingLocal
                      ? 'Syncing…'
                      : unsyncedLocalCount > 0
                        ? `Sync ${unsyncedLocalCount} Local ${unsyncedLocalCount === 1 ? 'Book' : 'Books'}`
                        : 'Sync Now'}
                  </button>

                  <button
                    type="button"
                    onClick={() => void onSignOut()}
                    className="ios-press inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl text-xs font-medium border border-[var(--app-border)] text-red-500 hover:bg-red-500/10 whitespace-nowrap cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign Out
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={signingIn}
                onClick={() => void onSignIn()}
                className="ios-press inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl text-xs font-medium bg-[var(--app-accent)] text-[var(--app-accent-fg)] hover:bg-[var(--app-accent-hover)] disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                {signingIn ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <LogIn className="w-3.5 h-3.5" />
                )}
                {signingIn ? 'Signing in…' : 'Continue with Google'}
              </button>
            )}
          </section>

          {/* Backup, Restore & Storage */}
          <section className="rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5 sm:p-6 space-y-4 min-w-0">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-serif text-lg font-semibold text-[var(--app-text)]">
                  Backup &amp; Storage
                </h2>
                <p className="text-xs text-[var(--app-muted)] mt-0.5">
                  {counts.books} books · {counts.sessions} sessions ·{' '}
                  {formatBytes(deviceVaultStats.totalBytes)} cached offline
                </p>
              </div>
              <Database className="w-5 h-5 text-[var(--app-muted)] shrink-0" />
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => void onExportJsonBackup()}
                className="ios-press inline-flex items-center gap-2 h-10 px-3.5 rounded-xl text-xs font-medium bg-[var(--app-surface-2)] text-[var(--app-text)] border border-[var(--app-border)] hover:border-[var(--app-accent)] whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Export JSON Backup
              </button>

              <button
                type="button"
                onClick={() => {
                  haptic.selection();
                  onOpenBackupModal();
                }}
                className="ios-press inline-flex items-center gap-2 h-10 px-3.5 rounded-xl text-xs font-medium border border-[var(--app-border)] text-[var(--app-text)] hover:bg-[var(--app-surface-2)] whitespace-nowrap cursor-pointer"
              >
                <Database className="w-3.5 h-3.5" />
                Restore / Merge Backup
              </button>
            </div>

            <div className="pt-3 border-t border-[var(--app-border)] flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-[var(--app-muted)]">
                Restore default speed, goals, and appearance
              </span>
              {confirmReset ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="h-8 px-2.5 rounded-lg text-xs text-[var(--app-muted)] hover:text-[var(--app-text)] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await onResetDefaults();
                      setConfirmReset(false);
                    }}
                    className="h-8 px-3 rounded-lg text-xs font-medium bg-red-500 text-white hover:bg-red-600 cursor-pointer"
                  >
                    Confirm Reset
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  className="ios-press inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium text-red-500 hover:bg-red-500/10 whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset Defaults
                </button>
              )}
            </div>
          </section>

          {/* App Updates & Offline Policy */}
          <section className="rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5 sm:p-6 space-y-4 min-w-0">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-serif text-lg font-semibold text-[var(--app-text)]">
                  App Updates
                </h2>
                <p className="text-xs text-[var(--app-muted)] mt-0.5">
                  v{currentRelease.version} · DB schema v{currentRelease.dbSchemaVersion} · Loads from local storage on mobile
                </p>
              </div>
              {availableUpdate?.effectiveSeverity === 'critical' ? (
                <ShieldAlert className="w-5 h-5 text-red-500 shrink-0" />
              ) : (
                <ArrowUpCircle className="w-5 h-5 text-[var(--app-muted)] shrink-0" />
              )}
            </div>

            {availableUpdate && (
              <div className="p-3.5 rounded-xl bg-[var(--app-bg)] border border-[var(--app-accent)]/40 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-[var(--app-text)]">
                    {availableUpdate.reasonLabel} · v{availableUpdate.manifest.version}
                  </p>
                  <p className="text-[11px] text-[var(--app-muted)] mt-0.5">
                    {availableUpdate.effectiveSeverity === 'critical'
                      ? 'Critical update — refreshes database immediately'
                      : `Non-critical · Auto-applies within ${Math.max(1, availableUpdate.daysRemaining)} ${
                          availableUpdate.daysRemaining === 1 ? 'day' : 'days'
                        }`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    haptic.selection();
                    onOpenUpdateSheet();
                  }}
                  className="ios-press h-9 px-3 rounded-xl text-xs font-medium bg-[var(--app-accent)] text-[var(--app-accent-fg)] hover:bg-[var(--app-accent-hover)] whitespace-nowrap cursor-pointer"
                >
                  View Update
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-[var(--app-muted)]">
                {lastCheckedAt
                  ? `Last checked ${new Date(lastCheckedAt).toLocaleTimeString([], {
                      hour: 'numeric',
                      minute: '2-digit',
                    })}`
                  : 'Security & rollbacks update immediately; regular upgrades within 7 days'}
              </div>
              <button
                type="button"
                disabled={checkingUpdate}
                onClick={() => {
                  haptic.selection();
                  void onCheckForUpdates();
                }}
                className="ios-press inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl text-xs font-medium border border-[var(--app-border)] text-[var(--app-text)] hover:bg-[var(--app-surface-2)] disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                {checkingUpdate ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                {checkingUpdate ? 'Checking…' : 'Check for Updates'}
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
