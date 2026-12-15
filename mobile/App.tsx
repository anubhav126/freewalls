import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as WebBrowser from 'expo-web-browser';
import * as Google from 'expo-auth-session/providers/google';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { onAuthStateChanged, type User } from 'firebase/auth';
import type { WallpaperFilterState, WallpaperItem } from './src/types/wallpaper';
import { DARK_THEME, LIGHT_THEME } from './src/theme';
import { extractPopularTags, filterWallpapers } from './src/utils/wallpaperFilters';
import {
  auth,
  deleteWallpaperInFirestore,
  ensureUserProfile,
  fetchPublicWallpapers,
  fetchUserFavoriteIds,
  FIREBASE_CONFIG,
  incrementWallpaperDownloadsInFirestore,
  signInWithGoogleIdToken,
  signOutUser,
  toggleFavoriteInFirestore,z
} from './src/lib/firebase';
import { saveWallpaperToPhotos } from './src/lib/blobUpload';
import { WallpaperCard } from './src/components/WallpaperCard';
import { WallpaperDetailModal } from './src/components/WallpaperDetailModal';
import { UploadModal } from './src/components/UploadModal';

WebBrowser.maybeCompleteAuthSession();

const THEME_STORAGE_KEY = 'freewalls-mobile-theme';
const GUEST_FAVORITES_KEY = 'freewalls-mobile-guest-favorites';

const DEFAULT_FILTERS: WallpaperFilterState = {
  searchQuery: '',
  deviceType: 'all',
  orientation: 'all',
  selectedTag: null,
  tab: 'explore',
  sortBy: 'newest',
};

function FreeWallsMobile() {
  const systemScheme = useColorScheme();
  const [darkOverride, setDarkOverride] = useState<boolean | null>(null);
  const isDark = darkOverride !== null ? darkOverride : systemScheme === 'dark';
  const theme = isDark ? DARK_THEME : LIGHT_THEME;

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);

  const [wallpapers, setWallpapers] = useState<WallpaperItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(new Set());
  const [filters, setFilters] = useState<WallpaperFilterState>(DEFAULT_FILTERS);

  const [selectedWallpaperId, setSelectedWallpaperId] = useState<string | null>(null);
  const [uploadVisible, setUploadVisible] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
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

  // Restore saved theme preference
  useEffect(() => {
    AsyncStorage.getItem(THEME_STORAGE_KEY)
      .then((val) => {
        if (val === 'dark') setDarkOverride(true);
        else if (val === 'light') setDarkOverride(false);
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
      showToast('Google sign-in did not return an ID token.');
      return;
    }

    signInWithGoogleIdToken(idToken)
      .then((signedIn) => {
        showToast(`Signed in as ${signedIn.displayName || 'Photographer'}`);
      })
      .catch((err) => {
        showToast(err instanceof Error ? err.message : 'Google sign-in failed.');
      })
      .finally(() => {
        setAuthLoading(false);
      });
  }, [googleResponse, showToast]);

  const loadWallpapers = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const items = await fetchPublicWallpapers();
      setWallpapers(items);
    } catch {
      showToast('Could not load wallpapers. Pull to refresh.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [showToast]);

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
          if (!active || !raw) return;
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

  const selectedWallpaper = useMemo(
    () => wallpapers.find((w) => w.id === selectedWallpaperId) ?? null,
    [wallpapers, selectedWallpaperId],
  );

  const handleToggleTheme = () => {
    const next = !isDark;
    setDarkOverride(next);
    void AsyncStorage.setItem(THEME_STORAGE_KEY, next ? 'dark' : 'light');
  };

  const handleGoogleSignIn = () => {
    if (!googleRequest) {
      showToast('Add EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID in mobile/.env to sign in on iOS.');
      return;
    }
    setAuthLoading(true);
    void promptGoogleAsync();
  };

  const handleSignOut = async () => {
    await signOutUser();
    if (filters.tab === 'uploads') {
      setFilters((prev) => ({ ...prev, tab: 'explore' }));
    }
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
      showToast(`Saved "${wallpaper.title}" in full quality to Photos`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save photo.');
    } finally {
      setSavingId(null);
    }
  };

  const handleDelete = async (wallpaper: WallpaperItem) => {
    if (!user || wallpaper.uploaderUid !== user.uid) return;
    setDeletingId(wallpaper.id);
    try {
      await deleteWallpaperInFirestore(wallpaper.id, wallpaper.imageUrl);
      setWallpapers((prev) => prev.filter((w) => w.id !== wallpaper.id));
      setSelectedWallpaperId(null);
      showToast('Wallpaper deleted');
    } catch {
      showToast('Could not delete wallpaper.');
    } finally {
      setDeletingId(null);
    }
  };

  const renderListHeader = () => (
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
          placeholder="Search title, photographer, camera, phone, tag..."
          placeholderTextColor={theme.textSubtle}
          style={[styles.searchInput, { color: theme.text }]}
        />
        {filters.searchQuery.length > 0 && (
          <Pressable onPress={() => setFilters((prev) => ({ ...prev, searchQuery: '' }))}>
            <Ionicons name="close-circle" size={16} color={theme.textSubtle} />
          </Pressable>
        )}
      </View>

      {/* Gear & Orientation Filter Row */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterRow}
      >
        {(['all', 'camera', 'phone'] as const).map((gear) => {
          const active = filters.deviceType === gear;
          return (
            <Pressable
              key={gear}
              onPress={() => setFilters((prev) => ({ ...prev, deviceType: gear }))}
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
              onPress={() => setFilters((prev) => ({ ...prev, orientation: ratio }))}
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
            onPress={() => setFilters((prev) => ({ ...prev, selectedTag: null }))}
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
                onPress={() =>
                  setFilters((prev) => ({
                    ...prev,
                    selectedTag: prev.selectedTag === tag ? null : tag,
                  }))
                }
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
    </View>
  );

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: theme.bg }]} edges={['top']}>
      <StatusBar style={isDark ? 'light' : 'dark'} />

      {/* Top Navigation Bar */}
      <View style={[styles.topBar, { borderBottomColor: theme.border }]}>
        <View>
          <Text style={[styles.brand, { color: theme.text }]}>Free Walls</Text>
          <Text style={[styles.brandTagline, { color: theme.textSubtle }]}>
            Free forever · Original full quality
          </Text>
        </View>

        <View style={styles.topActions}>
          <Pressable
            onPress={handleToggleTheme}
            accessibilityRole="button"
            accessibilityLabel={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            style={[styles.iconBtn, { backgroundColor: theme.surfaceElevated }]}
          >
            <Ionicons name={isDark ? 'sunny-outline' : 'moon-outline'} size={18} color={theme.text} />
          </Pressable>

          {user ? (
            <Pressable
              onPress={() => void handleSignOut()}
              accessibilityRole="button"
              accessibilityLabel="Sign out"
              style={[styles.iconBtn, { backgroundColor: theme.surfaceElevated }]}
            >
              <Ionicons name="log-out-outline" size={18} color={theme.text} />
            </Pressable>
          ) : (
            <Pressable
              onPress={handleGoogleSignIn}
              disabled={authLoading}
              style={[
                styles.signInBtn,
                { backgroundColor: theme.surface, borderColor: theme.border },
              ]}
            >
              <Text style={[styles.signInBtnText, { color: theme.text }]}>
                {authLoading ? '...' : 'Sign In'}
              </Text>
            </Pressable>
          )}

          <Pressable
            onPress={() => setUploadVisible(true)}
            accessibilityRole="button"
            accessibilityLabel="Upload photo"
            style={[styles.uploadBtn, { backgroundColor: theme.accentBg }]}
          >
            <Ionicons name="add" size={18} color={theme.accentText} />
            <Text style={[styles.uploadBtnText, { color: theme.accentText }]}>Upload</Text>
          </Pressable>
        </View>
      </View>

      {/* Main Gallery Grid */}
      {loading ? (
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color={theme.text} />
        </View>
      ) : (
        <FlatList
          data={visibleWallpapers}
          keyExtractor={(item) => item.id}
          numColumns={2}
          columnWrapperStyle={styles.columnWrap}
          contentContainerStyle={styles.listContent}
          ListHeaderComponent={renderListHeader}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void loadWallpapers(true)}
              tintColor={theme.text}
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Ionicons name="images-outline" size={34} color={theme.textSubtle} />
              <Text style={[styles.emptyTitle, { color: theme.text }]}>
                {wallpapers.length === 0
                  ? 'No wallpapers uploaded yet'
                  : 'No wallpapers match these filters'}
              </Text>
              <Text style={[styles.emptySub, { color: theme.textSubtle }]}>
                {wallpapers.length === 0
                  ? 'Be the first to share a full-resolution shot from your iPhone or camera.'
                  : 'Try clearing your search or switching tabs.'}
              </Text>
              <Pressable
                onPress={() =>
                  wallpapers.length === 0 ? setUploadVisible(true) : setFilters(DEFAULT_FILTERS)
                }
                style={[styles.emptyAction, { backgroundColor: theme.accentBg }]}
              >
                <Text style={[styles.emptyActionText, { color: theme.accentText }]}>
                  {wallpapers.length === 0 ? 'Upload First Photo' : 'Reset Filters'}
                </Text>
              </Pressable>
            </View>
          }
          renderItem={({ item }) => (
            <WallpaperCard
              wallpaper={item}
              isFavorited={favoriteIds.has(item.id)}
              theme={theme}
              onPress={() => setSelectedWallpaperId(item.id)}
              onToggleFavorite={() => void handleToggleFavorite(item)}
            />
          )}
        />
      )}

      {/* Bottom Tab Bar */}
      <SafeAreaView
        edges={['bottom']}
        style={[
          styles.tabBar,
          { backgroundColor: theme.surface, borderTopColor: theme.border },
        ]}
      >
        <TabButton
          label="Explore"
          icon="compass-outline"
          activeIcon="compass"
          active={filters.tab === 'explore'}
          theme={theme}
          onPress={() => setFilters((prev) => ({ ...prev, tab: 'explore' }))}
        />
        <TabButton
          label={`Favorites${favoriteIds.size > 0 ? ` (${favoriteIds.size})` : ''}`}
          icon="heart-outline"
          activeIcon="heart"
          active={filters.tab === 'favorites'}
          theme={theme}
          onPress={() => setFilters((prev) => ({ ...prev, tab: 'favorites' }))}
        />
        {user && (
          <TabButton
            label="My Uploads"
            icon="person-outline"
            activeIcon="person"
            active={filters.tab === 'uploads'}
            theme={theme}
            onPress={() => setFilters((prev) => ({ ...prev, tab: 'uploads' }))}
          />
        )}
      </SafeAreaView>

      {/* Modals */}
      <WallpaperDetailModal
        wallpaper={selectedWallpaper}
        isFavorited={selectedWallpaper ? favoriteIds.has(selectedWallpaper.id) : false}
        canDelete={Boolean(user && selectedWallpaper && selectedWallpaper.uploaderUid === user.uid)}
        deleting={Boolean(selectedWallpaper && deletingId === selectedWallpaper.id)}
        saving={Boolean(selectedWallpaper && savingId === selectedWallpaper.id)}
        theme={theme}
        onClose={() => setSelectedWallpaperId(null)}
        onToggleFavorite={(w) => void handleToggleFavorite(w)}
        onSaveToPhotos={(w) => void handleSaveToPhotos(w)}
        onSelectTag={(tag) => setFilters((prev) => ({ ...prev, tab: 'explore', selectedTag: tag }))}
        onDelete={(w) => void handleDelete(w)}
      />

      <UploadModal
        visible={uploadVisible}
        user={user}
        authLoading={authLoading}
        theme={theme}
        onClose={() => setUploadVisible(false)}
        onSignIn={handleGoogleSignIn}
        onUploadSuccess={(created) => {
          setWallpapers((prev) => [created, ...prev]);
          setFilters(DEFAULT_FILTERS);
          setSelectedWallpaperId(created.id);
          showToast(`Published "${created.title}" in full quality`);
        }}
      />

      {/* Toast */}
      {toast && (
        <View style={[styles.toast, { backgroundColor: theme.accentBg }]}>
          <Text style={[styles.toastText, { color: theme.accentText }]}>{toast}</Text>
        </View>
      )}
    </SafeAreaView>
  );
}

function TabButton({
  label,
  icon,
  activeIcon,
  active,
  theme,
  onPress,
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  activeIcon: keyof typeof Ionicons.glyphMap;
  active: boolean;
  theme: typeof LIGHT_THEME;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={styles.tabItem}>
      <Ionicons
        name={active ? activeIcon : icon}
        size={20}
        color={active ? theme.text : theme.textSubtle}
      />
      <Text
        style={[
          styles.tabLabel,
          { color: active ? theme.text : theme.textSubtle, fontWeight: active ? '600' : '500' },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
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
  brand: { fontSize: 19, fontWeight: '800', letterSpacing: -0.4 },
  brandTagline: { fontSize: 11, marginTop: 1 },
  topActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  signInBtn: {
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  signInBtnText: { fontSize: 12, fontWeight: '600' },
  uploadBtn: {
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  uploadBtnText: { fontSize: 12, fontWeight: '700' },
  listHeader: { gap: 10, marginBottom: 14 },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 42,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
  },
  searchInput: { flex: 1, fontSize: 14 },
  filterRow: { gap: 8, paddingVertical: 2 },
  filterBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 9,
    borderWidth: StyleSheet.hairlineWidth,
  },
  filterBtnText: { fontSize: 12, fontWeight: '600' },
  tagChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  tagChipText: { fontSize: 12, fontWeight: '500' },
  listContent: { padding: 16, paddingBottom: 28 },
  columnWrap: { gap: 14 },
  centerState: { flex: 1, alignItems: 'center', justifyContent: 'center' },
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
  tabBar: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 8,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingBottom: 6,
  },
  tabLabel: { fontSize: 11 },
  toast: {
    position: 'absolute',
    bottom: 92,
    left: 20,
    right: 20,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
  },
  toastText: { fontSize: 13, fontWeight: '600', textAlign: 'center' },
});
