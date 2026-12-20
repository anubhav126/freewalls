import { handleUpload, type HandleUploadBody } from '@vercel/blob/client';
import { verifyFirebaseUser } from './_lib/firebaseServer.js';

const ALLOWED_CONTENT_TYPES = [
  'image/jpeg',
  'image/heic',
  'image/heif',
  'image/png',
  'image/webp',
];
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function GET(): Promise<Response> {
  return Response.json({
    storage: 'vercel-blob',
    configured: Boolean(process.env.BLOB_READ_WRITE_TOKEN),
    privateStaging: Boolean(process.env.PRIVATE_BLOB_READ_WRITE_TOKEN),
    allowedTypes: ALLOWED_CONTENT_TYPES,
  });
}

export async function POST(request: Request): Promise<Response> {
  const privateToken = process.env.PRIVATE_BLOB_READ_WRITE_TOKEN;
  const publicToken = process.env.BLOB_READ_WRITE_TOKEN;
  const targetToken = privateToken || publicToken;

  if (!targetToken) {
    return Response.json(
      {
        error:
          'Vercel Blob is not connected yet. Open your Vercel project → Storage → Create Database → Blob, then redeploy.',
      },
      { status: 503 },
    );
  }

  let body: HandleUploadBody;
  try {
    body = (await request.json()) as HandleUploadBody;
  } catch {
    return Response.json({ error: 'Invalid upload request payload.' }, { status: 400 });
  }

  try {
    const usePrivateStore = Boolean(privateToken);
    const jsonResponse = await handleUpload({
      body,
      request,
      token: targetToken,
      onBeforeGenerateToken: async (pathname) => {
        const uid = await verifyFirebaseUser(request);

        const prefix = usePrivateStore ? 'raw' : 'staging';
        const safePathPattern = new RegExp(
          `^${prefix}/${escapeRegExp(uid)}/[a-zA-Z0-9._-]+\\.(jpg|jpeg|heic|heif|png|webp)$`,
          'i',
        );
        if (pathname.includes('..') || !safePathPattern.test(pathname)) {
          throw new Error('Invalid upload destination path.');
        }

        return {
          allowedContentTypes: ALLOWED_CONTENT_TYPES,
          maximumSizeInBytes: MAX_UPLOAD_BYTES,
          access: usePrivateStore ? 'private' : 'public',
          addRandomSuffix: true,
          validUntil: Date.now() + 5 * 60 * 1000, // short-lived 5 minute upload token
          tokenPayload: JSON.stringify({ uid, prefix }),
        };
      },
    });

    return Response.json(jsonResponse);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to authorize wallpaper upload.';
    const status = message.includes('Sign in') || message.includes('token') ? 401 : 400;
    return Response.json({ error: message }, { status });
  }
}
