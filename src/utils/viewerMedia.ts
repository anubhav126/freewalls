import { useState } from 'react';
import type { WallpaperItem } from '../types/wallpaper';
import {
  appendRetryParam,
  getFallbackOriginalViewerUrl,
  getWallpaperDetailUrl,
  getWallpaperPreviewUrl,
  isBrowserRenderablePreviewUrl,
} from './wallpaperUrls';

type Media = Pick<WallpaperItem, 'id' | 'imageUrl' | 'thumbnailUrl' | 'previewUrl'>;
type Surface = 'card' | 'detail';

export function viewerSources(item: Media | null, surface: Surface) {
  if (!item) return { urls: [], thumbnail: '' };
  const thumb = getWallpaperPreviewUrl(item);
  const original = getFallbackOriginalViewerUrl(item);
  // A gallery failure must not start a second expensive HEIC conversion.
  const candidates = surface === 'card'
    ? [thumb, item.previewUrl ?? '', original]
    : [getWallpaperDetailUrl(item), original, thumb];
  const urls = [...new Set(candidates.filter(isBrowserRenderablePreviewUrl).map(url => url.trim()))];
  return { urls, thumbnail: surface === 'detail' && urls[0] !== thumb ? thumb : '' };
}

export function initialMediaState(key: string) {
  return { key, attempt: 0, failed: [] as string[], loaded: [] as string[], retained: '' };
}

type MediaState = ReturnType<typeof initialMediaState>;

export function resolveViewerMedia(sources: ReturnType<typeof viewerSources>, state: MediaState) {
  // Preserve the exact working thumbnail URL during manual retry.
  const urls = sources.urls.map(url => {
    if (url === sources.thumbnail && state.retained) return state.retained;
    return appendRetryParam(url, state.attempt);
  });
  const available = urls.filter(src => !state.failed.includes(src));
  const target = available[0] ?? '';
  const thumb = urls[sources.urls.indexOf(sources.thumbnail)];
  const preview = thumb && thumb !== target && available.includes(thumb)
    ? thumb
    : '';
  const displaySrc = preview && !state.loaded.includes(target) ? preview : target;
  const fallback = target && target === thumb;
  return {
    target,
    displaySrc,
    fallback: Boolean(fallback),
    loading: Boolean(target && !state.loaded.includes(target)),
    preload: displaySrc !== target ? target : '',
  };
}

export function useViewerMedia(item: Media | null, surface: Surface) {
  const sources = viewerSources(item, surface);
  const key = JSON.stringify([item?.id, sources]);
  const [state, setState] = useState(() => initialMediaState(key));
  if (state.key !== key) setState(initialMediaState(key));
  const media = resolveViewerMedia(sources, state);

  function record(result: 'failed' | 'loaded', src: string) {
    setState(prev => {
      if (prev.key !== key || prev.attempt !== state.attempt || prev[result].includes(src)) return prev;
      return { ...prev, [result]: [...prev[result], src] };
    });
  }

  function retry() {
    const retained = media.fallback ? media.displaySrc : '';
    setState({
      ...initialMediaState(key),
      attempt: state.attempt + 1,
      retained,
      loaded: retained && state.loaded.includes(retained) ? [retained] : [],
    });
  }

  return {
    ...media,
    canRetry: sources.urls.length > 0,
    onLoad: (src: string) => record('loaded', src),
    onError: (src: string) => record('failed', src),
    retry,
  };
}
