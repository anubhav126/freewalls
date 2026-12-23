import { ArrowUp } from 'lucide-react';

export interface SkipToGalleryLinkProps {
  targetId?: string;
}

export interface BackToTopBottomOptions {
  hasNotice: boolean;
  footerVisible: boolean;
}

export interface BackToTopButtonProps {
  show: boolean;
  hasNotice: boolean;
  footerVisible: boolean;
  onClick: () => void;
}

/**
 * Visually hidden skip link revealed on keyboard focus to jump past the hero
 * and filter controls directly to the gallery results region.
 */
export function SkipToGalleryLink({ targetId = 'gallery-results' }: SkipToGalleryLinkProps) {
  const resolvedTargetId =
    typeof targetId === 'string' && targetId.trim().length > 0
      ? targetId.trim()
      : 'gallery-results';

  return (
    <a
      href={`#${resolvedTargetId}`}
      onClick={() => {
        if (typeof document !== 'undefined') {
          document.getElementById(resolvedTargetId)?.focus();
        }
      }}
      className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-4 focus:py-2.5 focus:rounded-lg focus:bg-zinc-950 focus:text-white dark:focus:bg-zinc-100 dark:focus:text-zinc-950 focus:text-sm focus:font-semibold focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-blue-600 dark:focus:ring-blue-400"
    >
      Skip to gallery
    </a>
  );
}

/**
 * Computes the fixed bottom offset class for the back-to-top button so it
 * clears the status toast and/or visible footer legal links.
 */
export function computeBackToTopBottomClass(options: BackToTopBottomOptions): string {
  const hasNotice = Boolean(options?.hasNotice);
  const footerVisible = Boolean(options?.footerVisible);

  if (footerVisible && hasNotice) {
    return 'bottom-28 sm:bottom-24';
  }
  if (footerVisible) {
    return 'bottom-24 sm:bottom-20';
  }
  if (hasNotice) {
    return 'bottom-16';
  }
  return 'bottom-5';
}

/**
 * Accessible floating scroll-to-top button with a 44x44px tap target and
 * dynamic clearance above status toasts and the page footer.
 */
export function BackToTopButton({
  show,
  hasNotice,
  footerVisible,
  onClick,
}: BackToTopButtonProps) {
  if (!show) {
    return null;
  }

  const bottomClass = computeBackToTopBottomClass({ hasNotice, footerVisible });

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Scroll to top"
      className={`fixed right-5 z-30 w-11 h-11 rounded-full flex items-center justify-center bg-white/90 dark:bg-[#111114]/90 backdrop-blur-md border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-100 shadow-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 ${bottomClass}`}
    >
      <ArrowUp className="w-4 h-4" aria-hidden="true" />
    </button>
  );
}
