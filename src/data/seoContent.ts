export const CANONICAL_ORIGIN = 'https://freewalls.vercel.app';
export const GITHUB_REPO_URL = 'https://github.com/anubhav126/freewalls';
export const EXIF_SPEC_URL = 'https://en.wikipedia.org/wiki/Exif';

export function buildPhotographerPageTitle(name: string): string {
  const suffix = ' | Free Walls';
  const clean = typeof name === 'string' && name.trim() ? name.trim() : 'Photographer';
  return clipUtf16Safe(clean, 68 - suffix.length) + suffix;
}

export interface GallerySeoCopy {
  title: string;
  description: string;
  heading: string;
  subheading: string;
  canonicalPath: string;
}

export type EditorialSegment =
  | { type: 'text'; value: string }
  | { type: 'strong'; value: string }
  | { type: 'internal'; label: string; path: '/desktop' | '/phone' }
  | { type: 'external'; label: string; href: string };

export type EditorialPillarIcon = 'download' | 'shield' | 'aperture';

export type EditorialAction =
  | { type: 'internal'; label: string; path: '/desktop' | '/phone' }
  | { type: 'external'; label: string; href: string };

export interface EditorialPillar {
  id: 'full-resolution' | 'exif-privacy' | 'web-mobile';
  icon: EditorialPillarIcon;
  heading: string;
  paragraphs: EditorialSegment[][];
  actions: EditorialAction[];
}

export interface SocialShareLink {
  id: 'x' | 'reddit' | 'linkedin' | 'facebook';
  label: string;
  href: string;
}

export function normalizeSeoTagSlug(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .trim()
    .toLowerCase()
    .replace(/^#+/, '')
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32)
    .replace(/-+$/g, '');
}

function cleanSingleLine(raw: unknown, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  const normalized = raw.replace(/\s+/g, ' ').trim();
  return normalized || fallback;
}

export function clipUtf16Safe(text: string, maxUnits: number): string {
  if (maxUnits <= 0) return '';
  if (text.length <= maxUnits) return text;
  if (maxUnits === 1) return '…';
  const codePoints = Array.from(text);
  let out = '';
  for (const cp of codePoints) {
    if (out.length + cp.length > maxUnits - 1) break;
    out += cp;
  }
  const lastSpace = out.lastIndexOf(' ');
  const trimmed = (lastSpace > Math.floor(maxUnits * 0.6) ? out.slice(0, lastSpace) : out).trimEnd();
  return trimmed ? `${trimmed}…` : '…';
}

export function getGallerySeoCopy(
  params: {
    orientation?: 'all' | 'landscape' | 'portrait';
    selectedTag?: string | null;
  } = {},
): GallerySeoCopy {
  const safeParams = params && typeof params === 'object' ? params : {};
  const orientation = safeParams.orientation ?? 'all';
  const cleanTag = normalizeSeoTagSlug(safeParams.selectedTag);

  if (cleanTag) {
    const displayTag = cleanTag.replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
    if (displayTag) {
      const longTitle = `${displayTag} Wallpapers — Free Full-Resolution Photos | Free Walls`;
      const compactTitle = `${displayTag} Wallpapers — Free Full-Res | Free Walls`;
      const title =
        longTitle.length <= 68
          ? longTitle
          : compactTitle.length <= 68
            ? compactTitle
            : clipUtf16Safe(`${displayTag} Wallpapers — Free Walls`, 68);

      const rawDesc = `Browse original full-resolution ${displayTag} wallpapers for desktop and phone with EXIF data and no watermarks.`;
      const shortDesc = `Browse original full-resolution ${displayTag} wallpapers for desktop and phone.`;
      const description =
        rawDesc.length <= 145
          ? rawDesc
          : shortDesc.length <= 145
            ? shortDesc
            : clipUtf16Safe(shortDesc, 145);

      return {
        title,
        description,
        heading: `${displayTag} wallpapers`,
        subheading: `Browse full-resolution ${displayTag} wallpapers shared by photographers on Free Walls, complete with original camera EXIF metadata and no watermarks.`,
        canonicalPath: `/tag/${encodeURIComponent(cleanTag)}`,
      };
    }
  }

  if (orientation === 'landscape') {
    return {
      title: 'Free Desktop Wallpapers — Free Walls',
      description:
        'Download original full-resolution desktop wallpapers shot on cameras and smartphones, with camera EXIF data and no watermarks.',
      heading: 'Full-resolution desktop wallpapers',
      subheading:
        'Discover full-resolution desktop wallpapers for Mac, Windows, and ultrawide displays, captured on cameras and smartphones with photographer credits and EXIF metadata.',
      canonicalPath: '/desktop',
    };
  }

  if (orientation === 'portrait') {
    return {
      title: 'Free Phone Wallpapers (iPhone & Android) — Free Walls',
      description:
        'Download original full-resolution vertical phone wallpapers for iPhone and Android displays, with EXIF metadata and no watermarks.',
      heading: 'Full-resolution phone wallpapers',
      subheading:
        'Discover full-resolution phone wallpapers for iPhone and Android OLED displays, captured on cameras and smartphones with photographer credits and EXIF metadata.',
      canonicalPath: '/phone',
    };
  }

  return {
    title: 'Free Walls — Original Full-Resolution Wallpapers',
    description:
      'Free Walls shares original full-resolution desktop and phone wallpapers shot on cameras and smartphones, with EXIF data and no watermarks.',
    heading: 'Original photography for every screen',
    subheading:
      'Explore original photography for every screen — full-resolution landscape and portrait wallpapers captured on cameras and smartphones with photographer credits and automatic EXIF metadata.',
    canonicalPath: '/',
  };
}

export function buildWallpaperPageTitle(
  params: {
    title?: string;
    tier?: string;
    orientation?: string;
  } = {},
): string {
  const safe = params && typeof params === 'object' ? params : {};
  const cleanTitle = cleanSingleLine(safe.title, 'Untitled Wallpaper');
  const cleanTier = cleanSingleLine(safe.tier);
  const cleanOrientation =
    safe.orientation === 'portrait' ||
    safe.orientation === 'landscape' ||
    safe.orientation === 'square'
      ? safe.orientation
      : '';

  const qualifiers = [cleanTier, cleanOrientation].filter(Boolean).join(' ');
  const full = qualifiers
    ? `${cleanTitle} — Free ${qualifiers} Wallpaper | Free Walls`
    : `${cleanTitle} — Free Wallpaper | Free Walls`;
  if (full.length <= 68) return full;

  const compact = cleanTier
    ? `${cleanTitle} — Free ${cleanTier} Wallpaper | Free Walls`
    : `${cleanTitle} — Free Walls`;
  if (compact.length <= 68) return compact;

  const minimal = `${cleanTitle} — Free Walls`;
  if (minimal.length <= 68) return minimal;

  const suffix = ' — Free Walls';
  return `${clipUtf16Safe(cleanTitle, 68 - suffix.length)}${suffix}`;
}

export function buildWallpaperMetaDescription(
  params: {
    title?: string;
    width?: number;
    height?: number;
    tier?: string;
    uploaderName?: string;
    deviceModel?: string;
    captureSettings?: string;
  } = {},
): string {
  const safe = params && typeof params === 'object' ? params : {};
  const cleanTitle = cleanSingleLine(safe.title, 'Untitled');
  const cleanUploader = cleanSingleLine(safe.uploaderName, 'Free Walls Contributor');
  const cleanDevice = cleanSingleLine(safe.deviceModel, 'Camera');
  const cleanTier = cleanSingleLine(safe.tier);
  const cleanExif = cleanSingleLine(safe.captureSettings);
  const hasDims =
    typeof safe.width === 'number' &&
    typeof safe.height === 'number' &&
    Number.isFinite(safe.width) &&
    Number.isFinite(safe.height) &&
    safe.width > 0 &&
    safe.height > 0;

  const specPart = [
    hasDims ? `${Math.round(safe.width!)}×${Math.round(safe.height!)}` : '',
    cleanTier,
  ]
    .filter(Boolean)
    .join(' ');
  const specParens = specPart ? ` (${specPart})` : '';
  const base = `Download "${cleanTitle}"${specParens} shot on ${cleanDevice} by ${cleanUploader} on Free Walls.`;
  const full = cleanExif ? `${base} EXIF: ${cleanExif}.` : base;

  if (full.length <= 145) return full;
  if (base.length <= 145) return base;
  return clipUtf16Safe(base, 145);
}

export const EDITORIAL_CONTENT: {
  heading: string;
  intro: EditorialSegment[];
  pillars: EditorialPillar[];
} = {
  heading: 'About Free Walls',
  intro: [
    { type: 'text', value: 'Free Walls is an archive of ' },
    { type: 'strong', value: 'original photography' },
    {
      type: 'text',
      value:
        ' sized for desktop monitors and phones. Contributors upload uncropped landscape and portrait photographs straight from mirrorless cameras, DSLRs, and smartphones without paywalls, forced sign-ups, or watermarks. You can filter by orientation, camera model, dominant color tone, or tag, then inspect exposure settings or download the unmodified source file directly.',
    },
  ],
  pillars: [
    {
      id: 'full-resolution',
      icon: 'download',
      heading: 'Original Files Without Recompression',
      paragraphs: [
        [
          {
            type: 'text',
            value: 'Every published upload keeps the contributor’s ',
          },
          { type: 'strong', value: 'full-resolution file' },
          {
            type: 'text',
            value:
              ' intact so monitors, laptops, and mobile displays receive the exact pixel dimensions submitted. One-click downloads save the original asset directly rather than a compressed social thumbnail.',
          },
        ],
        [
          {
            type: 'text',
            value:
              'Browse wide landscape frames suited to desktop workspaces alongside vertical portrait compositions framed for handheld screens. HEIC and wide-gamut uploads are transcoded safely into lightweight edge previews for fast browsing, upgrading to full quality when opened in the viewer.',
          },
        ],
      ],
      actions: [
        {
          type: 'internal',
          label: 'Desktop Wallpapers',
          path: '/desktop',
        },
        {
          type: 'internal',
          label: 'Phone Wallpapers',
          path: '/phone',
        },
      ],
    },
    {
      id: 'exif-privacy',
      icon: 'shield',
      heading: 'EXIF Metadata & Location Scrubbing',
      paragraphs: [
        [
          {
            type: 'text',
            value:
              'Uploads parse technical exposure settings structured around the EXIF photography standard — presenting camera body, lens focal length, aperture, shutter speed, and ISO as ',
          },
          { type: 'strong', value: 'automatic EXIF metadata' },
          {
            type: 'text',
            value: ' on detail views so enthusiasts can study how each frame was captured.',
          },
        ],
        [
          {
            type: 'text',
            value:
              'Before any JPEG, HEIC, PNG, or WebP upload becomes public, a lossless server sanitizer strips embedded GPS coordinates, XMP location tags, and IPTC location fields, then re-verifies the clean output file so contributors never expose private shooting locations or geographic coordinates.',
          },
        ],
      ],
      actions: [
        {
          type: 'external',
          label: 'EXIF photography standard',
          href: EXIF_SPEC_URL,
        },
      ],
    },
    {
      id: 'web-mobile',
      icon: 'aperture',
      heading: 'Built for Web & iOS',
      paragraphs: [
        [
          {
            type: 'text',
            value:
              'Visitors can browse curated photography, filter by camera gear, tags, or orientation, and download original files without registration. Signing in with Google on the web (or Apple and Google in the iOS app) unlocks synced favorites and direct uploads.',
          },
        ],
        [
          {
            type: 'text',
            value:
              'When uploading new work, optional visual analysis suggests a concise title and descriptive tags from the frame while keeping location data excluded. Lossless metadata scrubbing, on-demand edge thumbnail rendering, and native Expo mobile uploads work together across web and mobile.',
          },
        ],
      ],
      actions: [
        {
          type: 'external',
          label: 'Free Walls on GitHub',
          href: GITHUB_REPO_URL,
        },
      ],
    },
  ],
};

function sanitizeShareUrl(rawUrl: unknown): string {
  if (typeof rawUrl === 'string') {
    const clean = rawUrl.trim();
    if (clean) {
      try {
        const parsed = new URL(clean);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          return parsed.toString();
        }
      } catch {
        // Fall back to canonical origin below
      }
    }
  }
  return `${CANONICAL_ORIGIN}/`;
}

export function getShareLinks(url: string, title: string): SocialShareLink[] {
  const safeUrl = sanitizeShareUrl(url);
  const safeTitle = cleanSingleLine(
    title,
    'Free Walls — Original Full-Resolution Wallpapers',
  );
  const encodedUrl = encodeURIComponent(safeUrl);
  const encodedTitle = encodeURIComponent(safeTitle);
  return [
    {
      id: 'x',
      label: 'Share on X',
      href: `https://x.com/intent/tweet?url=${encodedUrl}&text=${encodedTitle}`,
    },
    {
      id: 'reddit',
      label: 'Share on Reddit',
      href: `https://www.reddit.com/submit?url=${encodedUrl}&title=${encodedTitle}`,
    },
    {
      id: 'linkedin',
      label: 'Share on LinkedIn',
      href: `https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`,
    },
    {
      id: 'facebook',
      label: 'Share on Facebook',
      href: `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`,
    },
  ];
}

export const HOME_SHARE_LINKS: SocialShareLink[] = getShareLinks(
  `${CANONICAL_ORIGIN}/`,
  'Free Walls — Original Full-Resolution Wallpapers',
);
