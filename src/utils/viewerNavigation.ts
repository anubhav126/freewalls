import type { WallpaperFilterState } from '../types/wallpaper';

export interface ViewerHistorySnapshot {
  freewallsGallery?: {
    filters?: WallpaperFilterState;
    scrollY?: number;
    viewerDepth?: number;
  };
}

/**
 * Extracts a valid positive viewer stack depth from `window.history.state` so
 * closing the detail modal can unwind all related-photo hops in one step.
 */
export function getViewerCloseDepth(state: unknown): number {
  if (!state || typeof state !== 'object') return 0;
  const raw = (state as ViewerHistorySnapshot).freewallsGallery?.viewerDepth;
  return typeof raw === 'number' && Number.isInteger(raw) && raw > 0 ? raw : 0;
}

export interface BuildViewerHistoryStepParams {
  currentState: unknown;
  mode: 'none' | 'push' | 'replace';
  filters: WallpaperFilterState;
  scrollY: number;
  prevWallpaperId: string | null;
  nextWallpaperId: string | null;
  prevPhotographerUid: string | null;
  nextPhotographerUid: string | null;
}

export interface ViewerHistoryStepResult {
  nextState: ViewerHistorySnapshot;
  replaceBaseState: ViewerHistorySnapshot | null;
}

/**
 * Computes the next history state entry (and an optional gallery base state
 * snapshot before pushing the first viewer or photographer route) without
 * leaking stale profile scroll snapshots into subsequent gallery-to-viewer flows.
 */
export function buildViewerHistoryStep(
  params: BuildViewerHistoryStepParams,
): ViewerHistoryStepResult {
  const {
    currentState,
    mode,
    filters,
    scrollY,
    prevWallpaperId,
    nextWallpaperId,
    prevPhotographerUid,
    nextPhotographerUid,
  } = params;

  const safeScrollY = typeof scrollY === 'number' && Number.isFinite(scrollY) ? scrollY : 0;
  const priorDepth = getViewerCloseDepth(currentState);
  const viewerDepth = !nextWallpaperId
    ? 0
    : prevWallpaperId
      ? priorDepth > 0
        ? priorDepth + (mode === 'push' ? 1 : 0)
        : 0
      : 1;

  const openingViewerFromBase = Boolean(nextWallpaperId && !prevWallpaperId);
  const openingProfileFromGallery = Boolean(
    nextPhotographerUid && !prevPhotographerUid && !prevWallpaperId,
  );

  const replaceBaseState =
    mode === 'push' && (openingViewerFromBase || openingProfileFromGallery)
      ? {
          freewallsGallery: {
            filters,
            scrollY: safeScrollY,
            viewerDepth: 0,
          },
        }
      : null;

  const nextState: ViewerHistorySnapshot = {
    freewallsGallery: {
      filters,
      scrollY: safeScrollY,
      viewerDepth,
    },
  };

  return { nextState, replaceBaseState };
}

/**
 * Resolves the state transition when closing `WallpaperDetailModal`.
 * Unwinds history by `-depth` only for user-initiated close gestures (never
 * when navigating directly to a tag, query, photographer profile, or legal page).
 */
export function resolveViewerCloseTransition(params: {
  historyState: unknown;
  suppressHistoryUnwind: boolean;
}): { action: 'history-go'; delta: number } | { action: 'clear-selection' } {
  if (!params.suppressHistoryUnwind) {
    const depth = getViewerCloseDepth(params.historyState);
    if (depth > 0) {
      return { action: 'history-go', delta: -depth };
    }
  }
  return { action: 'clear-selection' };
}
