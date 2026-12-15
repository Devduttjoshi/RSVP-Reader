import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Loader2, Trash2, Type, Upload } from 'lucide-react';
import { haptic } from '../lib/haptics';
import {
  READER_FONT_OPTIONS,
  type CustomFontInfo,
  type FontSizeLevel,
  type ReaderFontFamily,
} from '../types/library';
import { getFontFamilyClass, getFontFamilyLabel, getFontSizeLabel } from '../lib/chapterPaginator';

interface TypographyPickerProps {
  fontFamily: ReaderFontFamily;
  fontSizeLevel: FontSizeLevel;
  customFont?: CustomFontInfo | null;
  onFontFamilyChange: (fontFamily: ReaderFontFamily) => void;
  onFontSizeLevelChange: (level: FontSizeLevel) => void;
  onUploadCustomFont?: (file: File) => Promise<CustomFontInfo>;
  onClearCustomFont?: () => Promise<void>;
  onOpenChange?: (open: boolean) => void;
  summaryText?: string;
  compact?: boolean;
  triggerClassName?: string;
}

const SIZE_OPTIONS: ReadonlyArray<{ id: FontSizeLevel; label: string; glyph: string }> = [
  { id: 0, label: 'Compact', glyph: 'A-' },
  { id: 1, label: 'Standard', glyph: 'A' },
  { id: 2, label: 'Large', glyph: 'A+' },
];

export const TypographyPicker: React.FC<TypographyPickerProps> = ({
  fontFamily,
  fontSizeLevel,
  customFont = null,
  onFontFamilyChange,
  onFontSizeLevelChange,
  onUploadCustomFont,
  onClearCustomFont,
  onOpenChange,
  summaryText,
  compact = false,
  triggerClassName,
}) => {
  const [open, setOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  const setMenuOpen = useCallback((next: boolean | ((prev: boolean) => boolean)) => {
    setOpen(next);
  }, []);

  useEffect(() => {
    onOpenChange?.(open);
    return () => {
      if (open) onOpenChange?.(false);
    };
  }, [onOpenChange, open]);

  const updatePosition = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const menuWidth = 260;
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const estimatedMenuHeight = 310;

    let left = rect.right - menuWidth;
    left = Math.max(8, Math.min(left, viewportW - menuWidth - 8));

    let top = rect.bottom + 8;
    if (top + estimatedMenuHeight > viewportH - 8 && rect.top > estimatedMenuHeight) {
      top = Math.max(8, rect.top - estimatedMenuHeight - 8);
    }

    setMenuPos({ top: Math.round(top), left: Math.round(left) });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        menuRef.current &&
        !menuRef.current.contains(target)
      ) {
        setMenuOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setMenuOpen(false);
      }
    };

    const handleReposition = () => updatePosition();

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open, setMenuOpen, updatePosition]);

  const handleFilePicked = async (file: File | undefined) => {
    if (!file || !onUploadCustomFont) return;
    setUploadError(null);
    setUploading(true);
    try {
      await onUploadCustomFont(file);
      onFontFamilyChange('custom');
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to load font file.');
    } finally {
      setUploading(false);
    }
  };

  const activeFontLabel = getFontFamilyLabel(fontFamily, customFont?.name);
  const activeLabel = `${activeFontLabel} · ${getFontSizeLabel(fontSizeLevel)}`;
  const fontOptions: ReadonlyArray<{ id: ReaderFontFamily; label: string }> = customFont
    ? [...READER_FONT_OPTIONS, { id: 'custom', label: customFont.name }]
    : READER_FONT_OPTIONS;

  return (
    <div className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          haptic.selection();
          setMenuOpen((prev) => !prev);
        }}
        className={
          triggerClassName ??
          'inline-flex items-center justify-center gap-1.5 h-8 px-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer'
        }
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Typography (${activeLabel})`}
        title={`Font & Size (${activeLabel})`}
      >
        <span className={`${getFontFamilyClass(fontFamily)} text-sm font-semibold leading-none`}>
          Aa
        </span>
        {!compact && (
          <span className="hidden sm:inline max-w-[84px] truncate">{activeFontLabel}</span>
        )}
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="dialog"
            aria-label="Typography settings"
            onClick={(e) => e.stopPropagation()}
            style={{ top: `${menuPos.top}px`, left: `${menuPos.left}px`, width: '260px' }}
            className="fixed z-[100] rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)] shadow-2xl p-3 space-y-3"
          >
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--app-muted)]">
              <Type className="w-3.5 h-3.5" />
              <span>Typography</span>
            </div>

            {/* Font Type */}
            <div className="space-y-1.5">
              <span className="block text-[11px] font-medium text-[var(--app-muted)]">
                Font Type
              </span>
              <div className={`grid gap-1.5 ${customFont ? 'grid-cols-2' : 'grid-cols-3'}`}>
                {fontOptions.map((opt) => {
                  const selected = opt.id === fontFamily;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        haptic.selection();
                        onFontFamilyChange(opt.id);
                      }}
                      className={`ios-press px-2 py-2 rounded-lg border text-center transition-colors min-w-0 cursor-pointer ${
                        selected
                          ? 'border-[var(--app-accent)] bg-[var(--app-accent-soft)] text-[var(--app-accent)]'
                          : 'border-[var(--app-border)] bg-[var(--app-bg)] text-[var(--app-text)] hover:bg-[var(--app-surface-2)]'
                      }`}
                    >
                      <span
                        className={`block text-sm font-medium leading-tight ${getFontFamilyClass(
                          opt.id
                        )}`}
                      >
                        Aa
                      </span>
                      <span className="block text-[11px] mt-0.5 leading-tight truncate">
                        {opt.label}
                      </span>
                    </button>
                  );
                })}
              </div>

              {onUploadCustomFont && (
                <div className="pt-1 space-y-1.5">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      void handleFilePicked(file);
                    }}
                  />
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => fileInputRef.current?.click()}
                      className="ios-press flex-1 inline-flex items-center justify-center gap-1.5 h-8 px-2.5 rounded-lg border border-dashed border-[var(--app-border)] bg-[var(--app-bg)] text-[11px] font-medium text-[var(--app-muted)] hover:text-[var(--app-text)] hover:border-[var(--app-accent)] disabled:opacity-50 cursor-pointer"
                    >
                      {uploading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Upload className="w-3.5 h-3.5" />
                      )}
                      {customFont ? 'Replace .ttf font' : 'Upload .ttf font'}
                    </button>
                    {customFont && onClearCustomFont && (
                      <button
                        type="button"
                        onClick={() => {
                          setUploadError(null);
                          if (fontFamily === 'custom') {
                            onFontFamilyChange('serif');
                          }
                          void onClearCustomFont();
                        }}
                        title="Remove custom font"
                        aria-label="Remove custom font"
                        className="ios-press inline-flex items-center justify-center w-8 h-8 rounded-lg border border-[var(--app-border)] text-red-500 hover:bg-red-500/10 shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  {uploadError && (
                    <p className="text-[11px] text-red-500 leading-snug">{uploadError}</p>
                  )}
                </div>
              )}
            </div>

            {/* Font Size */}
            <div className="space-y-1.5">
              <span className="block text-[11px] font-medium text-[var(--app-muted)]">
                Font Size
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {SIZE_OPTIONS.map((opt) => {
                  const selected = opt.id === fontSizeLevel;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        haptic.selection();
                        onFontSizeLevelChange(opt.id);
                      }}
                      className={`ios-press px-2 py-2 rounded-lg border text-center transition-colors cursor-pointer ${
                        selected
                          ? 'border-[var(--app-accent)] bg-[var(--app-accent-soft)] text-[var(--app-accent)]'
                          : 'border-[var(--app-border)] bg-[var(--app-bg)] text-[var(--app-text)] hover:bg-[var(--app-surface-2)]'
                      }`}
                    >
                      <span className="flex items-center justify-center gap-1 text-xs font-mono font-semibold leading-tight">
                        {opt.glyph}
                        {selected && <Check className="w-3 h-3 shrink-0" />}
                      </span>
                      <span className="block text-[10px] mt-0.5 leading-none opacity-80">
                        {opt.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {summaryText && (
              <div className="pt-2 border-t border-[var(--app-border)] text-[11px] font-mono tabular-nums text-[var(--app-muted)] text-center">
                {summaryText}
              </div>
            )}
          </div>,
          document.body
        )}
    </div>
  );
};
