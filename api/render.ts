import fs from 'node:fs';
import path from 'node:path';
import {
  LEGAL_CONTACT_EMAIL,
  PRIVACY_POLICY,
  TERMS_OF_SERVICE,
  type LegalDocument,
} from '../src/data/legalContent.js';
import {
  buildWallpaperMetaDescription,
  buildWallpaperPageTitle,
  CANONICAL_ORIGIN,
  EDITORIAL_CONTENT,
  EXIF_SPEC_URL,
  getGallerySeoCopy,
  getShareLinks,
  HOME_SHARE_LINKS,
  normalizeSeoTagSlug,
  type EditorialAction,
  type EditorialPillarIcon,
  type EditorialSegment,
  type SocialShareLink,
} from '../src/data/seoContent.js';
import {
  escapeHtml,
  fetchPublicWallpaperByIdForSeo,
  fetchPublicWallpapersForSeo,
  getPreviewUrlForSeo,
  getResolutionTierLabel,
  safeJsonForScript,
  type SeoWallpaper,
} from './_lib/publicWallpapers.js';

const templateCache = new Map<string, string>();

function resolveRequestOrigin(request: Request): string {
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host');
  const proto = request.headers.get('x-forwarded-proto') || 'https';
  if (host) {
    return `${proto}://${host}`;
  }
  return CANONICAL_ORIGIN;
}

async function getHtmlTemplate(origin: string): Promise<string> {
  const cached = templateCache.get(origin);
  if (cached) return cached;

  const distPath = path.resolve(process.cwd(), 'dist', 'index.html');
  if (fs.existsSync(distPath)) {
    const html = fs.readFileSync(distPath, 'utf8');
    templateCache.set(origin, html);
    return html;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(`${origin}/index.html`, { signal: controller.signal });
    if (res.ok) {
      const html = await res.text();
      if (html.includes('<!--SEO_HEAD_START-->')) {
        templateCache.set(origin, html);
        return html;
      }
    }
  } catch {
    // Fall back to root index.html source if running locally without build
  } finally {
    clearTimeout(timer);
  }

  const rootIndexPath = path.resolve(process.cwd(), 'index.html');
  if (fs.existsSync(rootIndexPath)) {
    return fs.readFileSync(rootIndexPath, 'utf8');
  }

  throw new Error('Could not load HTML template.');
}

function buildHeadTags(params: {
  title: string;
  description: string;
  canonicalUrl: string;
  ogType?: 'website' | 'article';
  imageUrl: string;
  imageWidth?: number;
  imageHeight?: number;
  imageAlt: string;
  jsonLd: unknown;
  noindex?: boolean;
  preloadUrls?: string[];
}): string {
  const {
    title,
    description,
    canonicalUrl,
    ogType = 'website',
    imageUrl,
    imageWidth = 1200,
    imageHeight = 630,
    imageAlt,
    jsonLd,
    noindex = false,
    preloadUrls = [],
  } = params;

  const robotsTag = noindex
    ? '<meta name="robots" content="noindex, nofollow" />'
    : '<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" />';

  const preconnectOrigins = new Set<string>();
  const preloadLinks: string[] = [];
  for (const url of preloadUrls.slice(0, 3)) {
    if (!url) continue;
    try {
      const parsed = new URL(url, CANONICAL_ORIGIN);
      if (parsed.origin !== CANONICAL_ORIGIN) {
        preconnectOrigins.add(parsed.origin);
      }
      const href = parsed.origin === CANONICAL_ORIGIN ? `${parsed.pathname}${parsed.search}` : url;
      preloadLinks.push(`<link rel="preload" as="image" href="${escapeHtml(href)}" fetchpriority="high" />`);
    } catch {
      // ignore invalid URL
    }
  }
  const preconnectLinks = Array.from(preconnectOrigins).map(
    (o) => `<link rel="preconnect" href="${escapeHtml(o)}" crossorigin />`,
  );

  return [
    `<title>${escapeHtml(title)}</title>`,
    `<meta name="description" content="${escapeHtml(description)}" />`,
    robotsTag,
    `<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />`,
    ...preconnectLinks,
    ...preloadLinks,
    `<meta property="og:site_name" content="Free Walls" />`,
    `<meta property="og:locale" content="en_US" />`,
    `<meta property="og:type" content="${ogType}" />`,
    `<meta property="og:url" content="${escapeHtml(canonicalUrl)}" />`,
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
    `<meta property="og:image" content="${escapeHtml(imageUrl)}" />`,
    `<meta property="og:image:width" content="${Math.round(imageWidth)}" />`,
    `<meta property="og:image:height" content="${Math.round(imageHeight)}" />`,
    `<meta property="og:image:alt" content="${escapeHtml(imageAlt)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeHtml(title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(description)}" />`,
    `<meta name="twitter:image" content="${escapeHtml(imageUrl)}" />`,
    `<script type="application/ld+json">${safeJsonForScript(jsonLd)}</script>`,
  ]
    .filter(Boolean)
    .join('\n    ');
}

function renderNavHtml(): string {
  return `
  <header class="sticky top-0 z-30 h-16 bg-[#FAFAFA]/90 dark:bg-[#09090B]/90 backdrop-blur-md border-b border-zinc-200/80 dark:border-zinc-800/80">
    <div class="max-w-[1360px] mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-8">
      <a href="/" class="inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-zinc-950 dark:text-zinc-50">
        <span>Free Walls</span>
      </a>
      <nav aria-label="Primary" class="hidden md:flex items-center gap-7 text-sm font-medium">
        <a href="/" class="text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100">Explore</a>
        <a href="/desktop" class="text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100">Desktop</a>
        <a href="/phone" class="text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100">Phone</a>
      </nav>
    </div>
  </header>`;
}

function sanitizeDownloadHref(rawUrl: string): string {
  const clean = (rawUrl || '').trim();
  if (clean.startsWith('/api/uploads/')) return clean;
  try {
    const parsed = new URL(clean);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return clean;
  } catch {
    // Reject malformed URLs
  }
  return '#';
}

const PILLAR_ICON_SVGS: Record<EditorialPillarIcon, string> = {
  download:
    '<svg viewBox="0 0 24 24" class="w-[18px] h-[18px]" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>',
  shield:
    '<svg viewBox="0 0 24 24" class="w-[18px] h-[18px]" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/></svg>',
  aperture:
    '<svg viewBox="0 0 24 24" class="w-[18px] h-[18px]" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m14.31 8 5.74 9.94"/><path d="M9.69 8h11.48"/><path d="m7.38 12 5.74-9.94"/><path d="M9.69 16 3.95 6.06"/><path d="M14.31 16H2.83"/><path d="m16.62 12-5.74 9.94"/></svg>',
};

const SOCIAL_SHORT_LABELS: Record<SocialShareLink['id'], string> = {
  x: 'X',
  reddit: 'Reddit',
  linkedin: 'LinkedIn',
  facebook: 'Facebook',
};

const SOCIAL_ICON_SVGS: Record<SocialShareLink['id'], string> = {
  x: '<svg viewBox="0 0 24 24" class="w-3.5 h-3.5 shrink-0" fill="currentColor" aria-hidden="true"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>',
  reddit:
    '<svg viewBox="0 0 24 24" class="w-3.5 h-3.5 shrink-0" fill="currentColor" aria-hidden="true"><path d="M14.238 15.348c.085.084.085.221 0 .306-.465.462-1.194.687-2.238.687-1.044 0-1.773-.225-2.238-.687a.216.216 0 0 1 0-.306.216.216 0 0 1 .306 0c.377.377 1.015.561 1.932.561.917 0 1.555-.184 1.932-.561a.216.216 0 0 1 .306 0zm-4.432-1.913a.84.84 0 1 0 0-1.68.84.84 0 0 0 0 1.68zm4.388-.84a.84.84 0 1 1-1.68 0 .84.84 0 0 1 1.68 0z"/><path d="M12 2C6.477 2 2 6.477 2 12s4.477 10 10 10 10-4.477 10-10S17.523 2 12 2zm5.822 10.97c.022.148.034.3.034.455 0 2.317-2.697 4.197-6.023 4.197-3.326 0-6.023-1.88-6.023-4.197 0-.157.013-.312.036-.464a1.464 1.464 0 0 1-.606-1.186 1.469 1.469 0 0 1 2.495-1.05c1.042-.734 2.463-1.202 4.035-1.258l.76-3.575a.312.312 0 0 1 .37-.24l2.523.535a1.044 1.044 0 1 1-.146.63l-2.189-.464-.656 3.09c1.547.068 2.944.534 3.971 1.258a1.469 1.469 0 0 1 2.494 1.051c0 .485-.235.915-.596 1.182-.017.014-.035.027-.054.04z"/></svg>',
  linkedin:
    '<svg viewBox="0 0 24 24" class="w-3.5 h-3.5 shrink-0" fill="currentColor" aria-hidden="true"><path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z"/></svg>',
  facebook:
    '<svg viewBox="0 0 24 24" class="w-3.5 h-3.5 shrink-0" fill="currentColor" aria-hidden="true"><path d="M22 12c0-5.523-4.477-10-10-10S2 6.477 2 12c0 4.991 3.657 9.128 8.438 9.878v-6.987h-2.54V12h2.54V9.797c0-2.506 1.492-3.89 3.777-3.89 1.094 0 2.238.195 2.238.195v2.46h-1.26c-1.243 0-1.63.771-1.63 1.562V12h2.773l-.443 2.89h-2.33v6.988C18.343 21.128 22 16.991 22 12z"/></svg>',
};

const SHARE_BADGE_SVG =
  '<svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" x2="15.42" y1="13.51" y2="17.49"/><line x1="15.41" x2="8.59" y1="6.51" y2="10.49"/></svg>';

const ARROW_RIGHT_SVG =
  '<svg viewBox="0 0 24 24" class="w-3.5 h-3.5 shrink-0 text-zinc-400" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>';

const ARROW_UP_RIGHT_SVG =
  '<svg viewBox="0 0 24 24" class="w-3.5 h-3.5 shrink-0 text-zinc-400" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 7h10v10"/><path d="M7 17 17 7"/></svg>';

function renderEditorialSegmentsHtml(segments: EditorialSegment[]): string {
  return segments
    .map((seg) => {
      if (seg.type === 'text') return escapeHtml(seg.value);
      if (seg.type === 'strong') {
        return `<strong class="font-semibold text-zinc-900 dark:text-zinc-100">${escapeHtml(seg.value)}</strong>`;
      }
      if (seg.type === 'internal') {
        return `<a href="${escapeHtml(seg.path)}" class="font-medium text-zinc-950 dark:text-zinc-100 no-underline">${escapeHtml(seg.label)}</a>`;
      }
      return `<a href="${escapeHtml(seg.href)}" target="_blank" rel="noopener noreferrer" class="font-medium text-zinc-950 dark:text-zinc-100 no-underline">${escapeHtml(seg.label)}</a>`;
    })
    .join('');
}

function renderEditorialActionHtml(action: EditorialAction): string {
  const baseClass =
    'flex items-center justify-between gap-2 rounded-xl border border-zinc-200/90 dark:border-zinc-800/90 bg-zinc-50/75 dark:bg-zinc-900/50 px-3.5 py-2 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 transition-colors no-underline';
  if (action.type === 'internal') {
    return `<a href="${escapeHtml(action.path)}" class="${baseClass}"><span>${escapeHtml(action.label)}</span>${ARROW_RIGHT_SVG}</a>`;
  }
  return `<a href="${escapeHtml(action.href)}" target="_blank" rel="noopener noreferrer" class="${baseClass}"><span>${escapeHtml(action.label)}</span>${ARROW_UP_RIGHT_SVG}</a>`;
}

function renderShareLinksHtml(links: ReturnType<typeof getShareLinks>, promptText: string): string {
  const anchors = links
    .map(
      (item) =>
        `<a href="${escapeHtml(item.href)}" target="_blank" rel="noopener noreferrer" aria-label="${escapeHtml(item.label)}" title="${escapeHtml(item.label)}" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/75 dark:bg-zinc-900/60 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 transition-colors no-underline">${SOCIAL_ICON_SVGS[item.id]}<span>${escapeHtml(SOCIAL_SHORT_LABELS[item.id])}</span></a>`,
    )
    .join('');

  return `
    <div class="social-share rounded-2xl border border-zinc-200/90 dark:border-zinc-800/90 bg-white dark:bg-[#111114] px-5 py-4 sm:px-6 sm:py-5 shadow-[0_1px_2px_rgba(0,0,0,0.03)] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
      <div class="flex items-center gap-3">
        <div class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/80 text-zinc-700 dark:text-zinc-300">${SHARE_BADGE_SVG}</div>
        <p class="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400">${escapeHtml(promptText)}</p>
      </div>
      <div aria-label="Share on social media" class="flex flex-wrap items-center gap-2">${anchors}</div>
    </div>`;
}

function renderEditorialSsrHtml(): string {
  const introHtml = renderEditorialSegmentsHtml(EDITORIAL_CONTENT.intro);
  const pillarsHtml = EDITORIAL_CONTENT.pillars
    .map((pillar, index) => {
      const iconSvg = PILLAR_ICON_SVGS[pillar.icon];
      const indexBadge = String(index + 1).padStart(2, '0');
      const actionsHtml =
        pillar.actions.length > 0
          ? `<div class="pt-4 mt-5 border-t border-zinc-100 dark:border-zinc-800/80 flex flex-col gap-2">${pillar.actions.map(renderEditorialActionHtml).join('')}</div>`
          : '';
      return `
        <article class="flex flex-col justify-between rounded-2xl border border-zinc-200/90 dark:border-zinc-800/90 bg-white dark:bg-[#111114] p-6 sm:p-7 shadow-[0_1px_2px_rgba(0,0,0,0.03),0_8px_24px_-12px_rgba(0,0,0,0.06)] dark:shadow-[0_1px_0_rgba(255,255,255,0.03)_inset,0_12px_32px_-16px_rgba(0,0,0,0.6)]">
          <div class="space-y-4">
            <div class="flex items-center justify-between gap-3">
              <div class="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/80 text-zinc-900 dark:text-zinc-100">${iconSvg}</div>
              <span aria-hidden="true" class="text-[11px] font-mono tabular-nums text-zinc-400 dark:text-zinc-500">${indexBadge}</span>
            </div>
            <div class="space-y-2.5">
              <h3 class="font-display text-base sm:text-[17px] font-semibold tracking-tight text-zinc-950 dark:text-zinc-50 leading-snug">${escapeHtml(pillar.heading)}</h3>
              ${pillar.paragraphs
                .map(
                  (p) =>
                    `<p class="text-[13.5px] sm:text-sm text-zinc-600 dark:text-zinc-400 leading-[1.65]">${renderEditorialSegmentsHtml(p)}</p>`,
                )
                .join('')}
            </div>
          </div>
          ${actionsHtml}
        </article>`;
    })
    .join('');

  const shareBarHtml = renderShareLinksHtml(
    HOME_SHARE_LINKS,
    'Like sharing ad-free photography? Spread Free Walls with photographers and setup enthusiasts.',
  );

  return `
  <section aria-label="About Free Walls" class="border-t border-zinc-200 dark:border-zinc-800 bg-[#FAFAFA] dark:bg-[#09090B]">
    <div class="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-20 space-y-10">
      <div class="max-w-3xl space-y-3.5">
        <h2 class="font-display text-2xl sm:text-[28px] font-semibold tracking-tight text-zinc-950 dark:text-zinc-50 leading-tight">${escapeHtml(EDITORIAL_CONTENT.heading)}</h2>
        <p class="text-sm sm:text-base text-zinc-600 dark:text-zinc-400 leading-relaxed">${introHtml}</p>
      </div>
      <div class="grid grid-cols-1 md:grid-cols-3 gap-5 lg:gap-6">${pillarsHtml}</div>
      ${shareBarHtml}
    </div>
  </section>`;
}

function renderFooterHtml(): string {
  return `
  <footer class="border-t border-zinc-200 dark:border-zinc-800 py-8 mt-auto">
    <div class="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-zinc-500 dark:text-zinc-400">
      <div class="flex items-center gap-2">
        <span class="font-display font-semibold text-zinc-900 dark:text-zinc-100">Free Walls</span>
        <span aria-hidden="true">·</span>
        <span>Free forever for every photographer and screen.</span>
      </div>
      <div class="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
        <span>No paywalls · No watermarks · Original full-resolution downloads</span>
        <nav aria-label="Legal" class="inline-flex items-center gap-3">
          <a href="/privacy" class="font-medium hover:text-zinc-900 dark:hover:text-zinc-100">Privacy Policy</a>
          <a href="/terms" class="font-medium hover:text-zinc-900 dark:hover:text-zinc-100">Terms of Service</a>
        </nav>
      </div>
    </div>
  </footer>`;
}

function renderGallerySsrHtml(params: {
  heading: string;
  subheading: string;
  items: SeoWallpaper[];
  popularTags: string[];
  origin: string;
}): string {
  const { heading, subheading, items, popularTags, origin } = params;

  const tagLinks = popularTags
    .slice(0, 14)
    .map(
      (tag) =>
        `<a href="/tag/${encodeURIComponent(tag)}" class="px-3 py-1.5 text-xs font-medium rounded-md text-zinc-600 dark:text-zinc-400">${escapeHtml(tag)}</a>`,
    )
    .join('');

  const cards = items
    .slice(0, 24)
    .map((w) => {
      const thumb = getPreviewUrlForSeo(w, origin, 720);
      const alt = `${w.title} — ${w.orientation} ${w.deviceModel} wallpaper by ${w.uploaderName}`;
      return `
      <article class="mb-7">
        <a href="/wallpaper/${encodeURIComponent(w.id)}" class="block overflow-hidden rounded-xl border border-zinc-200/70 dark:border-zinc-800/80">
          <img src="${escapeHtml(thumb)}" alt="${escapeHtml(alt)}" width="${w.width}" height="${w.height}" loading="lazy" class="w-full h-auto object-cover" />
        </a>
        <div class="pt-2.5 px-0.5">
          <p class="text-sm font-semibold text-zinc-950 dark:text-zinc-100">
            <a href="/wallpaper/${encodeURIComponent(w.id)}">${escapeHtml(w.title)}</a>
          </p>
          <p class="text-xs font-medium text-zinc-500 dark:text-zinc-400">${escapeHtml(w.uploaderName)} · ${escapeHtml(w.deviceModel)}</p>
        </div>
      </article>`;
    })
    .join('');

  return `
<div class="min-h-screen flex flex-col bg-[#FAFAFA] text-[#111113] dark:bg-[#09090B] dark:text-[#F4F4F5]">
  ${renderNavHtml()}
  <main class="flex-1">
    <section class="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-5 sm:pt-10 sm:pb-7">
      <div class="max-w-2xl space-y-2.5 pb-6 border-b border-zinc-200 dark:border-zinc-800">
        <p class="text-xs font-medium text-zinc-500 dark:text-zinc-400">Community wallpaper archive · Free forever · Zero watermarks · Original quality</p>
        <h1 class="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">${escapeHtml(heading)}</h1>
        <p class="text-sm sm:text-base text-zinc-600 dark:text-zinc-400">${escapeHtml(subheading)}</p>
      </div>
    </section>
    ${tagLinks ? `<nav aria-label="Popular wallpaper tags" class="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 pb-5 flex flex-wrap gap-1.5">${tagLinks}</nav>` : ''}
    <section aria-label="Wallpaper gallery" class="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 pb-16">
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">${cards}</div>
    </section>
    ${renderEditorialSsrHtml()}
  </main>
  ${renderFooterHtml()}
</div>`;
}

function renderWallpaperSsrHtml(params: {
  wallpaper: SeoWallpaper;
  related: SeoWallpaper[];
  origin: string;
}): string {
  const { wallpaper, related, origin } = params;
  const preview = getPreviewUrlForSeo(wallpaper, origin, 960);
  const tier = getResolutionTierLabel(wallpaper.width, wallpaper.height);
  const canonicalUrl = `${origin}/wallpaper/${encodeURIComponent(wallpaper.id)}`;
  const alt = `${wallpaper.title} — ${wallpaper.orientation} ${tier} wallpaper shot on ${wallpaper.deviceModel} by ${wallpaper.uploaderName}`;

  const tagLinks = wallpaper.tags
    .map(
      (tag) =>
        `<a href="/tag/${encodeURIComponent(tag)}" class="px-2.5 py-1 text-xs font-medium rounded-md bg-zinc-100 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300">${escapeHtml(tag)}</a>`,
    )
    .join('');

  const relatedLinks = related
    .slice(0, 6)
    .map(
      (r) =>
        `<a href="/wallpaper/${encodeURIComponent(r.id)}" class="text-sm font-medium text-zinc-700 dark:text-zinc-300 hover:underline">${escapeHtml(r.title)} (${escapeHtml(r.deviceModel)})</a>`,
    )
    .join('');

  const shareBarHtml = renderShareLinksHtml(
    getShareLinks(canonicalUrl, `${wallpaper.title} — Free ${tier} Wallpaper on Free Walls`),
    `Share "${wallpaper.title}" with fellow photography and wallpaper fans.`,
  );

  return `
<div class="min-h-screen flex flex-col bg-[#FAFAFA] text-[#111113] dark:bg-[#09090B] dark:text-[#F4F4F5]">
  ${renderNavHtml()}
  <main class="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8 flex-1">
    <article class="grid grid-cols-1 lg:grid-cols-[1fr_390px] gap-8 items-start">
      <figure class="rounded-2xl overflow-hidden bg-[#0B0B0D] p-4 flex items-center justify-center">
        <img src="${escapeHtml(preview)}" alt="${escapeHtml(alt)}" width="${wallpaper.width}" height="${wallpaper.height}" class="max-w-full h-auto object-contain rounded-lg" />
      </figure>
      <div class="space-y-5">
        <p class="text-xs text-zinc-500 dark:text-zinc-400 capitalize">${escapeHtml(wallpaper.orientation)} wallpaper · ${escapeHtml(tier)} · Free forever</p>
        <h1 class="font-display text-3xl font-semibold text-zinc-950 dark:text-zinc-50">${escapeHtml(wallpaper.title)}</h1>
        ${wallpaper.description ? `<p class="text-sm text-zinc-600 dark:text-zinc-400">${escapeHtml(wallpaper.description)}</p>` : ''}
        <p class="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">Download &ldquo;${escapeHtml(wallpaper.title)}&rdquo; as an original ${escapeHtml(tier)} ${escapeHtml(wallpaper.orientation)} wallpaper shot on ${escapeHtml(wallpaper.deviceModel)} by ${escapeHtml(wallpaper.uploaderName)}, free forever with zero watermarks.</p>
        <p class="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">All camera EXIF telemetry below is extracted directly from the original upload, while embedded GPS coordinates and location tags are stripped before publishing.</p>
        <dl class="grid grid-cols-2 gap-3 text-sm">
          <div class="col-span-2"><dt class="text-xs text-zinc-500">Device</dt><dd>${escapeHtml(wallpaper.deviceModel)}</dd></div>
          <div><dt class="text-xs text-zinc-500">Resolution</dt><dd>${wallpaper.width} × ${wallpaper.height}</dd></div>
          <div><dt class="text-xs text-zinc-500">Shutter Speed</dt><dd>${escapeHtml(wallpaper.shutterSpeed || 'Not recorded')}</dd></div>
          <div><dt class="text-xs text-zinc-500">ISO</dt><dd>${escapeHtml(wallpaper.iso || 'Not recorded')}</dd></div>
          <div><dt class="text-xs text-zinc-500">Aperture</dt><dd>${escapeHtml(wallpaper.aperture || 'Not recorded')}</dd></div>
          <div><dt class="text-xs text-zinc-500">Focal Length</dt><dd>${escapeHtml(wallpaper.focalLength || 'Not recorded')}</dd></div>
        </dl>
        ${tagLinks ? `<div class="flex flex-wrap gap-2">${tagLinks}</div>` : ''}
        <a href="${escapeHtml(sanitizeDownloadHref(wallpaper.imageUrl))}" download class="inline-flex items-center justify-center px-5 py-2.5 rounded-lg bg-zinc-950 text-white dark:bg-zinc-100 dark:text-zinc-950 text-sm font-medium">Download Full Resolution</a>
      </div>
    </article>
    <section class="pt-6 border-t border-zinc-200 dark:border-zinc-800 space-y-3">
      <h2 class="text-sm font-semibold text-zinc-950 dark:text-zinc-100">Full-Resolution File &amp; Capture Details</h2>
      <p class="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">This original ${wallpaper.width} &times; ${wallpaper.height} photograph is served without compression or paywalls for personal desktop, laptop, tablet, and smartphone screens. Selecting Download Full Resolution retrieves the contributor&rsquo;s clean, full-quality image file rather than a cropped preview thumbnail, preserving fine tonal detail across 4K, Retina, and OLED panels.</p>
      <p class="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">Technical capture fields above follow the <a href="${escapeHtml(EXIF_SPEC_URL)}" target="_blank" rel="noopener noreferrer" class="underline">EXIF photography standard</a> while keeping shooting coordinates strictly private through lossless metadata sanitization. You can also save favorites or publish full-resolution shots from web or mobile. Continue exploring framed shots in the <a href="/desktop" class="underline">Desktop 4K Wallpaper Gallery</a> or browse portrait backgrounds in the <a href="/phone" class="underline">Vertical Phone Wallpaper Collection</a>.</p>
    </section>
    ${shareBarHtml}
    ${relatedLinks ? `<section class="pt-6 border-t border-zinc-200 dark:border-zinc-800 space-y-3"><h2 class="text-sm font-semibold">More wallpapers on Free Walls</h2><div class="flex flex-wrap gap-4">${relatedLinks}</div></section>` : ''}
  </main>
  ${renderFooterHtml()}
</div>`;
}

function renderLegalSsrHtml(doc: LegalDocument): string {
  const otherHref = doc.kind === 'privacy' ? '/terms' : '/privacy';
  const otherLabel = doc.kind === 'privacy' ? 'Terms of Service' : 'Privacy Policy';
  const sectionsHtml = doc.sections
    .map(
      (sec) => `
      <section class="space-y-2.5">
        <h2 class="font-display text-lg font-semibold text-zinc-950 dark:text-zinc-100">${escapeHtml(sec.heading)}</h2>
        ${sec.paragraphs
          .map(
            (p) =>
              `<p class="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">${escapeHtml(p)}</p>`,
          )
          .join('')}
      </section>`,
    )
    .join('');

  return `
<div class="min-h-screen flex flex-col bg-[#FAFAFA] text-[#111113] dark:bg-[#09090B] dark:text-[#F4F4F5]">
  ${renderNavHtml()}
  <main class="flex-1">
    <article class="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14 space-y-8">
      <div class="space-y-4 pb-6 border-b border-zinc-200 dark:border-zinc-800">
        <a href="/" class="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-400">Back to Free Walls</a>
        <div class="space-y-2">
          <p class="text-xs font-mono text-zinc-500 dark:text-zinc-400">Last updated ${escapeHtml(doc.lastUpdated)}</p>
          <h1 class="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">${escapeHtml(doc.title)}</h1>
          <p class="text-sm sm:text-base text-zinc-600 dark:text-zinc-400 leading-relaxed">${escapeHtml(doc.intro)}</p>
        </div>
      </div>
      <div class="space-y-7">${sectionsHtml}</div>
      <div class="pt-6 border-t border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-4 text-xs text-zinc-500 dark:text-zinc-400">
        <span>Contact: <a href="mailto:${escapeHtml(LEGAL_CONTACT_EMAIL)}">${escapeHtml(LEGAL_CONTACT_EMAIL)}</a></span>
        <a href="${otherHref}">Read ${otherLabel} →</a>
      </div>
    </article>
  </main>
  ${renderFooterHtml()}
</div>`;
}

function injectHtml(
  template: string,
  headTags: string,
  ssrHtml: string,
  initialFeed: SeoWallpaper[],
): string {
  const headPattern = /<!--SEO_HEAD_START-->[\s\S]*?<!--SEO_HEAD_END-->/;
  let out = headPattern.test(template)
    ? template.replace(headPattern, `<!--SEO_HEAD_START-->\n    ${headTags}\n    <!--SEO_HEAD_END-->`)
    : template.replace('</head>', `    ${headTags}\n  </head>`);

  out = out.replace('<!--SEO_SSR-->', ssrHtml);
  out = out.replace(
    '<!--SEO_DATA-->',
    `<script id="__FW_DATA__" type="application/json">${safeJsonForScript(initialFeed.slice(0, 30))}</script>`,
  );
  return out;
}

export async function GET(request: Request): Promise<Response> {
  const reqUrl = new URL(request.url);
  const route = reqUrl.searchParams.get('route') || 'home';
  const legacyW = reqUrl.searchParams.get('w')?.trim() || '';
  const origin = resolveRequestOrigin(request);
  const canonicalOrigin = CANONICAL_ORIGIN;

  try {
    if (route === 'privacy' || route === 'terms') {
      const template = await getHtmlTemplate(origin);
      const doc = route === 'privacy' ? PRIVACY_POLICY : TERMS_OF_SERVICE;
      const canonicalUrl = `${canonicalOrigin}${doc.canonicalPath}`;
      const headTags = buildHeadTags({
        title: doc.pageTitle,
        description: doc.description,
        canonicalUrl,
        imageUrl: `${canonicalOrigin}/og-default.png`,
        imageAlt: doc.pageTitle,
        jsonLd: {
          '@context': 'https://schema.org',
          '@type': 'WebPage',
          name: doc.title,
          description: doc.description,
          url: canonicalUrl,
        },
      });
      return new Response(injectHtml(template, headTags, renderLegalSsrHtml(doc), []), {
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400',
        },
      });
    }

    const [template, allWallpapers] = await Promise.all([
      getHtmlTemplate(origin),
      fetchPublicWallpapersForSeo(),
    ]);

    const tagCounts = new Map<string, number>();
    for (const w of allWallpapers) {
      for (const rawTag of w.tags) {
        const clean = rawTag.trim().toLowerCase();
        if (!clean) continue;
        tagCounts.set(clean, (tagCounts.get(clean) ?? 0) + 1);
      }
    }
    const popularTags = Array.from(tagCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([t]) => t);

    // Handle /wallpaper/:id or legacy /?w=:id
    const targetWallpaperId =
      route === 'wallpaper'
        ? (reqUrl.searchParams.get('id') || '').trim()
        : route === 'home' && legacyW
          ? legacyW
          : '';

    if (targetWallpaperId) {
      const wallpaper =
        allWallpapers.find((w) => w.id === targetWallpaperId) ??
        (await fetchPublicWallpaperByIdForSeo(targetWallpaperId));

      if (!wallpaper) {
        const notFoundHead = buildHeadTags({
          title: 'Wallpaper Not Found — Free Walls',
          description: 'This wallpaper is no longer available on Free Walls.',
          canonicalUrl: `${canonicalOrigin}/`,
          imageUrl: `${canonicalOrigin}/og-default.png`,
          imageAlt: 'Free Walls',
          noindex: true,
          jsonLd: {
            '@context': 'https://schema.org',
            '@type': 'WebPage',
            name: 'Wallpaper Not Found',
          },
        });
        const notFoundHtml = injectHtml(
          template,
          notFoundHead,
          renderGallerySsrHtml({
            heading: 'Wallpaper not found',
            subheading: 'Explore full-resolution wallpapers shared by photographers.',
            items: allWallpapers,
            popularTags,
            origin: canonicalOrigin,
          }),
          allWallpapers,
        );
        return new Response(notFoundHtml, {
          status: 404,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'public, max-age=0, s-maxage=60',
          },
        });
      }

      const tier = getResolutionTierLabel(wallpaper.width, wallpaper.height);
      const previewUrl = getPreviewUrlForSeo(wallpaper, canonicalOrigin, 960);
      const canonicalUrl = `${canonicalOrigin}/wallpaper/${encodeURIComponent(wallpaper.id)}`;
      const title = buildWallpaperPageTitle({
        title: wallpaper.title,
        tier,
        orientation: wallpaper.orientation,
      });
      const description = buildWallpaperMetaDescription({
        title: wallpaper.title,
        width: wallpaper.width,
        height: wallpaper.height,
        tier,
        uploaderName: wallpaper.uploaderName,
        deviceModel: wallpaper.deviceModel,
        captureSettings: wallpaper.captureSettings,
      });

      const jsonLd = {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'BreadcrumbList',
            itemListElement: [
              {
                '@type': 'ListItem',
                position: 1,
                name: 'Explore',
                item: `${canonicalOrigin}/`,
              },
              {
                '@type': 'ListItem',
                position: 2,
                name: wallpaper.orientation === 'portrait' ? 'Phone Wallpapers' : 'Desktop Wallpapers',
                item: `${canonicalOrigin}/${wallpaper.orientation === 'portrait' ? 'phone' : 'desktop'}`,
              },
              {
                '@type': 'ListItem',
                position: 3,
                name: wallpaper.title,
                item: canonicalUrl,
              },
            ],
          },
          {
            '@type': 'ImageObject',
            '@id': canonicalUrl,
            name: wallpaper.title,
            description,
            url: canonicalUrl,
            contentUrl: wallpaper.imageUrl,
            thumbnailUrl: previewUrl,
            width: wallpaper.width,
            height: wallpaper.height,
            encodingFormat: wallpaper.imageUrl.toLowerCase().endsWith('.png')
              ? 'image/png'
              : wallpaper.imageUrl.toLowerCase().endsWith('.webp')
                ? 'image/webp'
                : 'image/jpeg',
            creator: {
              '@type': 'Person',
              name: wallpaper.uploaderName,
            },
            keywords: wallpaper.tags.join(', '),
            acquireLicensePage: canonicalUrl,
            creditText: `${wallpaper.uploaderName} · ${wallpaper.deviceModel}`,
            isAccessibleForFree: true,
          },
        ],
      };

      const initialFeed = allWallpapers.some((w) => w.id === wallpaper.id)
        ? allWallpapers
        : [wallpaper, ...allWallpapers];

      const headTags = buildHeadTags({
        title,
        description,
        canonicalUrl,
        ogType: 'article',
        imageUrl: previewUrl,
        imageWidth: wallpaper.width,
        imageHeight: wallpaper.height,
        imageAlt: `${wallpaper.title} — ${wallpaper.deviceModel} wallpaper by ${wallpaper.uploaderName}`,
        jsonLd,
        preloadUrls: [getPreviewUrlForSeo(wallpaper, canonicalOrigin, 720)],
      });

      const ssrHtml = renderWallpaperSsrHtml({
        wallpaper,
        related: allWallpapers.filter((w) => w.id !== wallpaper.id),
        origin: canonicalOrigin,
      });

      return new Response(injectHtml(template, headTags, ssrHtml, initialFeed), {
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'public, max-age=0, s-maxage=300, stale-while-revalidate=3600',
        },
      });
    }

    // Handle /, /desktop, /phone, /tag/:tag
    let filtered = allWallpapers;
    let routeOrientation: 'all' | 'landscape' | 'portrait' = 'all';
    let routeTag: string | null = null;

    if (route === 'desktop') {
      filtered = allWallpapers.filter((w) =>
        w.width > 0 && w.height > 0 ? w.width > w.height : w.orientation === 'landscape',
      );
      routeOrientation = 'landscape';
    } else if (route === 'phone') {
      filtered = allWallpapers.filter((w) =>
        w.width > 0 && w.height > 0 ? w.height > w.width : w.orientation === 'portrait',
      );
      routeOrientation = 'portrait';
    } else if (route === 'tag') {
      const normalized = normalizeSeoTagSlug(reqUrl.searchParams.get('tag') || '');
      routeTag = normalized || null;
      if (routeTag) {
        filtered = allWallpapers.filter((w) =>
          w.tags.some((t) => normalizeSeoTagSlug(t) === routeTag),
        );
      }
    }

    const { title, description, heading, subheading, canonicalPath } = getGallerySeoCopy({
      orientation: routeOrientation,
      selectedTag: routeTag,
    });
    const canonicalUrl = `${canonicalOrigin}${canonicalPath}`;

    const leadItem = filtered[0] ?? allWallpapers[0];
    const ogImageUrl = leadItem
      ? getPreviewUrlForSeo(leadItem, canonicalOrigin, 960)
      : `${canonicalOrigin}/og-default.png`;

    const gallerySchema = {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'WebSite',
          name: 'Free Walls',
          url: `${canonicalOrigin}/`,
          potentialAction: {
            '@type': 'SearchAction',
            target: `${canonicalOrigin}/?q={search_term_string}`,
            'query-input': 'required name=search_term_string',
          },
        },
        {
          '@type': 'CollectionPage',
          name: title,
          description,
          url: canonicalUrl,
          isPartOf: { '@type': 'WebSite', url: `${canonicalOrigin}/`, name: 'Free Walls' },
          mainEntity: {
            '@type': 'ImageGallery',
            name: heading,
            associatedMedia: filtered.slice(0, 12).map((w) => ({
              '@type': 'ImageObject',
              name: w.title,
              url: `${canonicalOrigin}/wallpaper/${encodeURIComponent(w.id)}`,
              contentUrl: w.imageUrl,
              thumbnailUrl: getPreviewUrlForSeo(w, canonicalOrigin, 720),
              width: w.width,
              height: w.height,
              creator: { '@type': 'Person', name: w.uploaderName },
            })),
          },
        },
      ],
    };

    const headTags = buildHeadTags({
      title,
      description,
      canonicalUrl,
      imageUrl: ogImageUrl,
      imageWidth: leadItem?.width || 1200,
      imageHeight: leadItem?.height || 630,
      imageAlt: leadItem
        ? `${leadItem.title} — ${leadItem.deviceModel} wallpaper on Free Walls`
        : 'Free Walls — Original Full-Resolution Wallpapers',
      jsonLd: gallerySchema,
      preloadUrls: filtered.slice(0, 3).map((w) => getPreviewUrlForSeo(w, canonicalOrigin, 720)),
    });

    const ssrHtml = renderGallerySsrHtml({
      heading,
      subheading,
      items: filtered,
      popularTags,
      origin: canonicalOrigin,
    });

    return new Response(injectHtml(template, headTags, ssrHtml, allWallpapers), {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'public, max-age=0, s-maxage=300, stale-while-revalidate=3600',
      },
    });
  } catch {
    return new Response(null, {
      status: 302,
      headers: { Location: '/index.html' },
    });
  }
}
