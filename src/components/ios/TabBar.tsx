import { BarChart3, BookOpen, Heart, MessageSquareText, Settings } from 'lucide-react';
import type { AppTab } from '../../types/library';

interface TabBarProps {
  activeTab: AppTab;
  onSelect: (tab: AppTab) => void;
}

const TAB_ITEMS: ReadonlyArray<{
  id: AppTab;
  label: string;
  Icon: typeof BookOpen;
}> = [
  { id: 'library', label: 'Library', Icon: BookOpen },
  { id: 'statistics', label: 'Stats', Icon: BarChart3 },
  { id: 'reviews', label: 'Reviews', Icon: MessageSquareText },
  { id: 'shared', label: 'Favorites', Icon: Heart },
  { id: 'settings', label: 'Settings', Icon: Settings },
];

/**
 * Native-style iOS UITabBar fixed at the bottom on mobile screens (< md).
 * Uses frosted translucent material, safe-area bottom inset, and >= 44px touch targets.
 */
export function TabBar({ activeTab, onSelect }: TabBarProps) {
  return (
    <nav
      aria-label="Primary mobile navigation"
      className="md:hidden fixed inset-x-0 bottom-0 z-40 ios-glass border-t border-[var(--app-border)] pb-safe"
    >
      <div className="grid grid-cols-5 h-[54px] max-w-lg mx-auto px-1">
        {TAB_ITEMS.map(({ id, label, Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelect(id)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] rounded-xl transition-transform duration-100 active:scale-95 cursor-pointer select-none ${
                isActive ? 'text-[var(--app-accent)]' : 'text-[var(--app-muted)]'
              }`}
            >
              <Icon
                className="w-[21px] h-[21px]"
                strokeWidth={isActive ? 2.25 : 1.75}
                fill={isActive && id === 'shared' ? 'currentColor' : 'none'}
              />
              <span className="text-[10px] font-medium leading-none tracking-tight">{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
