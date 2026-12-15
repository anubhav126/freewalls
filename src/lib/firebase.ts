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
  getDocFromServer,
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
import firebaseConfig from '../../firebase-applet-config.json';
import type { DeviceType, Orientation, WallpaperItem } from '../types/wallpaper';
import { WALLPAPER_CONSTRAINTS } from '../utils/wallpaperValidation';
import { normalizeTag } from '../utils/wallpaperFilters';
import { buildCaptureSettingsSummary } from '../utils/exifParser';
import { deleteVercelBlobImage } from './blobUpload';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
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

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

const syncedProfileUids = new Set<string>();
const pendingProfileSync = new Map<string, Promise<void>>();

export async function ensureUserProfile(user: User): Promise<void> {
  if (syncedProfileUids.has(user.uid)) {
    return;
  }

  const inflight = pendingProfileSync.get(user.uid);
  if (inflight) {
    return inflight;
  }

  const task = (async () => {
    const path = `users/${user.uid}`;
    const userRef = doc(db, 'users', user.uid);
    const safeDisplayName =
      (user.displayName || 'Photographer')
        .trim()
        .slice(0, WALLPAPER_CONSTRAINTS.uploaderNameMax) || 'Photographer';
    const safePhotoUrl =
      user.photoURL && user.photoURL.startsWith('https://')
        ? user.photoURL.slice(0, 500)
        : '';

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
  await signOut(auth);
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
    width: typeof data.width === 'number' ? data.width : 1920,
    height: typeof data.height === 'number' ? data.height : 1080,
    fileSizeBytes: typeof data.fileSizeBytes === 'number' ? data.fileSizeBytes : 0,
    orientation:
      data.orientation === 'portrait' || data.orientation === 'square'
        ? data.orientation
        : 'landscape',
    visibility: 'public',
    favoritesCount: typeof data.favoritesCount === 'number' ? data.favoritesCount : 0,
    downloadsCount: typeof data.downloadsCount === 'number' ? data.downloadsCount : 0,
    createdAtMs,
    source: 'firestore',
  };
}

export async function fetchPublicWallpapers(): Promise<WallpaperItem[]> {
  const path = 'wallpapers';
  try {
    const q = query(
      collection(db, path),
      where('visibility', '==', 'public'),
      limit(80),
    );
    const snapshot = await getDocs(q);
    const items: WallpaperItem[] = [];
    snapshot.forEach((docSnap) => {
      const parsed = docToWallpaper(docSnap.id, docSnap.data());
      if (parsed) items.push(parsed);
    });
    items.sort((a, b) => b.createdAtMs - a.createdAtMs);
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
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
  width: number;
  height: number;
  fileSizeBytes: number;
  orientation: Orientation;
}

export async function createWallpaperRecord(
  user: User,
  payload: CreateWallpaperPayload,
): Promise<WallpaperItem> {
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
    imageUrl: payload.imageUrl.slice(0, 500),
    width: Math.max(
      WALLPAPER_CONSTRAINTS.minDimension,
      Math.min(WALLPAPER_CONSTRAINTS.maxDimension, Math.round(payload.width)),
    ),
    height: Math.max(
      WALLPAPER_CONSTRAINTS.minDimension,
      Math.min(WALLPAPER_CONSTRAINTS.maxDimension, Math.round(payload.height)),
    ),
    fileSizeBytes: Math.max(
      1,
      Math.min(WALLPAPER_CONSTRAINTS.maxFileSizeBytes, Math.round(payload.fileSizeBytes)),
    ),
    orientation: payload.orientation,
    visibility: 'public' as const,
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

  return {
    id: wallpaperRef.id,
    uploaderUid: docData.uploaderUid,
    uploaderName: docData.uploaderName,
    uploaderPhotoUrl: docData.uploaderPhotoUrl,
    title: docData.title,
    description: docData.description,
    deviceType: docData.deviceType,
    deviceModel: docData.deviceModel,
    shutterSpeed: docData.shutterSpeed,
    iso: docData.iso,
    aperture: docData.aperture,
    focalLength: docData.focalLength,
    captureSettings: docData.captureSettings,
    tags: docData.tags,
    imageUrl: docData.imageUrl,
    width: docData.width,
    height: docData.height,
    fileSizeBytes: docData.fileSizeBytes,
    orientation: docData.orientation,
    visibility: 'public',
    favoritesCount: 0,
    downloadsCount: 0,
    createdAtMs: Date.now(),
    source: 'firestore',
  };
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
): Promise<void> {
  const path = `wallpapers/${wallpaperId}`;
  try {
    await deleteDoc(doc(db, 'wallpapers', wallpaperId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }

  await deleteVercelBlobImage(auth.currentUser, imageUrl);
}
