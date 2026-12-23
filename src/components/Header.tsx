import type { User } from 'firebase/auth';
import { LogIn, LogOut, Moon, Sun, Upload } from 'lucide-react';
import type { GalleryTab } from '../types/wallpaper';
import { BrandLogo } from './BrandLogo';

export interface HeaderProps {
  activeTab: GalleryTab;
  activeOrientation: 'all' | 'landscape' | 'portrait';
  isSignedIn: boolean;
  user?: User | null;
  authLoading?: boolean;
  isDark?: boolean;
  onSelectExplore: () => void;
  onSelectOrientation: (orientation: 'landscape' | 'portrait') => void;
  onSelectFavorites: () => void;
  onSelectUploads: () => void;
  onOpenUpload: () => void;
  onSignIn?: () => void;
  onSignOut?: () => void;
  onToggleTheme?: () => void;
}

export function Header({
  activeTab,
  activeOrientation,
  isSignedIn,
  user = null,
  authLoading = false,
  isDark = false,
  onSelectExplore,
  onSelectOrientation,
  onSelectFavorites,
  onSelectUploads,
  onOpenUpload,
  onSignIn,
  onSignOut,
  onToggleTheme,
}: HeaderProps) {
  const signedIn = Boolean(user) || isSignedIn;
  const isExploreAll = activeTab === 'explore' && activeOrientation === 'all';
  const isLandscape = activeTab === 'explore' && activeOrientation === 'landscape';
  const isPortrait = activeTab === 'explore' && activeOrientation === 'portrait';
  const displayName = user?.displayName?.trim() || 'Photographer';
  const avatarInitial = displayName.charAt(0).toUpperCase();

  const navLinkClass = (active: boolean) =>
    `relative inline-flex items-center min-h-[44px] md:min-h-[40px] px-2 md:px-0.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 rounded-sm ${
      active
        ? 'text-zinc-950 dark:text-zinc-50 after:absolute after:inset-x-2 md:after:inset-x-0 after:bottom-1.5 after:h-[1.5px] after:bg-zinc-950 dark:after:bg-zinc-50'
        : 'text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100'
    }`;

  return (
    <header className="sticky top-0 z-30 min-h-16 bg-[#FAFAFA]/90 dark:bg-[#09090B]/90 backdrop-blur-md border-b border-zinc-200/80 dark:border-zinc-800/80">
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-1.5 sm:py-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        {/* Zone 1: Brand mark + wordmark */}
        <a
          href="/"
          onClick={(e) => {
            if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
              e.preventDefault();
              onSelectExplore();
              if (typeof window !== 'undefined') {
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }
            }
          }}
          className="order-1 inline-flex items-center gap-2.5 min-h-[44px] font-display text-lg font-bold tracking-tight text-zinc-950 dark:text-zinc-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 rounded-sm"
        >
          <BrandLogo size={32} />
          <span>Free Walls</span>
        </a>

        {/* Zone 2: Primary navigation (single row on md+, compact one-tap strip on mobile) */}
        <nav
          aria-label="Primary"
          className="order-3 w-full md:order-2 md:w-auto flex items-center gap-1 sm:gap-2 md:gap-6 overflow-x-auto border-t border-zinc-200/70 dark:border-zinc-800/70 md:border-t-0 pt-1 md:pt-0"
        >
          <a
            href="/"
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                e.preventDefault();
                onSelectExplore();
              }
            }}
            className={navLinkClass(isExploreAll)}
            aria-current={isExploreAll ? 'page' : undefined}
          >
            Explore
          </a>
          <a
            href="/desktop"
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                e.preventDefault();
                onSelectOrientation('landscape');
              }
            }}
            className={navLinkClass(isLandscape)}
            aria-current={isLandscape ? 'page' : undefined}
          >
            Desktop
          </a>
          <a
            href="/phone"
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                e.preventDefault();
                onSelectOrientation('portrait');
              }
            }}
            className={navLinkClass(isPortrait)}
            aria-current={isPortrait ? 'page' : undefined}
          >
            Phone
          </a>
          <button
            type="button"
            onClick={onSelectFavorites}
            className={navLinkClass(activeTab === 'favorites')}
            aria-current={activeTab === 'favorites' ? 'page' : undefined}
          >
            Favorites
          </button>
          {signedIn && (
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

        {/* Zone 3: Theme toggle, Account auth, and Upload CTA */}
        <div className="order-2 md:order-3 flex flex-wrap items-center gap-2 shrink-0">
          {onToggleTheme && (
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-pressed={isDark}
              className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] px-2.5 text-sm font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111114] text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400"
            >
              {isDark ? (
                <Sun className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          )}

          {signedIn ? (
            (user || onSignOut) && (
              <div className="inline-flex items-center gap-2 min-h-[44px] pl-2 pr-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111114]">
                {user?.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={displayName}
                    referrerPolicy="no-referrer"
                    className="w-6 h-6 rounded-full object-cover shrink-0"
                  />
                ) : (
                  <span className="w-6 h-6 rounded-full bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-semibold flex items-center justify-center shrink-0">
                    {avatarInitial}
                  </span>
                )}
                <span className="hidden lg:inline text-sm font-medium text-zinc-900 dark:text-zinc-100 max-w-[110px] truncate">
                  {displayName}
                </span>
                {onSignOut && (
                  <>
                    <span aria-hidden="true" className="hidden lg:inline text-zinc-300 dark:text-zinc-700">
                      |
                    </span>
                    <button
                      type="button"
                      onClick={onSignOut}
                      aria-label="Sign out"
                      className="inline-flex items-center gap-1.5 min-h-[44px] px-2 text-xs font-medium text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 rounded-md"
                    >
                      <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                      <span className="hidden sm:inline">Sign out</span>
                    </button>
                  </>
                )}
              </div>
            )
          ) : (
            onSignIn && (
              <button
                type="button"
                onClick={onSignIn}
                disabled={authLoading}
                className="inline-flex items-center gap-2 min-h-[44px] px-3 sm:px-3.5 text-sm font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111114] text-zinc-900 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400"
              >
                <LogIn className="w-4 h-4" aria-hidden="true" />
                <span className="sm:hidden">{authLoading ? '...' : 'Sign in'}</span>
                <span className="hidden sm:inline">
                  {authLoading ? 'Signing in...' : 'Sign in with Google'}
                </span>
              </button>
            )
          )}

          <button
            type="button"
            onClick={onOpenUpload}
            className="inline-flex items-center gap-2 min-h-[44px] px-3 sm:px-4 text-sm font-medium rounded-lg bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 dark:focus-visible:ring-offset-[#09090B]"
          >
            <Upload className="w-4 h-4" aria-hidden="true" />
            <span className="sm:hidden">Upload</span>
            <span className="hidden sm:inline">Upload Photo</span>
          </button>
        </div>
      </div>
    </header>
  );
}
