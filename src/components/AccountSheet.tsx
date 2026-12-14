import { Cloud, CloudUpload, Loader2, LogIn, LogOut, User as UserIcon, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import { Sheet } from './ios/Sheet';

interface AccountSheetProps {
  isOpen: boolean;
  onClose: () => void;
  user: User | null;
  signingIn: boolean;
  syncingLocal: boolean;
  authError: string | null;
  bookCount: number;
  unsyncedLocalCount: number;
  autoSync: boolean;
  onToggleAutoSync: (enabled: boolean) => void;
  onSignIn: () => Promise<unknown>;
  onSignOut: () => Promise<void>;
  onSyncLocalToCloud: () => Promise<void>;
}

/**
 * Clean iOS Presentation Sheet for Google Account & Firestore Cloud Sync.
 */
export function AccountSheet({
  isOpen,
  onClose,
  user,
  signingIn,
  syncingLocal,
  authError,
  bookCount,
  unsyncedLocalCount,
  autoSync,
  onToggleAutoSync,
  onSignIn,
  onSignOut,
  onSyncLocalToCloud,
}: AccountSheetProps) {
  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      variant="dialog"
      maxWidthClassName="sm:max-w-md"
      ariaLabelledBy="account-sheet-title"
    >
      <div className="px-5 sm:px-6 py-4 border-b border-[var(--app-border)] flex items-center justify-between gap-4 shrink-0">
        <h2 id="account-sheet-title" className="font-serif text-lg font-semibold tracking-tight">
          Cloud Sync
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close account sheet"
          className="ios-press w-9 h-9 rounded-full flex items-center justify-center bg-[var(--app-surface-2)] text-[var(--app-muted)] hover:text-[var(--app-text)] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-5 sm:p-6 space-y-5 overflow-y-auto overscroll-contain">
        {authError && (
          <div className="px-3.5 py-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-500">
            {authError}
          </div>
        )}

        {user ? (
          <>
            {/* Profile Summary */}
            <div className="flex items-center gap-3.5 p-4 rounded-2xl bg-[var(--app-bg)] border border-[var(--app-border)]">
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'Account avatar'}
                  referrerPolicy="no-referrer"
                  className="w-11 h-11 rounded-full object-cover border border-[var(--app-border)] shrink-0"
                />
              ) : (
                <div className="w-11 h-11 rounded-full bg-[var(--app-accent-soft)] text-[var(--app-accent)] flex items-center justify-center shrink-0">
                  <UserIcon className="w-5 h-5" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[var(--app-text)] truncate">
                  {user.displayName || 'Reader'}
                </p>
                <p className="text-xs text-[var(--app-muted)] truncate">{user.email}</p>
              </div>
            </div>

            {/* Inset Grouped Cloud Actions */}
            <div className="rounded-2xl border border-[var(--app-border)] bg-[var(--app-bg)] divide-y divide-[var(--app-border)] overflow-hidden">
              <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                <span className="text-sm text-[var(--app-text)]">Synced books</span>
                <span className="font-mono tabular-nums text-xs text-[var(--app-muted)]">
                  {bookCount}
                </span>
              </div>

              <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <span className="block text-sm text-[var(--app-text)]">Auto sync</span>
                  <span className="block text-[11px] text-[var(--app-muted)]">
                    Sync changes automatically
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoSync}
                  onClick={() => onToggleAutoSync(!autoSync)}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                    autoSync
                      ? 'bg-[var(--app-accent)]'
                      : 'bg-[var(--app-surface-2)] border border-[var(--app-border)]'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${
                      autoSync ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <button
                type="button"
                disabled={syncingLocal}
                onClick={() => void onSyncLocalToCloud()}
                className="w-full px-4 py-3.5 min-h-[48px] flex items-center justify-between gap-3 text-left hover:bg-[var(--app-surface-2)]/60 active:bg-[var(--app-surface-2)] disabled:opacity-50 transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-2.5 text-sm font-medium text-[var(--app-accent)]">
                  {syncingLocal ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CloudUpload className="w-4 h-4" />
                  )}
                  {syncingLocal
                    ? 'Syncing…'
                    : unsyncedLocalCount > 0
                      ? `Sync ${unsyncedLocalCount} local ${unsyncedLocalCount === 1 ? 'book' : 'books'} now`
                      : 'Sync now'}
                </span>
              </button>

              <button
                type="button"
                onClick={async () => {
                  await onSignOut();
                  onClose();
                }}
                className="w-full px-4 py-3.5 min-h-[48px] flex items-center gap-2.5 text-left text-sm font-medium text-red-500 hover:bg-red-500/5 active:bg-red-500/10 transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                Sign out
              </button>
            </div>
          </>
        ) : (
          <div className="text-center py-3 space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-[var(--app-accent-soft)] text-[var(--app-accent)] flex items-center justify-center mx-auto">
              <Cloud className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h3 className="font-serif text-lg font-semibold text-[var(--app-text)]">
                Sync across devices
              </h3>
              <p className="text-xs text-[var(--app-muted)]">
                Sign in with Google to back up your books, progress, stats, and reviews in Firestore.
              </p>
            </div>
            <button
              type="button"
              disabled={signingIn}
              onClick={async () => {
                await onSignIn();
              }}
              className="ios-press w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-medium text-white bg-[var(--app-accent)] hover:bg-[var(--app-accent-hover)] disabled:opacity-50 rounded-xl cursor-pointer"
            >
              {signingIn ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <LogIn className="w-4 h-4" />
              )}
              {signingIn ? 'Signing in…' : 'Continue with Google'}
            </button>
          </div>
        )}
      </div>
    </Sheet>
  );
}
