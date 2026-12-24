import { AlertCircle, Check, Image as ImageIcon, Loader2, Plus, X } from 'lucide-react';
import type { UploadItemStage } from '../utils/batchUpload';

export interface BatchQueueItemView {
  id: string;
  previewUrl: string | null;
  label: string;
  stage: UploadItemStage;
  hasError: boolean;
}

interface BatchUploadQueueProps {
  items: BatchQueueItemView[];
  activeId: string | null;
  maxItems: number;
  disabled: boolean;
  publishedCount: number;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
  onAddMore: () => void;
}

function describeStatus(item: BatchQueueItemView): string {
  if (item.stage === 'published') return 'published';
  if (item.stage === 'uploading') return 'uploading';
  if (item.stage === 'processing') return 'processing';
  if (item.stage === 'failed' || item.hasError) return 'needs attention';
  return 'ready';
}

export function BatchUploadQueue({
  items,
  activeId,
  maxItems,
  disabled,
  publishedCount,
  onSelect,
  onRemove,
  onAddMore,
}: BatchUploadQueueProps) {
  const canAddMore = items.length < maxItems && !disabled;

  return (
    <div data-testid="upload-queue" className="space-y-2">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-zinc-800 dark:text-zinc-200">
          Selected photos ({items.length}/{maxItems})
        </span>
        {publishedCount > 0 && (
          <span className="font-medium text-emerald-700 dark:text-emerald-400">
            {publishedCount} of {items.length} published
          </span>
        )}
      </div>

      <div
        role="group"
        aria-label="Selected wallpapers queue"
        className="flex items-center gap-2 sm:gap-2.5 overflow-x-auto pt-2 pr-2 pb-1"
      >
        {items.map((item, idx) => {
          const isActive = item.id === activeId;
          const statusText = describeStatus(item);
          const canRemove = !disabled && item.stage !== 'published';
          const showAlert = item.stage === 'failed' || (item.stage === 'idle' && item.hasError);

          return (
            <div key={item.id} className="relative shrink-0 group">
              <button
                type="button"
                aria-pressed={isActive}
                aria-label={`Photo ${idx + 1}: ${item.label}, ${statusText}`}
                onClick={() => onSelect(item.id)}
                className={`relative w-14 h-14 sm:w-[72px] sm:h-[72px] rounded-xl overflow-hidden border-2 bg-zinc-100 dark:bg-zinc-900 flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 dark:focus-visible:ring-offset-[#111114] ${
                  isActive
                    ? 'border-zinc-950 dark:border-zinc-100'
                    : showAlert
                      ? 'border-red-500/80 dark:border-red-400/80'
                      : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-400 dark:hover:border-zinc-600'
                }`}
              >
                {item.previewUrl ? (
                  <img
                    src={item.previewUrl}
                    alt=""
                    className={`w-full h-full object-cover ${
                      item.stage === 'published' ? 'opacity-75' : ''
                    }`}
                  />
                ) : (
                  <ImageIcon className="w-5 h-5 text-zinc-400 dark:text-zinc-600" aria-hidden="true" />
                )}

                <span
                  aria-hidden="true"
                  className="absolute bottom-1 left-1 px-1.5 py-0.5 text-[10px] leading-none font-mono font-medium rounded bg-black/70 text-white"
                >
                  {idx + 1}
                </span>

                {(item.stage === 'uploading' || item.stage === 'processing') && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 bg-black/45 flex items-center justify-center text-white"
                  >
                    <Loader2 className="w-4 h-4 animate-spin" />
                  </span>
                )}

                {item.stage === 'published' && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 bg-emerald-950/45 flex items-center justify-center text-white"
                  >
                    <Check className="w-5 h-5 stroke-[2.5]" />
                  </span>
                )}

                {showAlert && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-1 right-1 w-4 h-4 rounded-full bg-red-600 text-white flex items-center justify-center"
                  >
                    <AlertCircle className="w-3 h-3" />
                  </span>
                )}
              </button>

              {canRemove && (
                <button
                  type="button"
                  onClick={() => onRemove(item.id)}
                  aria-label={`Remove photo ${idx + 1}`}
                  className="absolute -top-1.5 -right-1.5 w-6 h-6 rounded-full bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950 border border-white dark:border-[#111114] shadow flex items-center justify-center hover:bg-red-600 hover:text-white dark:hover:bg-red-500 dark:hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400"
                >
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
            </div>
          );
        })}

        {canAddMore && (
          <button
            type="button"
            onClick={onAddMore}
            aria-label={`Add photo (${items.length} of ${maxItems} selected)`}
            className="shrink-0 w-14 h-14 sm:w-[72px] sm:h-[72px] rounded-xl border border-dashed border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900/50 hover:bg-zinc-100 dark:hover:bg-zinc-900 text-zinc-600 dark:text-zinc-300 flex flex-col items-center justify-center gap-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 dark:focus-visible:ring-offset-[#111114]"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span className="text-[10px] font-medium leading-none">
              {items.length}/{maxItems}
            </span>
          </button>
        )}
      </div>
    </div>
  );
}
