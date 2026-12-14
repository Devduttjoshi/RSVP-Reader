import React, { useEffect } from 'react';
import { AnimatePresence, motion, useDragControls, type PanInfo } from 'motion/react';
import { IOS_SHEET_SPRING, haptic } from '../../lib/haptics';

interface SheetProps {
  isOpen: boolean;
  onClose: () => void;
  /**
   * "side"   -> iOS bottom sheet on mobile, smooth right-edge sheet on desktop (sm+)
   * "dialog" -> iOS bottom sheet on mobile, centered spring modal on desktop (sm+)
   */
  variant?: 'dialog' | 'side';
  maxWidthClassName?: string;
  ariaLabelledBy?: string;
  children: React.ReactNode;
}

/**
 * Adaptive iOS Presentation Sheet (UISheetPresentationController).
 * Mobile: rounded-top bottom sheet with centered grabber capsule and swipe-down dismissal.
 * Desktop: smooth spring side-sheet or centered dialog.
 */
export function Sheet({
  isOpen,
  onClose,
  variant = 'dialog',
  maxWidthClassName,
  ariaLabelledBy,
  children,
}: SheetProps) {
  const dragControls = useDragControls();

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose]);

  const handleDragEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (info.offset.y > 90 || info.velocity.y > 420) {
      haptic.selection();
      onClose();
    }
  };

  const isSide = variant === 'side';
  const widthClass = maxWidthClassName || (isSide ? 'sm:max-w-2xl' : 'sm:max-w-lg');

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="ios-sheet-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-labelledby={ariaLabelledBy}
          className={
            isSide
              ? 'fixed inset-0 z-50 bg-black/55 backdrop-blur-[3px] flex items-end sm:items-stretch sm:justify-end'
              : 'fixed inset-0 z-50 bg-black/55 backdrop-blur-[3px] flex items-end sm:items-center justify-center sm:p-6'
          }
        >
          <motion.div
            key="ios-sheet-surface"
            initial={isSide ? { y: 36, opacity: 0.96 } : { y: 44, opacity: 0.95, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={isSide ? { y: 36, opacity: 0 } : { y: 44, opacity: 0, scale: 0.98 }}
            transition={IOS_SHEET_SPRING}
            drag="y"
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.04, bottom: 0.4 }}
            onDragEnd={handleDragEnd}
            onClick={(e) => e.stopPropagation()}
            className={
              isSide
                ? `w-full ${widthClass} bg-[var(--app-bg)] text-[var(--app-text)] max-h-[calc(100dvh-env(safe-area-inset-top,0px)-12px)] h-[92dvh] sm:max-h-none sm:h-full sm:pt-safe rounded-t-[28px] sm:rounded-none border-t sm:border-t-0 sm:border-l border-[var(--app-border)] shadow-2xl flex flex-col overflow-hidden pb-safe`
                : `w-full ${widthClass} bg-[var(--app-surface)] text-[var(--app-text)] max-h-[calc(100dvh-env(safe-area-inset-top,0px)-16px)] sm:max-h-[90dvh] rounded-t-[28px] sm:rounded-2xl border-t sm:border border-[var(--app-border)] shadow-2xl flex flex-col overflow-hidden pb-safe`
            }
          >
            {/* Mobile iOS Grabber Handle — drag down to dismiss */}
            <div
              className="sm:hidden pt-3 pb-1.5 flex justify-center shrink-0 touch-none cursor-grab active:cursor-grabbing"
              onPointerDown={(e) => dragControls.start(e)}
              aria-hidden="true"
            >
              <div className="w-9 h-1 rounded-full bg-[var(--app-muted)]/35" />
            </div>

            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
