import { motion } from 'motion/react';

interface ActivityRingProps {
  /** 0 to 100 */
  percent: number;
  size?: number;
  strokeWidth?: number;
  completed?: boolean;
}

/**
 * Apple Books / Apple Fitness-inspired animated SVG progress ring for daily reading goals.
 */
export function ActivityRing({
  percent,
  size = 52,
  strokeWidth = 5,
  completed = false,
}: ActivityRingProps) {
  const clamped = Math.max(0, Math.min(100, percent));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
      aria-label={`Daily goal ${clamped}% complete`}
    >
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--app-surface-2)"
          strokeWidth={strokeWidth}
        />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={completed ? '#10B981' : 'var(--app-accent)'}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={{ strokeDashoffset: circumference }}
          animate={{ strokeDashoffset: offset }}
          transition={{ type: 'spring', stiffness: 120, damping: 22 }}
        />
      </svg>
      <span className="absolute font-mono tabular-nums text-[11px] font-semibold text-[var(--app-text)]">
        {clamped}%
      </span>
    </div>
  );
}
