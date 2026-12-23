import { useRef } from 'react';
import { WifiOff, ImageOff, X } from 'lucide-react';
import { useAccessibleDialog } from '../utils/modalFocus';
import { resolveGalleryReturnFocusTarget } from '../utils/viewerNavigation';

export interface UnavailableWallpaperModalProps {
  status: 'not-found' | 'offline' | 'error';
  wallpaperId: string;
  retrying?: boolean;
  restoreFocusRef?: React.RefObject<HTMLElement | null>;
  onClose: () => void;
  onRetry?: () => void;
}

/**
 * Accessible recovery modal shown when a selected wallpaper URL is missing,
 * deleted, private, or temporarily unreachable while offline/failing.
 */
export function UnavailableWallpaperModal({
  status,
  wallpaperId,
  retrying = false,
  restoreFocusRef,
  onClose,
  onRetry,
}: UnavailableWallpaperModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const isOffline = status === 'offline';
  const isRecoverable = isOffline || status === 'error';

  useAccessibleDialog({
    open: true,
    onClose,
    containerRef: dialogRef,
    initialFocusRef: closeButtonRef,
    restoreFocusRef,
    fallbackFocusSelector: '#gallery-results',
    resolveFallbackFocus: (doc, canFocusEl) =>
      resolveGalleryReturnFocusTarget({
        doc,
        opener: null,
        wallpaperId,
        fallbackSelector: '#gallery-results',
        canFocusElement: canFocusEl,
      }),
  });

  const heading = isOffline
    ? 'Unable to load wallpaper offline'
    : status === 'error'
      ? 'Could not load wallpaper right now'
      : 'Wallpaper unavailable';
  const body = isOffline
    ? 'Check your internet connection and try again, or return to browse cached wallpapers.'
    : status === 'error'
      ? 'A temporary connection or server error interrupted loading this wallpaper. You can try again or browse the gallery.'
      : 'This wallpaper may have been removed or made private by the photographer.';

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="unavailable-wallpaper-title"
      tabIndex={-1}
      data-testid="unavailable-wallpaper-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm focus-visible:outline-none"
    >
      <div className="relative w-full max-w-md rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 shadow-2xl space-y-4">
        <button
          ref={closeButtonRef}
          type="button"
          onClick={onClose}
          aria-label="Close unavailable wallpaper dialog"
          className="absolute top-3.5 right-3.5 w-11 h-11 rounded-xl flex items-center justify-center text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-zinc-900 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400"
        >
          <X className="w-5 h-5" aria-hidden="true" />
        </button>

        <div className="w-11 h-11 rounded-full bg-zinc-100 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 flex items-center justify-center text-zinc-600 dark:text-zinc-300">
          {isRecoverable ? (
            <WifiOff className="w-5 h-5" aria-hidden="true" />
          ) : (
            <ImageOff className="w-5 h-5" aria-hidden="true" />
          )}
        </div>

        <div className="space-y-1.5 pr-8">
          <h2
            id="unavailable-wallpaper-title"
            className="font-display text-lg font-semibold text-zinc-950 dark:text-zinc-50"
          >
            {heading}
          </h2>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
            {body}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 px-4 py-2 rounded-xl bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-zinc-950"
          >
            Browse gallery
          </button>
          {isRecoverable && onRetry && (
            <button
              type="button"
              disabled={retrying}
              aria-busy={retrying || undefined}
              onClick={onRetry}
              className="min-h-11 px-4 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-900 disabled:opacity-60 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-zinc-950"
            >
              {retrying ? 'Retrying…' : 'Try again'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
