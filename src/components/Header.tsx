import { Upload } from 'lucide-react';
import type { GalleryTab } from '../types/wallpaper';

interface HeaderProps {
  activeTab: GalleryTab;
  activeOrientation: 'all' | 'landscape' | 'portrait';
  favoritesCount: number;
  isSignedIn: boolean;
  onSelectExplore: () => void;
  onSelectOrientation: (orientation: 'landscape' | 'portrait') => void;
  onSelectFavorites: () => void;
  onSelectUploads: () => void;
  onOpenUpload: () => void;
}

export function Header({
  activeTab,
  activeOrientation,
  favoritesCount,
  isSignedIn,
  onSelectExplore,
  onSelectOrientation,
  onSelectFavorites,
  onSelectUploads,
  onOpenUpload,
}: HeaderProps) {
  const isExploreAll = activeTab === 'explore' && activeOrientation === 'all';
  const isLandscape = activeTab === 'explore' && activeOrientation === 'landscape';
  const isPortrait = activeTab === 'explore' && activeOrientation === 'portrait';

  const navLinkClass = (active: boolean) =>
    `relative py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 rounded-sm ${
      active
        ? 'text-zinc-950 dark:text-zinc-50 after:absolute after:inset-x-0 after:-bottom-1 after:h-[1.5px] after:bg-zinc-950 dark:after:bg-zinc-50'
        : 'text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100'
    }`;

  return (
    <header className="sticky top-0 z-30 h-16 bg-[#FAFAFA]/90 dark:bg-[#09090B]/90 backdrop-blur-md border-b border-zinc-200/80 dark:border-zinc-800/80">
      <div className="max-w-[1360px] mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-8">
        {/* Zone 1: Single text element wordmark */}
        <a
          href="#explore"
          onClick={(e) => {
            e.preventDefault();
            onSelectExplore();
          }}
          className="font-display text-lg font-bold tracking-tight text-zinc-950 dark:text-zinc-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 rounded-sm"
        >
          Free Walls
        </a>

        {/* Zone 2: Clean single-line text navigation links */}
        <nav
          aria-label="Primary"
          className="hidden md:flex items-center gap-7"
        >
          <button
            type="button"
            onClick={onSelectExplore}
            className={navLinkClass(isExploreAll)}
            aria-current={isExploreAll ? 'page' : undefined}
          >
            Explore
          </button>
          <button
            type="button"
            onClick={() => onSelectOrientation('landscape')}
            className={navLinkClass(isLandscape)}
            aria-current={isLandscape ? 'page' : undefined}
          >
            Landscape
          </button>
          <button
            type="button"
            onClick={() => onSelectOrientation('portrait')}
            className={navLinkClass(isPortrait)}
            aria-current={isPortrait ? 'page' : undefined}
          >
            Portrait
          </button>
          <button
            type="button"
            onClick={onSelectFavorites}
            className={navLinkClass(activeTab === 'favorites')}
            aria-current={activeTab === 'favorites' ? 'page' : undefined}
          >
            Favorites{favoritesCount > 0 ? ` (${favoritesCount})` : ''}
          </button>
          {isSignedIn && (
            <button
              type="button"
              onClick={onSelectUploads}
              className={navLinkClass(activeTab === 'uploads')}
              aria-current={activeTab === 'uploads' ? 'page' : undefined}
            >
              My Uploads
            </button>
          )}
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onOpenUpload}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 dark:focus-visible:ring-offset-[#09090B]"
          >
            <Upload className="w-4 h-4" aria-hidden="true" />
            <span>Upload Photo</span>
          </button>
        </div>
      </div>
    </header>
  );
}
