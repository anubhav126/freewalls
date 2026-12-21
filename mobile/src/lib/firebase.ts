import AsyncStorage from '@react-native-async-storage/async-storage';
import { initializeApp, getApps } from 'firebase/app';
import {
  GoogleAuthProvider,
  OAuthProvider,
  initializeAuth,
  getAuth,
  signInWithCredential,
  signOut,
  updateProfile,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
} from 'firebase/firestore';
import type { DeviceType, Orientation, WallpaperItem } from '../types/wallpaper';
import { WALLPAPER_CONSTRAINTS } from '../types/wallpaper';
import { buildCaptureSettingsSummary } from '../utils/iosExif';
import { normalizeTag } from '../utils/wallpaperFilters';
import { deleteVercelBlobImage } from './blobUpload';

// Shares the exact same Firebase project and Firestore database as the Free Walls web app
export const FIREBASE_CONFIG = {
  projectId: 'gen-lang-client-0290408139',
  appId: '1:22767603645:web:a779198e949397354f4cd4',
  apiKey: 'AIzaSyD7csxORwVDZTgG5uP-awxYSknxXch6Hrc',
  authDomain: 'gen-lang-client-0290408139.firebaseapp.com',
  firestoreDatabaseId: 'ai-studio-f3941efd-d52a-40fd-8176-31f02959906f',
  storageBucket: 'gen-lang-client-0290408139.firebasestorage.app',
  messagingSenderId: '22767603645',
  webClientId: '22767603645-sr64lagk462d8bu2uq908oqf6h88fnt9.apps.googleusercontent.com',
} as const;

const app = getApps().length > 0 ? getApps()[0] : initializeApp(FIREBASE_CONFIG);
export const db = getFirestore(app, FIREBASE_CONFIG.firestoreDatabaseId);

function createMobileAuth(): Auth {
  try {
    // Dynamically read React Native persistence helper exported by firebase/auth
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const authModule = require('firebase/auth') as {
      getReactNativePersistence?: (storage: typeof AsyncStorage) => unknown;
    };
    if (typeof authModule.getReactNativePersistence === 'function') {
      return initializeAuth(app, {
        persistence: authModule.getReactNativePersistence(AsyncStorage) as never,
      });
    }
    return getAuth(app);
  } catch {
    return getAuth(app);
  }
}

export const auth = createMobileAuth();

const PROFILE_SYNC_STORAGE_KEY = 'freewalls-mobile-profile-sync-v1';
const PROFILE_SYNC_TTL_MS = 24 * 60 * 60 * 1000;
const syncedProfileUids = new Set<string>();
const pendingProfileSync = new Map<string, Promise<void>>();

export async function ensureUserProfile(user: User, forceRefresh = false): Promise<void> {
  const safeDisplayName =
    (user.displayName || 'Photographer')
      .trim()
      .slice(0, WALLPAPER_CONSTRAINTS.uploaderNameMax) || 'Photographer';
  const safePhotoUrl =
    user.photoURL && user.photoURL.startsWith('https://')
      ? user.photoURL.slice(0, 500)
      : '';
  const signature = `${safeDisplayName}|${safePhotoUrl}`;

  if (!forceRefresh) {
    if (syncedProfileUids.has(user.uid)) return;
    try {
      const raw = await AsyncStorage.getItem(PROFILE_SYNC_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { uid?: string; sig?: string; ts?: number };
        if (
          parsed.uid === user.uid &&
          parsed.sig === signature &&
          typeof parsed.ts === 'number' &&
          Date.now() - parsed.ts < PROFILE_SYNC_TTL_MS
        ) {
          syncedProfileUids.add(user.uid);
          return;
        }
      }
    } catch {
      // ignore cache read error
    }
  }

  const inflight = pendingProfileSync.get(user.uid);
  if (inflight) return inflight;

  const task = (async () => {
    const userRef = doc(db, 'users', user.uid);

    try {
      const existing = await getDoc(userRef);
      if (!existing.exists()) {
        try {
          await setDoc(userRef, {
            uid: user.uid,
            displayName: safeDisplayName,
            photoUrl: safePhotoUrl,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (createErr) {
          const recheck = await getDoc(userRef);
          if (!recheck.exists()) throw createErr;
          const recheckData = recheck.data();
          if (
            recheckData.displayName !== safeDisplayName ||
            recheckData.photoUrl !== safePhotoUrl
          ) {
            await updateDoc(userRef, {
              displayName: safeDisplayName,
              photoUrl: safePhotoUrl,
              updatedAt: serverTimestamp(),
            });
          }
        }
      } else {
        const data = existing.data();
        if (data.displayName !== safeDisplayName || data.photoUrl !== safePhotoUrl) {
          await updateDoc(userRef, {
            displayName: safeDisplayName,
            photoUrl: safePhotoUrl,
            updatedAt: serverTimestamp(),
          });
        }
      }
      syncedProfileUids.add(user.uid);
      void AsyncStorage.setItem(
        PROFILE_SYNC_STORAGE_KEY,
        JSON.stringify({ uid: user.uid, sig: signature, ts: Date.now() }),
      ).catch(() => {});
    } finally {
      pendingProfileSync.delete(user.uid);
    }
  })();

  pendingProfileSync.set(user.uid, task);
  return task;
}

export async function signInWithGoogleIdToken(idToken: string): Promise<User> {
  const credential = GoogleAuthProvider.credential(idToken);
  const result = await signInWithCredential(auth, credential);
  await ensureUserProfile(result.user);
  return result.user;
}

export async function signInWithAppleCredential(
  identityToken: string,
  rawNonce: string,
  fullName?: string | null,
): Promise<User> {
  const provider = new OAuthProvider('apple.com');
  const credential = provider.credential({
    idToken: identityToken,
    rawNonce,
  });
  const result = await signInWithCredential(auth, credential);
  const cleanName = fullName?.trim();
  if (cleanName && !result.user.displayName) {
    await updateProfile(result.user, { displayName: cleanName }).catch(() => {});
  }
  await ensureUserProfile(result.user);
  return result.user;
}

export async function signOutUser(): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (uid) syncedProfileUids.delete(uid);
  void AsyncStorage.removeItem(PROFILE_SYNC_STORAGE_KEY).catch(() => {});
  await signOut(auth);
}

export const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_BASE_URL || 'https://freewalls.vercel.app'
).replace(/\/+$/, '');

/**
 * Returns a fast 720px WebP thumbnail URL for every wallpaper:
 * uses the stored `thumbnailUrl` when present, or routes legacy Vercel Blob originals
 * through the edge-cached `/api/thumb` endpoint so the home grid never stalls on 10 MB+ files.
 */
export function getWallpaperPreviewUrl(
  wallpaper: Pick<WallpaperItem, 'thumbnailUrl' | 'imageUrl'>,
): string {
  if (wallpaper.thumbnailUrl) {
    return wallpaper.thumbnailUrl;
  }
  if (
    wallpaper.imageUrl &&
    /^https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\/wallpapers\//i.test(
      wallpaper.imageUrl,
    )
  ) {
    return `${API_BASE_URL}/api/thumb?url=${encodeURIComponent(wallpaper.imageUrl)}&w=720`;
  }
  return wallpaper.imageUrl;
}

function resolveImageUrl(rawUrl: string): string {
  if (rawUrl.startsWith('https://') || rawUrl.startsWith('http://')) {
    return rawUrl;
  }
  if (rawUrl.startsWith('/')) {
    return `${API_BASE_URL}${rawUrl}`;
  }
  return rawUrl;
}

function docToWallpaper(id: string, data: DocumentData): WallpaperItem | null {
  if (
    typeof data.title !== 'string' ||
    typeof data.imageUrl !== 'string' ||
    typeof data.uploaderName !== 'string' ||
    typeof data.deviceModel !== 'string'
  ) {
    return null;
  }

  const createdAtMs =
    data.createdAt instanceof Timestamp
      ? data.createdAt.toMillis()
      : typeof data.createdAt === 'number'
        ? data.createdAt
        : Date.now();

  const shutterSpeed = typeof data.shutterSpeed === 'string' ? data.shutterSpeed : '';
  const iso = typeof data.iso === 'string' ? data.iso : '';
  const aperture = typeof data.aperture === 'string' ? data.aperture : '';
  const focalLength = typeof data.focalLength === 'string' ? data.focalLength : '';
  const captureSettings =
    typeof data.captureSettings === 'string' && data.captureSettings
      ? data.captureSettings
      : buildCaptureSettingsSummary({ focalLength, aperture, shutterSpeed, iso });

  const status =
    data.status === 'processing' || data.status === 'failed' || data.status === 'published'
      ? data.status
      : undefined;
  const visibility = data.visibility === 'private' ? 'private' : 'public';

  return {
    id,
    uploaderUid: String(data.uploaderUid || ''),
    uploaderName: data.uploaderName,
    uploaderPhotoUrl: typeof data.uploaderPhotoUrl === 'string' ? data.uploaderPhotoUrl : '',
    title: data.title,
    description: typeof data.description === 'string' ? data.description : '',
    deviceType: data.deviceType === 'phone' ? 'phone' : 'camera',
    deviceModel: data.deviceModel,
    shutterSpeed,
    iso,
    aperture,
    focalLength,
    captureSettings,
    tags: Array.isArray(data.tags)
      ? data.tags.filter((t): t is string => typeof t === 'string')
      : [],
    imageUrl: resolveImageUrl(data.imageUrl),
    thumbnailUrl:
      typeof data.thumbnailUrl === 'string' && data.thumbnailUrl
        ? resolveImageUrl(data.thumbnailUrl)
        : undefined,
    status,
    processingError: typeof data.processingError === 'string' ? data.processingError : undefined,
    width: typeof data.width === 'number' ? data.width : 1920,
    height: typeof data.height === 'number' ? data.height : 1080,
    fileSizeBytes: typeof data.fileSizeBytes === 'number' ? data.fileSizeBytes : 0,
    orientation:
      data.orientation === 'portrait' || data.orientation === 'square'
        ? data.orientation
        : 'landscape',
    visibility,
    favoritesCount: typeof data.favoritesCount === 'number' ? data.favoritesCount : 0,
    downloadsCount: typeof data.downloadsCount === 'number' ? data.downloadsCount : 0,
    createdAtMs,
  };
}

export async function fetchUserOwnWallpapers(uid: string): Promise<WallpaperItem[]> {
  const q = query(collection(db, 'wallpapers'), where('uploaderUid', '==', uid), limit(60));
  const snapshot = await getDocs(q);
  const items: WallpaperItem[] = [];
  snapshot.forEach((docSnap) => {
    const parsed = docToWallpaper(docSnap.id, docSnap.data());
    if (parsed) {
      items.push(parsed);
    }
  });
  items.sort((a, b) => b.createdAtMs - a.createdAtMs);
  return items;
}

export async function fetchPublicWallpapers(): Promise<WallpaperItem[]> {
  const q = query(collection(db, 'wallpapers'), where('visibility', '==', 'public'), limit(80));
  const snapshot = await getDocs(q);
  const items: WallpaperItem[] = [];
  snapshot.forEach((docSnap) => {
    const parsed = docToWallpaper(docSnap.id, docSnap.data());
    if (parsed && parsed.status !== 'processing' && parsed.status !== 'failed') {
      items.push(parsed);
    }
  });
  items.sort((a, b) => b.createdAtMs - a.createdAtMs);
  return items;
}

export async function fetchUserFavoriteIds(uid: string): Promise<string[]> {
  const q = query(
    collection(db, 'users', uid, 'favorites'),
    where('userId', '==', uid),
    limit(200),
  );
  const snapshot = await getDocs(q);
  return snapshot.docs.map((d) => d.id);
}

export interface CreateWallpaperPayload {
  title: string;
  description: string;
  deviceType: DeviceType;
  deviceModel: string;
  shutterSpeed: string;
  iso: string;
  aperture: string;
  focalLength: string;
  captureSettings: string;
  tags: string[];
  imageUrl: string;
  thumbnailUrl?: string;
  width: number;
  height: number;
  fileSizeBytes: number;
  orientation: Orientation;
}

export async function createProcessingWallpaperRecord(
  user: User,
  payload: Omit<CreateWallpaperPayload, 'imageUrl' | 'thumbnailUrl'>,
): Promise<string> {
  const wallpaperRef = doc(collection(db, 'wallpapers'));
  const cleanTags = payload.tags
    .map(normalizeTag)
    .filter(Boolean)
    .slice(0, WALLPAPER_CONSTRAINTS.tagsMax);

  const safeUploaderName =
    (user.displayName || 'Photographer')
      .trim()
      .slice(0, WALLPAPER_CONSTRAINTS.uploaderNameMax) || 'Photographer';
  const safePhotoUrl =
    user.photoURL && user.photoURL.startsWith('https://')
      ? user.photoURL.slice(0, 500)
      : '';

  const shutterSpeed = payload.shutterSpeed.trim().slice(0, WALLPAPER_CONSTRAINTS.shutterSpeedMax);
  const iso = payload.iso.trim().slice(0, WALLPAPER_CONSTRAINTS.isoMax);
  const aperture = payload.aperture.trim().slice(0, WALLPAPER_CONSTRAINTS.apertureMax);
  const focalLength = payload.focalLength.trim().slice(0, WALLPAPER_CONSTRAINTS.focalLengthMax);
  const captureSettings = (
    payload.captureSettings.trim() ||
    buildCaptureSettingsSummary({ focalLength, aperture, shutterSpeed, iso })
  ).slice(0, WALLPAPER_CONSTRAINTS.captureSettingsMax);

  const docData = {
    uploaderUid: user.uid,
    uploaderName: safeUploaderName,
    uploaderPhotoUrl: safePhotoUrl,
    title: payload.title.trim().slice(0, WALLPAPER_CONSTRAINTS.titleMax),
    description: payload.description.trim().slice(0, WALLPAPER_CONSTRAINTS.descriptionMax),
    deviceType: payload.deviceType,
    deviceModel: payload.deviceModel.trim().slice(0, WALLPAPER_CONSTRAINTS.deviceModelMax),
    shutterSpeed,
    iso,
    aperture,
    focalLength,
    captureSettings,
    tags: cleanTags,
    imageUrl: '',
    thumbnailUrl: '',
    status: 'processing' as const,
    processingError: '',
    width: Math.max(
      WALLPAPER_CONSTRAINTS.minDimension,
      Math.min(WALLPAPER_CONSTRAINTS.maxDimension, Math.round(payload.width)),
    ),
    height: Math.max(
      WALLPAPER_CONSTRAINTS.minDimension,
      Math.min(WALLPAPER_CONSTRAINTS.maxDimension, Math.round(payload.height)),
    ),
    fileSizeBytes: Math.max(
      0,
      Math.min(WALLPAPER_CONSTRAINTS.maxFileSizeBytes, Math.round(payload.fileSizeBytes)),
    ),
    orientation: payload.orientation,
    visibility: 'private' as const,
    favoritesCount: 0,
    downloadsCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  await setDoc(wallpaperRef, docData);
  return wallpaperRef.id;
}

export async function finalizePublishedWallpaperRecord(
  wallpaperId: string,
  user: User,
  payload: CreateWallpaperPayload,
): Promise<WallpaperItem> {
  const cleanTags = payload.tags
    .map(normalizeTag)
    .filter(Boolean)
    .slice(0, WALLPAPER_CONSTRAINTS.tagsMax);

  const safeUploaderName =
    (user.displayName || 'Photographer')
      .trim()
      .slice(0, WALLPAPER_CONSTRAINTS.uploaderNameMax) || 'Photographer';
  const safePhotoUrl =
    user.photoURL && user.photoURL.startsWith('https://')
      ? user.photoURL.slice(0, 500)
      : '';

  const shutterSpeed = payload.shutterSpeed.trim().slice(0, WALLPAPER_CONSTRAINTS.shutterSpeedMax);
  const iso = payload.iso.trim().slice(0, WALLPAPER_CONSTRAINTS.isoMax);
  const aperture = payload.aperture.trim().slice(0, WALLPAPER_CONSTRAINTS.apertureMax);
  const focalLength = payload.focalLength.trim().slice(0, WALLPAPER_CONSTRAINTS.focalLengthMax);
  const captureSettings = (
    payload.captureSettings.trim() ||
    buildCaptureSettingsSummary({ focalLength, aperture, shutterSpeed, iso })
  ).slice(0, WALLPAPER_CONSTRAINTS.captureSettingsMax);

  const width = Math.max(
    WALLPAPER_CONSTRAINTS.minDimension,
    Math.min(WALLPAPER_CONSTRAINTS.maxDimension, Math.round(payload.width)),
  );
  const height = Math.max(
    WALLPAPER_CONSTRAINTS.minDimension,
    Math.min(WALLPAPER_CONSTRAINTS.maxDimension, Math.round(payload.height)),
  );
  const fileSizeBytes = Math.max(
    1,
    Math.min(WALLPAPER_CONSTRAINTS.maxFileSizeBytes, Math.round(payload.fileSizeBytes)),
  );

  await updateDoc(doc(db, 'wallpapers', wallpaperId), {
    imageUrl: payload.imageUrl.slice(0, 500),
    thumbnailUrl: (payload.thumbnailUrl || '').slice(0, 500),
    width,
    height,
    fileSizeBytes,
    orientation: payload.orientation,
    status: 'published',
    visibility: 'public',
    processingError: '',
    updatedAt: serverTimestamp(),
  });

  return {
    id: wallpaperId,
    uploaderUid: user.uid,
    uploaderName: safeUploaderName,
    uploaderPhotoUrl: safePhotoUrl,
    title: payload.title.trim().slice(0, WALLPAPER_CONSTRAINTS.titleMax),
    description: payload.description.trim().slice(0, WALLPAPER_CONSTRAINTS.descriptionMax),
    deviceType: payload.deviceType,
    deviceModel: payload.deviceModel.trim().slice(0, WALLPAPER_CONSTRAINTS.deviceModelMax),
    shutterSpeed,
    iso,
    aperture,
    focalLength,
    captureSettings,
    tags: cleanTags,
    imageUrl: payload.imageUrl.slice(0, 500),
    thumbnailUrl: (payload.thumbnailUrl || '').slice(0, 500) || undefined,
    status: 'published',
    width,
    height,
    fileSizeBytes,
    orientation: payload.orientation,
    visibility: 'public',
    favoritesCount: 0,
    downloadsCount: 0,
    createdAtMs: Date.now(),
  };
}

export async function markWallpaperProcessingRecord(wallpaperId: string): Promise<void> {
  await updateDoc(doc(db, 'wallpapers', wallpaperId), {
    status: 'processing',
    visibility: 'private',
    processingError: '',
    updatedAt: serverTimestamp(),
  });
}

export async function markWallpaperFailedRecord(
  wallpaperId: string,
  errorMessage: string,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'wallpapers', wallpaperId), {
      status: 'failed',
      visibility: 'private',
      processingError: errorMessage.slice(0, 200),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Best-effort status marking
  }
}

export async function replaceWallpaperImageRecord(
  wallpaperId: string,
  update: {
    imageUrl: string;
    thumbnailUrl?: string;
    width: number;
    height: number;
    fileSizeBytes: number;
    orientation: Orientation;
  },
): Promise<void> {
  await updateDoc(doc(db, 'wallpapers', wallpaperId), {
    imageUrl: update.imageUrl.slice(0, 500),
    thumbnailUrl: (update.thumbnailUrl || '').slice(0, 500),
    width: Math.max(
      WALLPAPER_CONSTRAINTS.minDimension,
      Math.min(WALLPAPER_CONSTRAINTS.maxDimension, Math.round(update.width)),
    ),
    height: Math.max(
      WALLPAPER_CONSTRAINTS.minDimension,
      Math.min(WALLPAPER_CONSTRAINTS.maxDimension, Math.round(update.height)),
    ),
    fileSizeBytes: Math.max(
      1,
      Math.min(WALLPAPER_CONSTRAINTS.maxFileSizeBytes, Math.round(update.fileSizeBytes)),
    ),
    orientation: update.orientation,
    status: 'published',
    visibility: 'public',
    processingError: '',
    updatedAt: serverTimestamp(),
  });
}

export async function createWallpaperRecord(
  user: User,
  payload: CreateWallpaperPayload,
): Promise<WallpaperItem> {
  const id = await createProcessingWallpaperRecord(user, payload);
  return finalizePublishedWallpaperRecord(id, user, payload);
}

export async function toggleFavoriteInFirestore(
  user: User,
  wallpaperId: string,
  currentlyFavorited: boolean,
): Promise<void> {
  await ensureUserProfile(user);

  const favRef = doc(db, 'users', user.uid, 'favorites', wallpaperId);
  const wallRef = doc(db, 'wallpapers', wallpaperId);
  const batch = writeBatch(db);

  if (currentlyFavorited) {
    batch.delete(favRef);
    batch.update(wallRef, {
      favoritesCount: increment(-1),
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(favRef, {
      userId: user.uid,
      wallpaperId,
      createdAt: serverTimestamp(),
    });
    batch.update(wallRef, {
      favoritesCount: increment(1),
      updatedAt: serverTimestamp(),
    });
  }

  await batch.commit();
}

export async function incrementWallpaperDownloadsInFirestore(wallpaperId: string): Promise<void> {
  if (!auth.currentUser) return;
  await updateDoc(doc(db, 'wallpapers', wallpaperId), {
    downloadsCount: increment(1),
    updatedAt: serverTimestamp(),
  });
}

export async function deleteWallpaperInFirestore(
  wallpaperId: string,
  imageUrl?: string,
  thumbnailUrl?: string,
): Promise<void> {
  await deleteDoc(doc(db, 'wallpapers', wallpaperId));
  await deleteVercelBlobImage(auth.currentUser, imageUrl, thumbnailUrl);
}
