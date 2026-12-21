import { PRIVACY_POLICY, TERMS_OF_SERVICE, type LegalDocKind } from '../data/legalContent';
import { getWallpaperPreviewUrl } from '../lib/firebase';
import type { WallpaperFilterState, WallpaperItem } from '../types/wallpaper';
import { getResolutionTier, normalizeTag } from './wallpaperFilters';

const CANONICAL_ORIGIN = 'https://freewalls.vercel.app';

export interface ParsedRouteState {
  orientation: 'all' | 'landscape' | 'portrait';
  selectedTag: string | null;
  searchQuery: string;
  wallpaperId: string | null;
  legalDoc: LegalDocKind | null;
}

export function parseLocationToRouteState(pathname: string, search: string): ParsedRouteState {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search);
  const querySearch = params.get('q')?.trim() || '';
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
      wallpaperId: null,
      legalDoc: null,
    };
  }
  if (cleanPath === '/phone') {
    return {
      orientation: 'portrait',
      selectedTag: null,
      searchQuery: querySearch,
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

  return {
    orientation: 'all',
    selectedTag: null,
    searchQuery: querySearch,
    wallpaperId: legacyWallpaperId,
    legalDoc: null,
  };
}

export function buildFilterPath(
  filters: Pick<WallpaperFilterState, 'tab' | 'orientation' | 'selectedTag'>,
  legalDoc?: LegalDocKind | null,
): string {
  if (legalDoc === 'privacy') return '/privacy';
  if (legalDoc === 'terms') return '/terms';
  if (filters.tab !== 'explore') return '/';
  if (filters.selectedTag) {
    return `/tag/${encodeURIComponent(filters.selectedTag)}`;
  }
  if (filters.orientation === 'landscape') return '/desktop';
  if (filters.orientation === 'portrait') return '/phone';
  return '/';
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
  const { selectedWallpaper, filters, legalDoc, leadWallpaper } = params;

  let title = 'Free Walls — Original Full-Resolution Wallpapers, Free Forever';
  let description =
    'Free Walls is a free-forever community gallery for full-quality desktop and phone wallpapers captured on cameras and smartphones, with automatic EXIF metadata.';
  let canonicalUrl = `${CANONICAL_ORIGIN}/`;
  let imageUrl = leadWallpaper
    ? getWallpaperPreviewUrl(leadWallpaper)
    : `${CANONICAL_ORIGIN}/og-default.png`;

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
    title = `${selectedWallpaper.title} — Free ${tier} ${selectedWallpaper.orientation} Wallpaper | Free Walls`;
    description = [
      selectedWallpaper.description,
      `Download "${selectedWallpaper.title}" (${selectedWallpaper.width} × ${selectedWallpaper.height} ${tier}) by ${selectedWallpaper.uploaderName}, shot on ${selectedWallpaper.deviceModel}.`,
      'Free forever with zero watermarks.',
    ]
      .filter(Boolean)
      .join(' ')
      .slice(0, 300);
    canonicalUrl = `${CANONICAL_ORIGIN}/wallpaper/${encodeURIComponent(selectedWallpaper.id)}`;
    imageUrl = getWallpaperPreviewUrl(selectedWallpaper);
  } else if (filters.tab === 'explore') {
    if (filters.selectedTag) {
      const displayTag = filters.selectedTag.replace(/-/g, ' ');
      title = `${displayTag} Wallpapers — Free Full-Resolution Photos | Free Walls`;
      description = `Browse free full-resolution ${displayTag} wallpapers for desktop and mobile with camera EXIF metadata and zero watermarks.`;
      canonicalUrl = `${CANONICAL_ORIGIN}/tag/${encodeURIComponent(filters.selectedTag)}`;
    } else if (filters.orientation === 'landscape') {
      title = 'Free Desktop Wallpapers (4K & Widescreen) — Free Walls';
      description =
        'Download free full-resolution 4K and widescreen desktop wallpapers captured on cameras and smartphones, with EXIF metadata and zero watermarks.';
      canonicalUrl = `${CANONICAL_ORIGIN}/desktop`;
    } else if (filters.orientation === 'portrait') {
      title = 'Free Phone Wallpapers (iPhone & Android 4K) — Free Walls';
      description =
        'Download free full-resolution vertical portrait wallpapers for iPhone and Android Lock Screens, complete with EXIF metadata and zero watermarks.';
      canonicalUrl = `${CANONICAL_ORIGIN}/phone`;
    }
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
  setMetaContent('meta[name="twitter:title"]', 'name', 'twitter:title', title);
  setMetaContent('meta[name="twitter:description"]', 'name', 'twitter:description', description);
  setMetaContent('meta[name="twitter:image"]', 'name', 'twitter:image', absoluteImageUrl);
}
