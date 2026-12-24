import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  FlatList,
  Image,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  useColorScheme,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import {
  SafeAreaProvider,
  initialWindowMetrics,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Image as ExpoImage } from 'expo-image';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import * as WebBrowser from 'expo-web-browser';
import * as ImagePicker from 'expo-image-picker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { onAuthStateChanged, type User } from 'firebase/auth';
import type {
  ThemePreference,
  WallpaperFilterState,
  WallpaperItem,
} from './src/types/wallpaper';
import { DARK_THEME, LIGHT_THEME } from './src/theme';
import {
  deriveOrientation,
  extractPopularTags,
  filterWallpapers,
} from './src/utils/wallpaperFilters';
import {
  hapticError,
  hapticLight,
  hapticSuccess,
  setHapticsEnabled,
} from './src/utils/haptics';
import {
  auth,
  deleteWallpaperInFirestore,
  ensureUserProfile,
  fetchPublicWallpaperPage,
  fetchUserFavoriteIds,
  fetchUserOwnWallpapers,
  getWallpaperPreviewUrl,
  incrementWallpaperDownloadsInFirestore,
  mergeGuestFavoriteInFirestore,
  replaceWallpaperImageRecord,
  signInWithAppleCredential,
  signOutUser,
  toggleFavoriteInFirestore,
  type ArchiveCursor,
} from './src/lib/firebase';
import {
  PUBLIC_ARCHIVE_PAGE_SIZE,
  appendArchivePage,
  applyInitialArchivePage,
  dedupeAndSortWallpapers,
  type ArchivePaginationState,
} from './src/utils/archivePagination';
import {
  executeGuestFavoriteMerge,
  formatGuestMergeNotice,
  planGuestFavoriteMerge,
  sanitizeFavoriteIdList,
  type GuestFavoritesSyncStatus,
} from './src/utils/guestFavoritesSync';
import { signInWithGoogleInExpo } from './src/lib/googleAuth';
import {
  saveCroppedWallpaperToPhotos,
  saveWallpaperAsJpegToPhotos,
  saveWallpaperToPhotos,
  uploadWallpaperToVercelBlob,
  deleteVercelBlobImage,
} from './src/lib/blobUpload';
import type { WallpaperDownloadRequest } from './src/utils/downloadDetails';
import { formatPublishedAlertContent } from './src/utils/batchUpload';
import { getReplacementCaptureMetadata, parseNativeIosExif } from './src/utils/iosExif';
import { selectRelatedWallpapers } from './src/utils/relatedWallpapers';
import { WallpaperCard } from './src/components/WallpaperCard';
import { WallpaperDetailModal } from './src/components/WallpaperDetailModal';
import { UploadModal } from './src/components/UploadModal';
import { SortFilterSheet } from './src/components/SortFilterSheet';
import { LiquidGlassNavbar, NAVBAR_HEIGHT } from './src/components/LiquidGlassNavbar';
import { ProfileView } from './src/components/ProfileView';
import { BrandLogo } from './src/components/BrandLogo';
import { ExploreListHeader } from './src/components/ExploreListHeader';
import { SplashOverlay } from './src/components/SplashOverlay';

WebBrowser.maybeCompleteAuthSession();

const THEME_STORAGE_KEY = 'freewalls-mobile-theme';
const HAPTICS_STORAGE_KEY = 'freewalls-mobile-haptics';
const GUEST_FAVORITES_KEY = 'freewalls-mobile-guest-favorites';
const FEED_CACHE_KEY = 'freewalls-mobile-feed-cache-v1';
const HEADER_HEIGHT = 64;
const MASONRY_BLOCK_SIZE = 6;

interface MasonryBlock {
  key: string;
  startIndex: number;
  left: WallpaperItem[];
  right: WallpaperItem[];
}

function prefetchTopPreviews(items: WallpaperItem[]) {
  const urls = items
    .slice(0, 6)
    .map((item) => getWallpaperPreviewUrl(item))
    .filter((u): u is string => Boolean(u && u.startsWith('http')));
  if (urls.length > 0) {
    void ExpoImage.prefetch(urls, 'memory-disk').catch(() => {});
  }
}

const DEFAULT_FILTERS: WallpaperFilterState = {
  searchQuery: '',
  deviceType: 'all',
  orientation: 'all',
  selectedTag: null,
  tab: 'explore',
  sortBy: 'newest',
};

const SKELETON_RATIOS_LEFT = [0.72, 1.33, 0.78];
const SKELETON_RATIOS_RIGHT = [1.28, 0.72, 0.85];

function FreeWallsMobile() {
  const insets = useSafeAreaInsets();
  const systemScheme = useColorScheme();
  const [themePreference, setThemePreference] = useState<ThemePreference>('system');
  const isDark =
    themePreference === 'dark'
      ? true
      : themePreference === 'light'
        ? false
        : systemScheme === 'dark';
  const theme = isDark ? DARK_THEME : LIGHT_THEME;

  const [hapticsEnabledState, setHapticsEnabledState] = useState(true);
  const [splashFinished, setSplashFinished] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [appleAvailable, setAppleAvailable] = useState(false);

  const [wallpapers, setWallpapers] = useState<WallpaperItem[]>([]);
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
  const [loading, setLoading] = useState(true);
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(new Set());
  const favoriteIdsRef = useRef<Set<string>>(favoriteIds);
  favoriteIdsRef.current = favoriteIds;
  const [pendingGuestFavorites, setPendingGuestFavorites] = useState<string[]>([]);
  const [favoritesSyncStatus, setFavoritesSyncStatus] = useState<GuestFavoritesSyncStatus>('guest');
  const [favoritesSyncMessage, setFavoritesSyncMessage] = useState<string | null>(null);
  const guestMergeInFlightRef = useRef(false);
  const cloudFavoriteIdsRef = useRef<string[]>([]);
  const favoriteWrites = useRef(new Map<string, { uid: string; selected: boolean }>());
  const [filters, setFilters] = useState<WallpaperFilterState>(DEFAULT_FILTERS);
  const [sortFilterVisible, setSortFilterVisible] = useState(false);

  const [navHidden, setNavHidden] = useState(false);
  const headerCollapseAnim = useRef(new Animated.Value(0)).current;
  const galleryListRef = useRef<FlatList<MasonryBlock>>(null);
  const lastScrollYRef = useRef(0);
  const scrollAnchorRef = useRef<{ y: number; dir: 'up' | 'down' | 'none' }>({
    y: 0,
    dir: 'none',
  });
  const userRef = useRef<User | null>(user);
  userRef.current = user;
  const hasCachedFeedRef = useRef(false);

  const [selectedWallpaperId, setSelectedWallpaperId] = useState<string | null>(null);
  const [uploadVisible, setUploadVisible] = useState(false);
  const [retryWallpaper, setRetryWallpaper] = useState<WallpaperItem | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const saveActiveRef = useRef(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [replacingId, setReplacingId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(timer);
  }, [toast]);

  // Restore saved theme & haptics preferences
  useEffect(() => {
    AsyncStorage.getItem(THEME_STORAGE_KEY)
      .then((val) => {
        if (val === 'dark' || val === 'light' || val === 'system') {
          setThemePreference(val);
        }
      })
      .catch(() => {});

    AsyncStorage.getItem(HAPTICS_STORAGE_KEY)
      .then((val) => {
        if (val === 'false') {
          setHapticsEnabledState(false);
          setHapticsEnabled(false);
        }
      })
      .catch(() => {});

    AppleAuthentication.isAvailableAsync()
      .then(setAppleAvailable)
      .catch(() => {});
  }, []);

  useEffect(() => {
    Animated.timing(headerCollapseAnim, {
      toValue: navHidden ? 1 : 0,
      duration: 210,
      useNativeDriver: true,
    }).start();
  }, [headerCollapseAnim, navHidden]);

  // Subscribe to Firebase Auth
  useEffect(() => {
    return onAuthStateChanged(auth, (nextUser) => {
      if (userRef.current?.uid !== nextUser?.uid) {
        setOwnWallpapers([]);
        cloudFavoriteIdsRef.current = [];
        favoriteWrites.current.clear();
        setFavoritesSyncStatus(nextUser ? 'loading' : 'guest');
        setFavoritesSyncMessage(null);
      }
      userRef.current = nextUser;
      setUser(nextUser);
      setAuthReady(true);
    });
  }, []);

  const loadOwnWallpapers = useCallback(async () => {
    const targetUid = userRef.current?.uid;
    if (!targetUid) {
      setOwnWallpapers([]);
      return;
    }
    try {
      const items = await fetchUserOwnWallpapers(targetUid);
      setOwnWallpapers(items);
    } catch {
      // Best-effort refresh for processing/failed status visibility
    }
  }, []);

  const loadWallpapers = useCallback(
    async (mode: 'initial' | 'pull' = 'initial') => {
      if (mode === 'pull') {
        setPullRefreshing(true);
      } else if (!hasCachedFeedRef.current) {
        setLoading(true);
      }
      setLoadMoreArchiveError(null);
      try {
        const currentUser = userRef.current;
        const [page, own] = await Promise.all([
          fetchPublicWallpaperPage(null, PUBLIC_ARCHIVE_PAGE_SIZE),
          currentUser ? fetchUserOwnWallpapers(currentUser.uid).catch(() => null) : Promise.resolve(null),
        ]);
        hasCachedFeedRef.current = true;
        const nextArchiveState = applyInitialArchivePage(page);
        setArchivePagination(nextArchiveState);
        archiveCursorRef.current = nextArchiveState.cursor;
        archiveHasMoreRef.current = nextArchiveState.hasMore;
        setWallpapers(nextArchiveState.items);
        if (own) setOwnWallpapers(own);
        prefetchTopPreviews(nextArchiveState.items);
        void AsyncStorage.setItem(
          FEED_CACHE_KEY,
          JSON.stringify(nextArchiveState.items.slice(0, 30)),
        ).catch(() => {});
        if (mode !== 'initial') hapticSuccess();
      } catch {
        if (!hasCachedFeedRef.current) {
          hapticError();
          showToast('Could not load wallpapers. Pull to refresh.');
        }
      } finally {
        setLoading(false);
        setPullRefreshing(false);
      }
    },
    [showToast],
  );

  const loadMoreArchivePage = useCallback(async () => {
    if (loadingMoreArchiveRef.current || !archiveHasMoreRef.current || !archiveCursorRef.current) {
      return;
    }
    loadingMoreArchiveRef.current = true;
    setLoadingMoreArchive(true);
    setLoadMoreArchiveError(null);
    try {
      const nextPage = await fetchPublicWallpaperPage(
        archiveCursorRef.current,
        PUBLIC_ARCHIVE_PAGE_SIZE,
      );
      setArchivePagination((prev) => {
        const updated = appendArchivePage(prev, nextPage);
        archiveCursorRef.current = updated.cursor;
        archiveHasMoreRef.current = updated.hasMore;
        setWallpapers((current) => dedupeAndSortWallpapers([...current, ...updated.items]));
        return updated;
      });
    } catch {
      setLoadMoreArchiveError('failed');
    } finally {
      loadingMoreArchiveRef.current = false;
      setLoadingMoreArchive(false);
    }
  }, []);

  // Hydrate cached feed immediately on launch while fetching fresh catalog in parallel
  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(FEED_CACHE_KEY)
      .then((raw) => {
        if (!active || !raw || hasCachedFeedRef.current) return;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          hasCachedFeedRef.current = true;
          const sortedCached = dedupeAndSortWallpapers(parsed as WallpaperItem[]);
          setWallpapers(sortedCached);
          setLoading(false);
          prefetchTopPreviews(sortedCached);
        }
      })
      .catch(() => {});

    void loadWallpapers('initial');
    return () => {
      active = false;
    };
  }, [loadWallpapers]);

  const readStoredGuestFavorites = useCallback(async (): Promise<string[]> => {
    try {
      const raw = await AsyncStorage.getItem(GUEST_FAVORITES_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? sanitizeFavoriteIdList(parsed) : [];
    } catch {
      return [];
    }
  }, []);

  const mergePendingGuestFavorites = useCallback(
    async (targetUser: User, cloudIds: string[], guestIdsInput?: string[]) => {
      if (guestMergeInFlightRef.current || userRef.current?.uid !== targetUser.uid) return;
      const localGuestIds = guestIdsInput ?? (await readStoredGuestFavorites());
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
          syncOne: (wallpaperId) => mergeGuestFavoriteInFirestore(targetUser, wallpaperId),
        });
        if (userRef.current?.uid !== targetUser.uid) return;

        await AsyncStorage.setItem(
          GUEST_FAVORITES_KEY,
          JSON.stringify(outcome.pendingRetryIds),
        ).catch(() => {});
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
          setWallpapers((prev) =>
            prev.map((item) =>
              syncedSet.has(item.id)
                ? { ...item, favoritesCount: item.favoritesCount + 1 }
                : item,
            ),
          );
        }

        const message = formatGuestMergeNotice(outcome);
        setFavoritesSyncMessage(message);
        if (message) showToast(message);
      } finally {
        guestMergeInFlightRef.current = false;
      }
    },
    [readStoredGuestFavorites, showToast],
  );

  // Sync favorites from Firestore (signed-in) or AsyncStorage (guest)
  useEffect(() => {
    if (!authReady) return;
    let active = true;

    if (!user) {
      setOwnWallpapers([]);
      void readStoredGuestFavorites().then((localGuestIds) => {
        if (!active) return;
        setPendingGuestFavorites(localGuestIds);
        const next = new Set(localGuestIds);
        favoriteIdsRef.current = next;
        setFavoriteIds(next);
        setFavoritesSyncStatus('guest');
        setFavoritesSyncMessage(null);
      });
      return () => {
        active = false;
      };
    }

    void ensureUserProfile(user).catch(() => {});
    void (async () => {
      const localGuestIds = await readStoredGuestFavorites();
      if (!active || userRef.current?.uid !== user.uid) return;
      if (localGuestIds.length > 0) {
        setPendingGuestFavorites(localGuestIds);
        const immediate = new Set(localGuestIds);
        favoriteIdsRef.current = immediate;
        setFavoriteIds(immediate);
        setFavoritesSyncStatus('syncing');
      }
      try {
        const [ids, own] = await Promise.all([
          fetchUserFavoriteIds(user.uid),
          fetchUserOwnWallpapers(user.uid),
        ]);
        if (!active || userRef.current?.uid !== user.uid) return;

        const cleanCloudIds = sanitizeFavoriteIdList(ids);
        cloudFavoriteIdsRef.current = cleanCloudIds;
        setOwnWallpapers(own);

        const planned = planGuestFavoriteMerge({
          guestIds: localGuestIds,
          cloudIds: cleanCloudIds,
        });
        const mergedSet = new Set(planned.mergedIds);
        for (const [id, { uid: writer, selected }] of favoriteWrites.current) {
          if (writer !== user.uid) continue;
          if (selected) mergedSet.add(id);
          else mergedSet.delete(id);
        }
        favoriteIdsRef.current = mergedSet;
        setFavoriteIds(mergedSet);

        if (planned.toSyncIds.length > 0) {
          void mergePendingGuestFavorites(user, cleanCloudIds, localGuestIds);
        } else {
          if (localGuestIds.length > 0) {
            await AsyncStorage.setItem(GUEST_FAVORITES_KEY, '[]').catch(() => {});
          }
          setPendingGuestFavorites([]);
          setFavoritesSyncStatus('synced');
        }
      } catch {
        if (!active || userRef.current?.uid !== user.uid) return;
        if (localGuestIds.length > 0) {
          setFavoritesSyncStatus('partial-error');
          setFavoritesSyncMessage(
            'Could not verify cloud favorites yet. Local favorites remain available on this device.',
          );
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [authReady, user, readStoredGuestFavorites, mergePendingGuestFavorites]);

  const handleRetryFavoritesSync = useCallback(async () => {
    const currentUser = userRef.current;
    if (!currentUser) return;
    const localGuestIds = await readStoredGuestFavorites();
    try {
      const ids = await fetchUserFavoriteIds(currentUser.uid);
      const cleanCloudIds = sanitizeFavoriteIdList(ids);
      cloudFavoriteIdsRef.current = cleanCloudIds;
      await mergePendingGuestFavorites(currentUser, cleanCloudIds, localGuestIds);
    } catch {
      setFavoritesSyncStatus('partial-error');
      showToast('Could not verify cloud favorites yet. Please try again.');
    }
  }, [mergePendingGuestFavorites, readStoredGuestFavorites, showToast]);

  const favoritedWallpapersCount = useMemo(
    () => wallpapers.filter((w) => favoriteIds.has(w.id)).length,
    [wallpapers, favoriteIds],
  );

  const showFilterControls =
    filters.tab === 'explore' ||
    (filters.tab === 'favorites' && favoritedWallpapersCount > 0);

  const deferredSearchQuery = useDeferredValue(filters.searchQuery);

  const effectiveFilters = useMemo(() => {
    const base = showFilterControls ? filters : { ...DEFAULT_FILTERS, tab: filters.tab };
    return { ...base, searchQuery: deferredSearchQuery };
  }, [filters, showFilterControls, deferredSearchQuery]);

  const popularTags = useMemo(() => extractPopularTags(wallpapers, 12), [wallpapers]);

  const visibleWallpapers = useMemo(
    () => filterWallpapers(wallpapers, effectiveFilters, favoriteIds, user?.uid ?? null),
    [wallpapers, effectiveFilters, favoriteIds, user?.uid],
  );

  // Chunk into balanced 2-column masonry blocks so FlatList virtualizes off-screen images
  const masonryBlocks = useMemo(() => {
    const blocks: MasonryBlock[] = [];
    for (let i = 0; i < visibleWallpapers.length; i += MASONRY_BLOCK_SIZE) {
      const slice = visibleWallpapers.slice(i, i + MASONRY_BLOCK_SIZE);
      const left: WallpaperItem[] = [];
      const right: WallpaperItem[] = [];
      let leftHeight = 0;
      let rightHeight = 0;

      for (const item of slice) {
        const rawRatio = item.width > 0 && item.height > 0 ? item.width / item.height : 0.75;
        const clampedRatio = Math.max(0.62, Math.min(1.5, rawRatio));
        const weight = 1 / clampedRatio + 0.32;

        if (leftHeight <= rightHeight) {
          left.push(item);
          leftHeight += weight;
        } else {
          right.push(item);
          rightHeight += weight;
        }
      }

      blocks.push({
        key: slice.map((w) => w.id).join('-'),
        startIndex: i,
        left,
        right,
      });
    }
    return blocks;
  }, [visibleWallpapers]);

  const hasSheetFilters =
    filters.deviceType !== 'all' ||
    filters.orientation !== 'all' ||
    filters.sortBy !== 'newest';

  const hasActiveFilters = Boolean(
    filters.searchQuery.trim() || filters.selectedTag !== null || hasSheetFilters,
  );

  const selectedWallpaper = useMemo(
    () =>
      [...wallpapers, ...ownWallpapers].find((w) => w.id === selectedWallpaperId) ?? null,
    [ownWallpapers, wallpapers, selectedWallpaperId],
  );

  const relatedWallpapers = useMemo(
    () => selectRelatedWallpapers(wallpapers, selectedWallpaper),
    [wallpapers, selectedWallpaper],
  );

  const selectedIndex = useMemo(
    () => (selectedWallpaperId ? visibleWallpapers.findIndex((w) => w.id === selectedWallpaperId) : -1),
    [visibleWallpapers, selectedWallpaperId],
  );

  // Prefetch adjacent Prev/Next images when inspecting a wallpaper
  useEffect(() => {
    if (selectedIndex < 0) return;
    const adjacent = [
      selectedIndex > 0 ? visibleWallpapers[selectedIndex - 1] : null,
      selectedIndex < visibleWallpapers.length - 1 ? visibleWallpapers[selectedIndex + 1] : null,
    ].filter((item): item is WallpaperItem => Boolean(item));
    if (adjacent.length > 0) {
      prefetchTopPreviews(adjacent);
    }
  }, [selectedIndex, visibleWallpapers]);

  const handleFeedScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = event.nativeEvent.contentOffset.y;

    if (y <= 18) {
      lastScrollYRef.current = Math.max(0, y);
      scrollAnchorRef.current = { y: 0, dir: 'none' };
      setNavHidden((prev) => (prev ? false : prev));
      return;
    }

    const diff = y - lastScrollYRef.current;
    lastScrollYRef.current = y;

    if (Math.abs(diff) < 1) return;

    if (diff > 0) {
      if (scrollAnchorRef.current.dir !== 'down') {
        scrollAnchorRef.current = { y, dir: 'down' };
      } else if (y - scrollAnchorRef.current.y > 18 && y > 40) {
        setNavHidden((prev) => (prev ? prev : true));
      }
    } else {
      if (scrollAnchorRef.current.dir !== 'up') {
        scrollAnchorRef.current = { y, dir: 'up' };
      } else if (scrollAnchorRef.current.y - y > 14) {
        setNavHidden((prev) => (prev ? false : prev));
      }
    }
  }, []);

  const handleSelectTab = (tab: WallpaperFilterState['tab']) => {
    setNavHidden(false);
    scrollAnchorRef.current = { y: 0, dir: 'none' };
    lastScrollYRef.current = 0;

    if (tab === filters.tab && tab !== 'profile') {
      galleryListRef.current?.scrollToOffset({ offset: 0, animated: true });
      return;
    }
    setFilters((prev) => ({ ...prev, tab }));
  };

  const handleChangeThemePreference = (next: ThemePreference) => {
    setThemePreference(next);
    void AsyncStorage.setItem(THEME_STORAGE_KEY, next);
  };

  const handleToggleHaptics = (enabled: boolean) => {
    setHapticsEnabledState(enabled);
    setHapticsEnabled(enabled);
    void AsyncStorage.setItem(HAPTICS_STORAGE_KEY, enabled ? 'true' : 'false');
    if (enabled) {
      hapticSuccess();
      showToast('Haptic feedback enabled');
    } else {
      showToast('Haptic feedback muted');
    }
  };

  const handleClearGuestFavorites = () => {
    void AsyncStorage.removeItem(GUEST_FAVORITES_KEY);
    setPendingGuestFavorites([]);
    if (!userRef.current) {
      const empty = new Set<string>();
      favoriteIdsRef.current = empty;
      setFavoriteIds(empty);
    }
    hapticSuccess();
    showToast('Cleared local favorites');
  };

  const handleGoogleSignIn = async () => {
    setAuthLoading(true);
    try {
      const signedIn = await signInWithGoogleInExpo();
      if (!signedIn) return;
      hapticSuccess();
      showToast(`Signed in as ${signedIn.displayName || 'Photographer'}`);
    } catch (err) {
      hapticError();
      showToast(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleAppleSignIn = async () => {
    setAuthLoading(true);
    try {
      const rawNonce = Crypto.randomUUID();
      const hashedNonce = await Crypto.digestStringAsync(
        Crypto.CryptoDigestAlgorithm.SHA256,
        rawNonce,
      );
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
        nonce: hashedNonce,
      });

      if (!credential.identityToken) {
        hapticError();
        showToast('Apple Sign-In did not return an identity token.');
        return;
      }

      const fullName = [credential.fullName?.givenName, credential.fullName?.familyName]
        .filter(Boolean)
        .join(' ')
        .trim();

      const signedIn = await signInWithAppleCredential(
        credential.identityToken,
        rawNonce,
        fullName || null,
      );
      hapticSuccess();
      showToast(`Signed in as ${signedIn.displayName || 'Photographer'}`);
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'ERR_REQUEST_CANCELED') {
        return;
      }
      hapticError();
      showToast(err instanceof Error ? err.message : 'Apple Sign-In failed.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleHeaderSignInPress = () => {
    hapticLight();
    if (!appleAvailable) {
      void handleGoogleSignIn();
      return;
    }
    Alert.alert('Sign in to Free Walls', 'Choose a sign-in method', [
      { text: 'Continue with Apple', onPress: () => void handleAppleSignIn() },
      { text: 'Continue with Google', onPress: () => void handleGoogleSignIn() },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const handleSignOut = async () => {
    await signOutUser();
    hapticSuccess();
    showToast('Signed out');
  };

  const handleToggleFavorite = async (wallpaper: WallpaperItem) => {
    const currentUser = userRef.current;
    const currentlyFav = favoriteIdsRef.current.has(wallpaper.id);
    const delta = currentlyFav ? -1 : 1;

    const nextFavs = new Set(favoriteIdsRef.current);
    if (currentlyFav) nextFavs.delete(wallpaper.id);
    else nextFavs.add(wallpaper.id);
    const pendingWrite = currentUser ? { uid: currentUser.uid, selected: !currentlyFav } : null;
    if (pendingWrite) favoriteWrites.current.set(wallpaper.id, pendingWrite);
    favoriteIdsRef.current = nextFavs;
    setFavoriteIds(nextFavs);

    setWallpapers((prev) =>
      prev.map((w) =>
        w.id === wallpaper.id ? { ...w, favoritesCount: Math.max(0, w.favoritesCount + delta) } : w,
      ),
    );
    setOwnWallpapers((prev) =>
      prev.map((w) =>
        w.id === wallpaper.id ? { ...w, favoritesCount: Math.max(0, w.favoritesCount + delta) } : w,
      ),
    );

    if (!currentUser) {
      const nextGuestList = Array.from(nextFavs);
      setPendingGuestFavorites(nextGuestList);
      void AsyncStorage.setItem(GUEST_FAVORITES_KEY, JSON.stringify(nextGuestList));
      showToast(
        currentlyFav ? 'Removed from this device' : 'Saved on this device (sign in to sync)',
      );
      return;
    }

    try {
      await toggleFavoriteInFirestore(currentUser, wallpaper.id, currentlyFav);
      if (currentlyFav) {
        const storedGuest = await readStoredGuestFavorites();
        if (storedGuest.includes(wallpaper.id)) {
          const remaining = storedGuest.filter((id) => id !== wallpaper.id);
          await AsyncStorage.setItem(GUEST_FAVORITES_KEY, JSON.stringify(remaining)).catch(() => {});
          setPendingGuestFavorites(remaining);
        }
      }
      showToast(currentlyFav ? 'Removed from favorites' : 'Added to favorites');
    } catch {
      hapticError();
      if (favoriteWrites.current.get(wallpaper.id) === pendingWrite) {
        const reverted = new Set(favoriteIdsRef.current);
        if (currentlyFav) reverted.add(wallpaper.id);
        else reverted.delete(wallpaper.id);
        favoriteIdsRef.current = reverted;
        setFavoriteIds(reverted);
      }
      setWallpapers((prev) =>
        prev.map((w) =>
          w.id === wallpaper.id ? { ...w, favoritesCount: Math.max(0, w.favoritesCount - delta) } : w,
        ),
      );
      setOwnWallpapers((prev) =>
        prev.map((w) =>
          w.id === wallpaper.id ? { ...w, favoritesCount: Math.max(0, w.favoritesCount - delta) } : w,
        ),
      );
      showToast('Could not update favorite right now.');
    } finally {
      if (favoriteWrites.current.get(wallpaper.id) === pendingWrite) {
        favoriteWrites.current.delete(wallpaper.id);
      }
    }
  };

  const handleSaveToPhotos = async (
    wallpaper: WallpaperItem,
    request?: WallpaperDownloadRequest,
  ): Promise<boolean> => {
    if (saveActiveRef.current) return false;
    saveActiveRef.current = true;
    setSavingId(wallpaper.id);
    try {
      if (request?.variant === 'jpeg') {
        await saveWallpaperAsJpegToPhotos(wallpaper);
      } else if (request?.variant === 'crop' && request.cropPreset) {
        await saveCroppedWallpaperToPhotos(
          wallpaper,
          request.cropPreset,
          request.offsetX,
          request.offsetY,
        );
      } else {
        await saveWallpaperToPhotos(wallpaper);
      }
      setWallpapers((prev) =>
        prev.map((w) =>
          w.id === wallpaper.id ? { ...w, downloadsCount: w.downloadsCount + 1 } : w,
        ),
      );
      setOwnWallpapers((prev) =>
        prev.map((w) =>
          w.id === wallpaper.id ? { ...w, downloadsCount: w.downloadsCount + 1 } : w,
        ),
      );
      if (user) {
        void incrementWallpaperDownloadsInFirestore(wallpaper.id).catch(() => {});
      }
      hapticSuccess();
      showToast(`Downloaded "${wallpaper.title}" to Photos`);
      return true;
    } catch (err) {
      hapticError();
      showToast(err instanceof Error ? err.message : 'Could not download photo.');
      return false;
    } finally {
      saveActiveRef.current = false;
      setSavingId(null);
    }
  };

  const handleDelete = async (wallpaper: WallpaperItem) => {
    if (!user || wallpaper.uploaderUid !== user.uid) return;
    setDeletingId(wallpaper.id);
    try {
      await deleteWallpaperInFirestore(wallpaper.id, wallpaper.imageUrl, wallpaper.thumbnailUrl, wallpaper.previewUrl);
      setWallpapers((prev) => prev.filter((w) => w.id !== wallpaper.id));
      setOwnWallpapers((prev) => prev.filter((w) => w.id !== wallpaper.id));
      setSelectedWallpaperId(null);
      hapticSuccess();
      showToast('Wallpaper deleted');
    } catch {
      hapticError();
      showToast('Could not delete wallpaper.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleSelectMyUpload = (item: WallpaperItem) => {
    if (item.status === 'processing') {
      hapticLight();
      Alert.alert(
        'Upload is processing',
        'If processing was interrupted, choose the photo again to retry.',
        [
          { text: 'Close', style: 'cancel' },
          {
            text: 'Retry',
            onPress: () => {
              setRetryWallpaper(item);
              setUploadVisible(true);
            },
          },
        ],
      );
      return;
    }
    if (item.status === 'failed') {
      hapticError();
      Alert.alert(
        'Upload failed',
        item.processingError || 'Processing failed for this wallpaper.',
        [
          { text: 'Close', style: 'cancel' },
          {
            text: 'Retry',
            onPress: () => {
              setRetryWallpaper(item);
              setUploadVisible(true);
            },
          },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: () => void handleDelete(item),
          },
        ],
      );
      return;
    }
    setSelectedWallpaperId(item.id);
  };

  const handleReplacePhoto = async (wallpaper: WallpaperItem) => {
    if (!user || wallpaper.uploaderUid !== user.uid) return;
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      hapticError();
      showToast('Allow Photos access in iOS Settings to replace this wallpaper.');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      exif: true,
      quality: 1,
    });
    if (result.canceled || !result.assets?.[0]) return;

    const asset = result.assets[0];
    const capture = getReplacementCaptureMetadata(parseNativeIosExif(asset.exif));
    setReplacingId(wallpaper.id);
    try {
      const uploaded = await uploadWallpaperToVercelBlob(
        user,
        asset.uri,
        asset.mimeType,
        asset.fileName,
        {
          wallpaperId: wallpaper.id,
        },
      );
      const width = asset.width || wallpaper.width;
      const height = asset.height || wallpaper.height;
      const orientation = deriveOrientation(width, height);
      await replaceWallpaperImageRecord(
        wallpaper.id,
        {
          imageUrl: uploaded.imageUrl,
          thumbnailUrl: uploaded.thumbnailUrl,
          previewUrl: uploaded.previewUrl,
          width,
          height,
          fileSizeBytes: uploaded.fileSizeBytes,
          orientation,
        },
        wallpaper.imageUrl,
        capture,
      );
      const applyReplacement = (list: WallpaperItem[]) =>
        list.map((w) =>
          w.id === wallpaper.id
            ? {
                ...w,
                imageUrl: uploaded.imageUrl,
                thumbnailUrl: uploaded.thumbnailUrl || undefined,
                previewUrl: uploaded.previewUrl || undefined,
                width,
                height,
                fileSizeBytes: uploaded.fileSizeBytes,
                ...capture,
                orientation,
                status: 'published' as const,
              }
            : w,
        );
      setWallpapers(applyReplacement);
      setOwnWallpapers(applyReplacement);
      if (uploaded.imageUrl !== wallpaper.imageUrl) {
        void deleteVercelBlobImage(
          user,
          wallpaper.imageUrl,
          wallpaper.thumbnailUrl,
          wallpaper.previewUrl,
        );
      }
      hapticSuccess();
      showToast('Photo replaced & GPS metadata stripped');
    } catch (err) {
      hapticError();
      showToast(err instanceof Error ? err.message : 'Could not replace photo.');
    } finally {
      setReplacingId(null);
    }
  };

  const headerTitle =
    filters.tab === 'favorites'
      ? 'Favorites'
      : filters.tab === 'profile'
        ? 'Profile'
        : 'Free Walls';

  const headerSubtitle =
    filters.tab === 'profile'
      ? user
        ? 'Account, stats & preferences'
        : 'Sign in & preferences'
      : filters.tab === 'favorites'
        ? `${favoritedWallpapersCount} ${favoritedWallpapersCount === 1 ? 'wallpaper' : 'wallpapers'}`
        : 'Original photography';

  const scrollPaddingTop = 16 + insets.top + HEADER_HEIGHT;
  const scrollPaddingBottom = NAVBAR_HEIGHT + Math.max(insets.bottom, 12) + 24;
  const headerRefreshOffset = insets.top + HEADER_HEIGHT;

  const isFavoritesEmpty = filters.tab === 'favorites' && favoriteIds.size === 0;

  return (
    <View style={[styles.root, { backgroundColor: theme.bg }]}>
      <StatusBar style={isDark ? 'light' : 'dark'} />

      {/* Solid cap keeps collapsed header content clear of system status bar */}
      <View
        pointerEvents="none"
        style={[styles.statusBarCap, { height: insets.top, backgroundColor: theme.bg }]}
      />

      {/* Collapsible Top Header Bar */}
      <Animated.View
        pointerEvents={navHidden ? 'none' : 'auto'}
        style={[
          styles.topBar,
          {
            top: insets.top,
            height: HEADER_HEIGHT,
            backgroundColor: theme.bg,
            borderBottomColor: theme.border,
            opacity: headerCollapseAnim.interpolate({
              inputRange: [0, 1],
              outputRange: [1, 0],
            }),
            transform: [
              {
                translateY: headerCollapseAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0, -HEADER_HEIGHT],
                }),
              },
            ],
          },
        ]}
      >
        <Pressable
          onPress={() => {
            hapticLight();
            setNavHidden(false);
            if (filters.tab !== 'profile') {
              galleryListRef.current?.scrollToOffset({ offset: 0, animated: true });
            }
          }}
          style={styles.brandWrap}
        >
          <BrandLogo size={36} theme={theme} />
          <View style={styles.brandTextCol}>
            <Text numberOfLines={1} style={[styles.brand, { color: theme.text }]}>
              {headerTitle}
            </Text>
            <Text numberOfLines={1} style={[styles.brandTagline, { color: theme.textSubtle }]}>
              {headerSubtitle}
            </Text>
          </View>
        </Pressable>

        <View style={styles.topActions}>
          {user ? (
            <Pressable
              onPress={() => {
                hapticLight();
                handleSelectTab('profile');
              }}
              accessibilityRole="button"
              accessibilityLabel="Open profile"
              style={[
                styles.avatarChip,
                {
                  backgroundColor: theme.surfaceElevated,
                  borderColor: filters.tab === 'profile' ? theme.text : theme.border,
                },
              ]}
            >
              {user.photoURL ? (
                <Image source={{ uri: user.photoURL }} style={styles.topAvatar} />
              ) : (
                <View style={[styles.topAvatarFallback, { backgroundColor: theme.accentBg }]}>
                  <Text style={[styles.topAvatarInitial, { color: theme.accentText }]}>
                    {(user.displayName || 'P').charAt(0).toUpperCase()}
                  </Text>
                </View>
              )}
            </Pressable>
          ) : filters.tab !== 'profile' ? (
            <Pressable
              onPress={handleHeaderSignInPress}
              disabled={authLoading}
              accessibilityRole="button"
              accessibilityLabel="Sign in"
              style={[
                styles.signInBtn,
                { backgroundColor: theme.accentBg },
              ]}
            >
              <Text style={[styles.signInBtnText, { color: theme.accentText }]}>
                {authLoading ? '...' : 'Sign In'}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </Animated.View>

      {/* Main Content */}
      {filters.tab === 'profile' ? (
        <ProfileView
          user={user}
          authLoading={authLoading}
          appleAvailable={appleAvailable}
          headerOffset={headerRefreshOffset}
          myUploads={ownWallpapers}
          favoriteIds={favoriteIds}
          pullRefreshing={pullRefreshing}
          theme={theme}
          themePreference={themePreference}
          hapticsEnabled={hapticsEnabledState}
          onPullRefresh={() => void loadWallpapers('pull')}
          onSignIn={() => void handleGoogleSignIn()}
          onSignInApple={() => void handleAppleSignIn()}
          onSignOut={() => void handleSignOut()}
          onOpenUpload={() => setUploadVisible(true)}
          onSelectWallpaper={handleSelectMyUpload}
          onToggleFavorite={(w) => void handleToggleFavorite(w)}
          onChangeThemePreference={handleChangeThemePreference}
          onToggleHaptics={handleToggleHaptics}
          onClearGuestFavorites={handleClearGuestFavorites}
          pendingGuestFavoritesCount={pendingGuestFavorites.length}
          onRetryFavoritesSync={() => void handleRetryFavoritesSync()}
          onShowToast={showToast}
          onScroll={handleFeedScroll}
        />
      ) : loading ? (
        <ScrollView
          contentContainerStyle={[
            styles.listContent,
            { paddingTop: scrollPaddingTop, paddingBottom: scrollPaddingBottom },
          ]}
          showsVerticalScrollIndicator={false}
          contentInsetAdjustmentBehavior="never"
          automaticallyAdjustContentInsets={false}
        >
          <View style={styles.skeletonSearchWrap}>
            <View style={[styles.skeletonSearch, { backgroundColor: theme.surfaceElevated }]} />
            <View style={styles.skeletonPillsRow}>
              <View style={[styles.skeletonPill, { width: 76, backgroundColor: theme.surfaceElevated }]} />
              <View style={[styles.skeletonPill, { width: 90, backgroundColor: theme.surfaceElevated }]} />
              <View style={[styles.skeletonPill, { width: 72, backgroundColor: theme.surfaceElevated }]} />
              <View style={[styles.skeletonPill, { width: 84, backgroundColor: theme.surfaceElevated }]} />
            </View>
          </View>
          <View style={styles.masonryRow}>
            <View style={styles.masonryCol}>
              {SKELETON_RATIOS_LEFT.map((ratio, idx) => (
                <View key={`sk-l-${idx}`} style={styles.skeletonCard}>
                  <View
                    style={[
                      styles.skeletonImage,
                      { aspectRatio: ratio, backgroundColor: theme.surfaceElevated },
                    ]}
                  />
                  <View style={[styles.skeletonLineLg, { backgroundColor: theme.surfaceElevated }]} />
                  <View style={[styles.skeletonLineSm, { backgroundColor: theme.surfaceElevated }]} />
                </View>
              ))}
            </View>
            <View style={styles.masonryCol}>
              {SKELETON_RATIOS_RIGHT.map((ratio, idx) => (
                <View key={`sk-r-${idx}`} style={styles.skeletonCard}>
                  <View
                    style={[
                      styles.skeletonImage,
                      { aspectRatio: ratio, backgroundColor: theme.surfaceElevated },
                    ]}
                  />
                  <View style={[styles.skeletonLineLg, { backgroundColor: theme.surfaceElevated }]} />
                  <View style={[styles.skeletonLineSm, { backgroundColor: theme.surfaceElevated }]} />
                </View>
              ))}
            </View>
          </View>
        </ScrollView>
      ) : (
        <FlatList
          ref={galleryListRef}
          data={masonryBlocks}
          keyExtractor={(block) => block.key}
          contentContainerStyle={[
            styles.listContent,
            { paddingTop: scrollPaddingTop, paddingBottom: scrollPaddingBottom },
          ]}
          showsVerticalScrollIndicator={false}
          contentInsetAdjustmentBehavior="never"
          automaticallyAdjustContentInsets={false}
          keyboardDismissMode="on-drag"
          onScroll={handleFeedScroll}
          scrollEventThrottle={16}
          initialNumToRender={2}
          maxToRenderPerBatch={2}
          windowSize={5}
          removeClippedSubviews={Platform.OS === 'android'}
          ListHeaderComponent={
            showFilterControls || filters.tab === 'favorites' ? (
              <ExploreListHeader
                searchQuery={filters.searchQuery}
                selectedTag={filters.selectedTag}
                popularTags={popularTags}
                hasSheetFilters={hasSheetFilters}
                hasActiveFilters={hasActiveFilters}
                resultCount={visibleWallpapers.length}
                hasMoreArchive={archivePagination.hasMore}
                loadedArchiveCount={wallpapers.length}
                isFavoritesTab={filters.tab === 'favorites'}
                isSignedIn={Boolean(user)}
                favoritesSyncStatus={favoritesSyncStatus}
                pendingGuestFavoritesCount={pendingGuestFavorites.length}
                favoritesSyncMessage={favoritesSyncMessage}
                theme={theme}
                onChangeSearchQuery={(q) =>
                  setFilters((prev) => ({ ...prev, searchQuery: q }))
                }
                onClearSearch={() => setFilters((prev) => ({ ...prev, searchQuery: '' }))}
                onOpenSortFilter={() => setSortFilterVisible(true)}
                onSelectTag={(tag) => setFilters((prev) => ({ ...prev, selectedTag: tag }))}
                onResetFilters={() =>
                  setFilters((prev) => ({ ...DEFAULT_FILTERS, tab: prev.tab }))
                }
                onRetryFavoritesSync={() => void handleRetryFavoritesSync()}
                onSignIn={handleHeaderSignInPress}
                onClearGuestFavorites={handleClearGuestFavorites}
              />
            ) : undefined
          }
          onEndReached={() => {
            if (filters.tab === 'explore' && archivePagination.hasMore && !loadingMoreArchive) {
              void loadMoreArchivePage();
            }
          }}
          onEndReachedThreshold={0.4}
          ListFooterComponent={
            filters.tab === 'explore' &&
            (archivePagination.hasMore || loadingMoreArchive || loadMoreArchiveError) ? (
              <View style={styles.archiveFooter}>
                {loadMoreArchiveError ? (
                  <Pressable
                    onPress={() => void loadMoreArchivePage()}
                    accessibilityRole="button"
                    accessibilityLabel="Retry loading more wallpapers"
                    style={[
                      styles.archiveActionBtn,
                      { backgroundColor: theme.surface, borderColor: theme.border },
                    ]}
                  >
                    <Ionicons name="refresh-outline" size={14} color={theme.text} />
                    <Text style={[styles.archiveActionText, { color: theme.text }]}>
                      Could not load more — Retry page load
                    </Text>
                  </Pressable>
                ) : loadingMoreArchive ? (
                  <View style={styles.archiveLoadingRow}>
                    <ActivityIndicator size="small" color={theme.textMuted} />
                    <Text style={[styles.archiveHintText, { color: theme.textSubtle }]}>
                      Loading more wallpapers...
                    </Text>
                  </View>
                ) : (
                  <Pressable
                    onPress={() => void loadMoreArchivePage()}
                    accessibilityRole="button"
                    accessibilityLabel="Load more wallpapers"
                    style={[
                      styles.archiveActionBtn,
                      { backgroundColor: theme.surface, borderColor: theme.border },
                    ]}
                  >
                    <Text style={[styles.archiveActionText, { color: theme.text }]}>
                      Load more from archive
                    </Text>
                  </Pressable>
                )}
              </View>
            ) : undefined
          }
          refreshControl={
            <RefreshControl
              refreshing={pullRefreshing}
              onRefresh={() => void loadWallpapers('pull')}
              tintColor={theme.text}
              progressViewOffset={headerRefreshOffset}
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Ionicons
                name={isFavoritesEmpty ? 'heart-outline' : 'images-outline'}
                size={34}
                color={theme.textSubtle}
              />
              <Text style={[styles.emptyTitle, { color: theme.text }]}>
                {wallpapers.length === 0
                  ? 'No wallpapers available'
                  : isFavoritesEmpty
                    ? 'No favorites yet'
                    : 'No wallpapers match these filters'}
              </Text>
              <Text style={[styles.emptySub, { color: theme.textSubtle }]}>
                {wallpapers.length === 0
                  ? 'Pull down or tap Refresh to load the latest wallpapers.'
                  : isFavoritesEmpty
                    ? user
                      ? 'Tap the heart on any wallpaper in Explore to sync it across devices.'
                      : 'Tap the heart on any wallpaper to save it on this device, or sign in to sync across devices.'
                    : archivePagination.hasMore && filters.tab === 'explore'
                      ? `Loaded ${wallpapers.length} wallpapers so far. Load more from the archive or reset your filters.`
                      : 'Try clearing your search or adjusting your filters.'}
              </Text>
              <View style={styles.emptyActionsRow}>
                {archivePagination.hasMore && filters.tab === 'explore' && hasActiveFilters && (
                  <Pressable
                    onPress={() => {
                      hapticLight();
                      void loadMoreArchivePage();
                    }}
                    style={[styles.emptyAction, { backgroundColor: theme.surfaceElevated }]}
                  >
                    <Text style={[styles.emptyActionText, { color: theme.text }]}>
                      Load more from archive
                    </Text>
                  </Pressable>
                )}
                <Pressable
                  onPress={() => {
                    hapticLight();
                    if (wallpapers.length === 0) {
                      void loadWallpapers('pull');
                    } else if (isFavoritesEmpty) {
                      handleSelectTab('explore');
                    } else {
                      setFilters((prev) => ({
                        ...DEFAULT_FILTERS,
                        tab: prev.tab,
                      }));
                    }
                  }}
                  style={[styles.emptyAction, { backgroundColor: theme.accentBg }]}
                >
                  <Text style={[styles.emptyActionText, { color: theme.accentText }]}>
                    {wallpapers.length === 0
                      ? 'Refresh'
                      : isFavoritesEmpty
                        ? 'Browse wallpapers'
                        : 'Reset Filters'}
                  </Text>
                </Pressable>
              </View>
            </View>
          }
          renderItem={({ item: block }) => (
            <View style={styles.masonryRow}>
              <View style={styles.masonryCol}>
                {block.left.map((item) => (
                  <WallpaperCard
                    key={item.id}
                    wallpaper={item}
                    isFavorited={favoriteIds.has(item.id)}
                    priority={block.startIndex === 0 ? 'high' : 'normal'}
                    theme={theme}
                    onPress={() => setSelectedWallpaperId(item.id)}
                    onToggleFavorite={() => void handleToggleFavorite(item)}
                  />
                ))}
              </View>
              <View style={styles.masonryCol}>
                {block.right.map((item) => (
                  <WallpaperCard
                    key={item.id}
                    wallpaper={item}
                    isFavorited={favoriteIds.has(item.id)}
                    priority={block.startIndex === 0 ? 'high' : 'normal'}
                    theme={theme}
                    onPress={() => setSelectedWallpaperId(item.id)}
                    onToggleFavorite={() => void handleToggleFavorite(item)}
                  />
                ))}
              </View>
            </View>
          )}
        />
      )}

      {/* Floating Liquid Glass Bottom Navbar (with integrated center + upload action) */}
      <LiquidGlassNavbar
        activeTab={filters.tab}
        userPhotoUrl={user?.photoURL ?? null}
        isSignedIn={Boolean(user)}
        hidden={navHidden}
        theme={theme}
        onSelectTab={handleSelectTab}
        onPressUpload={() => setUploadVisible(true)}
      />

      <SortFilterSheet
        visible={sortFilterVisible}
        sortBy={filters.sortBy}
        deviceType={filters.deviceType}
        orientation={filters.orientation}
        resultCount={visibleWallpapers.length}
        theme={theme}
        onChangeSort={(sortBy) => setFilters((prev) => ({ ...prev, sortBy }))}
        onChangeDeviceType={(deviceType) => setFilters((prev) => ({ ...prev, deviceType }))}
        onChangeOrientation={(orientation) => setFilters((prev) => ({ ...prev, orientation }))}
        onReset={() =>
          setFilters((prev) => ({
            ...prev,
            sortBy: DEFAULT_FILTERS.sortBy,
            deviceType: DEFAULT_FILTERS.deviceType,
            orientation: DEFAULT_FILTERS.orientation,
          }))
        }
        onClose={() => setSortFilterVisible(false)}
      />

      {/* Modals */}
      <WallpaperDetailModal
        wallpaper={selectedWallpaper}
        isFavorited={selectedWallpaper ? favoriteIds.has(selectedWallpaper.id) : false}
        canDelete={Boolean(user && selectedWallpaper && selectedWallpaper.uploaderUid === user.uid)}
        deleting={Boolean(selectedWallpaper && deletingId === selectedWallpaper.id)}
        replacing={Boolean(selectedWallpaper && replacingId === selectedWallpaper.id)}
        saving={Boolean(selectedWallpaper && savingId === selectedWallpaper.id)}
        hasPrev={selectedIndex > 0}
        hasNext={selectedIndex >= 0 && selectedIndex < visibleWallpapers.length - 1}
        theme={theme}
        onClose={() => setSelectedWallpaperId(null)}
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
        onToggleFavorite={(w) => void handleToggleFavorite(w)}
        onSaveToPhotos={(w, request) => handleSaveToPhotos(w, request)}
        relatedWallpapers={relatedWallpapers}
        onSelectRelated={(w) => setSelectedWallpaperId(w.id)}
        onSelectTag={(tag) => {
          setNavHidden(false);
          setFilters((prev) => ({ ...prev, tab: 'explore', selectedTag: tag }));
        }}
        onSelectQuery={(queryText) => {
          setNavHidden(false);
          setFilters({
            ...DEFAULT_FILTERS,
            tab: 'explore',
            searchQuery: queryText,
          });
        }}
        onDelete={(w) => void handleDelete(w)}
        onReplacePhoto={(w) => void handleReplacePhoto(w)}
      />

      <UploadModal
        visible={uploadVisible}
        user={user}
        authLoading={authLoading}
        appleAvailable={appleAvailable}
        theme={theme}
        retryWallpaper={retryWallpaper}
        onClose={() => {
          setUploadVisible(false);
          setRetryWallpaper(null);
        }}
        onSignIn={() => void handleGoogleSignIn()}
        onSignInApple={() => void handleAppleSignIn()}
        onUploadSuccess={(created) => {
          setWallpapers((prev) => {
            const next = [created, ...prev.filter((w) => w.id !== created.id)];
            prefetchTopPreviews(next);
            void AsyncStorage.setItem(FEED_CACHE_KEY, JSON.stringify(next.slice(0, 30))).catch(
              () => {},
            );
            return next;
          });
          setOwnWallpapers((prev) => [created, ...prev.filter((w) => w.id !== created.id)]);
        }}
        onBatchUploadComplete={(publishedItems) => {
          setFilters(DEFAULT_FILTERS);
          setNavHidden(false);
          galleryListRef.current?.scrollToOffset({ offset: 0, animated: false });
          const summary = formatPublishedAlertContent(publishedItems);
          if (summary.viewWallpaperId) {
            Alert.alert(summary.title, summary.message, [
              { text: 'Done', style: 'cancel' },
              { text: 'View photo', onPress: () => setSelectedWallpaperId(summary.viewWallpaperId) },
            ]);
          } else {
            Alert.alert(summary.title, summary.message, [{ text: 'Done' }]);
          }
        }}
        onOwnUploadsChanged={() => {
          void loadOwnWallpapers();
        }}
      />

      {/* Toast positioned cleanly above the Liquid Glass dock */}
      {toast && (
        <View
          pointerEvents="none"
          style={[
            styles.toast,
            {
              backgroundColor: theme.accentBg,
              bottom: navHidden
                ? Math.max(insets.bottom, 16)
                : NAVBAR_HEIGHT + Math.max(insets.bottom, 12) + 14,
            },
          ]}
        >
          <Text style={[styles.toastText, { color: theme.accentText }]}>{toast}</Text>
        </View>
      )}

      {!splashFinished && (
        <SplashOverlay theme={theme} onFinish={() => setSplashFinished(true)} />
      )}
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <FreeWallsMobile />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  statusBarCap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 25,
  },
  topBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  brandWrap: {
    flex: 1,
    minHeight: 44,
    marginRight: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  brandTextCol: { flex: 1 },
  brand: { fontSize: 19, fontWeight: '800', letterSpacing: -0.5 },
  brandTagline: { fontSize: 11, marginTop: 1 },
  topActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  avatarChip: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1.5,
    padding: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topAvatar: {
    width: '100%',
    height: '100%',
    borderRadius: 19,
  },
  topAvatarFallback: {
    width: '100%',
    height: '100%',
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topAvatarInitial: { fontSize: 14, fontWeight: '700' },
  signInBtn: {
    minHeight: 44,
    minWidth: 68,
    paddingHorizontal: 14,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  signInBtnText: { fontSize: 12.5, fontWeight: '700' },
  listContent: { padding: 16, paddingBottom: 168 },
  masonryRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 14,
  },
  masonryCol: {
    flex: 1,
  },
  skeletonSearchWrap: { gap: 10, marginBottom: 14 },
  skeletonSearch: { height: 44, borderRadius: 14 },
  skeletonPillsRow: { flexDirection: 'row', gap: 8 },
  skeletonPill: { height: 30, borderRadius: 10 },
  skeletonCard: { marginBottom: 18, gap: 6 },
  skeletonImage: { width: '100%', borderRadius: 14 },
  skeletonLineLg: { height: 12, width: '72%', borderRadius: 6, marginTop: 2 },
  skeletonLineSm: { height: 10, width: '52%', borderRadius: 5 },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 56,
    paddingHorizontal: 24,
    gap: 8,
  },
  emptyTitle: { fontSize: 16, fontWeight: '700', textAlign: 'center' },
  emptySub: { fontSize: 13, textAlign: 'center', lineHeight: 19 },
  emptyActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 10,
    marginTop: 10,
  },
  emptyAction: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
  },
  emptyActionText: { fontSize: 13, fontWeight: '600' },
  archiveFooter: {
    paddingTop: 16,
    paddingBottom: 8,
    alignItems: 'center',
  },
  archiveLoadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
  },
  archiveHintText: {
    fontSize: 12.5,
    fontWeight: '500',
  },
  archiveActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  archiveActionText: {
    fontSize: 13,
    fontWeight: '600',
  },
  toast: {
    position: 'absolute',
    left: 20,
    right: 20,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 14,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    zIndex: 40,
  },
  toastText: { fontSize: 13, fontWeight: '600', textAlign: 'center' },
});
