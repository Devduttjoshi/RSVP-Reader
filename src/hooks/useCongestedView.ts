import { useEffect, useState, type RefObject } from 'react';

/**
 * Observes a container's real width via ResizeObserver and returns true
 * whenever available width falls below `thresholdPx` (congested view).
 * Allows headers & toolbars to collapse button labels into clean icon-only controls
 * dynamically so nothing wraps awkwardly or bleeds outside the canvas.
 */
export function useCongestedView(
  ref: RefObject<HTMLElement | null>,
  thresholdPx: number
): boolean {
  const [isCongested, setIsCongested] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < thresholdPx : false
  );

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const evaluate = () => {
      const width = el.getBoundingClientRect().width;
      if (width > 0) {
        setIsCongested(width < thresholdPx);
      }
    };

    evaluate();

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', evaluate);
      return () => window.removeEventListener('resize', evaluate);
    }

    const observer = new ResizeObserver(evaluate);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, thresholdPx]);

  return isCongested;
}
