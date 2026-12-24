import { getReplacementCaptureMetadata } from '../utils/iosExif';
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
  documentId,
  getDoc,
  deleteField,
  orderBy,
  runTransaction,
  getDocs,
  getFirestore,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import type { DeviceType, Orientation, WallpaperItem } from '../types/wallpaper';
import { WALLPAPER_CONSTRAINTS } from '../types/wallpaper';
import { buildCaptureSettingsSummary } from '../utils/iosExif';
import { normalizeTag } from '../utils/wallpaperFilters';
import { deleteVercelBlobImage } from './blobUpload';
import { hasPublicationMedia, isPublicWallpaper, ownsPublicationAttempt } from '../utils/publication';
import { normalizeFocalLength35mm } from '../utils/photoDetails';
import {
  PUBLIC_ARCHIVE_PAGE_SIZE,
  dedupeAndSortWallpapers,
  hasMoreArchiveFromRawCount,
  type ArchivePageResult,
} from '../utils/archivePagination';
import type { SingleFavoriteSyncItemOutcome } from '../utils/guestFavoritesSync';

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

import {
  API_BASE_URL,
  getWallpaperDetailUrl,
  getWallpaperPreviewUrl,
} from '../utils/wallpaperUrls';

export { API_BASE_URL, getWallpaperDetailUrl, getWallpaperPreviewUrl };

function resolveImageUrl(rawUrl: string): string {
  if (rawUrl.startsWith('https://') || rawUrl.startsWith('http://')) {
    return rawUrl;
  }
  if (rawUrl.startsWith('/')) {
    return `${API_BASE_URL}${rawUrl}`;
  }
  return rawUrl;
}

export function docToWallpaper(id: string, data: DocumentData): WallpaperItem | null {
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
    focalLength35mm: normalizeFocalLength35mm(data.focalLength35mm) ?? undefined,
    captureSettings,
    tags: Array.isArray(data.tags)
      ? data.tags.filter((t): t is string => typeof t === 'string')
      : [],
    imageUrl: resolveImageUrl(data.imageUrl),
    thumbnailUrl:
      typeof data.thumbnailUrl === 'string' && data.thumbnailUrl
        ? resolveImageUrl(data.thumbnailUrl)
        : undefined,
    previewUrl:
      typeof data.previewUrl === 'string' && data.previewUrl
        ? resolveImageUrl(data.previewUrl)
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

export function publicDocToWallpaper(id: string, record: DocumentData): WallpaperItem | null {
  return isPublicWallpaper({
    visibility: record.visibility,
    status: record.status,
    imageUrl: record.imageUrl,
    thumbnailUrl: record.thumbnailUrl,
    previewUrl: record.previewUrl,
    publicationAttempt: record.publicationAttempt,
  }) ? docToWallpaper(id, record) : null;
}

export type ArchiveCursor = QueryDocumentSnapshot<DocumentData>;

export async function fetchUserOwnWallpapers(uid: string): Promise<WallpaperItem[]> {
  const q = query(collection(db, 'wallpapers'), where('uploaderUid', '==', uid), limit(120));
  const snapshot = await getDocs(q);
  const items: WallpaperItem[] = [];
  snapshot.forEach((docSnap) => {
    const parsed = docToWallpaper(docSnap.id, docSnap.data());
    if (parsed) {
      items.push(parsed);
    }
  });
  return dedupeAndSortWallpapers(items);
}

export async function fetchPublicWallpaperPage(
  cursor: ArchiveCursor | null = null,
  pageSize = PUBLIC_ARCHIVE_PAGE_SIZE,
): Promise<ArchivePageResult<ArchiveCursor>> {
  const safeLimit = Math.max(1, Math.min(200, Math.floor(pageSize)));
  const q = query(
    collection(db, 'wallpapers'),
    where('visibility', '==', 'public'),
    orderBy(documentId()),
    ...(cursor ? [startAfter(cursor)] : []),
    limit(safeLimit),
  );
  const snapshot = await getDocs(q);
  const items: WallpaperItem[] = [];
  snapshot.forEach((docSnap) => {
    const parsed = publicDocToWallpaper(docSnap.id, docSnap.data());
    if (parsed) {
      items.push(parsed);
    }
  });
  const hasMore = hasMoreArchiveFromRawCount(snapshot.docs.length, safeLimit);
  return {
    items: dedupeAndSortWallpapers(items),
    rawCount: snapshot.docs.length,
    cursor: hasMore && snapshot.docs.length > 0 ? snapshot.docs[snapshot.docs.length - 1] : null,
    hasMore,
  };
}

export async function fetchPublicWallpapers(): Promise<WallpaperItem[]> {
  const page = await fetchPublicWallpaperPage(null, PUBLIC_ARCHIVE_PAGE_SIZE);
  return page.items;
}

export async function fetchUserFavoriteIds(uid: string): Promise<string[]> {
  const allIds: string[] = [];
  let cursor: ArchiveCursor | null = null;
  const pageSize = 200;

  for (let page = 0; page < 10; page += 1) {
    const q = query(
      collection(db, 'users', uid, 'favorites'),
      where('userId', '==', uid),
      orderBy(documentId()),
      ...(cursor ? [startAfter(cursor)] : []),
      limit(pageSize),
    );
    const snapshot = await getDocs(q);
    for (const d of snapshot.docs) {
      allIds.push(d.id);
    }
    if (snapshot.docs.length < pageSize) {
      break;
    }
    cursor = snapshot.docs[snapshot.docs.length - 1];
  }
  return Array.from(new Set(allIds));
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
  focalLength35mm?: number;
  captureSettings: string;
  tags: string[];
  imageUrl: string;
  thumbnailUrl?: string;
  previewUrl?: string;
  width: number;
  height: number;
  fileSizeBytes: number;
  orientation: Orientation;
}

export function newWallpaperPublicationId(): string {
  return doc(collection(db, 'wallpapers')).id;
}

export async function createProcessingWallpaperRecord(
  user: User,
  payload: Omit<CreateWallpaperPayload, 'imageUrl' | 'thumbnailUrl' | 'previewUrl'>,
  wallpaperId: string,
  publicationAttempt: string,
): Promise<void> {
  const wallpaperRef = doc(db, 'wallpapers', wallpaperId);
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

  const focalLength35mm = normalizeFocalLength35mm(payload.focalLength35mm);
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
    ...(focalLength35mm === null ? {} : { focalLength35mm }),
    captureSettings,
    tags: cleanTags,
    imageUrl: '',
    thumbnailUrl: '',
    status: 'processing' as const,
    publicationAttempt,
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

  await runTransaction(db, async (transaction) => {
    const existing = (await transaction.get(wallpaperRef)).data();
    if (!existing) {
      transaction.set(wallpaperRef, docData);
      return;
    }
    if (ownsPublicationAttempt(existing, user.uid, publicationAttempt)) return;
    if (existing.uploaderUid === user.uid && existing.visibility === 'private' &&
        existing.status === 'failed' && existing.publicationAttempt === publicationAttempt) {
      transaction.update(wallpaperRef, {
        status: 'processing',
        processingError: '',
        updatedAt: serverTimestamp(),
      });
      return;
    }
    throw new Error('This wallpaper draft is already in use.');
  });
}

type WallpaperImageUpdate = Pick<
  CreateWallpaperPayload,
  'imageUrl' | 'thumbnailUrl' | 'previewUrl' | 'width' | 'height' | 'fileSizeBytes' | 'orientation'
>;

function buildPublicationMedia(update: WallpaperImageUpdate) {
  if (!hasPublicationMedia(update)) {
    throw new Error('The original or one of its previews is missing. Please retry.');
  }
  return {
    imageUrl: update.imageUrl,
    thumbnailUrl: update.thumbnailUrl,
    previewUrl: update.previewUrl,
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
    status: 'published' as const,
    visibility: 'public' as const,
    processingError: '',
  };
}

export async function finalizePublishedWallpaperRecord(
  wallpaperId: string,
  user: User,
  payload: CreateWallpaperPayload,
  publicationAttempt: string,
): Promise<WallpaperItem> {
  const reference = doc(db, 'wallpapers', wallpaperId);
  const media = buildPublicationMedia(payload);
  return runTransaction(db, async (transaction) => {
    const current = (await transaction.get(reference)).data();
    if (current?.uploaderUid !== user.uid) {
      throw new Error('This wallpaper is unavailable.');
    }
    if (current.status === 'published' && current.publicationAttempt === publicationAttempt) {
      const published = docToWallpaper(wallpaperId, current);
      if (published) return published;
    }
    if (!ownsPublicationAttempt(current, user.uid, publicationAttempt)) {
      throw new Error('This upload was superseded by another attempt.');
    }

    const focalLength35mm = normalizeFocalLength35mm(payload.focalLength35mm);
    const fields = {
      ...media,
      title: payload.title.trim().slice(0, WALLPAPER_CONSTRAINTS.titleMax),
      description: payload.description.trim().slice(0, WALLPAPER_CONSTRAINTS.descriptionMax),
      deviceType: payload.deviceType,
      deviceModel: payload.deviceModel.trim().slice(0, WALLPAPER_CONSTRAINTS.deviceModelMax),
      shutterSpeed: payload.shutterSpeed.trim().slice(0, WALLPAPER_CONSTRAINTS.shutterSpeedMax),
      iso: payload.iso.trim().slice(0, WALLPAPER_CONSTRAINTS.isoMax),
      aperture: payload.aperture.trim().slice(0, WALLPAPER_CONSTRAINTS.apertureMax),
      focalLength: payload.focalLength.trim().slice(0, WALLPAPER_CONSTRAINTS.focalLengthMax),
      captureSettings: payload.captureSettings.trim().slice(0, WALLPAPER_CONSTRAINTS.captureSettingsMax),
      tags: payload.tags.map(normalizeTag).filter(Boolean).slice(0, WALLPAPER_CONSTRAINTS.tagsMax),
    };
    const published = docToWallpaper(wallpaperId, { ...current, ...fields, focalLength35mm });
    if (!published) throw new Error('Could not read the published wallpaper.');
    transaction.update(reference, {
      ...fields,
      focalLength35mm: focalLength35mm ?? deleteField(),
      updatedAt: serverTimestamp(),
    });
    return published;
  });
}

export async function markWallpaperProcessingRecord(
  wallpaperId: string,
  user: User,
  publicationAttempt: string,
): Promise<WallpaperItem | null> {
  const reference = doc(db, 'wallpapers', wallpaperId);
  return runTransaction(db, async (transaction) => {
    const current = (await transaction.get(reference)).data();
    if (current?.uploaderUid !== user.uid) throw new Error('This wallpaper is unavailable.');
    if (current.status === 'published' && current.visibility === 'public') {
      const published = docToWallpaper(wallpaperId, current);
      if (published) return published;
    }
    if (current.visibility !== 'private' || !['processing', 'failed'].includes(current.status)) {
      throw new Error('This wallpaper cannot be retried.');
    }
    transaction.update(reference, {
      status: 'processing',
      publicationAttempt,
      processingError: '',
      updatedAt: serverTimestamp(),
    });
    return null;
  });
}

export async function markWallpaperFailedRecord(
  wallpaperId: string,
  user: User,
  publicationAttempt: string,
  errorMessage: string,
): Promise<void> {
  const reference = doc(db, 'wallpapers', wallpaperId);
  try {
    await runTransaction(db, async (transaction) => {
      const current = (await transaction.get(reference)).data();
      if (!current || !ownsPublicationAttempt(current, user.uid, publicationAttempt)) return;
      transaction.update(reference, {
        status: 'failed',
        processingError: errorMessage.slice(0, 200),
        updatedAt: serverTimestamp(),
      });
    });
  } catch {
    // The draft can be retried even when offline status marking fails.
  }
}

export async function replaceWallpaperImageRecord(
  wallpaperId: string,
  update: WallpaperImageUpdate,
  expectedImageUrl: string,
  capture = getReplacementCaptureMetadata(),
): Promise<void> {
  const reference = doc(db, 'wallpapers', wallpaperId);
  const media = buildPublicationMedia(update);
  await runTransaction(db, async (transaction) => {
    const current = (await transaction.get(reference)).data();
    if (!current || current.uploaderUid !== auth.currentUser?.uid) {
      throw new Error('This wallpaper is unavailable.');
    }
    if (current.imageUrl === update.imageUrl) return;
    if (resolveImageUrl(current.imageUrl) !== expectedImageUrl) {
      throw new Error('This photo has changed. Reload it before replacing.');
    }
    transaction.update(reference, {
      ...media,
      ...capture,
      focalLength35mm: capture.focalLength35mm ?? deleteField(),
      publicationAttempt: newWallpaperPublicationId(),
      dominantColors: deleteField(),
      tones: deleteField(),
      primaryColor: deleteField(),
      updatedAt: serverTimestamp(),
    });
  });
}

export async function createWallpaperRecord(
  user: User,
  payload: CreateWallpaperPayload,
): Promise<WallpaperItem> {
  const wallpaperId = newWallpaperPublicationId();
  const attempt = newWallpaperPublicationId();
  await createProcessingWallpaperRecord(user, payload, wallpaperId, attempt);
  return finalizePublishedWallpaperRecord(wallpaperId, user, payload, attempt);
}

export async function mergeGuestFavoriteInFirestore(
  user: User,
  wallpaperId: string,
): Promise<SingleFavoriteSyncItemOutcome> {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(wallpaperId)) {
    return 'unavailable';
  }

  const favRef = doc(db, 'users', user.uid, 'favorites', wallpaperId);
  const wallRef = doc(db, 'wallpapers', wallpaperId);

  try {
    await ensureUserProfile(user);
    const [favSnap, wallSnap] = await Promise.all([getDoc(favRef), getDoc(wallRef)]);
    if (favSnap.exists()) {
      return 'already-synced';
    }
    if (!wallSnap.exists() || !publicDocToWallpaper(wallSnap.id, wallSnap.data())) {
      return 'unavailable';
    }

    const batch = writeBatch(db);
    batch.set(favRef, {
      userId: user.uid,
      wallpaperId,
      createdAt: serverTimestamp(),
    });
    batch.update(wallRef, {
      favoritesCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return 'synced';
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code ?? '')
        : '';
    if (code === 'unavailable' || code === 'firestore/unavailable' || code === 'deadline-exceeded') {
      return 'offline';
    }
    if (code === 'permission-denied' || code === 'not-found' || code === 'already-exists') {
      const existing = await getDoc(favRef).catch(() => null);
      if (existing?.exists()) return 'already-synced';
      return 'unavailable';
    }
    return 'failed';
  }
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
  previewUrl?: string,
): Promise<void> {
  await deleteDoc(doc(db, 'wallpapers', wallpaperId));
  await deleteVercelBlobImage(auth.currentUser, imageUrl, thumbnailUrl, previewUrl);
}
