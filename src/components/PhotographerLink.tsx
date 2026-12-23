import type { MouseEvent, ReactNode } from 'react';
import {
  buildPhotographerProfilePath,
  isValidPhotographerUid,
} from '../utils/photographerProfile';

export interface PhotographerLinkProps {
  uploaderUid?: string | null;
  displayName?: string | null;
  onSelectPhotographer?: (uploaderUid: string) => void;
  stopPropagation?: boolean;
  className?: string;
  children?: ReactNode;
}

const DEFAULT_LINK_CLASS =
  'inline-block max-w-full truncate text-xs font-medium text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-100 hover:underline transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-zinc-950 rounded-xs';

const DEFAULT_FALLBACK_CLASS =
  'inline-block max-w-full truncate text-xs font-medium text-zinc-500 dark:text-zinc-400';

/**
 * Unified photographer credit link for cards and the detail viewer.
 * Falls back to a plain <span> when `uploaderUid` is empty or invalid.
 */
export function PhotographerLink({
  uploaderUid,
  displayName,
  onSelectPhotographer,
  stopPropagation = false,
  className,
  children,
}: PhotographerLinkProps) {
  const label = children ?? (typeof displayName === 'string' && displayName.trim() ? displayName.trim() : 'Photographer');

  if (!isValidPhotographerUid(uploaderUid)) {
    return (
      <span className={className ?? DEFAULT_FALLBACK_CLASS}>
        {label}
      </span>
    );
  }

  const normalizedUid = uploaderUid.trim();
  const href = buildPhotographerProfilePath(normalizedUid);

  const handleClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (stopPropagation) {
      e.stopPropagation();
    }
    if (
      onSelectPhotographer &&
      e.button === 0 &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.shiftKey &&
      !e.altKey
    ) {
      e.preventDefault();
      onSelectPhotographer(normalizedUid);
    }
  };

  return (
    <a
      href={href}
      onClick={handleClick}
      className={className ?? DEFAULT_LINK_CLASS}
    >
      {label}
    </a>
  );
}
