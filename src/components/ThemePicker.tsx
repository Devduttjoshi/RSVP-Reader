import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Palette, Check, ChevronDown } from 'lucide-react';
import {
  DEFAULT_CUSTOM_THEME,
  THEME_OPTIONS,
  type AppTheme,
  type CustomThemeColors,
} from '../types/library';

interface ThemePickerProps {
  theme: AppTheme;
  customTheme?: CustomThemeColors;
  onChange: (theme: AppTheme) => void;
  compact?: boolean;
  align?: 'left' | 'right';
  triggerClassName?: string;
}

export const ThemePicker: React.FC<ThemePickerProps> = ({
  theme,
  customTheme = DEFAULT_CUSTOM_THEME,
  onChange,
  compact = false,
  align = 'right',
  triggerClassName,
}) => {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  const allOptions: Array<{
    id: AppTheme;
    label: string;
    swatchBg: string;
    swatchAccent: string;
  }> = [
    ...THEME_OPTIONS.map((t) => ({
      id: t.id,
      label: t.label,
      swatchBg: t.swatchBg,
      swatchAccent: t.swatchAccent,
    })),
    {
      id: 'custom',
      label: 'Custom',
      swatchBg: customTheme.bg,
      swatchAccent: customTheme.accent,
    },
  ];

  const activeTheme = allOptions.find((item) => item.id === theme) ?? allOptions[0];

  const updatePosition = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const menuWidth = 196;
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const estimatedMenuHeight = 290;

    let left = align === 'right' ? rect.right - menuWidth : rect.left;
    left = Math.max(8, Math.min(left, viewportW - menuWidth - 8));

    let top = rect.bottom + 8;
    if (top + estimatedMenuHeight > viewportH - 8 && rect.top > estimatedMenuHeight) {
      top = Math.max(8, rect.top - estimatedMenuHeight - 8);
    }

    setMenuPos({ top: Math.round(top), left: Math.round(left) });
  }, [align]);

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
        setOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };

    const handleReposition = () => updatePosition();

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open, updatePosition]);

  return (
    <div className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        className={
          triggerClassName ??
          'inline-flex items-center justify-center gap-1.5 sm:gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)] hover:border-[var(--app-accent)] transition-colors whitespace-nowrap shrink-0 cursor-pointer'
        }
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Switch reading theme (${activeTheme.label})`}
        title={`Theme: ${activeTheme.label}`}
      >
        <span
          className="w-3.5 h-3.5 rounded-full border border-black/20 dark:border-white/25 shrink-0 flex items-center justify-center"
          style={{ backgroundColor: activeTheme.swatchBg }}
        >
          <span
            className="w-1.5 h-1.5 rounded-full"
            style={{ backgroundColor: activeTheme.swatchAccent }}
          />
        </span>
        {!compact && <span className="hidden sm:inline">{activeTheme.label}</span>}
        {!compact && <ChevronDown className="w-3.5 h-3.5 opacity-60 shrink-0" />}
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label="Theme options"
            onClick={(e) => e.stopPropagation()}
            style={{ top: `${menuPos.top}px`, left: `${menuPos.left}px`, width: '196px' }}
            className="fixed z-[100] rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)] shadow-2xl p-1.5"
          >
            <div className="px-2.5 py-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--app-muted)]">
              <Palette className="w-3 h-3" />
              <span>Theme</span>
            </div>
            {allOptions.map((option) => {
              const isSelected = option.id === theme;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    onChange(option.id);
                    setOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg text-left text-xs font-medium transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--app-accent-soft)] text-[var(--app-accent)]'
                      : 'text-[var(--app-text)] hover:bg-[var(--app-surface-2)]'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-4 h-4 rounded-full border border-black/20 dark:border-white/20 shrink-0 flex items-center justify-center"
                      style={{ backgroundColor: option.swatchBg }}
                    >
                      <span
                        className="w-1.5 h-1.5 rounded-full"
                        style={{ backgroundColor: option.swatchAccent }}
                      />
                    </span>
                    <span className="truncate">{option.label}</span>
                  </span>
                  {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </div>
  );
};
