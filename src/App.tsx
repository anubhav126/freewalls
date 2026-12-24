import { Suspense, lazy, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import type { WallpaperFilterState, WallpaperItem } from './types/wallpaper';
import {
  extractPopularTags,
  filterWallpapers,
} from './utils/wallpaperFilters';
import {
  buildFilterPath,
  buildSearchRouteUrl,
  parseLocationToRouteState,
  resolveHistoryNavigationMode,
  syncDocumentSeo,
} from './utils/seo';
import {
  auth,
  deleteWallpaperInFirestore,
  ensureUserProfile,
  fetchPublicWallpaperLookup,
  getWallpaperPreviewUrl,
  incrementWallpaperDownloadsInFirestore,
  mergeGuestFavoriteInFirestore,
  readFavoriteWallpaperIds,
  readOwnWallpaperFeed,
  readPublicWallpaperFeed,
  readPublicWallpaperPage,
  replaceWallpaperImageRecord,
  signInWithGoogle,
  signOutUser,
  toggleFavoriteInFirestore,
  type ArchiveCursor,
} from './lib/firebase';
import { prepareUploadPreview } from './utils/uploadPreview';
import { deleteVercelBlobImage, uploadWallpaperImage } from './lib/blobUpload';
import { deriveOrientation } from './utils/wallpaperFilters';
import {
  getReplacementCaptureMetadata,
  parseExifFromFile,
} from './utils/exifParser';
import { extractPaletteFromImageUrl } from './utils/paletteExtraction';
import {
  favoriteGalleryStatus,
  useGalleryRequest,
  type GallerySnapshot,
} from './utils/galleryLoad';
import {
  PUBLIC_ARCHIVE_PAGE_SIZE,
  appendArchivePage,
  applyInitialArchivePage,
  dedupeAndSortWallpapers,
  type ArchivePageResult,
  type ArchivePaginationState,
} from './utils/archivePagination';
import {
  executeGuestFavoriteMerge,
  formatGuestMergeNotice,
  planGuestFavoriteMerge,
  sanitizeFavoriteIdList,
  type GuestFavoritesSyncStatus,
} from './utils/guestFavoritesSync';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Header } from './components/Header';
import { HeroMasthead } from './components/HeroMasthead';
import { FilterToolbar } from './components/FilterToolbar';
import { WallpaperGrid } from './components/WallpaperGrid';
import { EditorialSection } from './components/EditorialSection';
import { BackToTopButton, SkipToGalleryLink } from './components/FooterBackToTop';
import { PhotographerProfileView } from './components/PhotographerProfileView';
import { UnavailableWallpaperModal } from './components/UnavailableWallpaperModal';
import { summarizePhotographerProfile } from './utils/photographerProfile';
import { selectRelatedWallpapers } from './utils/relatedWallpapers';
import {
  buildViewerHistoryStep,
  mergeInitialRouteStateWithHistory,
  resolveGalleryReturnFocusTarget,
  resolveUnavailableCloseAction,
  resolveViewerCloseTransition,
  resolveWallpaperSelectionStatus,
  sanitizeSavedFilterState,
  serializeFilterResetKey,
  type ViewerHistorySnapshot,
} from './utils/viewerNavigation';
import { formatGoogleSignInError } from './utils/authErrors';
import { formatPublishedNotice } from './utils/batchUpload';
import { syncThemeColorMeta } from './utils/themeColor';
import { CANONICAL_ORIGIN } from './data/seoContent';
import type { LegalDocKind } from './data/legalContent';

const LegalPage = lazy(() =>
  import('./components/LegalPage').then((m) => ({ default: m.LegalPage })),
);
const WallpaperDetailModal = lazy(() =>
  import('./components/WallpaperDetailModal').then((m) => ({ default: m.WallpaperDetailModal })),
);
const UploadModal = lazy(() =>
  import('./components/UploadModal').then((m) => ({ default: m.UploadModal })),
);

const THEME_STORAGE_KEY = 'freewalls-theme';
const GUEST_FAVORITES_STORAGE_KEY = 'freewalls-guest-favorites';
const FEED_CACHE_KEY = 'freewalls-web-feed-cache-v1';
const prefetchedPreviewUrls = new Set<string>();

const DEFAULT_FILTERS: WallpaperFilterState = {
  searchQuery: '',
  deviceType: 'all',
  orientation: 'all',
  selectedTag: null,
  colorTone: 'all',
  tab: 'explore',
  sortBy: 'newest',
};

function readInitialTheme(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.classList.contains('dark');
}

function readGuestFavorites(): string[] {
  try {
    const raw = localStorage.getItem(GUEST_FAVORITES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? sanitizeFavoriteIdList(parsed) : [];
  } catch {
    return [];
  }
}

function writeGuestFavorites(ids: readonly string[]): void {
  try {
    const clean = sanitizeFavoriteIdList(ids);
    if (clean.length === 0) {
      localStorage.removeItem(GUEST_FAVORITES_STORAGE_KEY);
    } else {
      localStorage.setItem(GUEST_FAVORITES_STORAGE_KEY, JSON.stringify(clean));
    }
  } catch {
    // ignore storage errors
  }
}

function isValidFeedItem(item: unknown): item is WallpaperItem {
  return (
    typeof item === 'object' &&
    item !== null &&
    typeof (item as WallpaperItem).id === 'string' &&
    typeof (item as WallpaperItem).title === 'string' &&
    typeof (item as WallpaperItem).imageUrl === 'string' &&
    typeof (item as WallpaperItem).uploaderName === 'string' &&
    typeof (item as WallpaperItem).deviceModel === 'string'
  );
}

function readSsrFeed(): WallpaperItem[] {
  try {
    const ssrEl =
      typeof document !== 'undefined' ? document.getElementById('__FW_DATA__') : null;
    if (ssrEl?.textContent) {
      const ssrParsed = JSON.parse(ssrEl.textContent);
      if (Array.isArray(ssrParsed) && ssrParsed.length > 0) {
        return ssrParsed.filter(isValidFeedItem).slice(0, 30);
      }
    }
  } catch {
    // ignore malformed SSR payload
  }
  return [];
}

function readInitialFeed(): WallpaperItem[] {
  const ssrItems = readSsrFeed();
  if (ssrItems.length > 0) return ssrItems;

  try {
    const raw = localStorage.getItem(FEED_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidFeedItem).slice(0, 30);
  } catch {
    return [];
  }
}

function readInitialRouteState(): {
  filters: WallpaperFilterState;
  wallpaperId: string | null;
  legalDoc: LegalDocKind | null;
  photographerUid: string | null;
  initialScrollY: number | null;
  initialVisibleCount: number | null;
} {
  if (typeof window === 'undefined') {
    return {
      filters: DEFAULT_FILTERS,
      wallpaperId: null,
      legalDoc: null,
      photographerUid: null,
      initialScrollY: null,
      initialVisibleCount: null,
    };
  }
  const parsed = parseLocationToRouteState(window.location.pathname, window.location.search);
  const merged = mergeInitialRouteStateWithHistory({
    parsed,
    historyState: window.history.state,
    defaultFilters: DEFAULT_FILTERS,
  });
  return {
    filters: merged.filters,
    wallpaperId: parsed.wallpaperId,
    legalDoc: parsed.legalDoc,
    photographerUid: parsed.photographerUid ?? null,
    initialScrollY: merged.initialScrollY,
    initialVisibleCount: merged.initialVisibleCount,
  };
}

function writeCachedFeed(items: WallpaperItem[]): void {
  try {
    localStorage.setItem(FEED_CACHE_KEY, JSON.stringify(items.slice(0, 30)));
  } catch {
    // ignore storage quota errors
  }
}

function prefetchTopPreviews(items: WallpaperItem[]): void {
  if (typeof window === 'undefined' || typeof Image === 'undefined') return;
  for (const item of items.slice(0, 6)) {
    const url = getWallpaperPreviewUrl(item);
    if (!url || prefetchedPreviewUrls.has(url)) continue;
    prefetchedPreviewUrls.add(url);
    const img = new Image();
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.src = url;
  }
}

function FreeWallsApp() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authOfferNewTab, setAuthOfferNewTab] = useState(false);

  const [isDark, setIsDark] = useState<boolean>(readInitialTheme);
  const ssrSeedRef = useRef<WallpaperItem[]>(readSsrFeed());
  const [firestoreWallpapers, setFirestoreWallpapers] = useState<WallpaperItem[]>(readInitialFeed);
  const [archivePagination, setArchivePagination] = useState<ArchivePaginationState<ArchiveCursor>>({
    items: [],
    loadedIds: new Set<string>(),
    cursor: null,
    hasMore: false,
    pagesLoaded: 0,
  });
  const archiveCursorRef = useRef<ArchiveCursor | null>(null);
  archiveCursorRef.current = archivePagination.cursor;
  const archiveHasMoreRef = useRef(false);
  archiveHasMoreRef.current = archivePagination.hasMore;
  const [loadingMoreArchive, setLoadingMoreArchive] = useState(false);
  const loadingMoreArchiveRef = useRef(false);
  const [loadMoreArchiveError, setLoadMoreArchiveError] = useState<'offline' | 'failed' | null>(null);

  const [ownWallpapers, setOwnWallpapers] = useState<WallpaperItem[]>([]);
  const [directPhoto, setDirectPhoto] = useState<WallpaperItem | null>(null);
  const [directFetchState, setDirectFetchState] = useState<
    'idle' | 'loading' | 'loaded' | 'not-found' | 'offline' | 'error'
  >('idle');
  const [lastRecoveryStatus, setLastRecoveryStatus] = useState<'offline' | 'error' | null>(null);
  const [directFetchAttempt, setDirectFetchAttempt] = useState(0);

  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(() => new Set(readGuestFavorites()));
  const [pendingGuestFavorites, setPendingGuestFavorites] = useState<string[]>(() => readGuestFavorites());
  const [favoritesSyncStatus, setFavoritesSyncStatus] = useState<GuestFavoritesSyncStatus>('guest');
  const [favoritesSyncMessage, setFavoritesSyncMessage] = useState<string | null>(null);
  const guestMergeInFlightRef = useRef(false);
  const cloudFavoriteIdsRef = useRef<string[]>([]);
  const userRef = useRef<User | null>(user);
  userRef.current = user;
  const favoriteIdsRef = useRef<Set<string>>(favoriteIds);
  favoriteIdsRef.current = favoriteIds;
  const favoriteWrites = useRef(new Map<string, { uid: string; selected: boolean }>());
  const initialRouteRef = useRef(readInitialRouteState());
  const [filters, setFilters] = useState<WallpaperFilterState>(initialRouteRef.current.filters);

  const [selectedWallpaperId, setSelectedWallpaperId] = useState<string | null>(
    initialRouteRef.current.wallpaperId,
  );
  const [legalDoc, setLegalDoc] = useState<LegalDocKind | null>(
    initialRouteRef.current.legalDoc,
  );
  const [photographerUid, setPhotographerUid] = useState<string | null>(
    initialRouteRef.current.photographerUid,
  );
  const [gridVisibleCount, setGridVisibleCount] = useState<number | undefined>(
    () => initialRouteRef.current.initialVisibleCount ?? undefined,
  );
  const [gridRestoreRevision, setGridRestoreRevision] = useState(0);
  const visibleCountRef = useRef<number>(initialRouteRef.current.initialVisibleCount ?? 18);
  const pendingRestoreScrollYRef = useRef<number | null>(initialRouteRef.current.initialScrollY);
  const filtersRef = useRef<WallpaperFilterState>(filters);
  filtersRef.current = filters;
  const legalDocRef = useRef<LegalDocKind | null>(legalDoc);
  legalDocRef.current = legalDoc;
  const photographerUidRef = useRef<string | null>(photographerUid);
  photographerUidRef.current = photographerUid;
  const skipHistoryPushRef = useRef(true);
  const replaceHistoryNextRef = useRef(false);
  const prevHistoryRouteRef = useRef<{
    pathname: string;
    wallpaperId: string | null;
    legalDoc: LegalDocKind | null;
    photographerUid: string | null;
  }>({
    pathname: buildFilterPath(
      initialRouteRef.current.filters,
      initialRouteRef.current.legalDoc,
      initialRouteRef.current.photographerUid,
    ),
    wallpaperId: initialRouteRef.current.wallpaperId,
    legalDoc: initialRouteRef.current.legalDoc,
    photographerUid: initialRouteRef.current.photographerUid,
  });
  const suppressCloseUnwindRef = useRef(false);
  const selectedWallpaperIdRef = useRef<string | null>(selectedWallpaperId);
  selectedWallpaperIdRef.current = selectedWallpaperId;
  const uploadTrigger = useRef<HTMLElement | null>(null);
  const detailTrigger = useRef<HTMLElement | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [retryWallpaper, setRetryWallpaper] = useState<WallpaperItem | null>(null);
  const [justPublished, setJustPublished] = useState<WallpaperItem | null>(null);
  const [justPublishedBatch, setJustPublishedBatch] = useState<WallpaperItem[] | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [replacingId, setReplacingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const [footerVisible, setFooterVisible] = useState(false);
  const footerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleScroll = () => {
      const next = window.scrollY > 600;
      setShowBackToTop((prev) => (prev === next ? prev : next));
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined' || !footerRef.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const isVisible = entries.some((entry) => entry.isIntersecting);
        setFooterVisible(isVisible);
      },
      { threshold: 0 },
    );
    observer.observe(footerRef.current);
    return () => observer.disconnect();
  }, []);

  const showNotice = useCallback((message: string) => {
    setNotice(message);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 3500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  // Sync dark mode class on <html> and <meta name="theme-color">
  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    syncThemeColorMeta(isDark);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [isDark]);

  // Subscribe to Firebase Auth state
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      if (userRef.current?.uid !== nextUser?.uid) {
        const localGuest = readGuestFavorites();
        setOwnWallpapers([]);
        cloudFavoriteIdsRef.current = [];
        favoriteWrites.current.clear();

        if (nextUser) {
          // Retain guest saves immediately during account loading & merge
          setPendingGuestFavorites(localGuest);
          setFavoriteIds(new Set(localGuest));
          setFavoritesSyncStatus(localGuest.length > 0 ? 'syncing' : 'loading');
          setFavoritesSyncMessage(null);
        } else {
          setPendingGuestFavorites(localGuest);
          setFavoriteIds(new Set(localGuest));
          setFavoritesSyncStatus('guest');
          setFavoritesSyncMessage(null);
        }
      }
      userRef.current = nextUser;
      setUser(nextUser);
      if (nextUser) {
        setAuthError(null);
        setAuthOfferNewTab(false);
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  const readPublicFeedAsGallerySnapshot = useCallback(
    async (): Promise<GallerySnapshot<WallpaperItem> & { page: ArchivePageResult<ArchiveCursor> }> => {
      const page = await readPublicWallpaperFeed();
      return {
        items: page.items,
        fromCache: page.fromCache,
        page,
      };
    },
    [],
  );

  const applyPublicFeed = useCallback(
    (
      _: string,
      snapshot: GallerySnapshot<WallpaperItem> & { page?: ArchivePageResult<ArchiveCursor> },
    ) => {
      const page: ArchivePageResult<ArchiveCursor> = snapshot.page ?? {
        items: snapshot.items,
        rawCount: snapshot.items.length,
        cursor: null,
        hasMore: false,
        fromCache: snapshot.fromCache,
      };
      if (!page.fromCache) {
        writeCachedFeed(page.items);
        setLoadMoreArchiveError(null);
      }
      setFirestoreWallpapers((previous) => {
        const nextState = applyInitialArchivePage(page, {
          previousItems: previous,
          ssrSeedItems: ssrSeedRef.current,
        });
        setArchivePagination(nextState);
        archiveCursorRef.current = nextState.cursor;
        archiveHasMoreRef.current = nextState.hasMore;
        return nextState.items;
      });
    },
    [],
  );
  const publicFeed = useGalleryRequest('public', readPublicFeedAsGallerySnapshot, applyPublicFeed);

  const loadMoreArchivePage = useCallback(async () => {
    if (loadingMoreArchiveRef.current || !archiveHasMoreRef.current || !archiveCursorRef.current) {
      return;
    }
    loadingMoreArchiveRef.current = true;
    setLoadingMoreArchive(true);
    setLoadMoreArchiveError(null);
    try {
      const nextPage = await readPublicWallpaperPage(
        archiveCursorRef.current,
        PUBLIC_ARCHIVE_PAGE_SIZE,
      );
      if (nextPage.fromCache && nextPage.items.length === 0) {
        setLoadMoreArchiveError('offline');
        return;
      }
      setArchivePagination((prev) => {
        const updated = appendArchivePage(prev, nextPage);
        archiveCursorRef.current = updated.cursor;
        archiveHasMoreRef.current = updated.hasMore;
        setFirestoreWallpapers((current) =>
          dedupeAndSortWallpapers([...current, ...updated.items]),
        );
        return updated;
      });
    } catch {
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      setLoadMoreArchiveError(offline ? 'offline' : 'failed');
    } finally {
      loadingMoreArchiveRef.current = false;
      setLoadingMoreArchive(false);
    }
  }, []);

  const applyOwnUploads = useCallback((uid: string, snapshot: GallerySnapshot<WallpaperItem>) => {
    if (uid !== userRef.current?.uid) return;
    setOwnWallpapers((previous) => {
      if (!snapshot.fromCache) return snapshot.items;
      const uploadsById = new Map(previous.map((photo) => [photo.id, photo]));
      for (const photo of snapshot.items) uploadsById.set(photo.id, photo);
      return dedupeAndSortWallpapers([...uploadsById.values()]);
    });
  }, []);

  const mergePendingGuestFavorites = useCallback(
    async (targetUser: User, cloudIds: string[]) => {
      if (guestMergeInFlightRef.current || userRef.current?.uid !== targetUser.uid) return;
      const localGuestIds = readGuestFavorites();
      if (localGuestIds.length === 0) {
        setPendingGuestFavorites([]);
        setFavoritesSyncStatus('synced');
        return;
      }

      guestMergeInFlightRef.current = true;
      setFavoritesSyncStatus('syncing');
      try {
        const outcome = await executeGuestFavoriteMerge({
          guestIds: localGuestIds,
          cloudIds,
          isOnline: () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
          syncOne: (wallpaperId) => mergeGuestFavoriteInFirestore(targetUser, wallpaperId),
        });
        if (userRef.current?.uid !== targetUser.uid) return;

        writeGuestFavorites(outcome.pendingRetryIds);
        setPendingGuestFavorites(outcome.pendingRetryIds);
        setFavoritesSyncStatus(outcome.status);

        const nextCloudIds = sanitizeFavoriteIdList([
          ...cloudIds,
          ...outcome.syncedNewIds,
          ...outcome.alreadyInCloudIds,
        ]);
        cloudFavoriteIdsRef.current = nextCloudIds;

        const nextIds = new Set(outcome.mergedIds);
        for (const [id, { uid: writer, selected }] of favoriteWrites.current) {
          if (writer !== targetUser.uid) continue;
          if (selected) nextIds.add(id);
          else nextIds.delete(id);
        }
        favoriteIdsRef.current = nextIds;
        setFavoriteIds(nextIds);

        if (outcome.syncedNewIds.length > 0) {
          const syncedSet = new Set(outcome.syncedNewIds);
          setFirestoreWallpapers((prev) =>
            prev.map((item) =>
              syncedSet.has(item.id)
                ? { ...item, favoritesCount: item.favoritesCount + 1 }
                : item,
            ),
          );
        }

        const message = formatGuestMergeNotice(outcome);
        setFavoritesSyncMessage(message);
        if (message) showNotice(message);
      } finally {
        guestMergeInFlightRef.current = false;
      }
    },
    [showNotice],
  );

  const applyFavorites = useCallback(
    (uid: string, snapshot: GallerySnapshot<string>) => {
      if (uid !== userRef.current?.uid) return;
      const localGuestIds = readGuestFavorites();
      cloudFavoriteIdsRef.current = sanitizeFavoriteIdList(snapshot.items);

      const planned = planGuestFavoriteMerge({
        guestIds: localGuestIds,
        cloudIds: snapshot.fromCache
          ? [...favoriteIdsRef.current, ...snapshot.items]
          : snapshot.items,
      });

      const nextIds = new Set(planned.mergedIds);
      for (const [id, { uid: writer, selected }] of favoriteWrites.current) {
        if (writer !== uid) continue;
        if (selected) nextIds.add(id);
        else nextIds.delete(id);
      }
      favoriteIdsRef.current = nextIds;
      setFavoriteIds(nextIds);

      const currentUser = userRef.current;
      if (currentUser && currentUser.uid === uid && !snapshot.fromCache) {
        if (planned.toSyncIds.length > 0) {
          void mergePendingGuestFavorites(currentUser, cloudFavoriteIdsRef.current);
        } else {
          if (localGuestIds.length > 0) {
            writeGuestFavorites([]);
          }
          setPendingGuestFavorites([]);
          setFavoritesSyncStatus('synced');
        }
      } else if (snapshot.fromCache && localGuestIds.length > 0) {
        setFavoritesSyncStatus('offline');
      }
    },
    [mergePendingGuestFavorites],
  );

  const uploadsFeed = useGalleryRequest(user?.uid ?? null, readOwnWallpaperFeed, applyOwnUploads);
  const favoritesFeed = useGalleryRequest(
    user?.uid ?? null,
    readFavoriteWallpaperIds,
    applyFavorites,
  );
  const refreshFavoriteIds = favoritesFeed.retry;

  useEffect(() => {
    if (user) void ensureUserProfile(user).catch(() => {});
  }, [user]);

  useEffect(() => {
    if (!user) return;
    if (favoritesFeed.status === 'offline' && pendingGuestFavorites.length > 0) {
      setFavoritesSyncStatus('offline');
      setFavoritesSyncMessage(
        `${pendingGuestFavorites.length} local ${pendingGuestFavorites.length === 1 ? 'favorite stays' : 'favorites stay'} on this device until you're back online.`,
      );
    } else if (favoritesFeed.status === 'failed' && pendingGuestFavorites.length > 0) {
      setFavoritesSyncStatus('partial-error');
      setFavoritesSyncMessage(
        'Could not verify cloud favorites yet. Local favorites remain available on this device.',
      );
    }
  }, [user, favoritesFeed.status, pendingGuestFavorites.length]);

  const handleRetryFavoritesSync = useCallback(() => {
    const currentUser = userRef.current;
    if (!currentUser) return;
    if (favoritesFeed.status === 'offline' || favoritesFeed.status === 'failed') {
      favoritesFeed.retry();
      return;
    }
    void mergePendingGuestFavorites(currentUser, cloudFavoriteIdsRef.current);
  }, [favoritesFeed, mergePendingGuestFavorites]);

  const handleClearGuestFavorites = useCallback(() => {
    writeGuestFavorites([]);
    setPendingGuestFavorites([]);
    if (!userRef.current) {
      const empty = new Set<string>();
      favoriteIdsRef.current = empty;
      setFavoriteIds(empty);
    }
    showNotice('Cleared local favorites from this device');
  }, [showNotice]);

  // A direct wallpaper link may point outside the limited gallery query. Keep it
  // separate so it never makes a confirmed empty catalog appear populated.
  const selectionInFeedOrOwn =
    firestoreWallpapers.some((photo) => photo.id === selectedWallpaperId) ||
    ownWallpapers.some((photo) => photo.id === selectedWallpaperId);
  useEffect(() => {
    if (!selectedWallpaperId || selectionInFeedOrOwn) {
      setDirectPhoto(null);
      setDirectFetchState(selectionInFeedOrOwn ? 'loaded' : 'idle');
      setLastRecoveryStatus(null);
      return;
    }
    let active = true;
    setDirectFetchState('loading');
    void fetchPublicWallpaperLookup(selectedWallpaperId).then((result) => {
      if (!active) return;
      if (result.status === 'found') {
        setDirectPhoto(result.wallpaper);
        setDirectFetchState('loaded');
        setLastRecoveryStatus(null);
        return;
      }
      setDirectPhoto(null);
      if (result.status === 'not-found') {
        setDirectFetchState('not-found');
        setLastRecoveryStatus(null);
        return;
      }
      setDirectFetchState(result.status);
      setLastRecoveryStatus(result.status);
    });
    return () => {
      active = false;
    };
  }, [selectedWallpaperId, selectionInFeedOrOwn, directFetchAttempt]);

  const allWallpapers = firestoreWallpapers;

  const activeFeedStatus =
    filters.tab === 'explore'
      ? publicFeed.status
      : !authReady
        ? 'loading'
        : filters.tab === 'uploads'
          ? uploadsFeed.status
          : favoriteGalleryStatus(
              publicFeed.status,
              pendingGuestFavorites.length > 0 && favoritesFeed.status !== 'loading'
                ? 'ready'
                : favoritesFeed.status,
              favoriteIds.size,
            );

  const retryActiveFeed = () => {
    if (filters.tab === 'uploads') uploadsFeed.retry();
    else if (filters.tab === 'favorites') {
      if (favoritesFeed.status === 'offline' || favoritesFeed.status === 'failed') {
        favoritesFeed.retry();
      }
      if (publicFeed.status === 'offline' || publicFeed.status === 'failed') {
        publicFeed.retry();
      }
    } else {
      publicFeed.retry();
    }
  };

  const favoritedWallpapersCount = useMemo(
    () => allWallpapers.filter((w) => favoriteIds.has(w.id)).length,
    [allWallpapers, favoriteIds],
  );

  const deferredSearchQuery = useDeferredValue(filters.searchQuery);

  const effectiveFilters = useMemo(() => {
    const base =
      filters.tab === 'favorites' && favoritedWallpapersCount === 0
        ? { ...DEFAULT_FILTERS, tab: filters.tab }
        : filters;
    return { ...base, searchQuery: deferredSearchQuery };
  }, [filters, favoritedWallpapersCount, deferredSearchQuery]);

  const popularTags = useMemo(() => extractPopularTags(allWallpapers, 14), [allWallpapers]);

  const visibleWallpapers = useMemo(() => {
    const source = filters.tab === 'uploads' ? ownWallpapers : allWallpapers;
    return filterWallpapers(source, effectiveFilters, favoriteIds, user?.uid ?? null);
  }, [allWallpapers, ownWallpapers, filters.tab, effectiveFilters, favoriteIds, user?.uid]);

  const selectedWallpaper = useMemo(
    () =>
      [...allWallpapers, ...ownWallpapers].find((w) => w.id === selectedWallpaperId) ??
      (directPhoto?.id === selectedWallpaperId ? directPhoto : null),
    [allWallpapers, ownWallpapers, selectedWallpaperId, directPhoto],
  );

  const selectionStatus = useMemo(
    () =>
      resolveWallpaperSelectionStatus({
        selectedWallpaperId,
        inFeedOrOwn: Boolean(
          selectedWallpaperId &&
            [...allWallpapers, ...ownWallpapers].some((w) => w.id === selectedWallpaperId),
        ),
        directPhotoId: directPhoto?.id ?? null,
        directFetchState,
        publicFeedStatus: publicFeed.status,
        stickyRecoveryStatus: lastRecoveryStatus,
      }),
    [
      selectedWallpaperId,
      allWallpapers,
      ownWallpapers,
      directPhoto,
      directFetchState,
      publicFeed.status,
      lastRecoveryStatus,
    ],
  );

  const relatedWallpapers = useMemo(
    () => selectRelatedWallpapers(allWallpapers, selectedWallpaper),
    [allWallpapers, selectedWallpaper],
  );

  const selectedIndex = useMemo(
    () =>
      selectedWallpaperId
        ? visibleWallpapers.findIndex((w) => w.id === selectedWallpaperId)
        : -1,
    [visibleWallpapers, selectedWallpaperId],
  );

  // Keep browser history and document SEO tags synced with active route / wallpaper modal
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = (event: PopStateEvent) => {
      skipHistoryPushRef.current = true;
      const parsed = parseLocationToRouteState(window.location.pathname, window.location.search);
      if (parsed.wallpaperId) detailTrigger.current = null;
      setSelectedWallpaperId(parsed.wallpaperId);
      setLegalDoc(parsed.legalDoc);
      setPhotographerUid(parsed.photographerUid ?? null);
      const saved = (
        event.state as {
          freewallsGallery?: {
            filters?: WallpaperFilterState;
            scrollY?: number;
            visibleCount?: number;
          };
        } | null
      )?.freewallsGallery;
      if (saved?.filters && !parsed.legalDoc && !parsed.photographerUid) {
        const sanitized = sanitizeSavedFilterState(saved.filters, DEFAULT_FILTERS);
        setFilters(
          parsed.wallpaperId
            ? sanitized
            : {
                ...sanitized,
                tab: sanitized.tab,
                orientation: parsed.orientation,
                selectedTag: parsed.selectedTag,
                searchQuery: parsed.searchQuery,
                colorTone: parsed.colorTone ?? 'all',
              },
        );
        setGridVisibleCount(
          typeof saved.visibleCount === 'number' &&
            Number.isFinite(saved.visibleCount) &&
            saved.visibleCount >= 18
            ? Math.floor(saved.visibleCount)
            : undefined,
        );
        setGridRestoreRevision((rev) => rev + 1);
        if (!parsed.wallpaperId && typeof saved.scrollY === 'number' && Number.isFinite(saved.scrollY) && saved.scrollY >= 0) {
          pendingRestoreScrollYRef.current = saved.scrollY;
        }
        return;
      }
      setGridVisibleCount(undefined);
      setGridRestoreRevision((rev) => rev + 1);
      if (!parsed.legalDoc && !parsed.photographerUid) {
        setFilters({
          ...DEFAULT_FILTERS,
          tab: 'explore',
          orientation: parsed.orientation,
          selectedTag: parsed.selectedTag,
          searchQuery: parsed.searchQuery,
          colorTone: parsed.colorTone ?? 'all',
        });
        if (!parsed.wallpaperId && typeof saved?.scrollY === 'number' && Number.isFinite(saved.scrollY) && saved.scrollY >= 0) {
          pendingRestoreScrollYRef.current = saved.scrollY;
        }
      }
    };
    const handlePageHide = () => {
      if (
        selectedWallpaperIdRef.current ||
        legalDocRef.current ||
        photographerUidRef.current
      ) {
        return;
      }
      const existing =
        typeof window.history.state === 'object' && window.history.state !== null
          ? (window.history.state as Record<string, unknown>)
          : {};
      window.history.replaceState(
        {
          ...existing,
          freewallsGallery: {
            filters: filtersRef.current,
            scrollY: window.scrollY,
            viewerDepth: 0,
            visibleCount: visibleCountRef.current,
          },
        },
        '',
      );
    };
    window.addEventListener('popstate', handlePopState);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, []);

  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      legalDoc ||
      photographerUid ||
      selectedWallpaperId ||
      pendingRestoreScrollYRef.current === null
    ) {
      return;
    }
    if (visibleWallpapers.length === 0 && activeFeedStatus === 'loading') {
      return;
    }
    const targetY = pendingRestoreScrollYRef.current;
    pendingRestoreScrollYRef.current = null;
    const raf = window.requestAnimationFrame(() => {
      window.scrollTo({ top: targetY, behavior: 'instant' });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [legalDoc, photographerUid, selectedWallpaperId, visibleWallpapers.length, activeFeedStatus]);

  const wasShowingSubpageRef = useRef(Boolean(legalDoc || photographerUid));
  useEffect(() => {
    const isShowingSubpage = Boolean(legalDoc || photographerUid);
    const leftSubpageToGallery = wasShowingSubpageRef.current && !isShowingSubpage;
    wasShowingSubpageRef.current = isShowingSubpage;
    if (!leftSubpageToGallery || selectedWallpaperId || typeof document === 'undefined') {
      return;
    }
    const raf = window.requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active && active !== document.body && active.isConnected) return;
      const target = resolveGalleryReturnFocusTarget({
        doc: document,
        opener: null,
        wallpaperId: null,
        fallbackSelector: '#gallery-results',
        canFocusElement: (el): el is HTMLElement =>
          Boolean(el && el.isConnected && el.getClientRects().length > 0),
      });
      target?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [legalDoc, photographerUid, selectedWallpaperId]);

  useEffect(() => {
    syncDocumentSeo({
      selectedWallpaper,
      filters,
      legalDoc,
      leadWallpaper: visibleWallpapers[0] ?? null,
    });

    if (typeof window === 'undefined') return;
    const nextBasePath = buildFilterPath(filters, legalDoc, photographerUid);
    const targetFullUrl = buildSearchRouteUrl({
      filters,
      legalDoc,
      selectedWallpaperId,
      photographerUid,
      currentSearch: window.location.search,
    });

    if (skipHistoryPushRef.current) {
      skipHistoryPushRef.current = false;
      prevHistoryRouteRef.current = {
        pathname: nextBasePath,
        wallpaperId: selectedWallpaperId,
        legalDoc,
        photographerUid,
      };
      if (
        window.location.search &&
        new URLSearchParams(window.location.search).has('w') &&
        selectedWallpaperId
      ) {
        window.history.replaceState(window.history.state, '', targetFullUrl);
      }
      return;
    }

    const forceReplace = replaceHistoryNextRef.current;
    replaceHistoryNextRef.current = false;

    const currentFullUrl = `${window.location.pathname.replace(/\/+$/, '') || '/'}${window.location.search}`;
    const computedMode = resolveHistoryNavigationMode({
      currentFullUrl,
      targetFullUrl,
      prevPathname: prevHistoryRouteRef.current.pathname,
      nextPathname: nextBasePath,
      prevWallpaperId: prevHistoryRouteRef.current.wallpaperId,
      nextWallpaperId: selectedWallpaperId,
      prevLegalDoc: prevHistoryRouteRef.current.legalDoc,
      nextLegalDoc: legalDoc,
    });
    const mode = forceReplace && computedMode !== 'none' ? 'replace' : computedMode;
    const previousWallpaperId = prevHistoryRouteRef.current.wallpaperId;
    const previousPhotographerUid = prevHistoryRouteRef.current.photographerUid;
    const { nextState, replaceBaseState } = buildViewerHistoryStep({
      currentState: window.history.state as ViewerHistorySnapshot | null,
      mode,
      filters,
      scrollY: window.scrollY,
      visibleCount: visibleCountRef.current,
      prevWallpaperId: previousWallpaperId,
      nextWallpaperId: selectedWallpaperId,
      prevPhotographerUid: previousPhotographerUid,
      nextPhotographerUid: photographerUid,
    });

    prevHistoryRouteRef.current = {
      pathname: nextBasePath,
      wallpaperId: selectedWallpaperId,
      legalDoc,
      photographerUid,
    };

    if (mode === 'replace') {
      window.history.replaceState(nextState, '', targetFullUrl);
    } else if (mode === 'push') {
      if (replaceBaseState) {
        window.history.replaceState(replaceBaseState, '');
      }
      window.history.pushState(nextState, '', targetFullUrl);
      if (photographerUid && !previousPhotographerUid) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
  }, [selectedWallpaper, selectedWallpaperId, legalDoc, photographerUid, filters, visibleWallpapers, allWallpapers]);

  // Only warm the gallery that actually passed the active orientation/search filters.
  useEffect(() => {
    if (!legalDoc && !selectedWallpaperId) prefetchTopPreviews(visibleWallpapers);
  }, [legalDoc, selectedWallpaperId, visibleWallpapers]);

  // Prefetch adjacent prev/next thumbnails when inspecting a wallpaper
  useEffect(() => {
    if (selectedIndex < 0) return;
    const adjacent = [
      selectedIndex > 0 ? visibleWallpapers[selectedIndex - 1] : null,
      selectedIndex < visibleWallpapers.length - 1
        ? visibleWallpapers[selectedIndex + 1]
        : null,
    ].filter((item): item is WallpaperItem => Boolean(item));
    if (adjacent.length > 0) {
      prefetchTopPreviews(adjacent);
    }
  }, [selectedIndex, visibleWallpapers]);

  const handleSignIn = async () => {
    setAuthError(null);
    setAuthOfferNewTab(false);
    setAuthLoading(true);
    try {
      const signedInUser = await signInWithGoogle();
      showNotice(`Signed in as ${signedInUser.displayName || 'Photographer'}`);
    } catch (err) {
      const formatted = formatGoogleSignInError(err);
      setAuthError(formatted.message);
      setAuthOfferNewTab(formatted.offerNewTabFallback);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
    if (filters.tab === 'uploads') {
      setFilters((prev) => ({ ...prev, tab: 'explore' }));
    }
    showNotice('Signed out');
  };

  const handleToggleFavorite = useCallback(
    async (wallpaper: WallpaperItem) => {
      const currentFavorites = favoriteIdsRef.current;
      const currentUser = userRef.current;
      if (favoriteWrites.current.has(wallpaper.id)) return;
      const currentlyFavorited = currentFavorites.has(wallpaper.id);
      const delta = currentlyFavorited ? -1 : 1;

      // Optimistic update
      const nextFavorites = new Set(currentFavorites);
      if (currentlyFavorited) {
        nextFavorites.delete(wallpaper.id);
      } else {
        nextFavorites.add(wallpaper.id);
      }
      const pending = currentUser ? { uid: currentUser.uid, selected: !currentlyFavorited } : null;
      if (pending) favoriteWrites.current.set(wallpaper.id, pending);
      favoriteIdsRef.current = nextFavorites;
      setFavoriteIds(nextFavorites);

      setFirestoreWallpapers((prev) =>
        prev.map((item) =>
          item.id === wallpaper.id
            ? { ...item, favoritesCount: Math.max(0, item.favoritesCount + delta) }
            : item,
        ),
      );
      setOwnWallpapers((prev) =>
        prev.map((item) =>
          item.id === wallpaper.id
            ? { ...item, favoritesCount: Math.max(0, item.favoritesCount + delta) }
            : item,
        ),
      );

      if (!currentUser) {
        const nextGuestList = Array.from(nextFavorites);
        writeGuestFavorites(nextGuestList);
        setPendingGuestFavorites(nextGuestList);
        showNotice(
          currentlyFavorited
            ? 'Removed from this device'
            : 'Saved on this device — sign in with Google to sync across devices',
        );
        return;
      }

      try {
        await toggleFavoriteInFirestore(currentUser, wallpaper, currentlyFavorited);
        showNotice(currentlyFavorited ? 'Removed from favorites' : 'Saved to favorites');
      } catch (err) {
        console.error('Failed to sync favorite:', err);
        // Roll back optimistic state on failure
        if (favoriteWrites.current.get(wallpaper.id) === pending) {
          const reverted = new Set(favoriteIdsRef.current);
          if (currentlyFavorited) reverted.add(wallpaper.id);
          else reverted.delete(wallpaper.id);
          favoriteIdsRef.current = reverted;
          setFavoriteIds(reverted);
        }
        setFirestoreWallpapers((prev) =>
          prev.map((item) =>
            item.id === wallpaper.id
              ? { ...item, favoritesCount: Math.max(0, item.favoritesCount - delta) }
              : item,
          ),
        );
        setOwnWallpapers((prev) =>
          prev.map((item) =>
            item.id === wallpaper.id
              ? { ...item, favoritesCount: Math.max(0, item.favoritesCount - delta) }
              : item,
          ),
        );
        showNotice('Could not update favorite right now. Please try again.');
      } finally {
        if (favoriteWrites.current.get(wallpaper.id) === pending) {
          favoriteWrites.current.delete(wallpaper.id);
          refreshFavoriteIds();
        }
      }
    },
    [showNotice, refreshFavoriteIds],
  );

  const handleTrackDownload = useCallback(
    (wallpaper: WallpaperItem) => {
      setFirestoreWallpapers((prev) =>
        prev.map((item) =>
          item.id === wallpaper.id
            ? { ...item, downloadsCount: item.downloadsCount + 1 }
            : item,
        ),
      );
      setOwnWallpapers((prev) =>
        prev.map((item) =>
          item.id === wallpaper.id
            ? { ...item, downloadsCount: item.downloadsCount + 1 }
            : item,
        ),
      );
      setDirectPhoto((photo) =>
        photo?.id === wallpaper.id
          ? { ...photo, downloadsCount: photo.downloadsCount + 1 }
          : photo,
      );
      if (userRef.current) {
        void incrementWallpaperDownloadsInFirestore(wallpaper.id).catch((err) => {
          console.error('Could not increment download count:', err);
        });
      }
      showNotice(`Downloading full-resolution "${wallpaper.title}"`);
    },
    [showNotice],
  );

  const handleDeleteWallpaper = useCallback(
    async (wallpaper: WallpaperItem) => {
      const currentUser = userRef.current;
      if (!currentUser || wallpaper.source !== 'firestore' || wallpaper.uploaderUid !== currentUser.uid) {
        return;
      }
      setDeletingId(wallpaper.id);
      try {
        await deleteWallpaperInFirestore(wallpaper.id, wallpaper.imageUrl, wallpaper.thumbnailUrl, wallpaper.previewUrl);
        setFirestoreWallpapers((prev) => {
          const next = prev.filter((item) => item.id !== wallpaper.id);
          writeCachedFeed(next);
          return next;
        });
        setOwnWallpapers((prev) => prev.filter((item) => item.id !== wallpaper.id));
        setDirectPhoto((photo) => (photo?.id === wallpaper.id ? null : photo));
        const action = resolveUnavailableCloseAction({
          historyState: typeof window !== 'undefined' ? window.history.state : null,
        });
        if (action.action === 'history-go' && typeof window !== 'undefined') {
          window.history.go(action.delta);
        } else {
          replaceHistoryNextRef.current = true;
          setSelectedWallpaperId(null);
        }
        showNotice('Wallpaper deleted');
      } catch (err) {
        console.error('Could not delete wallpaper:', err);
        showNotice('Unable to delete wallpaper. Please try again.');
      } finally {
        setDeletingId(null);
      }
    },
    [showNotice],
  );

  const handleOpenDetailOrStatus = useCallback(
    (item: WallpaperItem) => {
      if (item.status === 'processing') {
        showNotice('Processing your wallpaper...');
        return;
      }
      if (item.status === 'failed') {
        showNotice(item.processingError || 'Processing failed for this upload.');
        return;
      }
      detailTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setSelectedWallpaperId(item.id);
    },
    [showNotice],
  );

  const handleReplacePhoto = async (wallpaper: WallpaperItem, file: File) => {
    if (!user || wallpaper.source !== 'firestore' || wallpaper.uploaderUid !== user.uid) {
      return;
    }
    setReplacingId(wallpaper.id);
    try {
      const dims = await prepareUploadPreview(file);
      URL.revokeObjectURL(dims.url);
      const capture = getReplacementCaptureMetadata(await parseExifFromFile(file).catch(() => null));
      const uploaded = await uploadWallpaperImage(user, file, undefined, {
        wallpaperId: wallpaper.id,
      });
      const orientation = deriveOrientation(dims.width, dims.height);
      const palette = await extractPaletteFromImageUrl(
        uploaded.thumbnailUrl || uploaded.previewUrl || '',
      );
      const storedPalette = await replaceWallpaperImageRecord(
        wallpaper.id,
        {
          imageUrl: uploaded.imageUrl,
          thumbnailUrl: uploaded.thumbnailUrl,
          previewUrl: uploaded.previewUrl,
          width: dims.width,
          height: dims.height,
          fileSizeBytes: uploaded.fileSizeBytes,
          orientation,
        },
        wallpaper.imageUrl,
        capture,
        palette ?? undefined,
      );
      const applyReplaced = (list: WallpaperItem[]) =>
        list.map((item) =>
          item.id === wallpaper.id
            ? {
                ...item,
                imageUrl: uploaded.imageUrl,
                thumbnailUrl: uploaded.thumbnailUrl || undefined,
                previewUrl: uploaded.previewUrl || undefined,
                width: dims.width,
                height: dims.height,
                fileSizeBytes: uploaded.fileSizeBytes,
                ...capture,
                dominantColors: storedPalette.dominantColors,
                tones: storedPalette.tones,
                primaryColor: storedPalette.primaryColor,
                orientation,
                status: 'published' as const,
              }
            : item,
        );
      setFirestoreWallpapers((prev) => {
        const next = applyReplaced(prev);
        writeCachedFeed(next);
        return next;
      });
      setOwnWallpapers(applyReplaced);
      setDirectPhoto((photo) => (photo ? applyReplaced([photo])[0] : null));
      if (uploaded.imageUrl !== wallpaper.imageUrl) {
        void deleteVercelBlobImage(
          user,
          wallpaper.imageUrl,
          wallpaper.thumbnailUrl,
          wallpaper.previewUrl,
        );
      }
      showNotice('Photo replaced and location metadata stripped');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Unable to replace photo.');
    } finally {
      setReplacingId(null);
    }
  };

  const handleUploadSuccess = (newWallpaper: WallpaperItem) => {
    setFirestoreWallpapers((prev) => {
      const next = [newWallpaper, ...prev.filter((w) => w.id !== newWallpaper.id)];
      writeCachedFeed(next);
      return next;
    });
    if (newWallpaper.uploaderUid === userRef.current?.uid) {
      setOwnWallpapers((prev) => [newWallpaper, ...prev.filter((w) => w.id !== newWallpaper.id)]);
      uploadsFeed.retry();
    }
    publicFeed.retry();
    setJustPublished(newWallpaper);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleBatchUploadComplete = (published: WallpaperItem[]) => {
    if (published.length > 1) {
      setJustPublishedBatch(published);
      setJustPublished(null);
    } else if (published.length === 1) {
      setJustPublishedBatch(null);
      setJustPublished(published[0]);
    }
  };

  const updateFilters = (patch: Partial<WallpaperFilterState>) => {
    setGridVisibleCount(undefined);
    setFilters((prev) => ({ ...prev, ...patch }));
  };

  const clearFilters = useCallback(() => {
    setGridVisibleCount(undefined);
    setFilters((prev) => ({
      ...DEFAULT_FILTERS,
      tab: prev.tab,
    }));
  }, []);

  const handleVisibleCountChange = useCallback((count: number) => {
    visibleCountRef.current = count;
    if (
      typeof window === 'undefined' ||
      selectedWallpaperIdRef.current ||
      legalDocRef.current ||
      photographerUidRef.current
    ) {
      return;
    }
    const existing =
      typeof window.history.state === 'object' && window.history.state !== null
        ? (window.history.state as Record<string, unknown>)
        : {};
    window.history.replaceState(
      {
        ...existing,
        freewallsGallery: {
          filters: filtersRef.current,
          scrollY: window.scrollY,
          viewerDepth: 0,
          visibleCount: count,
        },
      },
      '',
    );
  }, []);

  const handleOpenUpload = useCallback((event?: React.MouseEvent<HTMLElement>) => {
    uploadTrigger.current = event?.currentTarget ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setRetryWallpaper(null);
    setUploadOpen(true);
  }, []);
  const handleRetryUpload = useCallback((wallpaper: WallpaperItem) => {
    uploadTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setRetryWallpaper(wallpaper);
    setUploadOpen(true);
  }, []);

  const suppressCloseUnwindOnce = useCallback(() => {
    suppressCloseUnwindRef.current = true;
    queueMicrotask(() => {
      suppressCloseUnwindRef.current = false;
    });
  }, []);

  const handleCloseViewer = useCallback(() => {
    const suppressUnwind = suppressCloseUnwindRef.current;
    suppressCloseUnwindRef.current = false;
    const transition = resolveViewerCloseTransition({
      historyState: typeof window !== 'undefined' ? window.history.state : null,
      suppressHistoryUnwind: suppressUnwind,
    });
    if (transition.action === 'history-go' && typeof window !== 'undefined') {
      window.history.go(transition.delta);
      return;
    }
    setSelectedWallpaperId(null);
  }, []);
  const handleCloseUnavailableViewer = useCallback(() => {
    const action = resolveUnavailableCloseAction({
      historyState: typeof window !== 'undefined' ? window.history.state : null,
    });
    if (action.action === 'history-go' && typeof window !== 'undefined') {
      window.history.go(action.delta);
      return;
    }
    replaceHistoryNextRef.current = true;
    setSelectedWallpaperId(null);
  }, []);
  const handleSwitchToExplore = useCallback(() => {
    pendingRestoreScrollYRef.current = null;
    setGridVisibleCount(undefined);
    setFilters(DEFAULT_FILTERS);
  }, []);
  const handleToggleFavoriteSync = useCallback(
    (item: WallpaperItem) => {
      void handleToggleFavorite(item);
    },
    [handleToggleFavorite],
  );
  const handleDeleteFailedSync = useCallback(
    (item: WallpaperItem) => {
      void handleDeleteWallpaper(item);
    },
    [handleDeleteWallpaper],
  );

  return (
    <div className="min-h-screen flex flex-col bg-[#FAFAFA] text-[#111113] dark:bg-[#09090B] dark:text-[#F4F4F5] transition-colors duration-200">
      <SkipToGalleryLink targetId="gallery-results" />
      <Header
        activeTab={filters.tab}
        activeOrientation={filters.orientation}
        isSignedIn={Boolean(user)}
        user={user}
        authLoading={authLoading}
        isDark={isDark}
        onSelectExplore={() => {
          pendingRestoreScrollYRef.current = null;
          setGridVisibleCount(undefined);
          setLegalDoc(null);
          setPhotographerUid(null);
          setFilters((prev) => ({
            ...prev,
            tab: 'explore',
            orientation: 'all',
            selectedTag: null,
          }));
        }}
        onSelectOrientation={(orientation) => {
          pendingRestoreScrollYRef.current = null;
          setGridVisibleCount(undefined);
          setLegalDoc(null);
          setPhotographerUid(null);
          setFilters((prev) => ({
            ...prev,
            tab: 'explore',
            orientation,
            selectedTag: null,
          }));
        }}
        onSelectFavorites={() => {
          pendingRestoreScrollYRef.current = null;
          setGridVisibleCount(undefined);
          setLegalDoc(null);
          setPhotographerUid(null);
          setFilters((prev) => ({ ...prev, tab: 'favorites' }));
        }}
        onSelectUploads={() => {
          pendingRestoreScrollYRef.current = null;
          setGridVisibleCount(undefined);
          setLegalDoc(null);
          setPhotographerUid(null);
          setFilters((prev) => ({ ...prev, tab: 'uploads' }));
        }}
        onOpenUpload={handleOpenUpload}
        onSignIn={() => void handleSignIn()}
        onSignOut={() => void handleSignOut()}
        onToggleTheme={() => setIsDark((prev) => !prev)}
      />

      <main className="flex-1">
        {(justPublishedBatch || justPublished) && (
          <div className="mx-auto flex max-w-[1360px] flex-wrap items-center gap-3 px-4 sm:px-6 lg:px-8 py-3 text-sm">
            <span role="status">
              {formatPublishedNotice(
                justPublishedBatch ?? (justPublished ? [justPublished] : []),
              )}
            </span>
            {!justPublishedBatch && justPublished && (
              <a
                className="underline font-medium"
                href={`/wallpaper/${encodeURIComponent(justPublished.id)}`}
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                    e.preventDefault();
                    setJustPublished(null);
                    setSelectedWallpaperId(justPublished.id);
                  }
                }}
              >
                View photo
              </a>
            )}
            {justPublishedBatch && justPublishedBatch.length > 1 && user && (
              <button
                className="underline font-medium min-h-11 px-1"
                type="button"
                onClick={() => {
                  setJustPublishedBatch(null);
                  setLegalDoc(null);
                  setPhotographerUid(null);
                  setFilters((prev) => ({ ...prev, tab: 'uploads' }));
                }}
              >
                View my uploads
              </button>
            )}
            <button
              className="min-h-11 px-2 text-zinc-600 dark:text-zinc-400 hover:underline"
              type="button"
              onClick={() => {
                setJustPublished(null);
                setJustPublishedBatch(null);
              }}
            >
              Dismiss
            </button>
          </div>
        )}
        {legalDoc ? (
          <Suspense fallback={null}>
            <LegalPage
              kind={legalDoc}
              onNavigateHome={() => {
                setLegalDoc(null);
                setPhotographerUid(null);
                setFilters(DEFAULT_FILTERS);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onNavigateDoc={(nextKind) => {
                setLegalDoc(nextKind);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          </Suspense>
        ) : photographerUid ? (
          <PhotographerProfileView
            profile={summarizePhotographerProfile(allWallpapers, photographerUid)}
            favoriteIds={favoriteIds}
            onBackToGallery={() => {
              setPhotographerUid(null);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onOpenDetail={handleOpenDetailOrStatus}
            onToggleFavorite={handleToggleFavoriteSync}
            onTrackDownload={handleTrackDownload}
          />
        ) : (
          <>
            <HeroMasthead
              authError={authError}
              authOfferNewTab={authOfferNewTab}
              orientation={filters.tab === 'explore' ? filters.orientation : 'all'}
              selectedTag={filters.tab === 'explore' ? filters.selectedTag : null}
            />

            <FilterToolbar
              filters={filters}
              popularTags={popularTags}
              resultCount={visibleWallpapers.length}
              favoritesCount={favoritedWallpapersCount}
              hasMoreArchive={filters.tab === 'explore' && archivePagination.hasMore}
              loadedArchiveCount={allWallpapers.length}
              favoritesSyncStatus={user ? favoritesSyncStatus : 'guest'}
              pendingGuestFavoritesCount={pendingGuestFavorites.length}
              favoritesSyncMessage={favoritesSyncMessage}
              myUploads={ownWallpapers}
              isSignedIn={Boolean(user)}
              onChangeFilters={updateFilters}
              onClearFilters={clearFilters}
              onOpenUpload={handleOpenUpload}
              onSignIn={() => void handleSignIn()}
              onRetryFavoritesSync={handleRetryFavoritesSync}
              onClearGuestFavorites={handleClearGuestFavorites}
            />

            <WallpaperGrid
              wallpapers={visibleWallpapers}
              totalCount={
                filters.tab === 'uploads'
                  ? ownWallpapers.length
                  : filters.tab === 'favorites'
                    ? favoritedWallpapersCount
                    : allWallpapers.length
              }
              hasMoreArchive={filters.tab === 'explore' && archivePagination.hasMore}
              loadingMoreArchive={loadingMoreArchive}
              loadMoreArchiveError={loadMoreArchiveError}
              onLoadMoreArchive={() => void loadMoreArchivePage()}
              onRetryLoadMoreArchive={() => void loadMoreArchivePage()}
              hasSavedFavorites={favoriteIds.size > 0}
              loading={false}
              loadStatus={activeFeedStatus}
              onRetryLoad={retryActiveFeed}
              activeTab={filters.tab}
              filterKey={serializeFilterResetKey(filters)}
              restoreRevision={gridRestoreRevision}
              favoriteIds={favoriteIds}
              initialVisibleCount={gridVisibleCount}
              onVisibleCountChange={handleVisibleCountChange}
              onOpenDetail={handleOpenDetailOrStatus}
              onToggleFavorite={handleToggleFavoriteSync}
              onTrackDownload={handleTrackDownload}
              onDeleteFailed={handleDeleteFailedSync}
              onRetryFailed={handleRetryUpload}
              onSelectPhotographer={(uid) => {
                setLegalDoc(null);
                setSelectedWallpaperId(null);
                setPhotographerUid(uid);
              }}
              onClearFilters={clearFilters}
              onOpenUpload={handleOpenUpload}
              onSwitchToExplore={handleSwitchToExplore}
            />

            {filters.tab === 'explore' && (
              <EditorialSection
                onSelectOrientation={(orientation) => {
                  pendingRestoreScrollYRef.current = null;
                  setGridVisibleCount(undefined);
                  setFilters((prev) => ({
                    ...prev,
                    tab: 'explore',
                    orientation,
                    selectedTag: null,
                  }));
                }}
                onCopySiteLink={() => {
                  if (
                    typeof navigator !== 'undefined' &&
                    typeof navigator.clipboard?.writeText === 'function'
                  ) {
                    void navigator.clipboard
                      .writeText(`${CANONICAL_ORIGIN}/`)
                      .then(() => showNotice('Gallery link copied to clipboard'))
                      .catch(() => showNotice(`${CANONICAL_ORIGIN}/`));
                  } else {
                    showNotice(`${CANONICAL_ORIGIN}/`);
                  }
                }}
              />
            )}
          </>
        )}
      </main>

      <footer ref={footerRef} className="border-t border-zinc-200 dark:border-zinc-800 py-8 mt-auto">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-zinc-500 dark:text-zinc-400">
          <div className="flex items-center gap-2">
            <span className="font-display font-semibold text-zinc-900 dark:text-zinc-100">
              Free Walls
            </span>
            <span aria-hidden="true">·</span>
            <span>Free forever for every photographer and screen.</span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
            <span>No paywalls · No watermarks · Original full-resolution downloads</span>
            <nav aria-label="Legal" className="inline-flex items-center gap-3">
              <a
                href="/privacy"
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                    e.preventDefault();
                    setLegalDoc('privacy');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }
                }}
                className="font-medium hover:text-zinc-900 dark:hover:text-zinc-100 hover:underline transition-colors"
              >
                Privacy Policy
              </a>
              <a
                href="/terms"
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                    e.preventDefault();
                    setLegalDoc('terms');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }
                }}
                className="font-medium hover:text-zinc-900 dark:hover:text-zinc-100 hover:underline transition-colors"
              >
                Terms of Service
              </a>
            </nav>
          </div>
        </div>
      </footer>

      {selectedWallpaper && (
        <Suspense fallback={null}>
          <WallpaperDetailModal
            restoreFocusRef={detailTrigger}
            wallpaper={selectedWallpaper}
            isFavorited={favoriteIds.has(selectedWallpaper.id)}
            canDelete={Boolean(
              user &&
                selectedWallpaper.source === 'firestore' &&
                selectedWallpaper.uploaderUid === user.uid,
            )}
            deleting={deletingId === selectedWallpaper.id}
            replacing={replacingId === selectedWallpaper.id}
            hasPrev={selectedIndex > 0}
            hasNext={selectedIndex >= 0 && selectedIndex < visibleWallpapers.length - 1}
            currentIndex={selectedIndex}
            totalCount={visibleWallpapers.length}
            onClose={handleCloseViewer}
            onOpenTerms={() => {
              suppressCloseUnwindOnce();
              setSelectedWallpaperId(null);
              setLegalDoc('terms');
              window.setTimeout(() => {
                document.getElementById('terms-use')?.scrollIntoView({ behavior: 'smooth' });
              }, 100);
            }}
            onPrev={() => {
              if (selectedIndex > 0) {
                setSelectedWallpaperId(visibleWallpapers[selectedIndex - 1].id);
              }
            }}
            onNext={() => {
              if (selectedIndex >= 0 && selectedIndex < visibleWallpapers.length - 1) {
                setSelectedWallpaperId(visibleWallpapers[selectedIndex + 1].id);
              }
            }}
            onNotify={showNotice}
            onToggleFavorite={(item) => void handleToggleFavorite(item)}
            onTrackDownload={handleTrackDownload}
            onSelectTag={(tag) => {
              suppressCloseUnwindOnce();
              pendingRestoreScrollYRef.current = null;
              setGridVisibleCount(undefined);
              setSelectedWallpaperId(null);
              setFilters((prev) => ({ ...prev, tab: 'explore', selectedTag: tag }));
            }}
            onSelectPhotographer={(uid) => {
              suppressCloseUnwindOnce();
              pendingRestoreScrollYRef.current = null;
              setLegalDoc(null);
              setSelectedWallpaperId(null);
              setPhotographerUid(uid);
            }}
            relatedWallpapers={relatedWallpapers}
            onSelectRelated={(item) => setSelectedWallpaperId(item.id)}
            onSelectQuery={(queryText) => {
              suppressCloseUnwindOnce();
              pendingRestoreScrollYRef.current = null;
              setGridVisibleCount(undefined);
              setSelectedWallpaperId(null);
              setFilters({
                ...DEFAULT_FILTERS,
                tab: 'explore',
                searchQuery: queryText,
              });
            }}
            onDelete={(item) => void handleDeleteWallpaper(item)}
            onReplacePhoto={(item, file) => void handleReplacePhoto(item, file)}
          />
        </Suspense>
      )}

      {!selectedWallpaper &&
        selectedWallpaperId &&
        (selectionStatus === 'not-found' ||
          selectionStatus === 'offline' ||
          selectionStatus === 'error') && (
          <UnavailableWallpaperModal
            status={selectionStatus}
            retrying={directFetchState === 'loading'}
            wallpaperId={selectedWallpaperId}
            restoreFocusRef={detailTrigger}
            onClose={handleCloseUnavailableViewer}
            onRetry={() => {
              setDirectFetchAttempt((n) => n + 1);
              if (publicFeed.status === 'offline' || publicFeed.status === 'failed') {
                publicFeed.retry();
              }
            }}
          />
        )}

      {uploadOpen && (
        <Suspense fallback={null}>
          <UploadModal
            restoreFocusRef={uploadTrigger}
            open={uploadOpen}
            user={user}
            authLoading={authLoading}
            authError={authError}
            authOfferNewTab={authOfferNewTab}
            retryWallpaper={retryWallpaper}
            onClose={() => {
              setUploadOpen(false);
              setRetryWallpaper(null);
            }}
            onSignIn={handleSignIn}
            onUploadSuccess={handleUploadSuccess}
            onBatchUploadComplete={handleBatchUploadComplete}
            onOwnUploadsChanged={() => {
              uploadsFeed.retry();
            }}
          />
        </Suspense>
      )}

      {/* Scroll-to-top quick jump */}
      <BackToTopButton
        show={showBackToTop && !selectedWallpaper && !uploadOpen}
        hasNotice={Boolean(notice)}
        footerVisible={footerVisible}
        onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
      />

      {/* Accessible subtle status toast */}
      {notice && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-40 max-w-sm px-4 py-2.5 rounded-lg bg-zinc-950 text-white dark:bg-zinc-100 dark:text-zinc-950 text-xs font-medium shadow-lg"
        >
          {notice}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <FreeWallsApp />
    </ErrorBoundary>
  );
}
