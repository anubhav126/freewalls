import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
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
  TextInput,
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
  hapticSelection,
  hapticSuccess,
  setHapticsEnabled,
} from './src/utils/haptics';
import {
  auth,
  deleteWallpaperInFirestore,
  ensureUserProfile,
  fetchPublicWallpapers,
  fetchUserFavoriteIds,
  fetchUserOwnWallpapers,
  getWallpaperPreviewUrl,
  incrementWallpaperDownloadsInFirestore,
  replaceWallpaperImageRecord,
  signInWithAppleCredential,
  signOutUser,
  toggleFavoriteInFirestore,
} from './src/lib/firebase';
import { signInWithGoogleInExpo } from './src/lib/googleAuth';
import { saveWallpaperToPhotos, uploadWallpaperToVercelBlob } from './src/lib/blobUpload';
import { WallpaperCard } from './src/components/WallpaperCard';
import { WallpaperDetailModal } from './src/components/WallpaperDetailModal';
import { UploadModal } from './src/components/UploadModal';
import { SortFilterSheet } from './src/components/SortFilterSheet';
import { LiquidGlassNavbar, NAVBAR_HEIGHT } from './src/components/LiquidGlassNavbar';
import { ProfileView } from './src/components/ProfileView';
import { BrandLogo } from './src/components/BrandLogo';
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
  const [ownWallpapers, setOwnWallpapers] = useState<WallpaperItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(new Set());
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
  const [savingId, setSavingId] = useState<string | null>(null);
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
      try {
        const currentUser = userRef.current;
        const [items, own] = await Promise.all([
          fetchPublicWallpapers(),
          currentUser ? fetchUserOwnWallpapers(currentUser.uid).catch(() => null) : Promise.resolve(null),
        ]);
        hasCachedFeedRef.current = true;
        setWallpapers(items);
        if (own) setOwnWallpapers(own);
        prefetchTopPreviews(items);
        void AsyncStorage.setItem(FEED_CACHE_KEY, JSON.stringify(items.slice(0, 30))).catch(
          () => {},
        );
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

  // Hydrate cached feed immediately on launch while fetching fresh catalog in parallel
  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(FEED_CACHE_KEY)
      .then((raw) => {
        if (!active || !raw || hasCachedFeedRef.current) return;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          hasCachedFeedRef.current = true;
          setWallpapers(parsed as WallpaperItem[]);
          setLoading(false);
          prefetchTopPreviews(parsed as WallpaperItem[]);
        }
      })
      .catch(() => {});

    void loadWallpapers('initial');
    return () => {
      active = false;
    };
  }, [loadWallpapers]);

  // Sync favorites from Firestore (signed-in) or AsyncStorage (guest)
  useEffect(() => {
    if (!authReady) return;
    let active = true;

    if (!user) {
      setOwnWallpapers([]);
      AsyncStorage.getItem(GUEST_FAVORITES_KEY)
        .then((raw) => {
          if (!active) return;
          if (!raw) {
            setFavoriteIds(new Set());
            return;
          }
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            setFavoriteIds(new Set(parsed.filter((x): x is string => typeof x === 'string')));
          }
        })
        .catch(() => {});
      return () => {
        active = false;
      };
    }

    void ensureUserProfile(user).catch(() => {});
    Promise.all([fetchUserFavoriteIds(user.uid), fetchUserOwnWallpapers(user.uid)])
      .then(([ids, own]) => {
        if (active) {
          setFavoriteIds(new Set(ids));
          setOwnWallpapers(own);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [authReady, user]);

  const favoritedWallpapersCount = useMemo(
    () => wallpapers.filter((w) => favoriteIds.has(w.id)).length,
    [wallpapers, favoriteIds],
  );

  const showFilterControls =
    filters.tab === 'explore' ||
    (filters.tab === 'favorites' && favoritedWallpapersCount >= 10);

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
    setFavoriteIds(new Set());
    void AsyncStorage.removeItem(GUEST_FAVORITES_KEY);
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
    const currentlyFav = favoriteIds.has(wallpaper.id);
    const delta = currentlyFav ? -1 : 1;

    const nextFavs = new Set(favoriteIds);
    if (currentlyFav) nextFavs.delete(wallpaper.id);
    else nextFavs.add(wallpaper.id);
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

    if (!user) {
      void AsyncStorage.setItem(GUEST_FAVORITES_KEY, JSON.stringify(Array.from(nextFavs)));
      showToast(currentlyFav ? 'Removed from favorites' : 'Favorited locally (sign in to sync)');
      return;
    }

    try {
      await toggleFavoriteInFirestore(user, wallpaper.id, currentlyFav);
      showToast(currentlyFav ? 'Removed from favorites' : 'Added to favorites');
    } catch {
      hapticError();
      setFavoriteIds(favoriteIds);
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
    }
  };

  const handleSaveToPhotos = async (wallpaper: WallpaperItem): Promise<boolean> => {
    setSavingId(wallpaper.id);
    try {
      await saveWallpaperToPhotos(wallpaper);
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
      showToast('Processing your wallpaper...');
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
      quality: 1,
    });
    if (result.canceled || !result.assets?.[0]) return;

    const asset = result.assets[0];
    setReplacingId(wallpaper.id);
    try {
      const uploaded = await uploadWallpaperToVercelBlob(
        user,
        asset.uri,
        asset.mimeType,
        asset.fileName,
        {
          wallpaperId: wallpaper.id,
          previousImageUrl: wallpaper.imageUrl,
          previousThumbnailUrl: wallpaper.thumbnailUrl,
          previousPreviewUrl: wallpaper.previewUrl,
        },
      );
      const width = asset.width || wallpaper.width;
      const height = asset.height || wallpaper.height;
      const orientation = deriveOrientation(width, height);
      await replaceWallpaperImageRecord(wallpaper.id, {
        imageUrl: uploaded.imageUrl,
        thumbnailUrl: uploaded.thumbnailUrl,
        previewUrl: uploaded.previewUrl,
        width,
        height,
        fileSizeBytes: uploaded.fileSizeBytes,
        orientation,
      });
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
                orientation,
                status: 'published' as const,
              }
            : w,
        );
      setWallpapers(applyReplacement);
      setOwnWallpapers(applyReplacement);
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
        : 'Free forever · Original full quality';

  const scrollPaddingTop = 16 + insets.top + HEADER_HEIGHT;
  const scrollPaddingBottom = NAVBAR_HEIGHT + Math.max(insets.bottom, 12) + 24;
  const headerRefreshOffset = insets.top + HEADER_HEIGHT;

  const renderFilterHeader = () => {
    return (
      <View style={styles.listHeader}>
        {/* Search Bar + Sort & Filter Button */}
        <View style={styles.searchRow}>
          <View
            style={[
              styles.searchBar,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}
          >
            <Ionicons name="search-outline" size={16} color={theme.textSubtle} />
            <TextInput
              value={filters.searchQuery}
              onChangeText={(q) => setFilters((prev) => ({ ...prev, searchQuery: q }))}
              returnKeyType="search"
              placeholder="Search wallpapers"
              placeholderTextColor={theme.textSubtle}
              style={[styles.searchInput, { color: theme.text }]}
            />
            {filters.searchQuery.length > 0 && (
              <Pressable
                onPress={() => {
                  hapticSelection();
                  setFilters((prev) => ({ ...prev, searchQuery: '' }));
                }}
                accessibilityRole="button"
                accessibilityLabel="Clear search"
                style={styles.searchClearBtn}
              >
                <Ionicons name="close-circle" size={18} color={theme.textSubtle} />
              </Pressable>
            )}
          </View>

          <Pressable
            onPress={() => {
              hapticLight();
              setSortFilterVisible(true);
            }}
            accessibilityRole="button"
            accessibilityLabel="Sort and filter"
            style={[
              styles.sortFilterBtn,
              {
                backgroundColor: hasSheetFilters ? theme.accentBg : theme.surface,
                borderColor: hasSheetFilters ? theme.accentBg : theme.border,
              },
            ]}
          >
            <Ionicons
              name="options-outline"
              size={18}
              color={hasSheetFilters ? theme.accentText : theme.text}
            />
          </Pressable>
        </View>

        {/* Popular Tag Filters (only chip row) */}
        {popularTags.length > 0 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterRow}
          >
            <Pressable
              onPress={() => {
                if (filters.selectedTag !== null) {
                  hapticSelection();
                  setFilters((prev) => ({ ...prev, selectedTag: null }));
                }
              }}
              style={[
                styles.tagChip,
                {
                  backgroundColor:
                    filters.selectedTag === null ? theme.accentBg : theme.surfaceElevated,
                },
              ]}
            >
              <Text
                style={[
                  styles.tagChipText,
                  { color: filters.selectedTag === null ? theme.accentText : theme.textMuted },
                ]}
              >
                All tags
              </Text>
            </Pressable>
            {popularTags.map(({ tag }) => {
              const active = filters.selectedTag === tag;
              return (
                <Pressable
                  key={tag}
                  onPress={() => {
                    hapticSelection();
                    setFilters((prev) => ({
                      ...prev,
                      selectedTag: prev.selectedTag === tag ? null : tag,
                    }));
                  }}
                  style={[
                    styles.tagChip,
                    { backgroundColor: active ? theme.accentBg : theme.surfaceElevated },
                  ]}
                >
                  <Text
                    style={[
                      styles.tagChipText,
                      { color: active ? theme.accentText : theme.textMuted },
                    ]}
                  >
                    {tag}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}

        {/* Active Filter Count & Quick Reset */}
        {hasActiveFilters && (
          <View style={styles.resultsBar}>
            <Text style={[styles.resultsCount, { color: theme.textSubtle }]}>
              {visibleWallpapers.length} {visibleWallpapers.length === 1 ? 'wallpaper' : 'wallpapers'}
            </Text>
            <Pressable
              onPress={() => {
                hapticSelection();
                setFilters((prev) => ({ ...DEFAULT_FILTERS, tab: prev.tab }));
              }}
              style={[styles.clearFiltersBtn, { backgroundColor: theme.surfaceElevated }]}
            >
              <Ionicons name="refresh-outline" size={12} color={theme.textMuted} />
              <Text style={[styles.clearFiltersText, { color: theme.textMuted }]}>Reset</Text>
            </Pressable>
          </View>
        )}
      </View>
    );
  };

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
            <Text style={[styles.brand, { color: theme.text }]}>{headerTitle}</Text>
            <Text style={[styles.brandTagline, { color: theme.textSubtle }]}>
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
          ListHeaderComponent={showFilterControls ? renderFilterHeader() : undefined}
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
                    ? 'Tap the heart on any wallpaper in Explore to save it here.'
                    : 'Try clearing your search or adjusting your filters.'}
              </Text>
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
        onSaveToPhotos={(w) => handleSaveToPhotos(w)}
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
        onClose={() => setUploadVisible(false)}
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
          setFilters(DEFAULT_FILTERS);
          setNavHidden(false);
          galleryListRef.current?.scrollToOffset({ offset: 0, animated: false });
          showToast(`Published "${created.title}" in full quality`);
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
  listHeader: { gap: 10, marginBottom: 14 },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 44,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
  },
  searchInput: { flex: 1, fontSize: 14 },
  searchClearBtn: {
    width: 44,
    height: 44,
    marginRight: -10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sortFilterBtn: {
    width: 44,
    height: 44,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterRow: { gap: 8, paddingVertical: 2, alignItems: 'center' },
  tagChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  tagChipText: { fontSize: 12, fontWeight: '500' },
  resultsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  resultsCount: { fontSize: 12, fontWeight: '500' },
  clearFiltersBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  clearFiltersText: { fontSize: 11.5, fontWeight: '600' },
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
  emptyAction: {
    marginTop: 10,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
  },
  emptyActionText: { fontSize: 13, fontWeight: '600' },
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
