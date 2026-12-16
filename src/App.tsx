import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import type { WallpaperFilterState, WallpaperItem } from './types/wallpaper';
import {
  extractPopularTags,
  filterWallpapers,
} from './utils/wallpaperFilters';
import {
  auth,
  deleteWallpaperInFirestore,
  ensureUserProfile,
  fetchPublicWallpapers,
  fetchUserFavoriteIds,
  fetchUserOwnWallpapers,
  incrementWallpaperDownloadsInFirestore,
  replaceWallpaperImageRecord,
  signInWithGoogle,
  signOutUser,
  toggleFavoriteInFirestore,
} from './lib/firebase';
import { uploadWallpaperImage } from './lib/blobUpload';
import { deriveOrientation } from './utils/wallpaperFilters';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Header } from './components/Header';
import { HeroMasthead } from './components/HeroMasthead';
import { FilterToolbar } from './components/FilterToolbar';
import { WallpaperGrid } from './components/WallpaperGrid';
import { WallpaperDetailModal } from './components/WallpaperDetailModal';
import { UploadModal } from './components/UploadModal';

const THEME_STORAGE_KEY = 'freewalls-theme';
const GUEST_FAVORITES_STORAGE_KEY = 'freewalls-guest-favorites';

const DEFAULT_FILTERS: WallpaperFilterState = {
  searchQuery: '',
  deviceType: 'all',
  orientation: 'all',
  selectedTag: null,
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

function FreeWallsApp() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [isDark, setIsDark] = useState<boolean>(readInitialTheme);
  const [firestoreWallpapers, setFirestoreWallpapers] = useState<WallpaperItem[]>([]);
  const [ownWallpapers, setOwnWallpapers] = useState<WallpaperItem[]>([]);
  const [loadingWallpapers, setLoadingWallpapers] = useState(true);

  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(() => new Set(readGuestFavorites()));
  const [filters, setFilters] = useState<WallpaperFilterState>(DEFAULT_FILTERS);

  const [selectedWallpaperId, setSelectedWallpaperId] = useState<string | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [replacingId, setReplacingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const showNotice = useCallback((message: string) => {
    setNotice(message);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 3500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  // Sync dark mode class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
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

  // Load community wallpapers from Firestore on mount
  useEffect(() => {
    let active = true;
    setLoadingWallpapers(true);
    fetchPublicWallpapers()
      .then((items) => {
        if (active) setFirestoreWallpapers(items);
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
    ensureUserProfile(user)
      .then(() => Promise.all([fetchUserFavoriteIds(user.uid), fetchUserOwnWallpapers(user.uid)]))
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

  const effectiveFilters = useMemo(
    () =>
      filters.tab === 'favorites' && favoritedWallpapersCount < 10
        ? { ...DEFAULT_FILTERS, tab: filters.tab }
        : filters,
    [filters, favoritedWallpapersCount],
  );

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

  const handleToggleFavorite = async (wallpaper: WallpaperItem) => {
    const currentlyFavorited = favoriteIds.has(wallpaper.id);
    const delta = currentlyFavorited ? -1 : 1;

    // Optimistic update
    const nextFavorites = new Set(favoriteIds);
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

    if (!user) {
      try {
        localStorage.setItem(GUEST_FAVORITES_STORAGE_KEY, JSON.stringify(Array.from(nextFavorites)));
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
      await toggleFavoriteInFirestore(user, wallpaper, currentlyFavorited);
      showNotice(currentlyFavorited ? 'Removed from favorites' : 'Saved to favorites');
    } catch (err) {
      console.error('Failed to sync favorite:', err);
      // Roll back optimistic state on failure
      setFavoriteIds(favoriteIds);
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
  };

  const handleTrackDownload = (wallpaper: WallpaperItem) => {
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
    if (user) {
      void incrementWallpaperDownloadsInFirestore(wallpaper.id).catch((err) => {
        console.error('Could not increment download count:', err);
      });
    }
    showNotice(`Downloading full-resolution "${wallpaper.title}"`);
  };

  const handleDeleteWallpaper = async (wallpaper: WallpaperItem) => {
    if (!user || wallpaper.source !== 'firestore' || wallpaper.uploaderUid !== user.uid) {
      return;
    }
    setDeletingId(wallpaper.id);
    try {
      await deleteWallpaperInFirestore(wallpaper.id, wallpaper.imageUrl, wallpaper.thumbnailUrl);
      setFirestoreWallpapers((prev) => prev.filter((item) => item.id !== wallpaper.id));
      setOwnWallpapers((prev) => prev.filter((item) => item.id !== wallpaper.id));
      setSelectedWallpaperId(null);
      showNotice('Wallpaper deleted');
    } catch (err) {
      console.error('Could not delete wallpaper:', err);
      showNotice('Unable to delete wallpaper. Please try again.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleOpenDetailOrStatus = (item: WallpaperItem) => {
    if (item.status === 'processing') {
      showNotice('Processing your wallpaper...');
      return;
    }
    if (item.status === 'failed') {
      showNotice(item.processingError || 'Processing failed for this upload.');
      return;
    }
    setSelectedWallpaperId(item.id);
  };

  const handleReplacePhoto = async (wallpaper: WallpaperItem, file: File) => {
    if (!user || wallpaper.source !== 'firestore' || wallpaper.uploaderUid !== user.uid) {
      return;
    }
    setReplacingId(wallpaper.id);
    try {
      const dims = await new Promise<{ width: number; height: number }>((resolve) => {
        const objUrl = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
          URL.revokeObjectURL(objUrl);
          resolve({ width: img.naturalWidth || wallpaper.width, height: img.naturalHeight || wallpaper.height });
        };
        img.onerror = () => {
          URL.revokeObjectURL(objUrl);
          resolve({ width: wallpaper.width, height: wallpaper.height });
        };
        img.src = objUrl;
      });
      const uploaded = await uploadWallpaperImage(user, file, undefined, {
        wallpaperId: wallpaper.id,
        previousImageUrl: wallpaper.imageUrl,
        previousThumbnailUrl: wallpaper.thumbnailUrl,
      });
      const orientation = deriveOrientation(dims.width, dims.height);
      await replaceWallpaperImageRecord(wallpaper.id, {
        imageUrl: uploaded.imageUrl,
        thumbnailUrl: uploaded.thumbnailUrl,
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
                width: dims.width,
                height: dims.height,
                fileSizeBytes: uploaded.fileSizeBytes,
                orientation,
                status: 'published' as const,
              }
            : item,
        );
      setFirestoreWallpapers(applyReplaced);
      setOwnWallpapers(applyReplaced);
      showNotice('Photo replaced and location metadata stripped');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Unable to replace photo.');
    } finally {
      setReplacingId(null);
    }
  };

  const handleUploadSuccess = (newWallpaper: WallpaperItem) => {
    setFirestoreWallpapers((prev) => [newWallpaper, ...prev]);
    setOwnWallpapers((prev) => [newWallpaper, ...prev.filter((w) => w.id !== newWallpaper.id)]);
    showNotice(`Published "${newWallpaper.title}" in full quality`);
  };

  const handleViewPublishedWallpaper = (newWallpaper: WallpaperItem) => {
    setFilters(DEFAULT_FILTERS);
    setSelectedWallpaperId(newWallpaper.id);
  };

  const updateFilters = (patch: Partial<WallpaperFilterState>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
  };

  const clearFilters = () => {
    setFilters((prev) => ({
      ...DEFAULT_FILTERS,
      tab: prev.tab,
    }));
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#FAFAFA] text-[#111113] dark:bg-[#09090B] dark:text-[#F4F4F5] transition-colors duration-200">
      <Header
        activeTab={filters.tab}
        activeOrientation={filters.orientation}
        isSignedIn={Boolean(user)}
        onSelectExplore={() =>
          setFilters((prev) => ({ ...prev, tab: 'explore', orientation: 'all' }))
        }
        onSelectOrientation={(orientation) =>
          setFilters((prev) => ({ ...prev, tab: 'explore', orientation }))
        }
        onSelectFavorites={() => setFilters((prev) => ({ ...prev, tab: 'favorites' }))}
        onSelectUploads={() => setFilters((prev) => ({ ...prev, tab: 'uploads' }))}
        onOpenUpload={() => setUploadOpen(true)}
      />

      <main className="flex-1">
        <HeroMasthead
          user={user}
          authLoading={authLoading}
          authError={authError}
          isDark={isDark}
          totalCount={allWallpapers.length}
          onSignIn={() => void handleSignIn()}
          onSignOut={() => void handleSignOut()}
          onToggleTheme={() => setIsDark((prev) => !prev)}
        />

        <FilterToolbar
          filters={filters}
          popularTags={popularTags}
          resultCount={visibleWallpapers.length}
          favoritesCount={favoritedWallpapersCount}
          isSignedIn={Boolean(user)}
          onChangeFilters={updateFilters}
          onClearFilters={clearFilters}
        />

        <WallpaperGrid
          wallpapers={visibleWallpapers}
          totalCount={allWallpapers.length}
          loading={loadingWallpapers}
          activeTab={filters.tab}
          favoriteIds={favoriteIds}
          onOpenDetail={handleOpenDetailOrStatus}
          onToggleFavorite={(item) => void handleToggleFavorite(item)}
          onTrackDownload={handleTrackDownload}
          onDeleteFailed={(item) => void handleDeleteWallpaper(item)}
          onClearFilters={clearFilters}
          onOpenUpload={() => setUploadOpen(true)}
          onSwitchToExplore={() => setFilters(DEFAULT_FILTERS)}
        />
      </main>

      <footer className="border-t border-zinc-200 dark:border-zinc-800 py-8 mt-auto">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-zinc-500 dark:text-zinc-400">
          <div className="flex items-center gap-2">
            <span className="font-display font-semibold text-zinc-900 dark:text-zinc-100">
              Free Walls
            </span>
            <span aria-hidden="true">·</span>
            <span>Free forever for every photographer and screen.</span>
          </div>
          <p>No paywalls · No watermarks · Original full-resolution downloads</p>
        </div>
      </footer>

      <WallpaperDetailModal
        wallpaper={selectedWallpaper}
        isFavorited={selectedWallpaper ? favoriteIds.has(selectedWallpaper.id) : false}
        canDelete={Boolean(
          user &&
            selectedWallpaper &&
            selectedWallpaper.source === 'firestore' &&
            selectedWallpaper.uploaderUid === user.uid,
        )}
        deleting={Boolean(selectedWallpaper && deletingId === selectedWallpaper.id)}
        replacing={Boolean(selectedWallpaper && replacingId === selectedWallpaper.id)}
        onClose={() => setSelectedWallpaperId(null)}
        onToggleFavorite={(item) => void handleToggleFavorite(item)}
        onTrackDownload={handleTrackDownload}
        onSelectTag={(tag) =>
          setFilters((prev) => ({ ...prev, tab: 'explore', selectedTag: tag }))
        }
        onDelete={(item) => void handleDeleteWallpaper(item)}
        onReplacePhoto={(item, file) => void handleReplacePhoto(item, file)}
      />

      <UploadModal
        open={uploadOpen}
        user={user}
        authLoading={authLoading}
        onClose={() => setUploadOpen(false)}
        onSignIn={handleSignIn}
        onUploadSuccess={handleUploadSuccess}
        onViewWallpaper={handleViewPublishedWallpaper}
        onOwnUploadsChanged={() => {
          void loadOwnWallpapers();
        }}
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
