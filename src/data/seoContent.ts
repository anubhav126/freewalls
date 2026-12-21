export const CANONICAL_ORIGIN = 'https://freewalls.vercel.app';
export const GITHUB_REPO_URL = 'https://github.com/anubhav126/freewalls';
export const EXIF_SPEC_URL = 'https://en.wikipedia.org/wiki/Exif';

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

export interface EditorialPillar {
  heading: string;
  paragraphs: EditorialSegment[][];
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
    .slice(0, 32);
}

function clipUtf16Safe(text: string, maxUnits: number): string {
  if (text.length <= maxUnits) return text;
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

      const rawDesc = `Browse original full-resolution ${displayTag} wallpapers for desktop and phone — free forever with EXIF data and no watermarks.`;
      const shortDesc = `Browse original full-resolution ${displayTag} wallpapers for desktop and phone — free forever.`;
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
        subheading: `Browse full-resolution ${displayTag} wallpapers shared free forever by photographers on Free Walls, complete with original camera EXIF metadata and zero watermarks.`,
        canonicalPath: `/tag/${encodeURIComponent(cleanTag)}`,
      };
    }
  }

  if (orientation === 'landscape') {
    return {
      title: 'Free Desktop Wallpapers (4K & Widescreen) — Free Walls',
      description:
        'Download original full-resolution 4K desktop wallpapers captured on cameras and smartphones — free forever with camera EXIF data.',
      heading: 'Full-resolution desktop wallpapers, free forever.',
      subheading:
        'Discover full-resolution desktop wallpapers, free forever for Mac, Windows, and ultrawide displays, captured on cameras and smartphones with photographer credits and EXIF metadata.',
      canonicalPath: '/desktop',
    };
  }

  if (orientation === 'portrait') {
    return {
      title: 'Free Phone Wallpapers (iPhone & Android 4K) — Free Walls',
      description:
        'Download original full-resolution vertical phone wallpapers for iPhone and Android lock screens — free forever with EXIF metadata.',
      heading: 'Full-resolution phone wallpapers, free forever.',
      subheading:
        'Discover full-resolution phone wallpapers, free forever for iPhone and Android home and lock screens, captured on cameras and smartphones with photographer credits and EXIF metadata.',
      canonicalPath: '/phone',
    };
  }

  return {
    title: 'Free Walls — Original Full-Resolution Wallpapers, Free Forever',
    description:
      'Free Walls shares original full-resolution desktop and phone wallpapers shot on cameras and smartphones — free forever with EXIF data.',
    heading: 'Original photography for every screen, free forever.',
    subheading:
      'Explore original photography made for every screen, free forever. Browse full-resolution landscape and portrait wallpapers captured on cameras and smartphones with photographer credits and automatic EXIF metadata.',
    canonicalPath: '/',
  };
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
  const cleanTitle = (safe.title || '').trim() || 'Untitled';
  const cleanUploader = (safe.uploaderName || '').trim() || 'Free Walls Contributor';
  const cleanDevice = (safe.deviceModel || '').trim() || 'Camera';
  const cleanTier = (safe.tier || '').trim();
  const cleanExif = (safe.captureSettings || '').trim();
  const hasDims =
    typeof safe.width === 'number' &&
    typeof safe.height === 'number' &&
    Number.isFinite(safe.width) &&
    Number.isFinite(safe.height) &&
    safe.width > 0 &&
    safe.height > 0;

  const specPart = [hasDims ? `${safe.width}×${safe.height}` : '', cleanTier].filter(Boolean).join(' ');
  const specParens = specPart ? ` (${specPart})` : '';
  const base = `Download "${cleanTitle}"${specParens} shot on ${cleanDevice} by ${cleanUploader} — free forever on Free Walls.`;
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
  heading: 'About Free Walls: Original Photography for Every Screen',
  intro: [
    { type: 'text', value: 'Free Walls brings together ' },
    { type: 'strong', value: 'original photography' },
    { type: 'text', value: ' made ' },
    { type: 'strong', value: 'for every screen, free forever' },
    {
      type: 'text',
      value:
        '. Photographers share landscape desktop images and portrait smartphone backgrounds straight from cameras and mobile phones without paywalls, artificial compression, or watermarks.',
    },
  ],
  pillars: [
    {
      heading: 'Full-Resolution Downloads Without Watermarks',
      paragraphs: [
        [
          {
            type: 'text',
            value:
              'Every published wallpaper keeps the contributor’s ',
          },
          { type: 'strong', value: 'full-resolution file' },
          {
            type: 'text',
            value:
              ' intact so 4K monitors, Retina laptops, and high-density OLED displays stay razor-sharp. One-click downloads save original uncropped pixels rather than compressed social-media thumbnails.',
          },
        ],
        [
          {
            type: 'text',
            value: 'Explore widescreen scenes in the ',
          },
          {
            type: 'internal',
            label: 'Desktop 4K Wallpaper Gallery',
            path: '/desktop',
          },
          {
            type: 'text',
            value: ' or browse vertical compositions in the ',
          },
          {
            type: 'internal',
            label: 'Vertical Phone Wallpaper Collection',
            path: '/phone',
          },
          {
            type: 'text',
            value: ' tailored for lock and home screens.',
          },
        ],
      ],
    },
    {
      heading: 'Automatic EXIF Metadata & GPS Privacy Protection',
      paragraphs: [
        [
          {
            type: 'text',
            value:
              'Uploads automatically extract technical camera settings structured around the ',
          },
          {
            type: 'external',
            label: 'EXIF photography standard',
            href: EXIF_SPEC_URL,
          },
          {
            type: 'text',
            value:
              ' — presenting camera or phone model, focal length, aperture, shutter speed, and ISO as ',
          },
          { type: 'strong', value: 'automatic EXIF metadata' },
          {
            type: 'text',
            value: ' on every detail page.',
          },
        ],
        [
          {
            type: 'text',
            value:
              'Before any JPEG, HEIC, PNG, or WebP upload becomes public, a lossless sanitizer removes embedded GPS coordinates, XMP location tags, and IPTC location fields so contributors never expose private shooting locations.',
          },
        ],
      ],
    },
    {
      heading: 'Built for Photographers Across Web & Mobile',
      paragraphs: [
        [
          {
            type: 'text',
            value:
              'Visitors can discover curated photography, filter by lens, gear, or orientation, and download wallpapers instantly without registration. Signing in with Google or Apple unlocks cross-device favorites and direct full-quality uploads.',
          },
        ],
        [
          {
            type: 'text',
            value:
              'Inspect how lossless GPS stripping, edge rendering, and native mobile uploads work across web and Expo in the ',
          },
          {
            type: 'external',
            label: 'Free Walls GitHub Repository',
            href: GITHUB_REPO_URL,
          },
          {
            type: 'text',
            value: '.',
          },
        ],
      ],
    },
  ],
};

export function getShareLinks(url: string, title: string): SocialShareLink[] {
  const encodedUrl = encodeURIComponent(url);
  const encodedTitle = encodeURIComponent(title);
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
  'Free Walls — Original Full-Resolution Wallpapers, Free Forever',
);
