import {
  useRef,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import {
  AlertCircle,
  ArrowDown,
  Heart,
  Loader2,
} from 'lucide-react';
import type { WallpaperItem } from '../types/wallpaper';
import {
  DOWNLOAD_VARIANT_ORDER,
  resolveNextDownloadVariant,
  type DownloadVariantDetail,
  type DownloadVariantKey,
} from '../utils/downloadDetails';

export interface DownloadVariantPanelProps {
  wallpaper: WallpaperItem;
  variants: Record<DownloadVariantKey, DownloadVariantDetail>;
  activeVariant: DownloadVariantKey;
  onSelectVariant: (variant: DownloadVariantKey) => void;
  downloading: boolean;
  downloadError: string | null;
  onDownloadOriginalClick?: (e: MouseEvent<HTMLAnchorElement>) => void;
  onDownloadVariant: (variant: DownloadVariantKey) => void;
  onRetryDownload: () => void;
  isFavorited: boolean;
  onToggleFavorite: (wallpaper: WallpaperItem) => void;
}

function getSizePrecisionBadgeClasses(
  label: DownloadVariantDetail['sizePrecisionLabel'],
): string {
  if (label === 'Exact size') {
    return 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300';
  }
  if (label === 'Est. size') {
    return 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300';
  }
  return 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400';
}

/**
 * Compact variant switcher and primary download/favorite action footer for the
 * wallpaper detail modal. Preserves FW-05 single-CTA link semantics for Original
 * downloads while exposing explicit exact-vs-estimated size details across Original,
 * JPEG copy, and R5 crop exports.
 */
export function DownloadVariantPanel({
  wallpaper,
  variants,
  activeVariant,
  onSelectVariant,
  downloading,
  downloadError,
  onDownloadOriginalClick,
  onDownloadVariant,
  onRetryDownload,
  isFavorited,
  onToggleFavorite,
}: DownloadVariantPanelProps) {
  const tabRefs = useRef<Partial<Record<DownloadVariantKey, HTMLButtonElement | null>>>({});

  const availableVariants = DOWNLOAD_VARIANT_ORDER.map((key) => variants[key]).filter(
    (detail): detail is DownloadVariantDetail => Boolean(detail && detail.available),
  );

  const requestedDetail = variants[activeVariant];
  const resolvedVariantKey: DownloadVariantKey =
    requestedDetail && requestedDetail.available
      ? activeVariant
      : variants.original?.available
        ? 'original'
        : availableVariants[0]?.variant ?? 'original';

  const active = variants[resolvedVariantKey] ?? variants.original;
  const showSwitcher = availableVariants.length >= 2;
  const isActionDisabled = downloading || !active?.available;
  const trimmedError = typeof downloadError === 'string' ? downloadError.trim() : '';

  const safeTitle = wallpaper.title?.trim() || 'wallpaper';
  const safeFavoritesCount =
    typeof wallpaper.favoritesCount === 'number' &&
    Number.isFinite(wallpaper.favoritesCount) &&
    wallpaper.favoritesCount > 0
      ? Math.floor(wallpaper.favoritesCount)
      : 0;

  const handleRadioGroupKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;

    let direction: 'prev' | 'next' | 'first' | 'last' | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      direction = 'next';
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      direction = 'prev';
    } else if (event.key === 'Home') {
      direction = 'first';
    } else if (event.key === 'End') {
      direction = 'last';
    }

    if (!direction) return;

    const nextVariant = resolveNextDownloadVariant(
      resolvedVariantKey,
      direction,
      variants,
    );
    event.preventDefault();
    if (nextVariant !== resolvedVariantKey) {
      onSelectVariant(nextVariant);
    }
    tabRefs.current[nextVariant]?.focus();
  };

  const primaryButtonClassName = `flex-1 min-w-0 inline-flex items-center justify-center gap-2 h-11 px-4 text-sm font-medium rounded-lg bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#111114]${
    isActionDisabled ? ' opacity-75 pointer-events-none' : ''
  }`;

  const primaryButtonContent = (
    <>
      {downloading ? (
        <Loader2 className="w-4 h-4 shrink-0 animate-spin" aria-hidden="true" />
      ) : (
        <ArrowDown className="w-4 h-4 shrink-0" aria-hidden="true" />
      )}
      <span className="truncate">
        {downloading
          ? resolvedVariantKey === 'original'
            ? 'Downloading…'
            : 'Preparing download…'
          : active.buttonLabel}
      </span>
    </>
  );

  return (
    <div className="space-y-2.5 min-w-0">
      {showSwitcher && (
        <div
          role="radiogroup"
          aria-label="Download variant"
          onKeyDown={handleRadioGroupKeyDown}
          className="flex items-stretch gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 min-w-0"
        >
          {availableVariants.map((detail) => {
            const isSelected = detail.variant === resolvedVariantKey;
            return (
              <button
                key={detail.variant}
                ref={(el) => {
                  tabRefs.current[detail.variant] = el;
                }}
                type="button"
                role="radio"
                aria-checked={isSelected}
                tabIndex={isSelected ? 0 : -1}
                data-variant-option={detail.variant}
                onClick={() => {
                  if (detail.variant !== resolvedVariantKey) {
                    onSelectVariant(detail.variant);
                  }
                }}
                className={`flex-1 min-w-0 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 dark:focus-visible:ring-offset-zinc-900 ${
                  isSelected
                    ? 'bg-white text-zinc-950 shadow-xs dark:bg-zinc-100 dark:text-zinc-950'
                    : 'text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100'
                }`}
              >
                {detail.tabLabel}
              </button>
            );
          })}
        </div>
      )}

      <div className="space-y-1 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs text-zinc-500 dark:text-zinc-400 min-w-0">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span
              data-testid="download-format-badge"
              className="inline-flex items-center px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-[11px] font-semibold text-zinc-800 dark:text-zinc-200 shrink-0"
            >
              {active.format}
            </span>
            <span
              data-testid="download-size-text"
              className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300 shrink-0"
            >
              {active.sizeText}
            </span>
            <span
              data-testid="download-size-precision"
              className={`inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-medium shrink-0 ${getSizePrecisionBadgeClasses(
                active.sizePrecisionLabel,
              )}`}
            >
              {active.sizePrecisionLabel}
            </span>
          </div>
          <span
            data-testid="download-dimensions"
            className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300 shrink-0"
          >
            {active.dimensions}
          </span>
        </div>

        {active.compatibilityNote && (
          <p
            data-testid="download-compatibility-note"
            className="text-[11px] leading-snug text-zinc-500 dark:text-zinc-400 break-words"
          >
            {active.compatibilityNote}
          </p>
        )}
      </div>

      {trimmedError && (
        <div
          role="alert"
          data-testid="download-error-alert"
          className="flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-xs text-red-800 dark:text-red-200 min-w-0"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle
              className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400"
              aria-hidden="true"
            />
            <span className="min-w-0 break-words">{trimmedError}</span>
          </div>
          <button
            type="button"
            disabled={downloading}
            onClick={onRetryDownload}
            className="shrink-0 px-2.5 py-1 rounded-md font-medium bg-red-600 text-white hover:bg-red-700 disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
          >
            Retry download
          </button>
        </div>
      )}

      <div className="flex items-center gap-2.5 min-w-0">
        {resolvedVariantKey === 'original' ? (
          <a
            href={active.available ? active.downloadHref : undefined}
            download={active.available ? active.downloadFilename : undefined}
            data-testid="download-original"
            aria-disabled={isActionDisabled}
            onClick={(e) => {
              if (isActionDisabled) {
                e.preventDefault();
                return;
              }
              onDownloadOriginalClick?.(e);
            }}
            className={primaryButtonClassName}
          >
            {primaryButtonContent}
          </a>
        ) : (
          <button
            type="button"
            data-testid="download-original"
            disabled={isActionDisabled}
            onClick={() => {
              if (!isActionDisabled) {
                onDownloadVariant(resolvedVariantKey);
              }
            }}
            className={primaryButtonClassName}
          >
            {primaryButtonContent}
          </button>
        )}

        <button
          type="button"
          onClick={() => onToggleFavorite(wallpaper)}
          aria-label={
            isFavorited
              ? `Remove ${safeTitle} from favorites`
              : `Favorite ${safeTitle}`
          }
          aria-pressed={isFavorited}
          className={`inline-flex items-center justify-center gap-1.5 h-11 px-4 text-sm font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
            isFavorited
              ? 'border-rose-500/40 bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'
              : 'border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800'
          }`}
        >
          <Heart
            className={`w-4 h-4 ${isFavorited ? 'fill-current' : ''}`}
            aria-hidden="true"
          />
          <span className="font-mono tabular-nums text-xs">
            {safeFavoritesCount}
          </span>
        </button>
      </div>
    </div>
  );
}
