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
  fetchPublicWallpaperById,
  fetchPublicWallpapers,
  fetchUserFavoriteIds,
  fetchUserOwnWallpapers,
  getWallpaperPreviewUrl,
  incrementWallpaperDownloadsInFirestore,
  replaceWallpaperImageRecord,
  signInWithGoogle,
  signOutUser,
  toggleFavoriteInFirestore,
} from './lib/firebase';
import { prepareUploadPreview } from './utils/uploadPreview';
import { uploadWallpaperImage } from './lib/blobUpload';
import { deriveOrientation } from './utils/wallpaperFilters';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Header } from './components/Header';
import { HeroMasthead } from './components/HeroMasthead';
import { FilterToolbar } from './components/FilterToolbar';
import { WallpaperGrid } from './components/WallpaperGrid';
import { EditorialSection } from './components/EditorialSection';
import { BackToTopButton, SkipToGalleryLink } from './components/FooterBackToTop';
import { PhotographerProfileView } from './components/PhotographerProfileView';
import { summarizePhotographerProfile } from './utils/photographerProfile';
import { selectRelatedWallpapers } from './utils/relatedWallpapers';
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
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === 'string')
      : [];
  } catch {
    return [];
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

function readInitialFeed(): WallpaperItem[] {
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
} {
  if (typeof window === 'undefined') {
    return { filters: DEFAULT_FILTERS, wallpaperId: null, legalDoc: null, photographerUid: null };
  }
  const parsed = parseLocationToRouteState(window.location.pathname, window.location.search);
  return {
    filters: {
      ...DEFAULT_FILTERS,
      orientation: parsed.orientation,
      selectedTag: parsed.selectedTag,
      searchQuery: parsed.searchQuery,
      colorTone: parsed.colorTone ?? 'all',
    },
    wallpaperId: parsed.wallpaperId,
    legalDoc: parsed.legalDoc,
    photographerUid: parsed.photographerUid ?? null,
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

  const [isDark, setIsDark] = useState<boolean>(readInitialTheme);
  const [firestoreWallpapers, setFirestoreWallpapers] = useState<WallpaperItem[]>(readInitialFeed);
  const [ownWallpapers, setOwnWallpapers] = useState<WallpaperItem[]>([]);
  const [loadingWallpapers, setLoadingWallpapers] = useState<boolean>(
    () => firestoreWallpapers.length === 0,
  );

  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(() => new Set(readGuestFavorites()));
  const userRef = useRef<User | null>(user);
  userRef.current = user;
  const favoriteIdsRef = useRef<Set<string>>(favoriteIds);
  favoriteIdsRef.current = favoriteIds;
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
  const skipHistoryPushRef = useRef(true);
  const prevHistoryRouteRef = useRef<{
    pathname: string;
    wallpaperId: string | null;
    legalDoc: LegalDocKind | null;
  }>({
    pathname: buildFilterPath(
      initialRouteRef.current.filters,
      initialRouteRef.current.legalDoc,
      initialRouteRef.current.photographerUid,
    ),
    wallpaperId: initialRouteRef.current.wallpaperId,
    legalDoc: initialRouteRef.current.legalDoc,
  });
  const selectedWallpaperIdRef = useRef<string | null>(selectedWallpaperId);
  selectedWallpaperIdRef.current = selectedWallpaperId;
  const uploadTrigger = useRef<HTMLElement | null>(null);
  const detailTrigger = useRef<HTMLElement | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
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
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  // Load community wallpapers from Firestore on mount (while keeping cached feed visible immediately)
  useEffect(() => {
    let active = true;
    if (!firestoreWallpapers.length) {
      setLoadingWallpapers(true);
    }

    fetchPublicWallpapers(firestoreWallpapers)
      .then(async (items) => {
        if (!active) return;
        const activeId = selectedWallpaperIdRef.current;
        let nextItems = items;
        if (activeId && !items.some((w) => w.id === activeId)) {
          const fromState = firestoreWallpapers.find((w) => w.id === activeId);
          const extra = fromState ?? (await fetchPublicWallpaperById(activeId));
          if (extra && active) {
            nextItems = [extra, ...items];
          }
        }
        if (!active) return;
        setFirestoreWallpapers(nextItems);
        writeCachedFeed(items);
      })
      .catch((err) => {
        console.error('Could not load community wallpapers:', err);
      })
      .finally(() => {
        if (active) setLoadingWallpapers(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadOwnWallpapers = useCallback(
    async (uid?: string | null) => {
      const targetUid = uid ?? user?.uid;
      if (!targetUid) {
        setOwnWallpapers([]);
        return;
      }
      try {
        const items = await fetchUserOwnWallpapers(targetUid);
        setOwnWallpapers(items);
      } catch {
        // Best-effort refresh for processing/failed states
      }
    },
    [user?.uid],
  );

  // Sync favorites and user's own uploads (including processing/failed) once signed in
  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setOwnWallpapers([]);
      setFavoriteIds(new Set(readGuestFavorites()));
      return;
    }

    let active = true;
    void ensureUserProfile(user).catch(() => {});
    Promise.all([fetchUserFavoriteIds(user.uid), fetchUserOwnWallpapers(user.uid)])
      .then(([ids, own]) => {
        if (active) {
          setFavoriteIds(new Set(ids));
          setOwnWallpapers(own);
        }
      })
      .catch((err) => {
        console.error('Could not load saved favorites:', err);
      });

    return () => {
      active = false;
    };
  }, [authReady, user]);

  const allWallpapers = firestoreWallpapers;

  const favoritedWallpapersCount = useMemo(
    () => allWallpapers.filter((w) => favoriteIds.has(w.id)).length,
    [allWallpapers, favoriteIds],
  );

  const deferredSearchQuery = useDeferredValue(filters.searchQuery);

  const effectiveFilters = useMemo(() => {
    const base =
      filters.tab === 'favorites' && favoritedWallpapersCount < 10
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
      [...allWallpapers, ...ownWallpapers].find((w) => w.id === selectedWallpaperId) ?? null,
    [allWallpapers, ownWallpapers, selectedWallpaperId],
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
    const handlePopState = () => {
      skipHistoryPushRef.current = true;
      const parsed = parseLocationToRouteState(window.location.pathname, window.location.search);
      if (parsed.wallpaperId) detailTrigger.current = null;
      setSelectedWallpaperId(parsed.wallpaperId);
      setLegalDoc(parsed.legalDoc);
      setPhotographerUid(parsed.photographerUid ?? null);
      setFilters((prev) => ({
        ...prev,
        tab: 'explore',
        orientation: parsed.orientation,
        selectedTag: parsed.selectedTag,
        searchQuery: parsed.searchQuery,
        colorTone: parsed.colorTone ?? 'all',
      }));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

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
      };
      if (
        window.location.search &&
        new URLSearchParams(window.location.search).has('w') &&
        selectedWallpaperId
      ) {
        window.history.replaceState(null, '', targetFullUrl);
      }
      return;
    }

    const currentFullUrl = `${window.location.pathname.replace(/\/+$/, '') || '/'}${window.location.search}`;
    const mode = resolveHistoryNavigationMode({
      currentFullUrl,
      targetFullUrl,
      prevPathname: prevHistoryRouteRef.current.pathname,
      nextPathname: nextBasePath,
      prevWallpaperId: prevHistoryRouteRef.current.wallpaperId,
      nextWallpaperId: selectedWallpaperId,
      prevLegalDoc: prevHistoryRouteRef.current.legalDoc,
      nextLegalDoc: legalDoc,
    });

    prevHistoryRouteRef.current = {
      pathname: nextBasePath,
      wallpaperId: selectedWallpaperId,
      legalDoc,
    };

    if (mode === 'replace') {
      window.history.replaceState(null, '', targetFullUrl);
    } else if (mode === 'push') {
      window.history.pushState(null, '', targetFullUrl);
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
    setAuthLoading(true);
    try {
      const signedInUser = await signInWithGoogle();
      showNotice(`Signed in as ${signedInUser.displayName || 'Photographer'}`);
    } catch (err) {
      const msg =
        err instanceof Error && err.message.includes('popup-closed-by-user')
          ? 'Google sign-in popup was closed.'
          : 'Unable to complete Google sign-in. Please allow popups and try again.';
      setAuthError(msg);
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
      const currentlyFavorited = currentFavorites.has(wallpaper.id);
      const delta = currentlyFavorited ? -1 : 1;

      // Optimistic update
      const nextFavorites = new Set(currentFavorites);
      if (currentlyFavorited) {
        nextFavorites.delete(wallpaper.id);
      } else {
        nextFavorites.add(wallpaper.id);
      }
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
        try {
          localStorage.setItem(
            GUEST_FAVORITES_STORAGE_KEY,
            JSON.stringify(Array.from(nextFavorites)),
          );
        } catch {
          // ignore storage errors
        }
        showNotice(
          currentlyFavorited
            ? 'Removed from favorites'
            : 'Saved to favorites (sign in with Google to sync across devices)',
        );
        return;
      }

      try {
        await toggleFavoriteInFirestore(currentUser, wallpaper, currentlyFavorited);
        showNotice(currentlyFavorited ? 'Removed from favorites' : 'Saved to favorites');
      } catch (err) {
        console.error('Failed to sync favorite:', err);
        // Roll back optimistic state on failure
        setFavoriteIds(currentFavorites);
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
      }
    },
    [showNotice],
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
        setSelectedWallpaperId(null);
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
      const uploaded = await uploadWallpaperImage(user, file, undefined, {
        wallpaperId: wallpaper.id,
        previousImageUrl: wallpaper.imageUrl,
        previousThumbnailUrl: wallpaper.thumbnailUrl,
        previousPreviewUrl: wallpaper.previewUrl,
      });
      const orientation = deriveOrientation(dims.width, dims.height);
      await replaceWallpaperImageRecord(wallpaper.id, {
        imageUrl: uploaded.imageUrl,
        thumbnailUrl: uploaded.thumbnailUrl,
        previewUrl: uploaded.previewUrl,
        width: dims.width,
        height: dims.height,
        fileSizeBytes: uploaded.fileSizeBytes,
        orientation,
      });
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
    setOwnWallpapers((prev) => [newWallpaper, ...prev.filter((w) => w.id !== newWallpaper.id)]);
    setFilters(DEFAULT_FILTERS);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    showNotice(`Published "${newWallpaper.title}" in full quality`);
  };

  const updateFilters = (patch: Partial<WallpaperFilterState>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
  };

  const clearFilters = useCallback(() => {
    setFilters((prev) => ({
      ...DEFAULT_FILTERS,
      tab: prev.tab,
    }));
  }, []);

  const handleOpenUpload = useCallback((event?: React.MouseEvent<HTMLElement>) => {
    uploadTrigger.current = event?.currentTarget ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setUploadOpen(true);
  }, []);
  const handleSwitchToExplore = useCallback(() => setFilters(DEFAULT_FILTERS), []);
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
          setLegalDoc(null);
          setPhotographerUid(null);
          setFilters((prev) => ({ ...prev, tab: 'favorites' }));
        }}
        onSelectUploads={() => {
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
              orientation={filters.tab === 'explore' ? filters.orientation : 'all'}
              selectedTag={filters.tab === 'explore' ? filters.selectedTag : null}
            />

            <FilterToolbar
              filters={filters}
              popularTags={popularTags}
              resultCount={visibleWallpapers.length}
              favoritesCount={favoritedWallpapersCount}
              myUploads={ownWallpapers}
              isSignedIn={Boolean(user)}
              onChangeFilters={updateFilters}
              onClearFilters={clearFilters}
              onOpenUpload={handleOpenUpload}
            />

            <WallpaperGrid
              wallpapers={visibleWallpapers}
              totalCount={allWallpapers.length}
              loading={loadingWallpapers}
              activeTab={filters.tab}
              favoriteIds={favoriteIds}
              onOpenDetail={handleOpenDetailOrStatus}
              onToggleFavorite={handleToggleFavoriteSync}
              onTrackDownload={handleTrackDownload}
              onDeleteFailed={handleDeleteFailedSync}
              onSelectPhotographer={(uid) => {
                setLegalDoc(null);
                setSelectedWallpaperId(null);
                setPhotographerUid(uid);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onClearFilters={clearFilters}
              onOpenUpload={handleOpenUpload}
              onSwitchToExplore={handleSwitchToExplore}
            />

            {filters.tab === 'explore' && (
              <EditorialSection
                onSelectOrientation={(orientation) =>
                  setFilters((prev) => ({
                    ...prev,
                    tab: 'explore',
                    orientation,
                    selectedTag: null,
                  }))
                }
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
            onClose={() => setSelectedWallpaperId(null)}
            onOpenTerms={() => {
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
            onSelectTag={(tag) =>
              setFilters((prev) => ({ ...prev, tab: 'explore', selectedTag: tag }))
            }
            onSelectPhotographer={(uid) => {
              setLegalDoc(null);
              setPhotographerUid(uid);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            relatedWallpapers={relatedWallpapers}
            onSelectRelated={(item) => setSelectedWallpaperId(item.id)}
            onSelectQuery={(queryText) =>
              setFilters({
                ...DEFAULT_FILTERS,
                tab: 'explore',
                searchQuery: queryText,
              })
            }
            onDelete={(item) => void handleDeleteWallpaper(item)}
            onReplacePhoto={(item, file) => void handleReplacePhoto(item, file)}
          />
        </Suspense>
      )}

      {uploadOpen && (
        <Suspense fallback={null}>
          <UploadModal
            restoreFocusRef={uploadTrigger}
            open={uploadOpen}
            user={user}
            authLoading={authLoading}
            onClose={() => setUploadOpen(false)}
            onSignIn={handleSignIn}
            onUploadSuccess={handleUploadSuccess}
            onOwnUploadsChanged={() => {
              void loadOwnWallpapers();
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
