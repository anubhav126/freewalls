import { handleUpload, type HandleUploadBody } from '@vercel/blob/client';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import firebaseConfig from '../firebase-applet-config.json';

const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
const FIREBASE_JWKS = createRemoteJWKSet(
  new URL(
    'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com',
  ),
);

const ALLOWED_CONTENT_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function verifyFirebaseUser(request: Request): Promise<string> {
  const authHeader = request.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new Error('Sign in with Google to upload wallpapers.');
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    throw new Error('Missing authentication token.');
  }

  const { payload } = await jwtVerify(token, FIREBASE_JWKS, {
    issuer: `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`,
    audience: FIREBASE_PROJECT_ID,
  });

  if (typeof payload.sub !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(payload.sub)) {
    throw new Error('Invalid authentication token.');
  }

  if (payload.email_verified !== true) {
    throw new Error('A verified Google account is required to upload.');
  }

  return payload.sub;
}

export async function GET(): Promise<Response> {
  return Response.json({
    storage: 'vercel-blob',
    configured: Boolean(process.env.BLOB_READ_WRITE_TOKEN),
  });
}

export async function POST(request: Request): Promise<Response> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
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
    const jsonResponse = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        const uid = await verifyFirebaseUser(request);

        const safePathPattern = new RegExp(
          `^wallpapers/${escapeRegExp(uid)}/[a-zA-Z0-9._-]+\\.(jpg|jpeg|png|webp|avif)$`,
          'i',
        );
        if (pathname.includes('..') || !safePathPattern.test(pathname)) {
          throw new Error('Invalid upload destination path.');
        }

        return {
          allowedContentTypes: ALLOWED_CONTENT_TYPES,
          maximumSizeInBytes: MAX_UPLOAD_BYTES,
          addRandomSuffix: true,
          cacheControlMaxAge: 31536000,
          tokenPayload: JSON.stringify({ uid }),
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
