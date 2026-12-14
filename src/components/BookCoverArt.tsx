import { useState } from 'react';
import { BookOpen } from 'lucide-react';

interface BookCoverArtProps {
  title: string;
  author: string;
  coverUrl?: string;
  className?: string;
  compact?: boolean;
}

const CLOTH_PALETTES = [
  { bg: 'from-slate-800 via-slate-900 to-slate-950', accent: 'border-slate-600/50', text: 'text-slate-100', sub: 'text-slate-300' },
  { bg: 'from-[#1E293B] via-[#172554] to-[#0F172A]', accent: 'border-blue-300/30', text: 'text-slate-50', sub: 'text-blue-200' },
  { bg: 'from-[#1F2937] via-[#1E3A3A] to-[#0F172A]', accent: 'border-teal-200/30', text: 'text-slate-50', sub: 'text-teal-200' },
  { bg: 'from-[#27272A] via-[#3F3F46] to-[#18181B]', accent: 'border-zinc-400/30', text: 'text-zinc-50', sub: 'text-zinc-300' },
  { bg: 'from-[#1E1B4B] via-[#312E81] to-[#0F172A]', accent: 'border-indigo-300/30', text: 'text-indigo-50', sub: 'text-indigo-200' },
];

function hashString(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i++) {
    h = (h * 31 + input.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

function isSafeCoverUrl(url?: string): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (/^data:image\/(?:png|jpe?g|webp|gif|avif);base64,[a-z0-9+/=\s]+$/i.test(trimmed)) {
    return true;
  }
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function BookCoverArt({
  title,
  author,
  coverUrl,
  className = '',
  compact = false,
}: BookCoverArtProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const safeCover = isSafeCoverUrl(coverUrl) ? coverUrl!.trim() : '';
  const showImage = Boolean(safeCover && failedUrl !== safeCover);
  const palette = CLOTH_PALETTES[hashString(title || 'book') % CLOTH_PALETTES.length];

  if (showImage) {
    return (
      <div className={`relative w-full aspect-[3/4] overflow-hidden bg-[var(--app-surface-2)] ${className}`}>
        <img
          src={safeCover}
          alt={`Cover artwork for ${title} by ${author}`}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setFailedUrl(safeCover)}
          className="w-full h-full object-cover block"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-2.5 bg-gradient-to-r from-black/25 via-black/5 to-transparent"
        />
      </div>
    );
  }

  if (compact) {
    return (
      <div
        className={`relative w-full aspect-[3/4] overflow-hidden bg-gradient-to-br ${palette.bg} p-1.5 flex flex-col items-center justify-center select-none ${className}`}
      >
        <BookOpen className={`w-3.5 h-3.5 ${palette.sub} opacity-80`} />
      </div>
    );
  }

  return (
    <div
      className={`relative w-full aspect-[3/4] overflow-hidden bg-gradient-to-br ${palette.bg} p-4 flex flex-col justify-between select-none ${className}`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 w-2.5 bg-gradient-to-r from-black/35 via-white/10 to-transparent"
      />
      <div className={`border ${palette.accent} h-full w-full p-3.5 flex flex-col justify-between overflow-hidden`}>
        <div className="flex items-center justify-start opacity-75">
          <BookOpen className={`w-4 h-4 ${palette.sub}`} />
        </div>
        <div className="my-auto py-2">
          <p className={`font-serif text-sm sm:text-base font-semibold leading-snug line-clamp-4 break-words ${palette.text}`}>
            {title}
          </p>
        </div>
        <div className="pt-2 border-t border-white/10">
          <p className={`text-[11px] truncate ${palette.sub}`}>{author}</p>
        </div>
      </div>
    </div>
  );
}
