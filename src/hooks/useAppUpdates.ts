import { useCallback, useEffect, useRef, useState } from 'react';
import {
  checkServiceWorkerUpdate,
  isMobileDevice,
  prepareServiceWorkerForReload,
  useServiceWorkerWaiting,
} from '../lib/offlineRuntime';
import {
  canSafelyAutoReload,
  CLIENT_RELEASE,
  evaluateServerUpdate,
  fetchServerReleaseManifest,
  loadReleaseState,
  markCurrentReleaseBooted,
  MAX_NON_CRITICAL_DEFER_DAYS,
  recordReloadAttempt,
  type EvaluatedServerUpdate,
  type PersistedReleaseState,
} from '../lib/releaseManager';

export type UpdateApplyStage = 'idle' | 'refreshing-db' | 'clearing-cache' | 'reloading' | 'error';

interface UseAppUpdatesOptions {
  onRefreshDatabase: () => Promise<void>;
  onNotify?: (message: string) => void;
}

const CHECK_THROTTLE_MS = 15 * 60 * 1000; // 15 minutes between passive background checks on mobile

export function useAppUpdates({ onRefreshDatabase, onNotify }: UseAppUpdatesOptions) {
  const [releaseState, setReleaseState] = useState<PersistedReleaseState>(() =>
    markCurrentReleaseBooted()
  );
  const [availableUpdate, setAvailableUpdate] = useState<EvaluatedServerUpdate | null>(null);
  const [checking, setChecking] = useState(false);
  const [applyStage, setApplyStage] = useState<UpdateApplyStage>('idle');
  const [applyError, setApplyError] = useState<string | null>(null);
  const [updateSheetOpen, setUpdateSheetOpen] = useState(false);

  const hasWaitingSw = useServiceWorkerWaiting();
  const applyingRef = useRef(false);
  const lastCheckStartedRef = useRef(0);
  const onRefreshDatabaseRef = useRef(onRefreshDatabase);
  onRefreshDatabaseRef.current = onRefreshDatabase;
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;

  const applyUpdate = useCallback(
    async (targetUpdate?: EvaluatedServerUpdate | null) => {
      const target = targetUpdate ?? availableUpdate;
      if (applyingRef.current) return;
      applyingRef.current = true;
      setApplyError(null);

      const requiresDbRefresh = Boolean(target?.requiresDbRefresh);
      const updateKey = target?.key ?? 'sw-waiting-update';

      try {
        if (requiresDbRefresh) {
          setApplyStage('refreshing-db');
          await onRefreshDatabaseRef.current();
        }

        setApplyStage('clearing-cache');
        await prepareServiceWorkerForReload(true);

        recordReloadAttempt(updateKey, target?.manifest.dbSchemaVersion);
        setApplyStage('reloading');
        window.location.reload();
      } catch (err) {
        console.error('Failed to apply update:', err);
        setApplyError(
          err instanceof Error
            ? err.message
            : 'Unable to finish installing the update right now.'
        );
        setApplyStage('error');
        applyingRef.current = false;
      }
    },
    [availableUpdate]
  );

  const checkForUpdates = useCallback(
    async (options?: { manual?: boolean }) => {
      const manual = Boolean(options?.manual);
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (manual) onNotifyRef.current?.('Offline — running from local storage');
        return;
      }

      const now = Date.now();
      if (!manual && now - lastCheckStartedRef.current < CHECK_THROTTLE_MS) {
        return;
      }
      lastCheckStartedRef.current = now;
      setChecking(true);

      try {
        const [manifest] = await Promise.all([
          fetchServerReleaseManifest(),
          checkServiceWorkerUpdate(),
        ]);

        const currentState = loadReleaseState();

        if (manifest) {
          const { update, nextState } = evaluateServerUpdate(manifest, currentState, now);
          setReleaseState(nextState);
          setAvailableUpdate(update);

          if (update) {
            if (update.requiresImmediateApply) {
              // Critical security/rollback update or overdue (>7 days) non-critical update:
              // apply right away (with database refresh for critical updates).
              if (canSafelyAutoReload(update.key, nextState, now)) {
                void applyUpdate(update);
              } else {
                setUpdateSheetOpen(true);
              }
            } else if (manual) {
              setUpdateSheetOpen(true);
            }
          } else if (manual) {
            onNotifyRef.current?.(`Up to date (v${CLIENT_RELEASE.version})`);
          }
          return;
        }

        if (manual) {
          onNotifyRef.current?.(`Up to date (v${CLIENT_RELEASE.version})`);
        }
      } finally {
        setChecking(false);
      }
    },
    [applyUpdate]
  );

  // If a waiting Service Worker was detected without a separate release.json change,
  // surface it cleanly as a non-critical update within the 1-week window (no forced mobile reload).
  useEffect(() => {
    if (!hasWaitingSw || availableUpdate) return;
    const now = Date.now();
    const state = loadReleaseState();
    const key = 'sw-bundle-update';
    const firstDetectedAt =
      state.pendingUpdateKey === key && state.firstDetectedAt ? state.firstDetectedAt : now;
    const deadlineAt =
      state.pendingUpdateKey === key && state.deadlineAt
        ? state.deadlineAt
        : firstDetectedAt + MAX_NON_CRITICAL_DEFER_DAYS * 86_400_000;
    const daysRemaining = Math.max(0, Math.ceil((deadlineAt - now) / 86_400_000));
    const isOverdue = now >= deadlineAt;

    const synthetic: EvaluatedServerUpdate = {
      key,
      manifest: {
        ...CLIENT_RELEASE,
        buildId: `${CLIENT_RELEASE.buildId}-next`,
        severity: 'non-critical',
        reason: 'version-upgrade',
        requiresDbRefresh: false,
        title: 'New App Update Ready',
        summary: 'A newer version has been downloaded in the background and is ready to install.',
      },
      effectiveSeverity: 'non-critical',
      requiresImmediateApply: isOverdue,
      requiresDbRefresh: false,
      firstDetectedAt,
      deadlineAt,
      daysRemaining,
      isOverdue,
      reasonLabel: 'Version Upgrade',
    };

    setAvailableUpdate(synthetic);
    if (isOverdue && canSafelyAutoReload(key, state, now)) {
      void applyUpdate(synthetic);
    }
  }, [applyUpdate, availableUpdate, hasWaitingSw]);

  // Passive background check on mount (non-blocking — app stays strictly on local storage on mobile)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void checkForUpdates({ manual: false });
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [checkForUpdates]);

  // Quietly re-check when returning to the app or regaining connectivity (throttled; never auto-reloads
  // unless a critical security/rollback update or expired 7-day non-critical update is found).
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkForUpdates({ manual: false });
      }
    };
    const handleOnline = () => {
      void checkForUpdates({ manual: false });
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('online', handleOnline);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('online', handleOnline);
    };
  }, [checkForUpdates]);

  const deferNonCriticalUpdate = useCallback(() => {
    setUpdateSheetOpen(false);
    if (availableUpdate && availableUpdate.effectiveSeverity === 'non-critical') {
      const days = Math.max(1, availableUpdate.daysRemaining);
      onNotifyRef.current?.(
        `Update deferred — will apply within ${days} ${days === 1 ? 'day' : 'days'}`
      );
    }
  }, [availableUpdate]);

  const isCriticalBlocking = Boolean(
    availableUpdate?.requiresImmediateApply ||
      applyStage === 'refreshing-db' ||
      applyStage === 'clearing-cache' ||
      applyStage === 'reloading' ||
      (applyStage === 'error' && availableUpdate?.requiresImmediateApply)
  );

  return {
    currentRelease: CLIENT_RELEASE,
    releaseState,
    availableUpdate,
    checking,
    applyStage,
    applyError,
    isCriticalBlocking,
    isMobileLocalMode: isMobileDevice() && releaseState.setupComplete,
    updateSheetOpen,
    setUpdateSheetOpen,
    checkForUpdates,
    applyUpdate,
    deferNonCriticalUpdate,
  };
}
