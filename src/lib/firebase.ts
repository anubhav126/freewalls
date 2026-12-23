import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  signInWithPopup,
  signOut,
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
  initializeFirestore,
  limit,
  persistentLocalCache,
  persistentMultipleTabManager,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  DeviceType,
  Orientation,
  WallpaperItem,
  WallpaperPaletteSwatch,
} from '../types/wallpaper';
import { COLOR_TONES, type ColorTone } from '../utils/paletteExtraction';
import { WALLPAPER_CONSTRAINTS } from '../utils/wallpaperValidation';
import { normalizeTag } from '../utils/wallpaperFilters';
import { buildCaptureSettingsSummary } from '../utils/exifParser';

const VALID_COLOR_TONE_SET = new Set<string>(COLOR_TONES.filter((t) => t !== 'all'));

function sanitizePaletteFields(raw: {
  dominantColors?: unknown;
  tones?: unknown;
  primaryColor?: unknown;
}): {
  dominantColors?: WallpaperPaletteSwatch[];
  tones?: ColorTone[];
  primaryColor?: string;
} {
  const primaryColor =
    typeof raw.primaryColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.primaryColor)
      ? raw.primaryColor.toUpperCase()
      : undefined;

  const tones = Array.isArray(raw.tones)
    ? raw.tones
        .map((t) => (typeof t === 'string' ? t.trim().toLowerCase() : ''))
        .filter((t): t is ColorTone => VALID_COLOR_TONE_SET.has(t))
        .slice(0, 8)
    : undefined;

  const dominantColors = Array.isArray(raw.dominantColors)
    ? raw.dominantColors
        .map((entry) => {
          if (!entry || typeof entry !== 'object') return null;
          const swatch = entry as Record<string, unknown>;
          const hex = typeof swatch.hex === 'string' ? swatch.hex : '';
          const label = typeof swatch.label === 'string' ? swatch.label.trim().slice(0, 40) : '';
          const ratio = typeof swatch.ratio === 'number' && Number.isFinite(swatch.ratio)
            ? Math.max(0, Math.min(1, swatch.ratio))
            : 0;
          if (!/^#[0-9a-fA-F]{6}$/.test(hex) || !label) return null;
          return { hex: hex.toUpperCase(), label, ratio };
        })
        .filter((s): s is WallpaperPaletteSwatch => s !== null)
        .slice(0, 5)
    : undefined;

  return {
    ...(dominantColors && dominantColors.length > 0 ? { dominantColors } : {}),
    ...(tones && tones.length > 0 ? { tones } : {}),
    ...(primaryColor ? { primaryColor } : {}),
  };
}
import { deleteVercelBlobImage } from './blobUpload';

const app = initializeApp(firebaseConfig);

function createWebFirestore(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      firebaseConfig.firestoreDatabaseId,
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = createWebFirestore();
export const auth = getAuth(app);

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

const PROFILE_SYNC_STORAGE_KEY = 'freewalls-profile-sync-v1';
const PROFILE_SYNC_TTL_MS = 24 * 60 * 60 * 1000;
const syncedProfileUids = new Set<string>();
const pendingProfileSync = new Map<string, Promise<void>>();

function readStoredProfileSync(uid: string, signature: string): boolean {
  try {
    const raw = localStorage.getItem(PROFILE_SYNC_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { uid?: string; sig?: string; ts?: number };
    return (
      parsed.uid === uid &&
      parsed.sig === signature &&
      typeof parsed.ts === 'number' &&
      Date.now() - parsed.ts < PROFILE_SYNC_TTL_MS
    );
  } catch {
    return false;
  }
}

function writeStoredProfileSync(uid: string, signature: string): void {
  try {
    localStorage.setItem(
      PROFILE_SYNC_STORAGE_KEY,
      JSON.stringify({ uid, sig: signature, ts: Date.now() }),
    );
  } catch {
    // ignore storage quota errors
  }
}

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
    if (readStoredProfileSync(user.uid, signature)) {
      syncedProfileUids.add(user.uid);
      return;
    }
  }

  const inflight = pendingProfileSync.get(user.uid);
  if (inflight) {
    return inflight;
  }

  const task = (async () => {
    const path = `users/${user.uid}`;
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
          // If another tab created the profile simultaneously, fall back to a safe update
          const recheck = await getDoc(userRef);
          if (!recheck.exists()) {
            throw createErr;
          }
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
      writeStoredProfileSync(user.uid, signature);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    } finally {
      pendingProfileSync.delete(user.uid);
    }
  })();

  pendingProfileSync.set(user.uid, task);
  return task;
}

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  await ensureUserProfile(result.user);
  return result.user;
}

export async function signOutUser(): Promise<void> {
  const currentUid = auth.currentUser?.uid;
  if (currentUid) {
    syncedProfileUids.delete(currentUid);
  }
  try {
    localStorage.removeItem(PROFILE_SYNC_STORAGE_KEY);
  } catch {
    // ignore
  }
  await signOut(auth);
}

import {
  getWallpaperDetailUrl,
  getWallpaperPreviewUrl,
  isHeicVercelBlobUrl,
} from '../utils/wallpaperUrls';

export { getWallpaperDetailUrl, getWallpaperPreviewUrl, isHeicVercelBlobUrl };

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
    imageUrl: data.imageUrl,
    thumbnailUrl: typeof data.thumbnailUrl === 'string' ? data.thumbnailUrl : undefined,
    previewUrl: typeof data.previewUrl === 'string' ? data.previewUrl : undefined,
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
    ...sanitizePaletteFields(data),
    createdAtMs,
    source: 'firestore',
  };
}

export async function fetchUserOwnWallpapers(uid: string): Promise<WallpaperItem[]> {
  const path = 'wallpapers';
  try {
    const q = query(
      collection(db, path),
      where('uploaderUid', '==', uid),
      limit(60),
    );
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
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchPublicWallpapers(initialFeed: WallpaperItem[] = []): Promise<WallpaperItem[]> {
  const path = 'wallpapers';
  try {
    const q = query(
      collection(db, path),
      where('visibility', '==', 'public'),
      limit(80),
    );
    const snapshot = await getDocs(q);
    // An empty offline cache is not an authoritative deletion of the server-rendered gallery.
    if (snapshot.metadata.fromCache && snapshot.empty) return initialFeed;
    const items: WallpaperItem[] = [];
    snapshot.forEach((docSnap) => {
      const parsed = docToWallpaper(docSnap.id, docSnap.data());
      if (parsed && parsed.status !== 'processing' && parsed.status !== 'failed') {
        items.push(parsed);
      }
    });
    items.sort((a, b) => b.createdAtMs - a.createdAtMs);
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchPublicWallpaperById(id: string): Promise<WallpaperItem | null> {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return null;
  const path = `wallpapers/${id}`;
  try {
    const snap = await getDoc(doc(db, 'wallpapers', id));
    if (!snap.exists()) return null;
    const parsed = docToWallpaper(snap.id, snap.data());
    if (!parsed || parsed.visibility !== 'public' || parsed.status === 'processing' || parsed.status === 'failed') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function fetchUserFavoriteIds(uid: string): Promise<string[]> {
  const path = `users/${uid}/favorites`;
  try {
    const q = query(
      collection(db, 'users', uid, 'favorites'),
      where('userId', '==', uid),
      limit(200),
    );
    const snapshot = await getDocs(q);
    return snapshot.docs.map((d) => d.id);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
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
  previewUrl?: string;
  width: number;
  height: number;
  fileSizeBytes: number;
  orientation: Orientation;
  dominantColors?: WallpaperPaletteSwatch[];
  tones?: ColorTone[];
  primaryColor?: string;
}

export async function createProcessingWallpaperRecord(
  user: User,
  payload: Omit<CreateWallpaperPayload, 'imageUrl' | 'thumbnailUrl' | 'previewUrl'>,
): Promise<string> {
  const wallpaperRef = doc(collection(db, 'wallpapers'));
  const path = `wallpapers/${wallpaperRef.id}`;

  const cleanTags = payload.tags
    .map(normalizeTag)
    .filter(Boolean)
    .slice(0, WALLPAPER_CONSTRAINTS.tagsMax);

  const safeUploaderName = (user.displayName || 'Photographer')
    .trim()
    .slice(0, WALLPAPER_CONSTRAINTS.uploaderNameMax);
  const safePhotoUrl =
    user.photoURL && user.photoURL.startsWith('https://')
      ? user.photoURL.slice(0, 500)
      : '';

  const shutterSpeed = payload.shutterSpeed
    .trim()
    .slice(0, WALLPAPER_CONSTRAINTS.shutterSpeedMax);
  const iso = payload.iso.trim().slice(0, WALLPAPER_CONSTRAINTS.isoMax);
  const aperture = payload.aperture.trim().slice(0, WALLPAPER_CONSTRAINTS.apertureMax);
  const focalLength = payload.focalLength
    .trim()
    .slice(0, WALLPAPER_CONSTRAINTS.focalLengthMax);
  const captureSettings = (
    payload.captureSettings.trim() ||
    buildCaptureSettingsSummary({ focalLength, aperture, shutterSpeed, iso })
  ).slice(0, WALLPAPER_CONSTRAINTS.captureSettingsMax);

  const docData = {
    uploaderUid: user.uid,
    uploaderName: safeUploaderName || 'Photographer',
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

  try {
    await setDoc(wallpaperRef, docData);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return wallpaperRef.id;
}

export async function finalizePublishedWallpaperRecord(
  wallpaperId: string,
  user: User,
  payload: CreateWallpaperPayload,
): Promise<WallpaperItem> {
  const path = `wallpapers/${wallpaperId}`;
  const cleanTags = payload.tags
    .map(normalizeTag)
    .filter(Boolean)
    .slice(0, WALLPAPER_CONSTRAINTS.tagsMax);
  const safeUploaderName =
    (user.displayName || 'Photographer').trim().slice(0, WALLPAPER_CONSTRAINTS.uploaderNameMax) ||
    'Photographer';
  const safePhotoUrl =
    user.photoURL && user.photoURL.startsWith('https://') ? user.photoURL.slice(0, 500) : '';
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

  const sanitizedPalette = sanitizePaletteFields(payload);

  try {
    await updateDoc(doc(db, 'wallpapers', wallpaperId), {
      imageUrl: payload.imageUrl.slice(0, 500),
      thumbnailUrl: (payload.thumbnailUrl || '').slice(0, 500),
      previewUrl: (payload.previewUrl || '').slice(0, 500),
      fileSizeBytes,
      width,
      height,
      orientation: payload.orientation,
      status: 'published',
      visibility: 'public',
      processingError: '',
      ...sanitizedPalette,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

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
    previewUrl: (payload.previewUrl || '').slice(0, 500) || undefined,
    status: 'published',
    width,
    height,
    fileSizeBytes,
    orientation: payload.orientation,
    visibility: 'public',
    favoritesCount: 0,
    downloadsCount: 0,
    ...sanitizedPalette,
    createdAtMs: Date.now(),
    source: 'firestore',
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
    previewUrl?: string;
    width: number;
    height: number;
    fileSizeBytes: number;
    orientation: Orientation;
  },
): Promise<void> {
  const path = `wallpapers/${wallpaperId}`;
  try {
    await updateDoc(doc(db, 'wallpapers', wallpaperId), {
      imageUrl: update.imageUrl.slice(0, 500),
      thumbnailUrl: (update.thumbnailUrl || '').slice(0, 500),
      previewUrl: (update.previewUrl || '').slice(0, 500),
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
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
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
  wallpaper: WallpaperItem,
  currentlyFavorited: boolean,
): Promise<void> {
  await ensureUserProfile(user);

  const favRef = doc(db, 'users', user.uid, 'favorites', wallpaper.id);
  const path = `users/${user.uid}/favorites/${wallpaper.id}`;

  try {
    if (wallpaper.source === 'firestore') {
      const batch = writeBatch(db);
      const wallRef = doc(db, 'wallpapers', wallpaper.id);
      if (currentlyFavorited) {
        batch.delete(favRef);
        batch.update(wallRef, {
          favoritesCount: increment(-1),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(favRef, {
          userId: user.uid,
          wallpaperId: wallpaper.id,
          createdAt: serverTimestamp(),
        });
        batch.update(wallRef, {
          favoritesCount: increment(1),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    } else {
      if (currentlyFavorited) {
        await deleteDoc(favRef);
      } else {
        await setDoc(favRef, {
          userId: user.uid,
          wallpaperId: wallpaper.id,
          createdAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    handleFirestoreError(
      error,
      currentlyFavorited ? OperationType.DELETE : OperationType.WRITE,
      path,
    );
  }
}

export async function incrementWallpaperDownloadsInFirestore(wallpaperId: string): Promise<void> {
  if (!auth.currentUser) return;
  const path = `wallpapers/${wallpaperId}`;
  try {
    await updateDoc(doc(db, 'wallpapers', wallpaperId), {
      downloadsCount: increment(1),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteWallpaperInFirestore(
  wallpaperId: string,
  imageUrl?: string,
  thumbnailUrl?: string,
  previewUrl?: string,
): Promise<void> {
  const path = `wallpapers/${wallpaperId}`;
  try {
    await deleteDoc(doc(db, 'wallpapers', wallpaperId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }

  await deleteVercelBlobImage(auth.currentUser, imageUrl, thumbnailUrl, previewUrl);
}
