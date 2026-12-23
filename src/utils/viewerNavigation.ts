import type {
  DeviceType,
  GalleryTab,
  SortOption,
  WallpaperFilterState,
} from '../types/wallpaper';
import { COLOR_TONES, type ColorToneFilter } from './paletteExtraction';
import { buildFilterPath, type ParsedRouteState } from './seo';
import { normalizeTag } from './wallpaperFilters';

const VALID_TABS = new Set<GalleryTab>(['explore', 'favorites', 'uploads']);
const VALID_ORIENTATIONS = new Set<WallpaperFilterState['orientation']>([
  'all',
  'landscape',
  'portrait',
]);
const VALID_DEVICE_TYPES = new Set<WallpaperFilterState['deviceType']>(['all', 'camera', 'phone']);
const VALID_SORT_OPTIONS = new Set<SortOption>(['newest', 'popular', 'downloads']);
const VALID_COLOR_TONES = new Set<string>(COLOR_TONES);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizePositiveCount(raw: unknown): number | undefined {
  return typeof raw === 'number' && Number.isInteger(raw) && raw > 0 ? raw : undefined;
}

function normalizeSavedScrollY(raw: unknown): number | null {
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? raw : null;
}

function normalizeColorTone(raw: unknown, fallback: ColorToneFilter): ColorToneFilter {
  if (typeof raw !== 'string') return fallback;
  const normalized = raw.trim().toLowerCase();
  return VALID_COLOR_TONES.has(normalized) ? (normalized as ColorToneFilter) : fallback;
}

function normalizeFallbackFilters(fallback: WallpaperFilterState): WallpaperFilterState {
  const colorTone = normalizeColorTone(fallback.colorTone, 'all');
  return {
    searchQuery: typeof fallback.searchQuery === 'string' ? fallback.searchQuery : '',
    deviceType: VALID_DEVICE_TYPES.has(fallback.deviceType) ? fallback.deviceType : 'all',
    orientation: VALID_ORIENTATIONS.has(fallback.orientation) ? fallback.orientation : 'all',
    selectedTag:
      typeof fallback.selectedTag === 'string'
        ? normalizeTag(fallback.selectedTag) || null
        : null,
    colorTone,
    tab: VALID_TABS.has(fallback.tab) ? fallback.tab : 'explore',
    sortBy: VALID_SORT_OPTIONS.has(fallback.sortBy) ? fallback.sortBy : 'newest',
  };
}

export interface ViewerHistorySnapshot {
  freewallsGallery?: {
    filters?: WallpaperFilterState;
    scrollY?: number;
    viewerDepth?: number;
    visibleCount?: number;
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
  visibleCount?: number;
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
    visibleCount,
    prevWallpaperId,
    nextWallpaperId,
    prevPhotographerUid,
    nextPhotographerUid,
  } = params;

  const safeScrollY =
    typeof scrollY === 'number' && Number.isFinite(scrollY) && scrollY >= 0 ? scrollY : 0;
  const safeVisibleCount = normalizePositiveCount(visibleCount);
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

  const visibleCountEntry =
    safeVisibleCount !== undefined ? { visibleCount: safeVisibleCount } : {};

  const replaceBaseState =
    mode === 'push' && (openingViewerFromBase || openingProfileFromGallery)
      ? {
          freewallsGallery: {
            filters,
            scrollY: safeScrollY,
            viewerDepth: 0,
            ...visibleCountEntry,
          },
        }
      : null;

  const nextState: ViewerHistorySnapshot = {
    freewallsGallery: {
      filters,
      scrollY: safeScrollY,
      viewerDepth,
      ...visibleCountEntry,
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

/**
 * Validates untrusted filter snapshots from `window.history.state`, falling back
 * per field so malformed or poisoned entries never corrupt gallery state.
 */
export function sanitizeSavedFilterState(
  candidate: unknown,
  fallback: WallpaperFilterState,
): WallpaperFilterState {
  const base = normalizeFallbackFilters(fallback);
  if (!isPlainRecord(candidate)) {
    return base;
  }

  let selectedTag = base.selectedTag;
  if (candidate.selectedTag === null) {
    selectedTag = null;
  } else if (typeof candidate.selectedTag === 'string') {
    if (candidate.selectedTag.trim() === '') {
      selectedTag = null;
    } else {
      const normalized = normalizeTag(candidate.selectedTag);
      selectedTag = normalized || base.selectedTag;
    }
  }

  const tab =
    typeof candidate.tab === 'string' && VALID_TABS.has(candidate.tab as GalleryTab)
      ? (candidate.tab as GalleryTab)
      : base.tab;

  const orientation =
    typeof candidate.orientation === 'string' &&
    VALID_ORIENTATIONS.has(candidate.orientation as WallpaperFilterState['orientation'])
      ? (candidate.orientation as WallpaperFilterState['orientation'])
      : base.orientation;

  const deviceType =
    typeof candidate.deviceType === 'string' &&
    VALID_DEVICE_TYPES.has(candidate.deviceType as DeviceType | 'all')
      ? (candidate.deviceType as WallpaperFilterState['deviceType'])
      : base.deviceType;

  const sortBy =
    typeof candidate.sortBy === 'string' && VALID_SORT_OPTIONS.has(candidate.sortBy as SortOption)
      ? (candidate.sortBy as SortOption)
      : base.sortBy;

  const colorTone = normalizeColorTone(candidate.colorTone, base.colorTone ?? 'all');

  const searchQuery =
    typeof candidate.searchQuery === 'string' ? candidate.searchQuery.trim() : base.searchQuery;

  return {
    searchQuery,
    deviceType,
    orientation,
    selectedTag,
    colorTone,
    tab,
    sortBy,
  };
}

/**
 * Reconciles initial URL-parsed route state with any saved `history.state`
 * gallery snapshot on initial load/reload without letting stale scroll or
 * mismatched URL edits override authoritative route params.
 */
export function mergeInitialRouteStateWithHistory(params: {
  parsed: ParsedRouteState;
  historyState: unknown;
  defaultFilters: WallpaperFilterState;
}): {
  filters: WallpaperFilterState;
  initialScrollY: number | null;
  initialVisibleCount: number | null;
} {
  const { parsed, historyState, defaultFilters } = params;
  const base = normalizeFallbackFilters(defaultFilters);
  const urlSearchQuery = typeof parsed.searchQuery === 'string' ? parsed.searchQuery.trim() : '';

  if (parsed.legalDoc || parsed.photographerUid?.trim()) {
    return {
      filters: {
        ...base,
        tab: 'explore',
        orientation: parsed.orientation,
        selectedTag: parsed.selectedTag,
        searchQuery: urlSearchQuery,
        colorTone: parsed.colorTone ?? base.colorTone ?? 'all',
      },
      initialScrollY: null,
      initialVisibleCount: null,
    };
  }

  const urlColorTone: ColorToneFilter = parsed.colorTone ?? 'all';
  const urlFilters: WallpaperFilterState = {
    ...base,
    tab: 'explore',
    orientation: parsed.orientation,
    selectedTag: parsed.selectedTag,
    searchQuery: urlSearchQuery,
    colorTone: urlColorTone,
  };

  const rawGallery =
    isPlainRecord(historyState) && isPlainRecord(historyState.freewallsGallery)
      ? historyState.freewallsGallery
      : null;
  if (!rawGallery || !isPlainRecord(rawGallery.filters)) {
    return {
      filters: urlFilters,
      initialScrollY: null,
      initialVisibleCount: null,
    };
  }

  const savedFilters = sanitizeSavedFilterState(rawGallery.filters, base);
  const savedScrollY = normalizeSavedScrollY(rawGallery.scrollY);
  const savedVisibleCount = normalizePositiveCount(rawGallery.visibleCount) ?? null;

  if (parsed.wallpaperId?.trim()) {
    return {
      filters: {
        ...savedFilters,
        searchQuery: urlSearchQuery || savedFilters.searchQuery,
        colorTone:
          parsed.colorTone && parsed.colorTone !== 'all'
            ? parsed.colorTone
            : savedFilters.colorTone,
      },
      initialScrollY: null,
      initialVisibleCount: savedVisibleCount,
    };
  }

  const activeExplorePath = buildFilterPath({
    tab: 'explore',
    orientation: parsed.orientation,
    selectedTag: parsed.selectedTag,
  });
  const isBareHomeUrl =
    activeExplorePath === '/' && urlSearchQuery === '' && urlColorTone === 'all';

  const matchesNonExploreOnHome = savedFilters.tab !== 'explore' && isBareHomeUrl;
  const savedPath = buildFilterPath(savedFilters);
  const expectedPath = buildFilterPath({
    tab: savedFilters.tab === 'explore' ? 'explore' : 'favorites',
    orientation: parsed.orientation,
    selectedTag: parsed.selectedTag,
  });
  const matchesExploreUrl =
    savedFilters.tab === 'explore' &&
    savedPath === expectedPath &&
    savedFilters.searchQuery.trim() === urlSearchQuery &&
    (savedFilters.colorTone ?? 'all') === urlColorTone;

  if (!matchesNonExploreOnHome && !matchesExploreUrl) {
    return {
      filters: urlFilters,
      initialScrollY: null,
      initialVisibleCount: null,
    };
  }

  return {
    filters: {
      ...urlFilters,
      tab: isBareHomeUrl ? savedFilters.tab : 'explore',
      deviceType: savedFilters.deviceType,
      sortBy: savedFilters.sortBy,
    },
    initialScrollY: savedScrollY,
    initialVisibleCount: savedVisibleCount,
  };
}

export type WallpaperSelectionStatus =
  | 'none'
  | 'ready'
  | 'loading'
  | 'not-found'
  | 'offline'
  | 'error';

/**
 * Produces a canonical signature of active gallery filters so grid pagination
 * resets on real filter/tab changes without resetting during cache-to-live hydration.
 */
export function serializeFilterResetKey(filters: WallpaperFilterState): string {
  return [
    filters.tab,
    filters.orientation,
    filters.selectedTag ?? '',
    filters.colorTone ?? 'all',
    filters.deviceType,
    filters.sortBy,
    filters.searchQuery.trim(),
  ].join('|');
}

/**
 * Deterministic state machine for missing/vanished selected cards across
 * deep links, reloads, real-time deletions, retries, and Back/Forward transitions.
 */
export function resolveWallpaperSelectionStatus(params: {
  selectedWallpaperId: string | null;
  inFeedOrOwn: boolean;
  directPhotoId: string | null;
  directFetchState: 'idle' | 'loading' | 'loaded' | 'not-found' | 'offline' | 'error';
  publicFeedStatus: 'loading' | 'ready' | 'offline' | 'failed';
  stickyRecoveryStatus?: 'offline' | 'error' | null;
}): WallpaperSelectionStatus {
  const {
    selectedWallpaperId,
    inFeedOrOwn,
    directPhotoId,
    directFetchState,
    publicFeedStatus,
    stickyRecoveryStatus,
  } = params;

  if (!selectedWallpaperId || !selectedWallpaperId.trim()) {
    return 'none';
  }
  if (inFeedOrOwn || directPhotoId === selectedWallpaperId) {
    return 'ready';
  }
  if (directFetchState === 'error') {
    return 'error';
  }
  if (directFetchState === 'offline') {
    return 'offline';
  }
  if (
    directFetchState === 'loading' &&
    (stickyRecoveryStatus === 'offline' || stickyRecoveryStatus === 'error')
  ) {
    return stickyRecoveryStatus;
  }
  if (publicFeedStatus === 'offline' && directFetchState !== 'not-found') {
    return 'offline';
  }
  if (publicFeedStatus === 'loading' || directFetchState === 'loading') {
    return 'loading';
  }
  if (directFetchState === 'not-found') {
    return 'not-found';
  }
  return 'loading';
}

/**
 * Resolves close behavior when an open `/wallpaper/:id` entry is unavailable,
 * avoiding Back-button traps on direct entry (`depth === 0`).
 */
export function resolveUnavailableCloseAction(params: {
  historyState: unknown;
}): { action: 'history-go'; delta: number } | { action: 'replace-gallery' } {
  const depth = getViewerCloseDepth(params.historyState);
  if (depth > 0) {
    return { action: 'history-go', delta: -depth };
  }
  return { action: 'replace-gallery' };
}

function escapeCssAttributeValue(value: string): string {
  let escaped = '';
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    if (code === 0) {
      escaped += '\\fffd ';
    } else if (code <= 0x1f || code === 0x7f) {
      escaped += `\\${code.toString(16)} `;
    } else if (ch === '\\' || ch === '"' || ch === '[' || ch === ']') {
      escaped += `\\${ch}`;
    } else {
      escaped += ch;
    }
  }
  return escaped;
}

function safeQuerySelector(
  doc: Pick<Document, 'querySelector'>,
  selector: string,
): HTMLElement | null {
  try {
    return doc.querySelector<HTMLElement>(selector);
  } catch {
    return null;
  }
}

/**
 * Resolves the focus return target when exiting the wallpaper detail view:
 * connected opener -> card trigger by wallpaperId -> gallery fallback container.
 */
export function resolveGalleryReturnFocusTarget(params: {
  doc: Pick<Document, 'querySelector'> | null | undefined;
  opener: HTMLElement | null | undefined;
  wallpaperId: string | null | undefined;
  fallbackSelector?: string;
  canFocusElement: (el: HTMLElement | null | undefined) => boolean;
}): HTMLElement | null {
  const { doc, opener, wallpaperId, fallbackSelector, canFocusElement } = params;

  if (canFocusElement(opener)) {
    return opener ?? null;
  }
  if (!doc) {
    return null;
  }

  if (typeof wallpaperId === 'string' && wallpaperId.trim().length > 0) {
    const trigger = safeQuerySelector(
      doc,
      `[data-wallpaper-trigger="${escapeCssAttributeValue(wallpaperId)}"]`,
    );
    if (canFocusElement(trigger)) {
      return trigger;
    }
  }

  const safeFallback =
    typeof fallbackSelector === 'string' && fallbackSelector.trim().length > 0
      ? fallbackSelector.trim()
      : '#gallery-results';
  const fallback = safeQuerySelector(doc, safeFallback);
  return canFocusElement(fallback) ? fallback : null;
}
