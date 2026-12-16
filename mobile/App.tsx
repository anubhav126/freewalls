import React, { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  Image,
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
import * as WebBrowser from 'expo-web-browser';
import * as Google from 'expo-auth-session/providers/google';
import * as ImagePicker from 'expo-image-picker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { onAuthStateChanged, type User } from 'firebase/auth';
import type {
  SortOption,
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
  FIREBASE_CONFIG,
  incrementWallpaperDownloadsInFirestore,
  replaceWallpaperImageRecord,
  signInWithGoogleIdToken,
  signOutUser,
  toggleFavoriteInFirestore,
} from './src/lib/firebase';
import { saveWallpaperToPhotos, uploadWallpaperToVercelBlob } from './src/lib/blobUpload';
import { WallpaperCard } from './src/components/WallpaperCard';
import { WallpaperDetailModal } from './src/components/WallpaperDetailModal';
import { UploadModal } from './src/components/UploadModal';
import { LiquidGlassNavbar } from './src/components/LiquidGlassNavbar';
import { ProfileView } from './src/components/ProfileView';
import { BrandLogo } from './src/components/BrandLogo';
import { SplashOverlay } from './src/components/SplashOverlay';

WebBrowser.maybeCompleteAuthSession();

const THEME_STORAGE_KEY = 'freewalls-mobile-theme';
const HAPTICS_STORAGE_KEY = 'freewalls-mobile-haptics';
const GUEST_FAVORITES_KEY = 'freewalls-mobile-guest-favorites';

const DEFAULT_FILTERS: WallpaperFilterState = {
  searchQuery: '',
  deviceType: 'all',
  orientation: 'all',
  selectedTag: null,
  tab: 'explore',
  sortBy: 'newest',
};

const SORT_OPTIONS: { key: SortOption; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'newest', label: 'Newest', icon: 'time-outline' },
  { key: 'popular', label: 'Most Liked', icon: 'heart-outline' },
  { key: 'downloads', label: 'Most Saved', icon: 'download-outline' },
];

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

  const [wallpapers, setWallpapers] = useState<WallpaperItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(new Set());
  const [filters, setFilters] = useState<WallpaperFilterState>(DEFAULT_FILTERS);

  const [navHidden, setNavHidden] = useState(false);
  const galleryScrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const lastScrollYRef = useRef(0);
  const scrollAnchorRef = useRef<{ y: number; dir: 'up' | 'down' | 'none' }>({
    y: 0,
    dir: 'none',
  });

  const [selectedWallpaperId, setSelectedWallpaperId] = useState<string | null>(null);
  const [uploadVisible, setUploadVisible] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [replacingId, setReplacingId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [googleRequest, googleResponse, promptGoogleAsync] = Google.useIdTokenAuthRequest({
    clientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || FIREBASE_CONFIG.webClientId,
    iosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID || undefined,
  });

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
  }, []);

  // Subscribe to Firebase Auth
  useEffect(() => {
    return onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
  }, []);

  // Complete Google Sign-In when OAuth response arrives
  useEffect(() => {
    if (googleResponse?.type !== 'success') {
      if (googleResponse?.type === 'error' || googleResponse?.type === 'dismiss') {
        setAuthLoading(false);
      }
      return;
    }
    const idToken = googleResponse.params?.id_token;
    if (!idToken) {
      setAuthLoading(false);
      hapticError();
      showToast('Google sign-in did not return an ID token.');
      return;
    }

    signInWithGoogleIdToken(idToken)
      .then((signedIn) => {
        hapticSuccess();
        showToast(`Signed in as ${signedIn.displayName || 'Photographer'}`);
      })
      .catch((err) => {
        hapticError();
        showToast(err instanceof Error ? err.message : 'Google sign-in failed.');
      })
      .finally(() => {
        setAuthLoading(false);
      });
  }, [googleResponse, showToast]);

  const loadWallpapers = useCallback(
    async (mode: 'initial' | 'pull' | 'manual' = 'initial') => {
      if (mode === 'pull') setPullRefreshing(true);
      else if (mode === 'manual') setManualRefreshing(true);
      else setLoading(true);
      try {
        const items = await fetchPublicWallpapers();
        setWallpapers(items);
        if (mode !== 'initial') hapticSuccess();
      } catch {
        hapticError();
        showToast('Could not load wallpapers. Pull to refresh.');
      } finally {
        setLoading(false);
        setPullRefreshing(false);
        setManualRefreshing(false);
      }
    },
    [showToast],
  );

  useEffect(() => {
    void loadWallpapers();
  }, [loadWallpapers]);

  // Sync favorites from Firestore (signed-in) or AsyncStorage (guest)
  useEffect(() => {
    if (!authReady) return;
    let active = true;

    if (!user) {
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

    ensureUserProfile(user)
      .then(() => fetchUserFavoriteIds(user.uid))
      .then((ids) => {
        if (active) setFavoriteIds(new Set(ids));
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [authReady, user]);

  const popularTags = useMemo(() => extractPopularTags(wallpapers, 12), [wallpapers]);

  const visibleWallpapers = useMemo(
    () => filterWallpapers(wallpapers, filters, favoriteIds, user?.uid ?? null),
    [wallpapers, filters, favoriteIds, user?.uid],
  );

  // Distribute cards into two balanced masonry columns by clamped aspect ratio
  const masonryColumns = useMemo(() => {
    const left: WallpaperItem[] = [];
    const right: WallpaperItem[] = [];
    let leftHeight = 0;
    let rightHeight = 0;

    for (const item of visibleWallpapers) {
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

    return { left, right };
  }, [visibleWallpapers]);

  const hasActiveFilters = Boolean(
    filters.searchQuery.trim() ||
      filters.deviceType !== 'all' ||
      filters.orientation !== 'all' ||
      filters.selectedTag !== null ||
      filters.sortBy !== 'newest',
  );

  const selectedWallpaper = useMemo(
    () => wallpapers.find((w) => w.id === selectedWallpaperId) ?? null,
    [wallpapers, selectedWallpaperId],
  );

  const selectedIndex = useMemo(
    () => (selectedWallpaperId ? visibleWallpapers.findIndex((w) => w.id === selectedWallpaperId) : -1),
    [visibleWallpapers, selectedWallpaperId],
  );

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
      galleryScrollRef.current?.scrollTo({ y: 0, animated: true });
      return;
    }
    setFilters((prev) => ({ ...prev, tab }));
  };

  const handleChangeThemePreference = (next: ThemePreference) => {
    setThemePreference(next);
    void AsyncStorage.setItem(THEME_STORAGE_KEY, next);
  };

  const handleToggleQuickTheme = () => {
    hapticSelection();
    const next: ThemePreference = isDark ? 'light' : 'dark';
    handleChangeThemePreference(next);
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

  const handleGoogleSignIn = () => {
    if (!googleRequest) {
      hapticError();
      showToast('Add EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID in mobile/.env to sign in on iOS.');
      return;
    }
    setAuthLoading(true);
    void promptGoogleAsync();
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

    if (!user) {
      void AsyncStorage.setItem(GUEST_FAVORITES_KEY, JSON.stringify(Array.from(nextFavs)));
      showToast(currentlyFav ? 'Removed from favorites' : 'Saved locally (sign in to sync)');
      return;
    }

    try {
      await toggleFavoriteInFirestore(user, wallpaper.id, currentlyFav);
      showToast(currentlyFav ? 'Removed from favorites' : 'Saved to favorites');
    } catch {
      hapticError();
      setFavoriteIds(favoriteIds);
      setWallpapers((prev) =>
        prev.map((w) =>
          w.id === wallpaper.id ? { ...w, favoritesCount: Math.max(0, w.favoritesCount - delta) } : w,
        ),
      );
      showToast('Could not update favorite right now.');
    }
  };

  const handleSaveToPhotos = async (wallpaper: WallpaperItem) => {
    setSavingId(wallpaper.id);
    try {
      await saveWallpaperToPhotos(wallpaper);
      setWallpapers((prev) =>
        prev.map((w) =>
          w.id === wallpaper.id ? { ...w, downloadsCount: w.downloadsCount + 1 } : w,
        ),
      );
      if (user) {
        void incrementWallpaperDownloadsInFirestore(wallpaper.id).catch(() => {});
      }
      hapticSuccess();
      showToast(`Saved "${wallpaper.title}" in full quality to Photos`);
    } catch (err) {
      hapticError();
      showToast(err instanceof Error ? err.message : 'Could not save photo.');
    } finally {
      setSavingId(null);
    }
  };

  const handleDelete = async (wallpaper: WallpaperItem) => {
    if (!user || wallpaper.uploaderUid !== user.uid) return;
    setDeletingId(wallpaper.id);
    try {
      await deleteWallpaperInFirestore(wallpaper.id, wallpaper.imageUrl, wallpaper.thumbnailUrl);
      setWallpapers((prev) => prev.filter((w) => w.id !== wallpaper.id));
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
        },
      );
      const width = asset.width || wallpaper.width;
      const height = asset.height || wallpaper.height;
      const orientation = deriveOrientation(width, height);
      await replaceWallpaperImageRecord(wallpaper.id, {
        imageUrl: uploaded.imageUrl,
        thumbnailUrl: uploaded.thumbnailUrl,
        width,
        height,
        fileSizeBytes: uploaded.fileSizeBytes,
        orientation,
      });
      setWallpapers((prev) =>
        prev.map((w) =>
          w.id === wallpaper.id
            ? {
                ...w,
                imageUrl: uploaded.imageUrl,
                thumbnailUrl: uploaded.thumbnailUrl || undefined,
                width,
                height,
                fileSizeBytes: uploaded.fileSizeBytes,
                orientation,
                status: 'published',
              }
            : w,
        ),
      );
      hapticSuccess();
      showToast('Photo replaced & GPS metadata stripped');
    } catch (err) {
      hapticError();
      showToast(err instanceof Error ? err.message : 'Could not replace photo.');
    } finally {
      setReplacingId(null);
    }
  };

  const headerSubtitle =
    filters.tab === 'profile'
      ? 'Account, stats & preferences'
      : filters.tab === 'favorites'
        ? `${favoriteIds.size} saved ${favoriteIds.size === 1 ? 'wallpaper' : 'wallpapers'}`
        : 'Free forever · Original full quality';

  const renderFilterHeader = () => (
    <View style={styles.listHeader}>
      {/* Search Bar */}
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
          placeholder="Search title, photographer, camera, phone, tag..."
          placeholderTextColor={theme.textSubtle}
          style={[styles.searchInput, { color: theme.text }]}
        />
        {filters.searchQuery.length > 0 && (
          <Pressable
            onPress={() => {
              hapticSelection();
              setFilters((prev) => ({ ...prev, searchQuery: '' }));
            }}
          >
            <Ionicons name="close-circle" size={16} color={theme.textSubtle} />
          </Pressable>
        )}
      </View>

      {/* Gear, Orientation & Sort Row */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterRow}
      >
        {SORT_OPTIONS.map((opt) => {
          const active = filters.sortBy === opt.key;
          return (
            <Pressable
              key={opt.key}
              onPress={() => {
                if (!active) {
                  hapticSelection();
                  setFilters((prev) => ({ ...prev, sortBy: opt.key }));
                }
              }}
              style={[
                styles.filterBtn,
                styles.filterBtnWithIcon,
                {
                  backgroundColor: active ? theme.accentBg : theme.surface,
                  borderColor: active ? theme.accentBg : theme.border,
                },
              ]}
            >
              <Ionicons
                name={opt.icon}
                size={12}
                color={active ? theme.accentText : theme.textMuted}
              />
              <Text
                style={[
                  styles.filterBtnText,
                  { color: active ? theme.accentText : theme.textMuted },
                ]}
              >
                {opt.label}
              </Text>
            </Pressable>
          );
        })}

        <View style={[styles.filterDivider, { backgroundColor: theme.border }]} />

        {(['all', 'camera', 'phone'] as const).map((gear) => {
          const active = filters.deviceType === gear;
          return (
            <Pressable
              key={gear}
              onPress={() => {
                if (!active) {
                  hapticSelection();
                  setFilters((prev) => ({ ...prev, deviceType: gear }));
                }
              }}
              style={[
                styles.filterBtn,
                {
                  backgroundColor: active ? theme.accentBg : theme.surface,
                  borderColor: active ? theme.accentBg : theme.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.filterBtnText,
                  { color: active ? theme.accentText : theme.textMuted },
                ]}
              >
                {gear === 'all' ? 'All Gear' : gear === 'camera' ? 'Camera' : 'Phone'}
              </Text>
            </Pressable>
          );
        })}

        {(['all', 'portrait', 'landscape'] as const).map((ratio) => {
          const active = filters.orientation === ratio;
          return (
            <Pressable
              key={ratio}
              onPress={() => {
                if (!active) {
                  hapticSelection();
                  setFilters((prev) => ({ ...prev, orientation: ratio }));
                }
              }}
              style={[
                styles.filterBtn,
                {
                  backgroundColor: active ? theme.accentBg : theme.surface,
                  borderColor: active ? theme.accentBg : theme.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.filterBtnText,
                  { color: active ? theme.accentText : theme.textMuted },
                ]}
              >
                {ratio === 'all' ? 'All Ratios' : ratio === 'portrait' ? 'Portrait' : 'Landscape'}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Popular Tag Filters */}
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

  const isFavoritesEmpty = filters.tab === 'favorites' && favoriteIds.size === 0;

  return (
    <View style={[styles.root, { backgroundColor: theme.bg, paddingTop: insets.top }]}>
      <StatusBar style={isDark ? 'light' : 'dark'} />

      {/* Top Header Bar */}
      <View style={[styles.topBar, { borderBottomColor: theme.border }]}>
        <Pressable
          onPress={() => {
            hapticLight();
            setNavHidden(false);
            if (filters.tab !== 'profile') {
              galleryScrollRef.current?.scrollTo({ y: 0, animated: true });
            }
          }}
          style={styles.brandWrap}
        >
          <BrandLogo size={36} theme={theme} />
          <View style={styles.brandTextCol}>
            <Text style={[styles.brand, { color: theme.text }]}>Free Walls</Text>
            <Text style={[styles.brandTagline, { color: theme.textSubtle }]}>
              {headerSubtitle}
            </Text>
          </View>
        </Pressable>

        <View style={styles.topActions}>
          <Pressable
            onPress={handleToggleQuickTheme}
            accessibilityRole="button"
            accessibilityLabel={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            style={[styles.iconBtn, { backgroundColor: theme.surfaceElevated }]}
          >
            <Ionicons
              name={isDark ? 'sunny-outline' : 'moon-outline'}
              size={18}
              color={theme.text}
            />
          </Pressable>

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
          ) : (
            <Pressable
              onPress={() => {
                hapticLight();
                handleGoogleSignIn();
              }}
              disabled={authLoading}
              style={[
                styles.signInBtn,
                { backgroundColor: theme.accentBg },
              ]}
            >
              <Text style={[styles.signInBtnText, { color: theme.accentText }]}>
                {authLoading ? '...' : 'Sign In'}
              </Text>
            </Pressable>
          )}
        </View>
      </View>

      {/* Main Content */}
      {filters.tab === 'profile' ? (
        <ProfileView
          user={user}
          authLoading={authLoading}
          wallpapers={wallpapers}
          favoriteIds={favoriteIds}
          pullRefreshing={pullRefreshing}
          manualRefreshing={manualRefreshing}
          theme={theme}
          themePreference={themePreference}
          hapticsEnabled={hapticsEnabledState}
          onPullRefresh={() => void loadWallpapers('pull')}
          onManualRefresh={() => void loadWallpapers('manual')}
          onSignIn={handleGoogleSignIn}
          onSignOut={() => void handleSignOut()}
          onOpenUpload={() => setUploadVisible(true)}
          onSelectWallpaper={(w) => setSelectedWallpaperId(w.id)}
          onToggleFavorite={(w) => void handleToggleFavorite(w)}
          onChangeThemePreference={handleChangeThemePreference}
          onToggleHaptics={handleToggleHaptics}
          onClearGuestFavorites={handleClearGuestFavorites}
          onShowToast={showToast}
          onScroll={handleFeedScroll}
        />
      ) : loading ? (
        <ScrollView
          contentContainerStyle={styles.listContent}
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
        <ScrollView
          ref={galleryScrollRef}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          contentInsetAdjustmentBehavior="never"
          automaticallyAdjustContentInsets={false}
          keyboardDismissMode="on-drag"
          onScroll={handleFeedScroll}
          scrollEventThrottle={16}
          refreshControl={
            <RefreshControl
              refreshing={pullRefreshing}
              onRefresh={() => void loadWallpapers('pull')}
              tintColor={theme.text}
            />
          }
        >
          {renderFilterHeader()}

          {visibleWallpapers.length === 0 ? (
            <View style={styles.emptyState}>
              <Ionicons
                name={isFavoritesEmpty ? 'heart-outline' : 'images-outline'}
                size={34}
                color={theme.textSubtle}
              />
              <Text style={[styles.emptyTitle, { color: theme.text }]}>
                {wallpapers.length === 0
                  ? 'No wallpapers uploaded yet'
                  : isFavoritesEmpty
                    ? 'No saved favorites yet'
                    : 'No wallpapers match these filters'}
              </Text>
              <Text style={[styles.emptySub, { color: theme.textSubtle }]}>
                {wallpapers.length === 0
                  ? 'Be the first to share a full-resolution shot from your iPhone or camera.'
                  : isFavoritesEmpty
                    ? 'Tap the heart on any wallpaper in Explore to save it here.'
                    : 'Try clearing your search or adjusting your gear filters.'}
              </Text>
              <Pressable
                onPress={() => {
                  hapticLight();
                  if (wallpapers.length === 0) {
                    setUploadVisible(true);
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
                    ? 'Upload First Photo'
                    : isFavoritesEmpty
                      ? 'Browse Explore'
                      : 'Reset Filters'}
                </Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.masonryRow}>
              <View style={styles.masonryCol}>
                {masonryColumns.left.map((item) => (
                  <WallpaperCard
                    key={item.id}
                    wallpaper={item}
                    isFavorited={favoriteIds.has(item.id)}
                    theme={theme}
                    onPress={() => setSelectedWallpaperId(item.id)}
                    onToggleFavorite={() => void handleToggleFavorite(item)}
                  />
                ))}
              </View>
              <View style={styles.masonryCol}>
                {masonryColumns.right.map((item) => (
                  <WallpaperCard
                    key={item.id}
                    wallpaper={item}
                    isFavorited={favoriteIds.has(item.id)}
                    theme={theme}
                    onPress={() => setSelectedWallpaperId(item.id)}
                    onToggleFavorite={() => void handleToggleFavorite(item)}
                  />
                ))}
              </View>
            </View>
          )}
        </ScrollView>
      )}

      {/* Floating Liquid Glass Bottom Navbar (+ Upload orb stacked on top) */}
      <LiquidGlassNavbar
        activeTab={filters.tab}
        favoritesCount={favoriteIds.size}
        userPhotoUrl={user?.photoURL ?? null}
        isSignedIn={Boolean(user)}
        hidden={navHidden}
        theme={theme}
        onSelectTab={handleSelectTab}
        onPressUpload={() => setUploadVisible(true)}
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
        onSaveToPhotos={(w) => void handleSaveToPhotos(w)}
        onSelectTag={(tag) => {
          setNavHidden(false);
          setFilters((prev) => ({ ...prev, tab: 'explore', selectedTag: tag }));
        }}
        onDelete={(w) => void handleDelete(w)}
        onReplacePhoto={(w) => void handleReplacePhoto(w)}
      />

      <UploadModal
        visible={uploadVisible}
        user={user}
        authLoading={authLoading}
        theme={theme}
        onClose={() => setUploadVisible(false)}
        onSignIn={handleGoogleSignIn}
        onUploadSuccess={(created) => {
          hapticSuccess();
          setWallpapers((prev) => [created, ...prev]);
          setFilters(DEFAULT_FILTERS);
          setNavHidden(false);
          setSelectedWallpaperId(created.id);
          showToast(`Published "${created.title}" in full quality`);
        }}
      />

      {/* Toast positioned cleanly above the Liquid Glass dock */}
      {toast && (
        <View
          pointerEvents="none"
          style={[
            styles.toast,
            { backgroundColor: theme.accentBg, bottom: navHidden ? 92 : 160 },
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
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  brandWrap: {
    flex: 1,
    marginRight: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  brandTextCol: { flex: 1 },
  brand: { fontSize: 19, fontWeight: '800', letterSpacing: -0.5 },
  brandTagline: { fontSize: 11, marginTop: 1 },
  topActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarChip: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1.5,
    padding: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topAvatar: {
    width: '100%',
    height: '100%',
    borderRadius: 16,
  },
  topAvatarFallback: {
    width: '100%',
    height: '100%',
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topAvatarInitial: { fontSize: 13, fontWeight: '700' },
  signInBtn: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  signInBtnText: { fontSize: 12.5, fontWeight: '700' },
  listHeader: { gap: 10, marginBottom: 14 },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 44,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
  },
  searchInput: { flex: 1, fontSize: 14 },
  filterRow: { gap: 8, paddingVertical: 2, alignItems: 'center' },
  filterBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  filterBtnWithIcon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  filterBtnText: { fontSize: 12, fontWeight: '600' },
  filterDivider: {
    width: 1,
    height: 18,
    marginHorizontal: 2,
  },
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
