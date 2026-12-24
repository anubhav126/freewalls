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
  deleteField,
  doc,
  documentId,
  getDoc,
  getDocs,
  getFirestore,
  increment,
  initializeFirestore,
  limit,
  orderBy,
  persistentLocalCache,
  persistentMultipleTabManager,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type Firestore,
  type Query,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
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
import { buildCaptureSettingsSummary, getReplacementCaptureMetadata, parseFocalLength35mmInt } from '../utils/exifParser';
import { hasPublicationMedia, isPublicWallpaper, ownsPublicationAttempt } from '../utils/publication';
import {
  PUBLIC_ARCHIVE_PAGE_SIZE,
  dedupeAndSortWallpapers,
  hasMoreArchiveFromRawCount,
  type ArchivePageResult,
} from '../utils/archivePagination';
import type { SingleFavoriteSyncItemOutcome } from '../utils/guestFavoritesSync';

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
    ? [
        ...new Set(
          raw.tones
            .map((t) => (typeof t === 'string' ? t.trim().toLowerCase() : ''))
            .filter((t): t is ColorTone => VALID_COLOR_TONE_SET.has(t)),
        ),
      ].slice(0, 7)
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
  const focalLength35mm = parseFocalLength35mmInt(data.focalLength35mm) ?? undefined;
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
    ...(focalLength35mm !== undefined ? { focalLength35mm } : {}),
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

export function publicDocToWallpaper(id: string, record: DocumentData): WallpaperItem | null {
  return isPublicWallpaper({
    visibility: record.visibility,
    status: record.status,
    imageUrl: record.imageUrl,
    thumbnailUrl: record.thumbnailUrl,
    previewUrl: record.previewUrl,
    publicationAttempt: record.publicationAttempt,
  })
    ? docToWallpaper(id, record)
    : null;
}

export type ArchiveCursor = QueryDocumentSnapshot<DocumentData>;

async function readWallpaperQuery(
  request: Query<DocumentData>,
  parse: (id: string, record: DocumentData) => WallpaperItem | null,
) {
  const snapshot = await getDocs(request);
  const items = snapshot.docs.flatMap((record) => {
    const photo = parse(record.id, record.data());
    return photo ? [photo] : [];
  });
  return {
    items: dedupeAndSortWallpapers(items),
    rawCount: snapshot.docs.length,
    lastDoc: snapshot.docs.length > 0 ? snapshot.docs[snapshot.docs.length - 1] : null,
    fromCache: snapshot.metadata.fromCache,
  };
}

export function readOwnWallpaperFeed(uid: string) {
  return readWallpaperQuery(
    query(collection(db, 'wallpapers'), where('uploaderUid', '==', uid), limit(120)),
    docToWallpaper,
  );
}

export async function readPublicWallpaperPage(
  cursor: ArchiveCursor | null = null,
  pageSize = PUBLIC_ARCHIVE_PAGE_SIZE,
): Promise<ArchivePageResult<ArchiveCursor>> {
  const safeLimit = Math.max(1, Math.min(200, Math.floor(pageSize)));
  const baseConstraints = [
    where('visibility', '==', 'public'),
    orderBy(documentId()),
    ...(cursor ? [startAfter(cursor)] : []),
    limit(safeLimit),
  ];
  const { items, rawCount, lastDoc, fromCache } = await readWallpaperQuery(
    query(collection(db, 'wallpapers'), ...baseConstraints),
    publicDocToWallpaper,
  );
  const hasMore = !fromCache && hasMoreArchiveFromRawCount(rawCount, safeLimit);
  return {
    items,
    rawCount,
    cursor: hasMore ? lastDoc : null,
    hasMore,
    fromCache,
  };
}

export async function readPublicWallpaperFeed(): Promise<ArchivePageResult<ArchiveCursor>> {
  return readPublicWallpaperPage(null, PUBLIC_ARCHIVE_PAGE_SIZE);
}

export async function readFavoriteWallpaperIds(uid: string) {
  const allIds: string[] = [];
  let cursor: ArchiveCursor | null = null;
  let fromCache = false;
  const pageSize = 200;

  for (let page = 0; page < 10; page += 1) {
    const snapshot: QuerySnapshot<DocumentData> = await getDocs(
      query(
        collection(db, 'users', uid, 'favorites'),
        where('userId', '==', uid),
        orderBy(documentId()),
        ...(cursor ? [startAfter(cursor)] : []),
        limit(pageSize),
      ),
    );
    fromCache = fromCache || snapshot.metadata.fromCache;
    for (const record of snapshot.docs) {
      allIds.push(record.id);
    }
    if (snapshot.metadata.fromCache || snapshot.docs.length < pageSize) {
      break;
    }
    cursor = snapshot.docs[snapshot.docs.length - 1];
  }

  return {
    items: Array.from(new Set(allIds)),
    fromCache,
  };
}

export async function fetchUserOwnWallpapers(uid: string): Promise<WallpaperItem[]> {
  const path = 'wallpapers';
  try {
    const { items } = await readOwnWallpaperFeed(uid);
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchPublicWallpapers(initialFeed: WallpaperItem[] = []): Promise<WallpaperItem[]> {
  const path = 'wallpapers';
  try {
    const { items, fromCache } = await readPublicWallpaperFeed();
    // An empty offline cache is not an authoritative deletion of the server-rendered gallery.
    if (fromCache && items.length === 0) return initialFeed;
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export type PublicWallpaperLookupResult =
  | { status: 'found'; wallpaper: WallpaperItem }
  | { status: 'not-found' }
  | { status: 'offline' }
  | { status: 'error' };

export async function fetchPublicWallpaperLookup(
  id: string,
): Promise<PublicWallpaperLookupResult> {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return { status: 'not-found' };
  try {
    const snap = await getDoc(doc(db, 'wallpapers', id));
    if (!snap.exists()) return { status: 'not-found' };
    const wallpaper = publicDocToWallpaper(snap.id, snap.data());
    if (!wallpaper) return { status: 'not-found' };
    return { status: 'found', wallpaper };
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code ?? '')
        : '';
    const offline =
      (typeof navigator !== 'undefined' && navigator.onLine === false) ||
      code === 'unavailable' ||
      code === 'firestore/unavailable';
    return { status: offline ? 'offline' : 'error' };
  }
}

export async function fetchPublicWallpaperById(id: string): Promise<WallpaperItem | null> {
  const result = await fetchPublicWallpaperLookup(id);
  return result.status === 'found' ? result.wallpaper : null;
}

export async function fetchUserFavoriteIds(uid: string): Promise<string[]> {
  const path = `users/${uid}/favorites`;
  try {
    const { items } = await readFavoriteWallpaperIds(uid);
    return items;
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
  dominantColors?: WallpaperPaletteSwatch[];
  tones?: ColorTone[];
  primaryColor?: string;
}

type WallpaperPaletteFields = Pick<
  CreateWallpaperPayload,
  'dominantColors' | 'tones' | 'primaryColor'
>;

export function newWallpaperPublicationId(): string {
  return doc(collection(db, 'wallpapers')).id;
}

export async function createProcessingWallpaperRecord(
  user: User,
  payload: Omit<CreateWallpaperPayload, 'imageUrl' | 'thumbnailUrl' | 'previewUrl'>,
  wallpaperId = newWallpaperPublicationId(),
  publicationAttempt = newWallpaperPublicationId(),
): Promise<string> {
  const wallpaperRef = doc(db, 'wallpapers', wallpaperId);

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
  const focalLength35mm = parseFocalLength35mmInt(payload.focalLength35mm);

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
    if (
      existing.uploaderUid === user.uid &&
      existing.visibility === 'private' &&
      existing.status === 'failed' &&
      existing.publicationAttempt === publicationAttempt
    ) {
      transaction.update(wallpaperRef, {
        status: 'processing',
        processingError: '',
        updatedAt: serverTimestamp(),
      });
      return;
    }
    throw new Error('This wallpaper draft is already in use.');
  });

  return wallpaperId;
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
    imageUrl: update.imageUrl.slice(0, 500),
    thumbnailUrl: update.thumbnailUrl.slice(0, 500),
    previewUrl: update.previewUrl.slice(0, 500),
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

async function attachWallpaperPalette(
  wallpaperId: string,
  uid: string,
  expectedImageUrl: string,
  fields: WallpaperPaletteFields,
): Promise<WallpaperPaletteFields> {
  const palette = sanitizePaletteFields(fields);
  if (Object.keys(palette).length === 0) return {};
  const reference = doc(db, 'wallpapers', wallpaperId);
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const write = runTransaction(db, async (transaction) => {
      const current = (await transaction.get(reference)).data();
      if (
        current?.uploaderUid !== uid ||
        current.imageUrl !== expectedImageUrl ||
        !publicDocToWallpaper(wallpaperId, current)
      ) {
        return {};
      }
      const existingPalette = sanitizePaletteFields(current);
      if (
        existingPalette.dominantColors?.length &&
        existingPalette.tones?.length &&
        existingPalette.primaryColor
      ) {
        return existingPalette;
      }
      transaction.update(reference, { ...palette, updatedAt: serverTimestamp() });
      return palette;
    }).catch(() => ({}));
    const deadline = new Promise<Record<string, never>>((resolve) => {
      timeout = setTimeout(() => resolve({}), 1500);
    });
    return await Promise.race([write, deadline]);
  } finally {
    if (timeout !== undefined) clearTimeout(timeout);
  }
}

export async function finalizePublishedWallpaperRecord(
  wallpaperId: string,
  user: User,
  payload: CreateWallpaperPayload,
  publicationAttempt?: string,
): Promise<WallpaperItem> {
  const reference = doc(db, 'wallpapers', wallpaperId);
  const media = buildPublicationMedia(payload);
  const published = await runTransaction(db, async (transaction) => {
    const current = (await transaction.get(reference)).data();
    if (current?.uploaderUid !== user.uid) {
      throw new Error('This wallpaper is unavailable.');
    }
    if (
      publicationAttempt &&
      current.status === 'published' &&
      current.publicationAttempt === publicationAttempt
    ) {
      const alreadyPublished = docToWallpaper(wallpaperId, current);
      if (alreadyPublished) return alreadyPublished;
    }
    if (
      publicationAttempt &&
      !ownsPublicationAttempt(current, user.uid, publicationAttempt)
    ) {
      throw new Error('This upload was superseded by another attempt.');
    }

    const shutterSpeed = payload.shutterSpeed.trim().slice(0, WALLPAPER_CONSTRAINTS.shutterSpeedMax);
    const iso = payload.iso.trim().slice(0, WALLPAPER_CONSTRAINTS.isoMax);
    const aperture = payload.aperture.trim().slice(0, WALLPAPER_CONSTRAINTS.apertureMax);
    const focalLength = payload.focalLength.trim().slice(0, WALLPAPER_CONSTRAINTS.focalLengthMax);
    const captureSettings = (
      payload.captureSettings.trim() ||
      buildCaptureSettingsSummary({ focalLength, aperture, shutterSpeed, iso })
    ).slice(0, WALLPAPER_CONSTRAINTS.captureSettingsMax);
    const focalLength35mm = parseFocalLength35mmInt(payload.focalLength35mm);

    const fields = {
      ...media,
      title: payload.title.trim().slice(0, WALLPAPER_CONSTRAINTS.titleMax),
      description: payload.description.trim().slice(0, WALLPAPER_CONSTRAINTS.descriptionMax),
      deviceType: payload.deviceType,
      deviceModel: payload.deviceModel.trim().slice(0, WALLPAPER_CONSTRAINTS.deviceModelMax),
      shutterSpeed,
      iso,
      aperture,
      focalLength,
      captureSettings,
      tags: payload.tags
        .map(normalizeTag)
        .filter(Boolean)
        .slice(0, WALLPAPER_CONSTRAINTS.tagsMax),
    };
    const nextDoc = docToWallpaper(wallpaperId, { ...current, ...fields, focalLength35mm });
    if (!nextDoc) throw new Error('Could not read the published wallpaper.');
    transaction.update(reference, {
      ...fields,
      focalLength35mm: focalLength35mm ?? deleteField(),
      updatedAt: serverTimestamp(),
    });
    return nextDoc;
  });

  if (published.imageUrl !== payload.imageUrl) return published;
  return {
    ...published,
    ...(await attachWallpaperPalette(wallpaperId, user.uid, published.imageUrl, payload)),
  };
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
    if (
      current.visibility !== 'private' ||
      !['processing', 'failed'].includes(current.status)
    ) {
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
  palette: WallpaperPaletteFields = {},
): Promise<WallpaperPaletteFields> {
  const reference = doc(db, 'wallpapers', wallpaperId);
  const media = buildPublicationMedia(update);
  const ownerUid = auth.currentUser?.uid;
  await runTransaction(db, async (transaction) => {
    const current = (await transaction.get(reference)).data();
    if (!current || !ownerUid || current.uploaderUid !== ownerUid) {
      throw new Error('This wallpaper is unavailable.');
    }
    if (current.imageUrl === update.imageUrl) return;
    if (current.imageUrl !== expectedImageUrl) {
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
  return ownerUid
    ? attachWallpaperPalette(wallpaperId, ownerUid, update.imageUrl, palette)
    : {};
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
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'offline';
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
    if (
      (typeof navigator !== 'undefined' && navigator.onLine === false) ||
      code === 'unavailable' ||
      code === 'firestore/unavailable' ||
      code === 'deadline-exceeded'
    ) {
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
