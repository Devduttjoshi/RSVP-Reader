// Tactile feedback & Apple HIG spring motion presets

function canVibrate(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if (typeof navigator.vibrate !== 'function') return false;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
  return true;
}

export const haptic = {
  /** Subtle tick for segmented control, tab switch, or star rating */
  selection() {
    if (canVibrate()) navigator.vibrate(6);
  },
  /** Tactile tap for primary actions or favorites */
  impact(style: 'light' | 'medium' = 'light') {
    if (canVibrate()) navigator.vibrate(style === 'medium' ? 14 : 9);
  },
  /** Double-pulse confirmation for saved review, imported EPUB, or completed goal */
  success() {
    if (canVibrate()) navigator.vibrate([10, 35, 12]);
  },
  /** Gentle warning vibration for destructive actions */
  warning() {
    if (canVibrate()) navigator.vibrate([18, 40, 18]);
  },
};

/** Snappy iOS spring for segmented controls and micro-interactions */
export const IOS_SEGMENT_SPRING = {
  type: 'spring' as const,
  stiffness: 520,
  damping: 38,
  mass: 0.8,
};

/** Smooth iOS presentation sheet spring (zero sloppy overshoot) */
export const IOS_SHEET_SPRING = {
  type: 'spring' as const,
  stiffness: 400,
  damping: 38,
  mass: 0.9,
};

/** Subtle spring for toast & floating banners */
export const IOS_TOAST_SPRING = {
  type: 'spring' as const,
  stiffness: 460,
  damping: 34,
};
