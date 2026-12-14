import {
  AlertTriangle,
  ArrowUpCircle,
  Clock,
  Database,
  Loader2,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { IOS_SHEET_SPRING, haptic } from '../lib/haptics';
import type { EvaluatedServerUpdate, ReleaseManifest } from '../lib/releaseManager';
import type { UpdateApplyStage } from '../hooks/useAppUpdates';
import { Sheet } from './ios/Sheet';

interface AppUpdateSheetProps {
  isOpen: boolean;
  onClose: () => void;
  currentRelease: ReleaseManifest;
  availableUpdate: EvaluatedServerUpdate | null;
  applyStage: UpdateApplyStage;
  applyError: string | null;
  isCriticalBlocking: boolean;
  onApplyUpdate: () => Promise<void>;
  onDeferUpdate: () => void;
}

function getStageMessage(stage: UpdateApplyStage, requiresDbRefresh: boolean): string {
  switch (stage) {
    case 'refreshing-db':
      return 'Refreshing local & cloud database…';
    case 'clearing-cache':
      return 'Installing updated app shell…';
    case 'reloading':
      return 'Launching updated version…';
    case 'error':
      return 'Update could not finish';
    default:
      return requiresDbRefresh
        ? 'Preparing critical security & database update…'
        : 'Ready to install update';
  }
}

export function AppUpdateSheet({
  isOpen,
  onClose,
  currentRelease,
  availableUpdate,
  applyStage,
  applyError,
  isCriticalBlocking,
  onApplyUpdate,
  onDeferUpdate,
}: AppUpdateSheetProps) {
  const isApplying =
    applyStage === 'refreshing-db' ||
    applyStage === 'clearing-cache' ||
    applyStage === 'reloading';

  // Priority non-dismissible overlay for Critical updates (Security / Feature Rollback / DB Refresh)
  // or while an update is actively refreshing the database and reloading.
  if (isCriticalBlocking && availableUpdate) {
    const isRollback = availableUpdate.manifest.reason === 'rollback';
    const isSecurity = availableUpdate.manifest.reason === 'security';
    const isOverdueNonCritical =
      availableUpdate.effectiveSeverity === 'non-critical' && availableUpdate.isOverdue;

    return (
      <AnimatePresence>
        <motion.div
          key="critical-update-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="critical-update-title"
          className="fixed inset-0 z-[95] bg-black/75 backdrop-blur-md flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={IOS_SHEET_SPRING}
            className="w-full max-w-md rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)] p-6 shadow-2xl space-y-5"
          >
            <div className="flex items-start gap-3.5">
              <div
                className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
                  isOverdueNonCritical
                    ? 'bg-[var(--app-accent-soft)] text-[var(--app-accent)]'
                    : 'bg-red-500/15 text-red-500'
                }`}
              >
                {isOverdueNonCritical ? (
                  <Clock className="w-5 h-5" />
                ) : isSecurity ? (
                  <ShieldAlert className="w-5 h-5" />
                ) : (
                  <AlertTriangle className="w-5 h-5" />
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2
                    id="critical-update-title"
                    className="font-serif text-lg font-semibold text-[var(--app-text)]"
                  >
                    {isOverdueNonCritical
                      ? 'Scheduled Update Required'
                      : isRollback
                        ? 'Feature Rollback Required'
                        : isSecurity
                          ? 'Security Update Required'
                          : 'Critical Update Required'}
                  </h2>
                </div>
                <p className="text-xs font-mono text-[var(--app-muted)] mt-0.5">
                  v{currentRelease.version} → v{availableUpdate.manifest.version}
                </p>
              </div>
            </div>

            <p className="text-sm text-[var(--app-muted)] leading-relaxed">
              {isOverdueNonCritical
                ? 'The 7-day grace period for this version upgrade has ended. Installing the latest update now.'
                : availableUpdate.manifest.summary}
            </p>

            {availableUpdate.requiresDbRefresh && (
              <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-[var(--app-bg)] border border-[var(--app-border)] text-xs text-[var(--app-muted)]">
                <Database className="w-4 h-4 text-[var(--app-accent)] shrink-0" />
                <span>Refreshing local database and syncing library state for this critical release.</span>
              </div>
            )}

            {applyError ? (
              <div className="space-y-3">
                <div className="px-3.5 py-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-500">
                  {applyError}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    haptic.impact('medium');
                    void onApplyUpdate();
                  }}
                  className="ios-press w-full inline-flex items-center justify-center gap-2 h-11 px-4 rounded-xl text-sm font-medium bg-[var(--app-accent)] text-[var(--app-accent-fg)] hover:bg-[var(--app-accent-hover)] cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  Retry Update Now
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center gap-3 px-4 py-3 rounded-xl bg-[var(--app-bg)] border border-[var(--app-border)]">
                  <Loader2 className="w-4 h-4 animate-spin text-[var(--app-accent)] shrink-0" />
                  <span className="text-xs font-medium text-[var(--app-text)]">
                    {getStageMessage(applyStage, availableUpdate.requiresDbRefresh)}
                  </span>
                </div>

                {!isApplying && (
                  <button
                    type="button"
                    onClick={() => {
                      haptic.impact('medium');
                      void onApplyUpdate();
                    }}
                    className="ios-press w-full inline-flex items-center justify-center gap-2 h-11 px-4 rounded-xl text-sm font-medium bg-red-500 text-white hover:bg-red-600 cursor-pointer"
                  >
                    <RefreshCw className="w-4 h-4" />
                    Install Critical Update Now
                  </button>
                )}
              </div>
            )}
          </motion.div>
        </motion.div>
      </AnimatePresence>
    );
  }

  // Non-Critical Update Sheet (deferrable within 1 week)
  const deadlineFormatted = availableUpdate
    ? new Date(availableUpdate.deadlineAt).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
      })
    : '';

  return (
    <Sheet
      isOpen={isOpen && Boolean(availableUpdate)}
      onClose={onClose}
      variant="dialog"
      maxWidthClassName="sm:max-w-md"
      ariaLabelledBy="app-update-sheet-title"
    >
      {availableUpdate && (
        <div className="p-5 sm:p-6 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[var(--app-accent-soft)] text-[var(--app-accent)] flex items-center justify-center shrink-0">
                <ArrowUpCircle className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2
                  id="app-update-sheet-title"
                  className="font-serif text-lg font-semibold text-[var(--app-text)] leading-snug"
                >
                  {availableUpdate.manifest.title}
                </h2>
                <p className="text-xs font-mono text-[var(--app-muted)] mt-0.5">
                  v{currentRelease.version} → v{availableUpdate.manifest.version} · Non-Critical
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close update sheet"
              className="p-1.5 rounded-lg text-[var(--app-muted)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-2)] shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-sm text-[var(--app-muted)] leading-relaxed">
            {availableUpdate.manifest.summary}
          </p>

          <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-[var(--app-bg)] border border-[var(--app-border)] text-xs text-[var(--app-muted)]">
            <Clock className="w-4 h-4 text-[var(--app-accent)] shrink-0" />
            <span>
              You can defer this update for now. It will apply automatically by{' '}
              <strong className="text-[var(--app-text)]">{deadlineFormatted}</strong> (
              {availableUpdate.daysRemaining}{' '}
              {availableUpdate.daysRemaining === 1 ? 'day' : 'days'} remaining).
            </span>
          </div>

          {applyError && (
            <div className="px-3.5 py-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-500">
              {applyError}
            </div>
          )}

          <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2.5 pt-1">
            <button
              type="button"
              disabled={isApplying}
              onClick={() => {
                haptic.selection();
                onDeferUpdate();
              }}
              className="ios-press flex-1 h-11 px-4 rounded-xl text-sm font-medium border border-[var(--app-border)] text-[var(--app-text)] hover:bg-[var(--app-surface-2)] disabled:opacity-50 cursor-pointer"
            >
              Later
            </button>
            <button
              type="button"
              disabled={isApplying}
              onClick={() => {
                haptic.impact('medium');
                void onApplyUpdate();
              }}
              className="ios-press flex-1 inline-flex items-center justify-center gap-2 h-11 px-4 rounded-xl text-sm font-medium bg-[var(--app-accent)] text-[var(--app-accent-fg)] hover:bg-[var(--app-accent-hover)] disabled:opacity-50 cursor-pointer"
            >
              {isApplying ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Updating…
                </>
              ) : (
                <>
                  <RefreshCw className="w-4 h-4" />
                  Update Now
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
