export type GuestFavoritesSyncStatus =
  | 'guest'
  | 'loading'
  | 'syncing'
  | 'synced'
  | 'partial-error'
  | 'offline';

export interface GuestFavoriteMergePlan {
  mergedIds: string[];
  toSyncIds: string[];
  alreadyInCloudIds: string[];
}

export interface GuestFavoriteMergeOutcome {
  mergedIds: string[];
  syncedNewIds: string[];
  alreadyInCloudIds: string[];
  unavailableIds: string[];
  pendingRetryIds: string[];
  status: 'synced' | 'partial-error' | 'offline';
}

export function sanitizeFavoriteIdList(ids: readonly unknown[]): string[] {
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const raw of ids) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed || !/^[a-zA-Z0-9_-]{1,128}$/.test(trimmed) || seen.has(trimmed)) continue;
    seen.add(trimmed);
    clean.push(trimmed);
  }
  return clean;
}

export function planGuestFavoriteMerge(params: {
  guestIds: readonly string[];
  cloudIds: readonly string[];
}): GuestFavoriteMergePlan {
  const guestClean = sanitizeFavoriteIdList(params.guestIds);
  const cloudClean = sanitizeFavoriteIdList(params.cloudIds);
  const cloudSet = new Set(cloudClean);

  const toSyncIds: string[] = [];
  const alreadyInCloudIds: string[] = [];

  for (const id of guestClean) {
    if (cloudSet.has(id)) {
      alreadyInCloudIds.push(id);
    } else {
      toSyncIds.push(id);
    }
  }

  return {
    mergedIds: sanitizeFavoriteIdList([...cloudClean, ...guestClean]),
    toSyncIds,
    alreadyInCloudIds,
  };
}

export type SingleFavoriteSyncItemOutcome =
  | 'synced'
  | 'already-synced'
  | 'unavailable'
  | 'offline'
  | 'failed';

export async function executeGuestFavoriteMerge(params: {
  guestIds: readonly string[];
  cloudIds: readonly string[];
  syncOne: (wallpaperId: string) => Promise<SingleFavoriteSyncItemOutcome>;
  isOnline?: () => boolean;
}): Promise<GuestFavoriteMergeOutcome> {
  const plan = planGuestFavoriteMerge({
    guestIds: params.guestIds,
    cloudIds: params.cloudIds,
  });

  if (plan.toSyncIds.length === 0) {
    return {
      mergedIds: plan.mergedIds,
      syncedNewIds: [],
      alreadyInCloudIds: plan.alreadyInCloudIds,
      unavailableIds: [],
      pendingRetryIds: [],
      status: 'synced',
    };
  }

  if (params.isOnline && !params.isOnline()) {
    return {
      mergedIds: plan.mergedIds,
      syncedNewIds: [],
      alreadyInCloudIds: plan.alreadyInCloudIds,
      unavailableIds: [],
      pendingRetryIds: [...plan.toSyncIds],
      status: 'offline',
    };
  }

  const syncedNewIds: string[] = [];
  const alreadyInCloudIds = [...plan.alreadyInCloudIds];
  const unavailableIds: string[] = [];
  const pendingRetryIds: string[] = [];
  let sawOffline = false;

  for (const wallpaperId of plan.toSyncIds) {
    try {
      const outcome = await params.syncOne(wallpaperId);
      if (outcome === 'synced') {
        syncedNewIds.push(wallpaperId);
      } else if (outcome === 'already-synced') {
        alreadyInCloudIds.push(wallpaperId);
      } else if (outcome === 'unavailable') {
        unavailableIds.push(wallpaperId);
      } else if (outcome === 'offline') {
        sawOffline = true;
        pendingRetryIds.push(wallpaperId);
      } else {
        pendingRetryIds.push(wallpaperId);
      }
    } catch {
      if (params.isOnline && !params.isOnline()) {
        sawOffline = true;
      }
      pendingRetryIds.push(wallpaperId);
    }
  }

  const unavailableSet = new Set(unavailableIds);
  const effectiveMergedIds = plan.mergedIds.filter((id) => !unavailableSet.has(id));

  const status: GuestFavoriteMergeOutcome['status'] =
    pendingRetryIds.length === 0
      ? 'synced'
      : sawOffline || (params.isOnline && !params.isOnline())
        ? 'offline'
        : 'partial-error';

  return {
    mergedIds: effectiveMergedIds,
    syncedNewIds,
    alreadyInCloudIds,
    unavailableIds,
    pendingRetryIds,
    status,
  };
}

export function formatGuestMergeNotice(outcome: Pick<
  GuestFavoriteMergeOutcome,
  'syncedNewIds' | 'alreadyInCloudIds' | 'unavailableIds' | 'pendingRetryIds' | 'status'
>): string | null {
  const newCount = outcome.syncedNewIds.length;
  const dupCount = outcome.alreadyInCloudIds.length;
  const pendingCount = outcome.pendingRetryIds.length;
  const unavailableCount = outcome.unavailableIds.length;

  if (outcome.status === 'offline' && pendingCount > 0) {
    return `${pendingCount} local ${pendingCount === 1 ? 'favorite is' : 'favorites are'} saved on this device and will sync when back online.`;
  }

  if (outcome.status === 'partial-error' && pendingCount > 0) {
    return `Could not sync ${pendingCount} local ${pendingCount === 1 ? 'favorite' : 'favorites'} yet. Saved on this device until retried.`;
  }

  if (newCount > 0 && dupCount > 0) {
    return `Merged ${newCount} local ${newCount === 1 ? 'favorite' : 'favorites'} into your account (${dupCount} already saved).`;
  }
  if (newCount > 0) {
    return `Merged ${newCount} local ${newCount === 1 ? 'favorite' : 'favorites'} into your account.`;
  }
  if (dupCount > 0 && unavailableCount === 0) {
    return null;
  }
  if (unavailableCount > 0) {
    return `${unavailableCount} saved ${unavailableCount === 1 ? 'photo is' : 'photos are'} no longer public.`;
  }
  return null;
}
