import type { User } from 'firebase/auth';
import { getGallerySeoCopy, normalizeSeoTagSlug } from '../data/seoContent';

export interface HeroMastheadProps {
  user?: User | null;
  authLoading?: boolean;
  authError?: string | null;
  isDark?: boolean;
  totalCount?: number;
  orientation?: 'all' | 'landscape' | 'portrait';
  selectedTag?: string | null;
  onSignIn?: () => void;
  onSignOut?: () => void;
  onToggleTheme?: () => void;
}

export function HeroMasthead({
  authError = null,
  orientation = 'all',
  selectedTag = null,
}: HeroMastheadProps) {
  const safeOrientation =
    orientation === 'landscape' || orientation === 'portrait' ? orientation : 'all';
  const normalizedTag = normalizeSeoTagSlug(selectedTag);
  const isDefaultExplore = safeOrientation === 'all' && !normalizedTag;
  const seoCopy = getGallerySeoCopy({
    orientation: safeOrientation,
    selectedTag,
  });

  const heading = isDefaultExplore
    ? 'Free full-resolution wallpapers'
    : seoCopy.heading;
  const subtitle = isDefaultExplore
    ? 'Download original photos without watermarks.'
    : seoCopy.subheading;
  const trimmedAuthError = typeof authError === 'string' ? authError.trim() : '';

  return (
    <section className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 pt-3 pb-3 sm:pt-5 sm:pb-4">
      <div className="pb-3 sm:pb-4 border-b border-zinc-200 dark:border-zinc-800">
        <div className="max-w-2xl space-y-1.5">
          <h1 className="font-display text-2xl sm:text-3xl lg:text-4xl font-semibold tracking-tight leading-[1.15] text-zinc-950 dark:text-zinc-50 text-balance">
            {heading}
          </h1>
          <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-400 leading-snug max-w-xl">
            {subtitle}
          </p>
        </div>
      </div>

      {trimmedAuthError && (
        <p
          role="alert"
          className="mt-2.5 text-xs text-red-600 dark:text-red-400"
        >
          {trimmedAuthError}
        </p>
      )}
    </section>
  );
}
