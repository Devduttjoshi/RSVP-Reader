import {
  DEFAULT_CUSTOM_THEME,
  THEME_OPTIONS,
  isDarkTheme,
  type AppTheme,
  type CustomThemeColors,
} from '../types/library';

export const PRESET_COLOR_PALETTES: Record<Exclude<AppTheme, 'custom'>, CustomThemeColors> = {
  paper: {
    bg: '#FAF8F4',
    surface: '#FFFFFF',
    surface2: '#F3EFE6',
    border: '#E7E2D8',
    text: '#1C1917',
    muted: '#6B655D',
    accent: '#1D4ED8',
    orp: '#DC2626',
  },
  sepia: {
    bg: '#F4ECD8',
    surface: '#FBF6EA',
    surface2: '#EBE0C6',
    border: '#DFD3B8',
    text: '#3B2F23',
    muted: '#766450',
    accent: '#9A5B13',
    orp: '#B91C1C',
  },
  dark: {
    bg: '#0B1120',
    surface: '#0F172A',
    surface2: '#1E293B',
    border: '#1E293B',
    text: '#F1F5F9',
    muted: '#94A3B8',
    accent: '#3B82F6',
    orp: '#F87171',
  },
  obsidian: {
    bg: '#050507',
    surface: '#111116',
    surface2: '#1A1A22',
    border: '#23232D',
    text: '#ECECF1',
    muted: '#8E8E9E',
    accent: '#8B5CF6',
    orp: '#EF4444',
  },
  forest: {
    bg: '#0D1512',
    surface: '#14201C',
    surface2: '#1C2D27',
    border: '#24352F',
    text: '#E6EFEA',
    muted: '#8FA89D',
    accent: '#10B981',
    orp: '#F87171',
  },
};

export interface CustomStarterPalette {
  id: string;
  label: string;
  colors: CustomThemeColors;
}

export const CUSTOM_STARTER_PALETTES: CustomStarterPalette[] = [
  {
    id: 'midnight_amber',
    label: 'Midnight Amber',
    colors: DEFAULT_CUSTOM_THEME,
  },
  {
    id: 'nordic_mist',
    label: 'Nordic Mist',
    colors: {
      bg: '#F3F6FA',
      surface: '#FFFFFF',
      surface2: '#E7EEF6',
      border: '#D5E0EC',
      text: '#101828',
      muted: '#52627A',
      accent: '#0F766E',
      orp: '#E11D48',
    },
  },
  {
    id: 'matcha_ink',
    label: 'Matcha Ink',
    colors: {
      bg: '#F4F6F0',
      surface: '#FCFDF9',
      surface2: '#E6ECE0',
      border: '#D2DCC8',
      text: '#1D291C',
      muted: '#576855',
      accent: '#3F6212',
      orp: '#C2410C',
    },
  },
  {
    id: 'velvet_plum',
    label: 'Velvet Espresso',
    colors: {
      bg: '#120E14',
      surface: '#1B151F',
      surface2: '#261E2C',
      border: '#342A3B',
      text: '#F5EFF9',
      muted: '#A696B0',
      accent: '#EC4899',
      orp: '#F59E0B',
    },
  },
];

const HEX_PATTERN = /^#([0-9a-fA-F]{6})$/;

export function isValidHex(value: unknown): value is string {
  return typeof value === 'string' && HEX_PATTERN.test(value.trim());
}

export function normalizeHex(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (HEX_PATTERN.test(trimmed)) return trimmed.toUpperCase();
  if (/^#([0-9a-fA-F]{3})$/.test(trimmed)) {
    const [, short] = trimmed.match(/^#([0-9a-fA-F]{3})$/)!;
    return `#${short[0]}${short[0]}${short[1]}${short[1]}${short[2]}${short[2]}`.toUpperCase();
  }
  return fallback;
}

export function sanitizeCustomTheme(raw: unknown): CustomThemeColors {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_CUSTOM_THEME };
  const obj = raw as Partial<CustomThemeColors>;
  return {
    bg: normalizeHex(obj.bg, DEFAULT_CUSTOM_THEME.bg),
    surface: normalizeHex(obj.surface, DEFAULT_CUSTOM_THEME.surface),
    surface2: normalizeHex(obj.surface2, DEFAULT_CUSTOM_THEME.surface2),
    border: normalizeHex(obj.border, DEFAULT_CUSTOM_THEME.border),
    text: normalizeHex(obj.text, DEFAULT_CUSTOM_THEME.text),
    muted: normalizeHex(obj.muted, DEFAULT_CUSTOM_THEME.muted),
    accent: normalizeHex(obj.accent, DEFAULT_CUSTOM_THEME.accent),
    orp: normalizeHex(obj.orp, DEFAULT_CUSTOM_THEME.orp),
  };
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = normalizeHex(hex, '#000000').slice(1);
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

export function getRelativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function isHexDark(hex: string): boolean {
  return getRelativeLuminance(hex) < 0.35;
}

export function getContrastRatio(hexA: string, hexB: string): number {
  const lumA = getRelativeLuminance(hexA);
  const lumB = getRelativeLuminance(hexB);
  const brightest = Math.max(lumA, lumB);
  const darkest = Math.min(lumA, lumB);
  return (brightest + 0.05) / (darkest + 0.05);
}

export function getContrastingForeground(bgHex: string): string {
  return getRelativeLuminance(bgHex) > 0.42 ? '#0B0F17' : '#FFFFFF';
}

export function deriveAccentHover(hex: string): string {
  const [r, g, b] = hexToRgb(hex);
  const isLight = getRelativeLuminance(hex) > 0.45;
  const factor = isLight ? 0.86 : 1.14;
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  const toHex = (n: number) => clamp(n).toString(16).padStart(2, '0');
  return `#${toHex(r * factor)}${toHex(g * factor)}${toHex(b * factor)}`.toUpperCase();
}

export function deriveAccentSoft(hex: string, darkBg: boolean): string {
  const [r, g, b] = hexToRgb(hex);
  const alpha = darkBg ? 0.18 : 0.12;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function buildThemeCssVars(colors: CustomThemeColors): Record<string, string> {
  const dark = isHexDark(colors.bg);
  return {
    '--app-bg': colors.bg,
    '--app-surface': colors.surface,
    '--app-surface-2': colors.surface2,
    '--app-border': colors.border,
    '--app-text': colors.text,
    '--app-muted': colors.muted,
    '--app-accent': colors.accent,
    '--app-accent-hover': deriveAccentHover(colors.accent),
    '--app-accent-soft': deriveAccentSoft(colors.accent, dark),
    '--app-accent-fg': getContrastingForeground(colors.accent),
    '--app-orp': colors.orp,
  };
}

const CUSTOM_VAR_KEYS = [
  '--app-bg',
  '--app-surface',
  '--app-surface-2',
  '--app-border',
  '--app-text',
  '--app-muted',
  '--app-accent',
  '--app-accent-hover',
  '--app-accent-soft',
  '--app-accent-fg',
  '--app-orp',
] as const;

export function applyThemeToDocument(theme: AppTheme, customTheme: CustomThemeColors): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-theme', theme);

  const themeMeta = document.querySelector('meta[name="theme-color"]');

  if (theme === 'custom') {
    const safe = sanitizeCustomTheme(customTheme);
    const vars = buildThemeCssVars(safe);
    for (const [key, val] of Object.entries(vars)) {
      root.style.setProperty(key, val);
    }
    root.classList.toggle('dark', isHexDark(safe.bg));
    if (themeMeta) themeMeta.setAttribute('content', safe.bg);
    return;
  }

  for (const key of CUSTOM_VAR_KEYS) {
    root.style.removeProperty(key);
  }
  root.classList.toggle('dark', isDarkTheme(theme));
  const option = THEME_OPTIONS.find((t) => t.id === theme);
  if (themeMeta && option) {
    themeMeta.setAttribute('content', option.themeColor);
  }
}
