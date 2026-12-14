import { useEffect, useState, useCallback } from 'react';

export type SwRegistrationState = 'ready' | 'installing' | 'unsupported';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

let swStateCurrent: SwRegistrationState =
  typeof navigator !== 'undefined' && 'serviceWorker' in navigator ? 'installing' : 'unsupported';

let swWaitingCurrent = false;
let activeRegistration: ServiceWorkerRegistration | null = null;

const swListeners = new Set<(state: SwRegistrationState) => void>();
const swWaitingListeners = new Set<(hasWaiting: boolean) => void>();

function notifySwState(next: SwRegistrationState) {
  swStateCurrent = next;
  swListeners.forEach((listener) => listener(next));
}

function notifySwWaiting(hasWaiting: boolean) {
  swWaitingCurrent = hasWaiting;
  swWaitingListeners.forEach((listener) => listener(hasWaiting));
}

let registeredOnce = false;

export function isMobileDevice(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isTouchMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return isTouchMobile || isStandalone;
}

export function registerServiceWorker(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    notifySwState('unsupported');
    return;
  }

  if (registeredOnce) return;
  registeredOnce = true;

  const startRegistration = async () => {
    try {
      const registration = await navigator.serviceWorker.register('/sw.js', {
        scope: '/',
        updateViaCache: 'none',
      });
      activeRegistration = registration;

      const syncState = () => {
        if (registration.waiting) {
          notifySwWaiting(true);
        }
        if (registration.active || navigator.serviceWorker.controller) {
          notifySwState('ready');
        } else if (registration.installing || registration.waiting) {
          notifySwState('installing');
        }
      };

      syncState();

      // Track newly discovered service worker versions without forcing a page refresh
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing;
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed') {
            notifySwState('ready');
            if (navigator.serviceWorker.controller) {
              // New version downloaded and waiting to be applied per release policy
              notifySwWaiting(true);
            }
          } else if (worker.state === 'activated') {
            notifySwState('ready');
          }
        });
      });

      navigator.serviceWorker.ready
        .then(() => {
          notifySwState('ready');
        })
        .catch(() => {
          // Keep current state cleanly
        });
    } catch {
      notifySwState('unsupported');
    }
  };

  if (document.readyState === 'complete') {
    void startRegistration();
  } else {
    window.addEventListener(
      'load',
      () => {
        void startRegistration();
      },
      { once: true }
    );
  }
}

/**
 * Quietly checks if a newer Service Worker bundle is available on the server without forcing a reload.
 */
export async function checkServiceWorkerUpdate(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return false;
  try {
    const reg = activeRegistration || (await navigator.serviceWorker.getRegistration('/'));
    if (!reg) return false;
    activeRegistration = reg;
    await reg.update();
    const hasWaiting = Boolean(reg.waiting);
    if (hasWaiting) notifySwWaiting(true);
    return hasWaiting;
  } catch {
    return false;
  }
}

/**
 * Purges cached app shell assets (when applying a release update) and activates any waiting Service Worker.
 */
export async function prepareServiceWorkerForReload(purgeCaches: boolean): Promise<void> {
  if (typeof window === 'undefined') return;

  try {
    if (purgeCaches && 'caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
    }
  } catch {
    // Best-effort cache clear
  }

  if (!('serviceWorker' in navigator)) return;

  try {
    const reg = activeRegistration || (await navigator.serviceWorker.getRegistration('/'));
    if (!reg) return;

    // Ask active SW to purge caches too in case of isolated cache handles
    if (purgeCaches && reg.active) {
      await new Promise<void>((resolve) => {
        const channel = new MessageChannel();
        const timer = window.setTimeout(resolve, 1200);
        channel.port1.onmessage = () => {
          window.clearTimeout(timer);
          resolve();
        };
        reg.active?.postMessage({ type: 'PURGE_CACHES' }, [channel.port2]);
      });
    }

    await reg.update().catch(() => undefined);

    if (reg.waiting) {
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, 1500);
        const onControllerChange = () => {
          window.clearTimeout(timer);
          navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
          resolve();
        };
        navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
        reg.waiting?.postMessage({ type: 'APPLY_UPDATE' });
      });
    }
  } catch {
    // Proceed cleanly to reload even if SW activation times out
  }
}

export function useServiceWorkerWaiting(): boolean {
  const [hasWaiting, setHasWaiting] = useState(swWaitingCurrent);
  useEffect(() => {
    swWaitingListeners.add(setHasWaiting);
    setHasWaiting(swWaitingCurrent);
    return () => {
      swWaitingListeners.delete(setHasWaiting);
    };
  }, []);
  return hasWaiting;
}

export function useOfflineStatus() {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [swState, setSwState] = useState<SwRegistrationState>(swStateCurrent);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    swListeners.add(setSwState);
    setSwState(swStateCurrent);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      swListeners.delete(setSwState);
    };
  }, []);

  return {
    isOnline,
    swState,
    isOfflineReady: swState === 'ready',
  };
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const isStandaloneMedia = window.matchMedia?.('(display-mode: standalone)').matches ?? false;
    const isIOSStandalone =
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
    return isStandaloneMedia || isIOSStandalone;
  });

  const isIOS =
    typeof navigator !== 'undefined' &&
    /iPad|iPhone|iPod/.test(navigator.userAgent) &&
    !(window as Window & { MSStream?: unknown }).MSStream;

  useEffect(() => {
    const mediaQuery = window.matchMedia?.('(display-mode: standalone)');
    const handleDisplayMode = (e: MediaQueryListEvent) => {
      if (e.matches) setIsInstalled(true);
    };

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    mediaQuery?.addEventListener?.('change', handleDisplayMode);
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      mediaQuery?.removeEventListener?.('change', handleDisplayMode);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const promptInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!deferredPrompt) return 'unavailable';
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    setDeferredPrompt(null);
    if (outcome === 'accepted') {
      setIsInstalled(true);
    }
    return outcome;
  }, [deferredPrompt]);

  return {
    canPromptInstall: Boolean(deferredPrompt) && !isInstalled,
    isIOSInstallable: isIOS && !isInstalled,
    isInstalled,
    promptInstall,
  };
}
