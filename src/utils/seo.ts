import { PRIVACY_POLICY, TERMS_OF_SERVICE, type LegalDocKind } from '../data/legalContent';
import {
  buildWallpaperMetaDescription,
  buildWallpaperPageTitle,
  CANONICAL_ORIGIN,
  getGallerySeoCopy,
} from '../data/seoContent';
import { getWallpaperPreviewUrl } from '../lib/firebase';
import type { WallpaperFilterState, WallpaperItem } from '../types/wallpaper';
import { COLOR_TONES, type ColorToneFilter } from './paletteExtraction';
import { buildPhotographerProfilePath, parsePhotographerRouteUid } from './photographerProfile';
import { getResolutionTier, normalizeTag } from './wallpaperFilters';

const VALID_COLOR_TONE_SET = new Set<string>(COLOR_TONES);

function parseColorToneParam(raw: string | null): ColorToneFilter {
  const normalized = raw?.trim().toLowerCase() ?? '';
  return VALID_COLOR_TONE_SET.has(normalized) ? (normalized as ColorToneFilter) : 'all';
}

export interface ParsedRouteState {
  orientation: 'all' | 'landscape' | 'portrait';
  selectedTag: string | null;
  searchQuery: string;
  colorTone?: ColorToneFilter;
  wallpaperId: string | null;
  legalDoc: LegalDocKind | null;
  photographerUid?: string | null;
}

export function parseLocationToRouteState(pathname: string, search: string): ParsedRouteState {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search);
  const querySearch = params.get('q')?.trim() || '';
  const colorTone = parseColorToneParam(params.get('color'));
  const legacyWallpaperId = params.get('w')?.trim() || null;

  if (cleanPath === '/privacy') {
    return {
      orientation: 'all',
      selectedTag: null,
      searchQuery: '',
      wallpaperId: null,
      legalDoc: 'privacy',
    };
  }
  if (cleanPath === '/terms') {
    return {
      orientation: 'all',
      selectedTag: null,
      searchQuery: '',
      wallpaperId: null,
      legalDoc: 'terms',
    };
  }

  if (cleanPath === '/desktop') {
    return {
      orientation: 'landscape',
      selectedTag: null,
      searchQuery: querySearch,
      colorTone,
      wallpaperId: null,
      legalDoc: null,
    };
  }
  if (cleanPath === '/phone') {
    return {
      orientation: 'portrait',
      selectedTag: null,
      searchQuery: querySearch,
      colorTone,
      wallpaperId: null,
      legalDoc: null,
    };
  }

  const tagMatch = cleanPath.match(/^\/tag\/([^/]+)$/);
  if (tagMatch) {
    let decoded = tagMatch[1];
    try {
      decoded = decodeURIComponent(tagMatch[1]);
    } catch {
      decoded = tagMatch[1];
    }
    const normalized = normalizeTag(decoded);
    return {
      orientation: 'all',
      selectedTag: normalized || null,
      searchQuery: querySearch,
      colorTone,
      wallpaperId: null,
      legalDoc: null,
    };
  }

  const wallpaperMatch = cleanPath.match(/^\/wallpaper\/([^/]+)$/);
  if (wallpaperMatch) {
    let decoded = wallpaperMatch[1];
    try {
      decoded = decodeURIComponent(wallpaperMatch[1]);
    } catch {
      decoded = wallpaperMatch[1];
    }
    return {
      orientation: 'all',
      selectedTag: null,
      searchQuery: querySearch,
      wallpaperId: decoded || null,
      legalDoc: null,
    };
  }

  const photographerUid = parsePhotographerRouteUid(cleanPath);
  if (photographerUid) {
    return {
      orientation: 'all',
      selectedTag: null,
      searchQuery: '',
      wallpaperId: null,
      legalDoc: null,
      photographerUid,
    };
  }

  return {
    orientation: 'all',
    selectedTag: null,
    searchQuery: querySearch,
    colorTone,
    wallpaperId: legacyWallpaperId,
    legalDoc: null,
    photographerUid: null,
  };
}

export function buildFilterPath(
  filters: Pick<WallpaperFilterState, 'tab' | 'orientation' | 'selectedTag'>,
  legalDoc?: LegalDocKind | null,
  photographerUid?: string | null,
): string {
  if (legalDoc === 'privacy') return '/privacy';
  if (legalDoc === 'terms') return '/terms';
  if (photographerUid) return buildPhotographerProfilePath(photographerUid);
  if (filters.tab !== 'explore') return '/';
  if (filters.selectedTag) {
    return `/tag/${encodeURIComponent(filters.selectedTag)}`;
  }
  if (filters.orientation === 'landscape') return '/desktop';
  if (filters.orientation === 'portrait') return '/phone';
  return '/';
}

export function buildSearchRouteUrl(params: {
  filters: Pick<WallpaperFilterState, 'tab' | 'orientation' | 'selectedTag' | 'searchQuery' | 'colorTone'>;
  legalDoc?: LegalDocKind | null;
  selectedWallpaperId?: string | null;
  photographerUid?: string | null;
  currentSearch?: string;
}): string {
  const { filters, legalDoc, selectedWallpaperId, photographerUid, currentSearch } = params;

  if (legalDoc === 'privacy') return '/privacy';
  if (legalDoc === 'terms') return '/terms';

  const trimmedWallpaperId = selectedWallpaperId?.trim();
  if (trimmedWallpaperId) {
    return `/wallpaper/${encodeURIComponent(trimmedWallpaperId)}`;
  }

  if (photographerUid?.trim()) {
    return buildPhotographerProfilePath(photographerUid);
  }

  const basePath = buildFilterPath(filters, legalDoc, photographerUid);
  const searchParams = new URLSearchParams(currentSearch ?? '');
  searchParams.delete('w');
  searchParams.delete('q');
  searchParams.delete('color');

  const trimmedQuery = filters.searchQuery.trim();
  if (filters.tab === 'explore' && trimmedQuery) {
    searchParams.set('q', trimmedQuery);
  }
  if (filters.tab === 'explore' && filters.colorTone && filters.colorTone !== 'all') {
    searchParams.set('color', filters.colorTone);
  }

  const qs = searchParams.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

export function resolveHistoryNavigationMode(params: {
  currentFullUrl: string;
  targetFullUrl: string;
  prevPathname: string;
  nextPathname: string;
  prevWallpaperId: string | null;
  nextWallpaperId: string | null;
  prevLegalDoc: LegalDocKind | null;
  nextLegalDoc: LegalDocKind | null;
}): 'none' | 'replace' | 'push' {
  const {
    currentFullUrl,
    targetFullUrl,
    prevPathname,
    nextPathname,
    prevWallpaperId,
    nextWallpaperId,
    prevLegalDoc,
    nextLegalDoc,
  } = params;

  if (currentFullUrl === targetFullUrl) {
    return 'none';
  }

  if (
    prevPathname === nextPathname &&
    prevWallpaperId === nextWallpaperId &&
    prevLegalDoc === nextLegalDoc
  ) {
    return 'replace';
  }

  return 'push';
}

function setMetaContent(selector: string, attrName: 'name' | 'property', attrValue: string, content: string): void {
  let el = document.head.querySelector<HTMLMetaElement>(selector);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attrName, attrValue);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function setCanonicalHref(href: string): void {
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

export function syncDocumentSeo(params: {
  selectedWallpaper: WallpaperItem | null;
  filters: WallpaperFilterState;
  legalDoc?: LegalDocKind | null;
  leadWallpaper?: WallpaperItem | null;
}): void {
  if (typeof document === 'undefined') return;
  const { selectedWallpaper, filters, legalDoc } = params;

  const homeCopy = getGallerySeoCopy({});
  let title = homeCopy.title;
  let description = homeCopy.description;
  let canonicalUrl = `${CANONICAL_ORIGIN}${homeCopy.canonicalPath}`;
  let imageUrl = `${CANONICAL_ORIGIN}/og-default.png`;
  let imageWidth = 1200;
  let imageHeight = 630;

  if (legalDoc === 'privacy') {
    title = PRIVACY_POLICY.pageTitle;
    description = PRIVACY_POLICY.description;
    canonicalUrl = `${CANONICAL_ORIGIN}/privacy`;
    imageUrl = `${CANONICAL_ORIGIN}/og-default.png`;
  } else if (legalDoc === 'terms') {
    title = TERMS_OF_SERVICE.pageTitle;
    description = TERMS_OF_SERVICE.description;
    canonicalUrl = `${CANONICAL_ORIGIN}/terms`;
    imageUrl = `${CANONICAL_ORIGIN}/og-default.png`;
  } else if (selectedWallpaper) {
    const tier = getResolutionTier(selectedWallpaper.width, selectedWallpaper.height);
    title = buildWallpaperPageTitle({
      title: selectedWallpaper.title,
      tier,
      orientation: selectedWallpaper.orientation,
    });
    description = buildWallpaperMetaDescription({
      title: selectedWallpaper.title,
      width: selectedWallpaper.width,
      height: selectedWallpaper.height,
      tier,
      uploaderName: selectedWallpaper.uploaderName,
      deviceModel: selectedWallpaper.deviceModel,
      captureSettings: selectedWallpaper.captureSettings,
    });
    canonicalUrl = `${CANONICAL_ORIGIN}/wallpaper/${encodeURIComponent(selectedWallpaper.id)}`;
    imageUrl = getWallpaperPreviewUrl(selectedWallpaper);
    if (
      typeof selectedWallpaper.width === 'number' &&
      Number.isFinite(selectedWallpaper.width) &&
      selectedWallpaper.width > 0
    ) {
      imageWidth = Math.round(selectedWallpaper.width);
    }
    if (
      typeof selectedWallpaper.height === 'number' &&
      Number.isFinite(selectedWallpaper.height) &&
      selectedWallpaper.height > 0
    ) {
      imageHeight = Math.round(selectedWallpaper.height);
    }
  } else if (filters.tab === 'explore') {
    const copy = getGallerySeoCopy({
      orientation: filters.orientation,
      selectedTag: filters.selectedTag,
    });
    title = copy.title;
    description = copy.description;
    canonicalUrl = `${CANONICAL_ORIGIN}${copy.canonicalPath}`;
  } else if (filters.tab === 'favorites') {
    title = 'Saved Favorites — Free Walls';
  } else if (filters.tab === 'uploads') {
    title = 'My Uploads — Free Walls';
  }

  const absoluteImageUrl = imageUrl.startsWith('/') ? `${CANONICAL_ORIGIN}${imageUrl}` : imageUrl;

  document.title = title;
  setCanonicalHref(canonicalUrl);
  setMetaContent('meta[name="description"]', 'name', 'description', description);
  setMetaContent('meta[property="og:title"]', 'property', 'og:title', title);
  setMetaContent('meta[property="og:description"]', 'property', 'og:description', description);
  setMetaContent('meta[property="og:url"]', 'property', 'og:url', canonicalUrl);
  setMetaContent('meta[property="og:image"]', 'property', 'og:image', absoluteImageUrl);
  setMetaContent('meta[property="og:image:width"]', 'property', 'og:image:width', String(imageWidth));
  setMetaContent('meta[property="og:image:height"]', 'property', 'og:image:height', String(imageHeight));
  setMetaContent('meta[name="twitter:title"]', 'name', 'twitter:title', title);
  setMetaContent('meta[name="twitter:description"]', 'name', 'twitter:description', description);
  setMetaContent('meta[name="twitter:image"]', 'name', 'twitter:image', absoluteImageUrl);
}
