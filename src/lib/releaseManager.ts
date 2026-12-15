import bundledReleaseJson from '../release.json';

export type UpdateSeverity = 'critical' | 'non-critical';
export type UpdateReason = 'version-upgrade' | 'security' | 'rollback' | 'maintenance';

export interface ReleaseManifest {
  version: string;
  buildId: string;
  releasedAt: string;
  severity: UpdateSeverity;
  reason: UpdateReason;
  requiresDbRefresh: boolean;
  dbSchemaVersion: number;
  maxDeferDays: number;
  minSupportedVersion?: string;
  title: string;
  summary: string;
}

export interface PersistedReleaseState {
  setupComplete: boolean;
  installedVersion: string;
  installedBuildId: string;
  dbSchemaVersion: number;
  pendingUpdateKey: string | null;
  firstDetectedAt: number | null;
  deadlineAt: number | null;
  lastCheckedAt: number | null;
  lastReloadAttemptKey: string | null;
  lastReloadAttemptAt: number | null;
}

export interface EvaluatedServerUpdate {
  key: string;
  manifest: ReleaseManifest;
  effectiveSeverity: UpdateSeverity;
  requiresImmediateApply: boolean;
  requiresDbRefresh: boolean;
  firstDetectedAt: number;
  deadlineAt: number;
  daysRemaining: number;
  isOverdue: boolean;
  reasonLabel: string;
}

const RELEASE_STATE_KEY = 'folio_release_state_v1';
const DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_NON_CRITICAL_DEFER_DAYS = 7;

export const CLIENT_RELEASE: ReleaseManifest = normalizeManifest(bundledReleaseJson) ?? {
  version: '1.2.0',
  buildId: '2026.12.14.2',
  releasedAt: new Date().toISOString(),
  severity: 'non-critical',
  reason: 'version-upgrade',
  requiresDbRefresh: false,
  dbSchemaVersion: 1,
  maxDeferDays: MAX_NON_CRITICAL_DEFER_DAYS,
  minSupportedVersion: '1.0.0',
  title: 'RSVP Reader 1.2.0',
  summary: 'EPUB chapter name extraction, full-book pagination with WPM chapter durations, custom .ttf font uploads, and quick cover-tap reading.',
};

export function compareSemVer(a: string, b: string): number {
  const pa = a
    .replace(/^v/i, '')
    .split('.')
    .map((part) => Number.parseInt(part, 10) || 0);
  const pb = b
    .replace(/^v/i, '')
    .split('.')
    .map((part) => Number.parseInt(part, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i += 1) {
    const na = pa[i] ?? 0;
    const nb = pb[i] ?? 0;
    if (na > nb) return 1;
    if (na < nb) return -1;
  }
  return 0;
}

export function normalizeManifest(raw: unknown): ReleaseManifest | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<ReleaseManifest>;
  if (typeof r.version !== 'string' || !r.version.trim()) return null;
  if (typeof r.buildId !== 'string' || !r.buildId.trim()) return null;

  const severity: UpdateSeverity = r.severity === 'critical' ? 'critical' : 'non-critical';
  const reason: UpdateReason =
    r.reason === 'security' ||
    r.reason === 'rollback' ||
    r.reason === 'maintenance' ||
    r.reason === 'version-upgrade'
      ? r.reason
      : 'version-upgrade';

  const dbSchemaVersion =
    typeof r.dbSchemaVersion === 'number' && Number.isFinite(r.dbSchemaVersion)
      ? Math.max(1, Math.round(r.dbSchemaVersion))
      : 1;

  const maxDeferDays =
    severity === 'critical' || reason === 'security' || reason === 'rollback'
      ? 0
      : typeof r.maxDeferDays === 'number' && Number.isFinite(r.maxDeferDays)
        ? Math.min(MAX_NON_CRITICAL_DEFER_DAYS, Math.max(1, Math.round(r.maxDeferDays)))
        : MAX_NON_CRITICAL_DEFER_DAYS;

  return {
    version: r.version.trim().slice(0, 32),
    buildId: r.buildId.trim().slice(0, 64),
    releasedAt: typeof r.releasedAt === 'string' ? r.releasedAt : new Date().toISOString(),
    severity,
    reason,
    requiresDbRefresh: Boolean(
      r.requiresDbRefresh || severity === 'critical' || reason === 'security' || reason === 'rollback'
    ),
    dbSchemaVersion,
    maxDeferDays,
    minSupportedVersion:
      typeof r.minSupportedVersion === 'string' && r.minSupportedVersion.trim()
        ? r.minSupportedVersion.trim().slice(0, 32)
        : undefined,
    title:
      typeof r.title === 'string' && r.title.trim()
        ? r.title.trim().slice(0, 120)
        : `Version ${r.version.trim()}`,
    summary:
      typeof r.summary === 'string' && r.summary.trim()
        ? r.summary.trim().slice(0, 400)
        : 'A newer version of RSVP Reader is available on the server.',
  };
}

export function loadReleaseState(): PersistedReleaseState {
  try {
    const raw = localStorage.getItem(RELEASE_STATE_KEY);
    if (!raw) {
      return createInitialReleaseState();
    }
    const parsed = JSON.parse(raw) as Partial<PersistedReleaseState>;
    return {
      setupComplete: Boolean(parsed.setupComplete),
      installedVersion:
        typeof parsed.installedVersion === 'string'
          ? parsed.installedVersion
          : CLIENT_RELEASE.version,
      installedBuildId:
        typeof parsed.installedBuildId === 'string'
          ? parsed.installedBuildId
          : CLIENT_RELEASE.buildId,
      dbSchemaVersion:
        typeof parsed.dbSchemaVersion === 'number' && Number.isFinite(parsed.dbSchemaVersion)
          ? Math.max(1, Math.round(parsed.dbSchemaVersion))
          : CLIENT_RELEASE.dbSchemaVersion,
      pendingUpdateKey: typeof parsed.pendingUpdateKey === 'string' ? parsed.pendingUpdateKey : null,
      firstDetectedAt: typeof parsed.firstDetectedAt === 'number' ? parsed.firstDetectedAt : null,
      deadlineAt: typeof parsed.deadlineAt === 'number' ? parsed.deadlineAt : null,
      lastCheckedAt: typeof parsed.lastCheckedAt === 'number' ? parsed.lastCheckedAt : null,
      lastReloadAttemptKey:
        typeof parsed.lastReloadAttemptKey === 'string' ? parsed.lastReloadAttemptKey : null,
      lastReloadAttemptAt:
        typeof parsed.lastReloadAttemptAt === 'number' ? parsed.lastReloadAttemptAt : null,
    };
  } catch {
    return createInitialReleaseState();
  }
}

function createInitialReleaseState(): PersistedReleaseState {
  return {
    setupComplete: true,
    installedVersion: CLIENT_RELEASE.version,
    installedBuildId: CLIENT_RELEASE.buildId,
    dbSchemaVersion: CLIENT_RELEASE.dbSchemaVersion,
    pendingUpdateKey: null,
    firstDetectedAt: null,
    deadlineAt: null,
    lastCheckedAt: null,
    lastReloadAttemptKey: null,
    lastReloadAttemptAt: null,
  };
}

export function saveReleaseState(state: PersistedReleaseState): void {
  try {
    localStorage.setItem(RELEASE_STATE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Syncs local release metadata whenever a newly loaded bundle boots cleanly.
 */
export function markCurrentReleaseBooted(): PersistedReleaseState {
  const prev = loadReleaseState();
  const runningKey = `${CLIENT_RELEASE.version}::${CLIENT_RELEASE.buildId}`;
  const clearedPending = prev.pendingUpdateKey === runningKey;
  const next: PersistedReleaseState = {
    ...prev,
    setupComplete: true,
    installedVersion: CLIENT_RELEASE.version,
    installedBuildId: CLIENT_RELEASE.buildId,
    dbSchemaVersion: Math.max(prev.dbSchemaVersion, CLIENT_RELEASE.dbSchemaVersion),
    pendingUpdateKey: clearedPending ? null : prev.pendingUpdateKey,
    firstDetectedAt: clearedPending ? null : prev.firstDetectedAt,
    deadlineAt: clearedPending ? null : prev.deadlineAt,
  };
  saveReleaseState(next);
  return next;
}

export function getUpdateKey(manifest: ReleaseManifest): string {
  return `${manifest.version}::${manifest.buildId}`;
}

export function isNewerOrRollbackRelease(
  server: ReleaseManifest,
  client: ReleaseManifest = CLIENT_RELEASE
): boolean {
  const versionDiff = compareSemVer(server.version, client.version);
  if (versionDiff > 0) return true;
  if (server.buildId !== client.buildId) return true;
  if (server.reason === 'rollback' && server.version !== client.version) return true;
  return false;
}

/**
 * Classifies a server release manifest into Critical (immediate + DB refresh)
 * or Non-Critical (deferrable up to 7 days / 1 week).
 */
export function evaluateServerUpdate(
  server: ReleaseManifest,
  persistedState: PersistedReleaseState,
  now = Date.now()
): { update: EvaluatedServerUpdate | null; nextState: PersistedReleaseState } {
  const checkedState: PersistedReleaseState = {
    ...persistedState,
    lastCheckedAt: now,
  };

  if (!isNewerOrRollbackRelease(server, CLIENT_RELEASE)) {
    const cleanState: PersistedReleaseState = {
      ...checkedState,
      pendingUpdateKey: null,
      firstDetectedAt: null,
      deadlineAt: null,
    };
    saveReleaseState(cleanState);
    return { update: null, nextState: cleanState };
  }

  const updateKey = getUpdateKey(server);
  const belowMinVersion =
    Boolean(server.minSupportedVersion) &&
    compareSemVer(CLIENT_RELEASE.version, server.minSupportedVersion!) < 0;
  const schemaUpgradeRequired = server.dbSchemaVersion > persistedState.dbSchemaVersion;

  const isCritical =
    server.severity === 'critical' ||
    server.reason === 'security' ||
    server.reason === 'rollback' ||
    server.requiresDbRefresh ||
    belowMinVersion ||
    schemaUpgradeRequired;

  const effectiveSeverity: UpdateSeverity = isCritical ? 'critical' : 'non-critical';
  const deferDays = isCritical
    ? 0
    : Math.min(MAX_NON_CRITICAL_DEFER_DAYS, Math.max(1, server.maxDeferDays || MAX_NON_CRITICAL_DEFER_DAYS));

  const isSamePending = persistedState.pendingUpdateKey === updateKey;
  const firstDetectedAt =
    isSamePending && persistedState.firstDetectedAt ? persistedState.firstDetectedAt : now;
  const deadlineAt = isCritical
    ? now
    : isSamePending && persistedState.deadlineAt
      ? Math.min(persistedState.deadlineAt, firstDetectedAt + MAX_NON_CRITICAL_DEFER_DAYS * DAY_MS)
      : firstDetectedAt + deferDays * DAY_MS;

  const remainingMs = Math.max(0, deadlineAt - now);
  const daysRemaining = Math.ceil(remainingMs / DAY_MS);
  const isOverdue = !isCritical && now >= deadlineAt;

  const reasonLabel =
    server.reason === 'security'
      ? 'Security Update'
      : server.reason === 'rollback'
        ? 'Feature Rollback'
        : isCritical
          ? 'Critical Update'
          : 'Version Upgrade';

  const nextState: PersistedReleaseState = {
    ...checkedState,
    pendingUpdateKey: updateKey,
    firstDetectedAt,
    deadlineAt,
  };
  saveReleaseState(nextState);

  return {
    update: {
      key: updateKey,
      manifest: server,
      effectiveSeverity,
      requiresImmediateApply: isCritical || isOverdue,
      requiresDbRefresh: isCritical,
      firstDetectedAt,
      deadlineAt,
      daysRemaining,
      isOverdue,
      reasonLabel,
    },
    nextState,
  };
}

/**
 * Fetches /release.json strictly bypassing browser and Service Worker caches.
 */
export async function fetchServerReleaseManifest(): Promise<ReleaseManifest | null> {
  if (typeof window === 'undefined' || !navigator.onLine) return null;
  try {
    const res = await fetch(`/release.json?t=${Date.now()}`, {
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache, no-store',
        Pragma: 'no-cache',
      },
    });
    if (!res.ok) return null;
    const json: unknown = await res.json();
    return normalizeManifest(json);
  } catch {
    return null;
  }
}

/**
 * Guards against infinite reload loops if a preview server serves the same bundle after reload.
 */
export function canSafelyAutoReload(
  updateKey: string,
  state: PersistedReleaseState,
  now = Date.now()
): boolean {
  if (state.lastReloadAttemptKey !== updateKey || !state.lastReloadAttemptAt) return true;
  // Require at least 30 seconds between automatic reload attempts for the exact same build
  return now - state.lastReloadAttemptAt > 30_000;
}

export function recordReloadAttempt(updateKey: string, nextDbSchemaVersion?: number): void {
  const current = loadReleaseState();
  saveReleaseState({
    ...current,
    dbSchemaVersion: nextDbSchemaVersion
      ? Math.max(current.dbSchemaVersion, nextDbSchemaVersion)
      : current.dbSchemaVersion,
    lastReloadAttemptKey: updateKey,
    lastReloadAttemptAt: Date.now(),
  });
}
