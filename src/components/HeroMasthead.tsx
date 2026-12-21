import { LogIn, LogOut, Moon, Sun } from 'lucide-react';
import type { User } from 'firebase/auth';

interface HeroMastheadProps {
  user: User | null;
  authLoading: boolean;
  authError: string | null;
  isDark: boolean;
  totalCount: number;
  orientation?: 'all' | 'landscape' | 'portrait';
  selectedTag?: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onToggleTheme: () => void;
}

export function HeroMasthead({
  user,
  authLoading,
  authError,
  isDark,
  totalCount,
  orientation = 'all',
  selectedTag = null,
  onSignIn,
  onSignOut,
  onToggleTheme,
}: HeroMastheadProps) {
  const heading = selectedTag
    ? `${selectedTag.replace(/-/g, ' ')} wallpapers, free forever.`
    : orientation === 'landscape'
      ? 'Full-resolution desktop wallpapers, free forever.'
      : orientation === 'portrait'
        ? 'Full-resolution phone wallpapers, free forever.'
        : 'Original photography for every screen, free forever.';

  const subtitle = selectedTag
    ? `Full-resolution ${selectedTag.replace(/-/g, ' ')} photography captured on cameras and smartphones, with automatic EXIF metadata and zero watermarks.`
    : orientation === 'landscape'
      ? 'Landscape and widescreen wallpapers ready for Mac, Windows, and ultrawide displays, with photographer credits and EXIF metadata.'
      : orientation === 'portrait'
        ? 'Crisp vertical photography tailored for iPhone and Android lock and home screens, shared free forever with EXIF metadata.'
        : 'Full-resolution landscape and portrait wallpapers captured on cameras and smartphones, shared with photographer credits and automatic EXIF metadata.';

  return (
    <section className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-5 sm:pt-10 sm:pb-7">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5 sm:gap-6 pb-5 sm:pb-7 border-b border-zinc-200 dark:border-zinc-800">
        <div className="max-w-2xl space-y-2.5">
          <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400 tracking-wide">
            Community wallpaper archive · Free forever · Zero watermarks · Original quality
          </p>
          <h1 className="font-display text-3xl sm:text-4xl lg:text-[44px] font-semibold tracking-tight leading-[1.1] text-zinc-950 dark:text-zinc-50 text-balance capitalize">
            {heading}
          </h1>
          <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-400 leading-relaxed max-w-xl">
            {subtitle}
          </p>
        </div>

        {/* Account & Appearance controls in workspace masthead */}
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <span className="text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums mr-1 hidden xl:inline">
            {totalCount} full-res {totalCount === 1 ? 'photo' : 'photos'}
          </span>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-pressed={isDark}
            className="inline-flex items-center gap-2 h-10 px-3.5 text-sm font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111114] text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400"
          >
            {isDark ? (
              <>
                <Sun className="w-4 h-4" aria-hidden="true" />
                <span>Light</span>
              </>
            ) : (
              <>
                <Moon className="w-4 h-4" aria-hidden="true" />
                <span>Dark</span>
              </>
            )}
          </button>

          {user ? (
            <div className="inline-flex items-center gap-3 h-10 pl-2 pr-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111114]">
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'Signed in user'}
                  referrerPolicy="no-referrer"
                  className="w-6 h-6 rounded-full object-cover"
                />
              ) : (
                <span className="w-6 h-6 rounded-full bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-semibold flex items-center justify-center">
                  {(user.displayName || 'P').charAt(0).toUpperCase()}
                </span>
              )}
              <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100 max-w-[130px] truncate">
                {user.displayName || 'Photographer'}
              </span>
              <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">
                |
              </span>
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100 transition-colors whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Sign out</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              disabled={authLoading}
              className="inline-flex items-center gap-2 h-10 px-4 text-sm font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111114] text-zinc-900 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400"
            >
              <LogIn className="w-4 h-4" aria-hidden="true" />
              <span>{authLoading ? 'Signing in...' : 'Sign in with Google'}</span>
            </button>
          )}
        </div>
      </div>

      {authError && (
        <p
          role="alert"
          className="mt-3 text-xs text-red-600 dark:text-red-400"
        >
          {authError}
        </p>
      )}
    </section>
  );
}
