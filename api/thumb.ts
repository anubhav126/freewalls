import { decodeToSharpPipeline, encodeWebp, MediaDecodeHttpError } from './_lib/heicDecoder.js';

const DEFAULT_THUMB_WIDTH = 720;
const MIN_THUMB_WIDTH = 320;
const MAX_THUMB_WIDTH = 2400;
const DEFAULT_UPSTREAM_TIMEOUT_MS = 15_000;
const MAX_UPSTREAM_BYTES = 30 * 1024 * 1024;

const SUCCESS_CACHE_CONTROL = 'public, max-age=31536000, s-maxage=31536000, immutable';
const ERROR_CACHE_CONTROL = 'no-store';

export function isPublicWallpaperBlobUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (
      parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port ||
      !parsed.hostname.endsWith('.public.blob.vercel-storage.com') ||
      !parsed.pathname.startsWith('/wallpapers/')
    ) {
      return null;
    }
    if (!/\.(jpg|jpeg|heic|heif|png|webp|avif)$/i.test(parsed.pathname.replace(/%2e/ig, "."))) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function parseThumbRequest(requestUrl: string): {
  target: URL | null;
  width: number;
  quality: number;
} {
  let reqUrl: URL;
  try {
    reqUrl = new URL(requestUrl, 'https://localhost');
  } catch {
    return { target: null, width: DEFAULT_THUMB_WIDTH, quality: 78 };
  }
  const targetRaw = (reqUrl.searchParams.get('url') || '').trim();
  const target = isPublicWallpaperBlobUrl(targetRaw);

  const rawWidth = (reqUrl.searchParams.get('w') || '').trim();
  const requestedWidth = Number(rawWidth || String(DEFAULT_THUMB_WIDTH));
  const width = Number.isFinite(requestedWidth)
    ? Math.max(MIN_THUMB_WIDTH, Math.min(MAX_THUMB_WIDTH, Math.round(requestedWidth)))
    : DEFAULT_THUMB_WIDTH;
  const quality = width > 1200 ? 92 : width > 900 ? 88 : 78;

  return { target, width, quality };
}


interface ThumbHandlerDeps {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

const inflight = new Map<string, Promise<Response>>();

function failure(status: number, error: string) {
  return Response.json({ error }, { status, headers: { 'Cache-Control': ERROR_CACHE_CONTROL } });
}

async function executeThumbJob(target: URL, width: number, quality: number, deps: ThumbHandlerDeps) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS);
  let bytes: Uint8Array;
  let contentType: string;
  try {
    const upstream = await (deps.fetchImpl ?? fetch)(target, { signal: controller.signal, redirect: 'error' });
    if (!upstream.ok) {
      await upstream.body?.cancel();
      return failure(502, 'Could not fetch wallpaper source.');
    }
    if (!upstream.body) return failure(422, 'Empty wallpaper source.');
    contentType = upstream.headers.get('content-type') || '';
    const reader = upstream.body.getReader();
    let total = 0;
    const chunks: Uint8Array[] = [];
    if (Number(upstream.headers.get('content-length')) > MAX_UPSTREAM_BYTES) {
      await reader.cancel();
      return failure(413, 'Wallpaper source image is too large.');
    }
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_UPSTREAM_BYTES) {
        await reader.cancel();
        return failure(413, 'Wallpaper source image is too large.');
      }
      chunks.push(value);
    }
    bytes = Buffer.concat(chunks, total);
  } catch {
    return controller.signal.aborted
      ? failure(504, 'Wallpaper source request timed out.')
      : failure(502, 'Could not fetch wallpaper source.');
  } finally {
    clearTimeout(timer);
  }

  try {
    const image = await decodeToSharpPipeline(bytes, contentType);
    const output = await encodeWebp(image, width, quality);
    return new Response(new Uint8Array(output.buffer), {
      headers: {
        'Content-Type': output.mime,
        'Cache-Control': SUCCESS_CACHE_CONTROL,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    if (error instanceof MediaDecodeHttpError) return failure(error.status, error.message);
    console.error('[api/thumb] Unexpected decoder failure', error instanceof Error ? error.name : 'unknown');
    return failure(500, 'Thumbnail generation failed.');
  }
}

export async function handleThumbRequest(request: Request, deps: ThumbHandlerDeps = {}): Promise<Response> {
  const { target, width, quality } = parseThumbRequest(request.url);
  if (!target) return failure(400, 'Invalid wallpaper image URL.');
  const key = target.href + '::' + width;
  let job = inflight.get(key);
  if (!job) {
    job = executeThumbJob(target, width, quality, deps).finally(() => inflight.delete(key));
    inflight.set(key, job);
  }
  // Every caller needs an independently consumable body.
  return (await job).clone();
}

export async function GET(request: Request): Promise<Response> {
  return handleThumbRequest(request);
}
