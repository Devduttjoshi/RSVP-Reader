import { motion } from 'motion/react';
import { IOS_SEGMENT_SPRING, haptic } from '../../lib/haptics';

export interface SegmentOption<T extends string> {
  id: T;
  label: string;
}

interface SegmentedControlProps<T extends string> {
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  layoutId: string;
  ariaLabel?: string;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
}

/**
 * iOS UISegmentedControl with sliding spring thumb and haptic selection feedback.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  layoutId,
  ariaLabel,
  size = 'md',
  fullWidth = false,
}: SegmentedControlProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`inline-flex items-center p-1 bg-[var(--app-surface-2)] border border-[var(--app-border)] rounded-[10px] overflow-x-auto max-w-full ${
        fullWidth ? 'w-full' : 'self-start'
      }`}
    >
      {options.map((option) => {
        const isSelected = option.id === value;
        return (
          <button
            key={option.id}
            type="button"
            role="tab"
            aria-selected={isSelected}
            onClick={() => {
              if (!isSelected) {
                haptic.selection();
                onChange(option.id);
              }
            }}
            className={`relative z-10 inline-flex items-center justify-center font-medium rounded-[7px] transition-colors whitespace-nowrap shrink-0 cursor-pointer select-none ${
              fullWidth ? 'flex-1' : ''
            } ${
              size === 'sm'
                ? 'px-3 py-1.5 text-xs min-h-[30px]'
                : 'px-3.5 py-1.5 text-xs min-h-[32px]'
            } ${
              isSelected
                ? 'text-[var(--app-text)]'
                : 'text-[var(--app-muted)] hover:text-[var(--app-text)]'
            }`}
          >
            {isSelected && (
              <motion.span
                layoutId={layoutId}
                transition={IOS_SEGMENT_SPRING}
                className="absolute inset-0 -z-10 rounded-[7px] bg-[var(--app-surface)] shadow-sm ring-1 ring-black/5 dark:ring-white/10"
              />
            )}
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
