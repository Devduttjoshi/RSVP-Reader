import { useEffect, useState, useCallback } from 'react';

export type SwRegistrationState = 'ready' | 'installing' | 'unsupported';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

let swStateCurrent: SwRegistrationState =
  typeof navigator !== 'undefined' && 'serviceWorker' in navigator ? 'installing' : 'unsupported';

const swListeners = new Set<(state: SwRegistrationState) => void>();

function notifySwState(next: SwRegistrationState) {
  swStateCurrent = next;
  swListeners.forEach((listener) => listener(next));
}

let registeredOnce = false;

export function registerServiceWorker(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    notifySwState('unsupported');
    return;
  }

  if (registeredOnce) return;
  registeredOnce = true;

  const startRegistration = async () => {
    try {
      const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      void registration.update().catch(() => undefined);

      const syncState = () => {
        if (registration.active || navigator.serviceWorker.controller) {
          notifySwState('ready');
        } else if (registration.installing || registration.waiting) {
          notifySwState('installing');
        }
      };

      syncState();

      registration.addEventListener('updatefound', () => {
        const worker = registration.installing;
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'activated' || worker.state === 'installed') {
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
