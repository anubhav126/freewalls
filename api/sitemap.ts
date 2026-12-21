import {
  escapeXml,
  fetchPublicWallpapersForSeo,
  getPreviewUrlForSeo,
} from './_lib/publicWallpapers.js';

function resolveOrigin(request: Request): string {
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host');
  const proto = request.headers.get('x-forwarded-proto') || 'https';
  if (host && !host.startsWith('localhost')) {
    return `${proto}://${host}`;
  }
  return 'https://freewalls.vercel.app';
}

export async function GET(request: Request): Promise<Response> {
  const origin = resolveOrigin(request);
  const wallpapers = await fetchPublicWallpapersForSeo();
  const latestIso = wallpapers[0]?.updatedAtIso || new Date().toISOString();

  const tagCounts = new Map<string, number>();
  for (const w of wallpapers) {
    for (const rawTag of w.tags) {
      const tag = rawTag.trim().toLowerCase();
      if (!tag) continue;
      tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    }
  }
  const topTags = Array.from(tagCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 30)
    .map(([tag]) => tag);

  const staticEntries = [
    { loc: `${origin}/`, changefreq: 'daily', priority: '1.0', lastmod: latestIso },
    { loc: `${origin}/desktop`, changefreq: 'daily', priority: '0.9', lastmod: latestIso },
    { loc: `${origin}/phone`, changefreq: 'daily', priority: '0.9', lastmod: latestIso },
    { loc: `${origin}/privacy`, changefreq: 'monthly', priority: '0.4', lastmod: latestIso },
    { loc: `${origin}/terms`, changefreq: 'monthly', priority: '0.4', lastmod: latestIso },
    ...topTags.map((tag) => ({
      loc: `${origin}/tag/${encodeURIComponent(tag)}`,
      changefreq: 'daily',
      priority: '0.8',
      lastmod: latestIso,
    })),
  ];

  const staticXml = staticEntries
    .map(
      (entry) => `  <url>
    <loc>${escapeXml(entry.loc)}</loc>
    <lastmod>${escapeXml(entry.lastmod)}</lastmod>
    <changefreq>${entry.changefreq}</changefreq>
    <priority>${entry.priority}</priority>
  </url>`,
    )
    .join('\n');

  const wallpaperXml = wallpapers
    .map((w) => {
      const loc = `${origin}/wallpaper/${encodeURIComponent(w.id)}`;
      const lastmod = w.updatedAtIso || new Date(w.createdAtMs).toISOString();
      const imageLoc = getPreviewUrlForSeo(w, origin, 960);
      const caption = `${w.title} — ${w.orientation} wallpaper captured on ${w.deviceModel} by ${w.uploaderName}${w.captureSettings ? ` (${w.captureSettings})` : ''}`;

      return `  <url>
    <loc>${escapeXml(loc)}</loc>
    <lastmod>${escapeXml(lastmod)}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.8</priority>
    <image:image>
      <image:loc>${escapeXml(imageLoc)}</image:loc>
      <image:title>${escapeXml(w.title)}</image:title>
      <image:caption>${escapeXml(caption)}</image:caption>
    </image:image>
  </url>`;
    })
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${staticXml}
${wallpaperXml}
</urlset>`;

  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400',
    },
  });
}
