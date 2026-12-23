import type { WallpaperItem } from '../types/wallpaper';
import { getWallpaperPreviewUrl } from '../utils/wallpaperUrls';

export interface RelatedWallpapersSectionProps {
  items: readonly WallpaperItem[];
  onSelectWallpaper: (wallpaper: WallpaperItem) => void;
}

/**
 * Compact related photographs panel for the wallpaper detail modal.
 * Calls `onSelectWallpaper` via button elements so the modal swaps the active
 * item instead of stacking nested dialogs.
 */
export function RelatedWallpapersSection({
  items,
  onSelectWallpaper,
}: RelatedWallpapersSectionProps) {
  if (!Array.isArray(items) || items.length === 0) {
    return null;
  }

  return (
    <section aria-label="Related photographs" className="space-y-2.5">
      <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-200 tracking-wide">
        Related photographs
      </h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {items.map((item) => {
          const previewUrl = getWallpaperPreviewUrl(item);
          const title = item.title?.trim() || 'Untitled photograph';
          const photographer = item.uploaderName?.trim() || 'Photographer';

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectWallpaper(item)}
              className="group flex items-center gap-2.5 w-full text-left rounded-xl p-1.5 bg-zinc-50 dark:bg-zinc-900/70 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 border border-zinc-200/80 dark:border-zinc-800/80 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-[#111114]"
            >
              <div className="relative w-14 h-10 shrink-0 rounded-lg overflow-hidden bg-zinc-200 dark:bg-zinc-800">
                {previewUrl ? (
                  <img
                    src={previewUrl}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                ) : null}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
                  {title}
                </p>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                  {photographer}
                </p>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
