import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronDown, Palette, Play, RotateCcw, Sparkles } from 'lucide-react';
import {
  DEFAULT_CUSTOM_THEME,
  THEME_OPTIONS,
  type AppTheme,
  type CustomThemeColors,
} from '../types/library';
import {
  CUSTOM_STARTER_PALETTES,
  PRESET_COLOR_PALETTES,
  buildThemeCssVars,
  getContrastRatio,
  getContrastingForeground,
  normalizeHex,
} from '../lib/themeEngine';
import { haptic } from '../lib/haptics';

interface ThemeBuilderProps {
  activeTheme: AppTheme;
  customTheme: CustomThemeColors;
  onSelectTheme: (theme: AppTheme) => void;
  onChangeCustomTheme: (colors: CustomThemeColors, activateCustom?: boolean) => void;
}

type PreviewTab = 'dashboard' | 'rsvp' | 'sentence';

const COLOR_FIELDS: ReadonlyArray<{
  key: keyof CustomThemeColors;
  label: string;
  hint: string;
}> = [
  { key: 'bg', label: 'Canvas Background', hint: 'Main page & reader backdrop' },
  { key: 'surface', label: 'Card Surface', hint: 'Cards, sheets, and control docks' },
  { key: 'surface2', label: 'Secondary Surface', hint: 'Inputs, tracks, and subtle fills' },
  { key: 'border', label: 'Borders & Dividers', hint: 'Hairlines and RSVP reticle rails' },
  { key: 'text', label: 'Primary Text', hint: 'Headlines, body copy, and words' },
  { key: 'muted', label: 'Muted Text', hint: 'Metadata, labels, and captions' },
  { key: 'accent', label: 'Primary Accent', hint: 'Buttons, active tabs, and progress' },
  { key: 'orp', label: 'RSVP Focal Letter', hint: 'Center pivot highlight in reader' },
];

export function ThemeBuilder({
  activeTheme,
  customTheme,
  onSelectTheme,
  onChangeCustomTheme,
}: ThemeBuilderProps) {
  const [builderOpen, setBuilderOpen] = useState(false);
  const [previewTab, setPreviewTab] = useState<PreviewTab>('rsvp');
  const [hexDrafts, setHexDrafts] = useState<Partial<Record<keyof CustomThemeColors, string>>>({});

  const previewStyle = useMemo(
    () => buildThemeCssVars(customTheme) as React.CSSProperties,
    [customTheme]
  );

  const accentFg = useMemo(() => getContrastingForeground(customTheme.accent), [customTheme.accent]);

  const contrastStats = useMemo(() => {
    const textOnBg = getContrastRatio(customTheme.text, customTheme.bg);
    const textOnSurface = getContrastRatio(customTheme.text, customTheme.surface);
    return {
      textOnBg,
      textOnSurface,
      isLegible: textOnBg >= 4.5 && textOnSurface >= 4.5,
    };
  }, [customTheme.bg, customTheme.surface, customTheme.text]);

  const handleColorPick = (key: keyof CustomThemeColors, value: string) => {
    const clean = normalizeHex(value, customTheme[key]);
    setHexDrafts((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
    onChangeCustomTheme({ ...customTheme, [key]: clean }, true);
  };

  const handleHexInputChange = (key: keyof CustomThemeColors, raw: string) => {
    setHexDrafts((prev) => ({ ...prev, [key]: raw }));
    const trimmed = raw.trim();
    const withHash = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
    if (/^#[0-9a-fA-F]{6}$/.test(withHash)) {
      onChangeCustomTheme({ ...customTheme, [key]: withHash.toUpperCase() }, true);
    }
  };

  const handleHexInputBlur = (key: keyof CustomThemeColors) => {
    setHexDrafts((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const loadPalette = (colors: CustomThemeColors) => {
    haptic.selection();
    setHexDrafts({});
    onChangeCustomTheme({ ...colors }, true);
  };

  return (
    <div className="space-y-6 min-w-0">
      {/* Built-in Presets + Custom Theme Selector */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[var(--app-text)]">Active Theme</h3>
          <span className="text-xs text-[var(--app-muted)]">
            Applies across dashboard &amp; reader
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {THEME_OPTIONS.map((opt) => {
            const isActive = activeTheme === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onSelectTheme(opt.id)}
                className={`ios-press relative flex items-center gap-2.5 p-3 rounded-xl border text-left transition-colors cursor-pointer min-w-0 ${
                  isActive
                    ? 'border-[var(--app-accent)] bg-[var(--app-accent-soft)]'
                    : 'border-[var(--app-border)] bg-[var(--app-bg)] hover:border-[var(--app-muted)]/60'
                }`}
              >
                <span
                  className="w-7 h-7 rounded-lg border border-black/15 dark:border-white/20 shrink-0 flex items-center justify-center"
                  style={{ backgroundColor: opt.swatchBg }}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full"
                    style={{ backgroundColor: opt.swatchAccent }}
                  />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-semibold text-[var(--app-text)] truncate">
                    {opt.label}
                  </span>
                </span>
                {isActive && <Check className="w-3.5 h-3.5 text-[var(--app-accent)] shrink-0" />}
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => onSelectTheme('custom')}
            className={`ios-press relative flex items-center gap-2.5 p-3 rounded-xl border text-left transition-colors cursor-pointer min-w-0 ${
              activeTheme === 'custom'
                ? 'border-[var(--app-accent)] bg-[var(--app-accent-soft)]'
                : 'border-[var(--app-border)] bg-[var(--app-bg)] hover:border-[var(--app-muted)]/60'
            }`}
          >
            <span
              className="w-7 h-7 rounded-lg border border-black/15 dark:border-white/20 shrink-0 flex items-center justify-center"
              style={{ backgroundColor: customTheme.bg }}
            >
              <span
                className="w-2.5 h-2.5 rounded-full"
                style={{ backgroundColor: customTheme.accent }}
              />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-semibold text-[var(--app-text)] truncate">
                Custom
              </span>
            </span>
            {activeTheme === 'custom' && (
              <Check className="w-3.5 h-3.5 text-[var(--app-accent)] shrink-0" />
            )}
          </button>
        </div>
      </div>

      {/* Collapsible Custom Theme Builder + Live Scheme Demo */}
      <div className="pt-4 border-t border-[var(--app-border)]">
        <button
          type="button"
          onClick={() => {
            haptic.selection();
            setBuilderOpen((prev) => !prev);
          }}
          aria-expanded={builderOpen}
          aria-controls="theme-builder-panel"
          className="w-full flex items-center justify-between gap-3 py-1 text-left group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-accent)] rounded-xl"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-[var(--app-surface-2)] border border-[var(--app-border)] text-[var(--app-accent)] flex items-center justify-center shrink-0">
              <Palette className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <span className="block text-sm font-semibold text-[var(--app-text)] group-hover:text-[var(--app-accent)] transition-colors">
                Theme Builder
              </span>
              <span className="block text-xs text-[var(--app-muted)] truncate">
                Customize element colors with live scheme demo
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {/* Subtle swatch preview of custom palette when collapsed */}
            <div className="hidden sm:flex items-center -space-x-1" aria-hidden="true">
              {[customTheme.bg, customTheme.surface, customTheme.accent, customTheme.orp].map(
                (color, idx) => (
                  <span
                    key={idx}
                    className="w-4 h-4 rounded-full border border-black/20 dark:border-white/25"
                    style={{ backgroundColor: color }}
                  />
                )
              )}
            </div>
            <span className="w-7 h-7 rounded-lg bg-[var(--app-surface-2)] text-[var(--app-muted)] group-hover:text-[var(--app-text)] flex items-center justify-center transition-colors">
              <ChevronDown
                className={`w-4 h-4 transition-transform duration-200 ${
                  builderOpen ? 'rotate-180' : ''
                }`}
              />
            </span>
          </div>
        </button>

        <AnimatePresence initial={false}>
          {builderOpen && (
            <motion.div
              id="theme-builder-panel"
              key="theme-builder-content"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden"
            >
              <div className="pt-5 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  {/* Starter Palettes Row */}
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-[var(--app-muted)] mr-1">Start from:</span>
                    {CUSTOM_STARTER_PALETTES.map((starter) => (
                      <button
                        key={starter.id}
                        type="button"
                        onClick={() => loadPalette(starter.colors)}
                        className="ios-press inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] hover:border-[var(--app-accent)] text-xs font-medium text-[var(--app-text)] whitespace-nowrap cursor-pointer"
                      >
                        <span
                          className="w-3 h-3 rounded-full border border-black/15 dark:border-white/20 shrink-0"
                          style={{ backgroundColor: starter.colors.bg }}
                        />
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0 -ml-1"
                          style={{ backgroundColor: starter.colors.accent }}
                        />
                        <span>{starter.label}</span>
                      </button>
                    ))}
                    {THEME_OPTIONS.map((preset) => (
                      <button
                        key={`clone_${preset.id}`}
                        type="button"
                        onClick={() => loadPalette(PRESET_COLOR_PALETTES[preset.id])}
                        className="ios-press inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-bg)] hover:border-[var(--app-accent)] text-xs text-[var(--app-muted)] hover:text-[var(--app-text)] whitespace-nowrap cursor-pointer"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {activeTheme !== 'custom' && (
                      <button
                        type="button"
                        onClick={() => onSelectTheme('custom')}
                        className="ios-press inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium bg-[var(--app-accent)] text-[var(--app-accent-fg)] hover:bg-[var(--app-accent-hover)] whitespace-nowrap cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        Apply Custom
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => loadPalette(DEFAULT_CUSTOM_THEME)}
                      className="ios-press inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium border border-[var(--app-border)] text-[var(--app-muted)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-2)] whitespace-nowrap cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reset Colors
                    </button>
                  </div>
                </div>

        {/* Split Layout: Color Pickers (Left) + Live Demo Canvas (Right) */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Element Color Pickers */}
          <div className="xl:col-span-6 grid grid-cols-1 sm:grid-cols-2 gap-2.5 min-w-0">
            {COLOR_FIELDS.map(({ key, label, hint }) => {
              const value = customTheme[key];
              const displayHex = hexDrafts[key] ?? value;
              return (
                <div
                  key={key}
                  className="flex items-center gap-3 p-3 rounded-xl border border-[var(--app-border)] bg-[var(--app-bg)] min-w-0"
                >
                  <label
                    className="relative w-10 h-10 rounded-lg border border-black/20 dark:border-white/20 shrink-0 overflow-hidden cursor-pointer shadow-xs"
                    style={{ backgroundColor: value }}
                    title={`Pick ${label} color`}
                  >
                    <input
                      type="color"
                      value={value}
                      onChange={(e) => handleColorPick(key, e.target.value)}
                      aria-label={label}
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                    />
                  </label>

                  <div className="min-w-0 flex-1">
                    <span className="block text-xs font-semibold text-[var(--app-text)] truncate">
                      {label}
                    </span>
                    <span className="block text-[11px] text-[var(--app-muted)] truncate">
                      {hint}
                    </span>
                    <input
                      type="text"
                      value={displayHex}
                      onChange={(e) => handleHexInputChange(key, e.target.value)}
                      onBlur={() => handleHexInputBlur(key)}
                      spellCheck={false}
                      maxLength={7}
                      aria-label={`${label} hex value`}
                      className="mt-1 w-24 px-1.5 py-0.5 rounded-md font-mono tabular-nums text-[11px] uppercase bg-[var(--app-surface-2)] text-[var(--app-text)] border border-[var(--app-border)] focus:outline-none focus:border-[var(--app-accent)]"
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Live Color Scheme Demo */}
          <div className="xl:col-span-6 min-w-0 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center p-0.5 rounded-lg bg-[var(--app-surface-2)] border border-[var(--app-border)]">
                {(
                  [
                    { id: 'rsvp', label: 'RSVP Demo' },
                    { id: 'sentence', label: 'Sentence Demo' },
                    { id: 'dashboard', label: 'Dashboard Demo' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      haptic.selection();
                      setPreviewTab(tab.id);
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                      previewTab === tab.id
                        ? 'bg-[var(--app-surface)] text-[var(--app-text)] shadow-xs'
                        : 'text-[var(--app-muted)] hover:text-[var(--app-text)]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <span
                className={`font-mono tabular-nums text-[11px] ${
                  contrastStats.isLegible ? 'text-emerald-500' : 'text-amber-500'
                }`}
              >
                Contrast {contrastStats.textOnBg.toFixed(1)}:1{' '}
                {contrastStats.isLegible ? '· AA Pass' : '· Check legibility'}
              </span>
            </div>

            {/* Scoped Preview Canvas — renders exact custom colors live */}
            <div
              style={previewStyle}
              className="rounded-2xl border border-[var(--app-border)] bg-[var(--app-bg)] text-[var(--app-text)] overflow-hidden transition-colors duration-150"
            >
              {/* Mini Top Bar */}
              <div className="px-4 py-2.5 border-b border-[var(--app-border)] bg-[var(--app-surface)] flex items-center justify-between gap-3">
                <span className="font-serif text-sm font-bold tracking-tight text-[var(--app-text)] truncate">
                  RSVP Reader
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[11px] font-mono tabular-nums text-[var(--app-muted)]">
                    320 wpm
                  </span>
                  <span
                    className="inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-medium"
                    style={{ backgroundColor: customTheme.accent, color: accentFg }}
                  >
                    Import
                  </span>
                </div>
              </div>

              {/* Preview Stage */}
              <div className="p-4 sm:p-5 min-h-[238px] flex flex-col justify-between gap-4">
                {previewTab === 'rsvp' && (
                  <>
                    <div className="text-center text-[11px] font-serif text-[var(--app-muted)] truncate">
                      Chapter 1 · The Art of Focus
                    </div>

                    <div className="relative py-6 border-y border-[var(--app-border)] flex items-center justify-center">
                      <span
                        aria-hidden="true"
                        className="absolute top-0 left-[42%] w-[1.5px] h-2.5"
                        style={{ backgroundColor: customTheme.orp }}
                      />
                      <span
                        aria-hidden="true"
                        className="absolute bottom-0 left-[42%] w-[1.5px] h-2.5"
                        style={{ backgroundColor: customTheme.orp }}
                      />
                      <div className="rsvp-word text-3xl sm:text-4xl font-medium tracking-normal">
                        <span>cl</span>
                        <span style={{ color: customTheme.orp }}>a</span>
                        <span>rity</span>
                      </div>
                    </div>

                    {/* Mini Control Dock */}
                    <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <span
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0"
                          style={{ backgroundColor: customTheme.accent, color: accentFg }}
                        >
                          <Play className="w-3 h-3 fill-current" />
                          Read
                        </span>
                        <div className="flex-1 h-1.5 rounded-full bg-[var(--app-surface-2)] overflow-hidden">
                          <div
                            className="h-full rounded-full w-2/3"
                            style={{ backgroundColor: customTheme.accent }}
                          />
                        </div>
                      </div>
                      <span className="font-mono tabular-nums text-[11px] text-[var(--app-muted)] shrink-0">
                        68%
                      </span>
                    </div>
                  </>
                )}

                {previewTab === 'sentence' && (
                  <>
                    <p className="text-center font-serif text-xs text-[var(--app-muted)] opacity-60 truncate">
                      Quiet tools invite longer attention spans.
                    </p>

                    <div className="relative py-6 border-y border-[var(--app-border)] text-center overflow-hidden">
                      <span
                        aria-hidden="true"
                        className="absolute top-0 left-1/2 -translate-x-1/2 w-[1.5px] h-2.5"
                        style={{ backgroundColor: customTheme.orp }}
                      />
                      <span
                        aria-hidden="true"
                        className="absolute bottom-0 left-1/2 -translate-x-1/2 w-[1.5px] h-2.5"
                        style={{ backgroundColor: customTheme.orp }}
                      />
                      <p className="font-serif text-lg sm:text-xl leading-relaxed px-2">
                        <span className="opacity-45">Every chapter unfolds with </span>
                        <span className="font-semibold" style={{ color: customTheme.orp }}>
                          effortless
                        </span>
                        <span className="opacity-85"> rhythm and calm.</span>
                      </p>
                    </div>

                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[var(--app-muted)]">
                      <span>1,420 / 4,800 words</span>
                      <span>~11m left</span>
                    </div>
                  </>
                )}

                {previewTab === 'dashboard' && (
                  <div className="space-y-3.5">
                    {/* Mini Continue Reading Card */}
                    <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-3 flex items-center gap-3">
                      <div
                        className="w-11 h-14 rounded-md shrink-0 border border-[var(--app-border)] flex items-end p-1.5"
                        style={{ backgroundColor: customTheme.surface2 }}
                      >
                        <span
                          className="w-full h-1.5 rounded-full"
                          style={{ backgroundColor: customTheme.accent }}
                        />
                      </div>
                      <div className="min-w-0 flex-1 space-y-2">
                        <p className="font-serif text-sm font-semibold text-[var(--app-text)] truncate">
                          Meditations
                        </p>
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-1.5 rounded-full bg-[var(--app-surface-2)] overflow-hidden">
                            <div
                              className="h-full rounded-full w-3/4"
                              style={{ backgroundColor: customTheme.accent }}
                            />
                          </div>
                          <span className="font-mono tabular-nums text-[11px] text-[var(--app-muted)]">
                            74%
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Mini Shelf Row */}
                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-3 space-y-1">
                        <p className="font-serif text-xs font-semibold text-[var(--app-text)] truncate">
                          The Time Machine
                        </p>
                        <p className="text-[11px] text-[var(--app-muted)] truncate">
                          H. G. Wells · 42%
                        </p>
                      </div>
                      <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-3 space-y-1">
                        <p className="font-serif text-xs font-semibold text-[var(--app-text)] truncate">
                          Walden
                        </p>
                        <p className="text-[11px] text-[var(--app-muted)] truncate">
                          H. D. Thoreau · Completed
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
