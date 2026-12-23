import { useCallback, useEffect, useRef, useState } from 'react';

export type GalleryLoadStatus = 'loading' | 'ready' | 'offline' | 'failed';

export interface GallerySnapshot<T> {
  items: T[];
  fromCache: boolean;
}

export function shouldApplyGallerySnapshot<T>({ items, fromCache }: GallerySnapshot<T>): boolean {
  return !fromCache || items.length > 0;
}

export function favoriteGalleryStatus(
  feedStatus: GalleryLoadStatus,
  favoriteStatus: GalleryLoadStatus,
  favoriteCount: number,
): GalleryLoadStatus {
  if (favoriteStatus === 'ready' && favoriteCount === 0) return 'ready';
  if (favoriteStatus === 'failed' || feedStatus === 'failed') return 'failed';
  if (favoriteStatus === 'loading' || feedStatus === 'loading') return 'loading';
  if (favoriteStatus === 'offline' || feedStatus === 'offline') return 'offline';
  return 'ready';
}

export function readWithDeadline<T>(
  read: () => Promise<T>,
  signal: AbortSignal,
  timeoutMs = 15_000,
): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
    };
    const abort = () => {
      finish();
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      finish();
      reject(new Error('The gallery request timed out.'));
    }, timeoutMs);
    signal.addEventListener('abort', abort, { once: true });
    Promise.resolve()
      .then(() => {
        signal.throwIfAborted();
        return read();
      })
      .then(resolve, reject)
      .finally(finish)
      .catch(() => {});
  });
}

export function useGalleryRequest<T>(
  key: string | null,
  read: (key: string) => Promise<GallerySnapshot<T>>,
  onItems: (key: string, snapshot: GallerySnapshot<T>) => void,
) {
  const [request, setRequest] = useState(0);
  const [outcome, setOutcome] = useState<{
    key: string;
    request: number;
    status: GalleryLoadStatus;
  } | null>(null);
  const activeRequest = useRef<AbortController | null>(null);
  const retry = useCallback(() => {
    activeRequest.current?.abort();
    setRequest((previous) => previous + 1);
  }, []);

  useEffect(() => {
    if (key === null) {
      setOutcome(null);
      return;
    }
    const abort = new AbortController();
    activeRequest.current = abort;
    void readWithDeadline(() => read(key), abort.signal).then((snapshot) => {
      if (abort.signal.aborted) return;
      if (shouldApplyGallerySnapshot(snapshot)) onItems(key, snapshot);
      setOutcome({ key, request, status: snapshot.fromCache ? 'offline' : 'ready' });
    }).catch(() => {
      if (!abort.signal.aborted) {
        const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
        setOutcome({ key, request, status: offline ? 'offline' : 'failed' });
      }
    });
    return () => {
      abort.abort();
      if (activeRequest.current === abort) activeRequest.current = null;
    };
  }, [key, read, onItems, request]);

  const status = key === null
    ? 'ready'
    : outcome?.key === key && outcome.request === request ? outcome.status : 'loading';
  return { status, retry };
}
