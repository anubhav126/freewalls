import { del } from '@vercel/blob';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import firebaseConfig from '../firebase-applet-config.json';

const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
const FIREBASE_JWKS = createRemoteJWKSet(
  new URL(
    'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com',
  ),
);

async function verifyFirebaseUser(request: Request): Promise<string> {
  const authHeader = request.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new Error('Unauthorized');
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    throw new Error('Unauthorized');
  }

  const { payload } = await jwtVerify(token, FIREBASE_JWKS, {
    issuer: `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`,
    audience: FIREBASE_PROJECT_ID,
  });

  if (
    typeof payload.sub !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(payload.sub) ||
    payload.email_verified !== true
  ) {
    throw new Error('Forbidden');
  }

  return payload.sub;
}

export async function POST(request: Request): Promise<Response> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return Response.json({ deleted: false });
  }

  let uid: string;
  try {
    uid = await verifyFirebaseUser(request);
  } catch {
    return Response.json({ error: 'Authentication required.' }, { status: 401 });
  }

  let rawUrl = '';
  try {
    const body = (await request.json()) as { url?: unknown };
    rawUrl = typeof body.url === 'string' ? body.url.trim() : '';
  } catch {
    return Response.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return Response.json({ error: 'Invalid blob URL.' }, { status: 400 });
  }

  // Strictly confine deletion to public Vercel Blob URLs owned by the verified user
  const expectedPrefix = `/wallpapers/${uid}/`;
  const remainder = parsed.pathname.startsWith(expectedPrefix)
    ? parsed.pathname.slice(expectedPrefix.length)
    : '';
  if (
    parsed.protocol !== 'https:' ||
    !parsed.hostname.endsWith('.public.blob.vercel-storage.com') ||
    !/^[a-zA-Z0-9._-]+\.(jpg|jpeg|png|webp|avif)$/i.test(remainder)
  ) {
    return Response.json({ error: 'Forbidden blob URL.' }, { status: 403 });
  }

  try {
    await del(parsed.toString());
    return Response.json({ deleted: true });
  } catch {
    return Response.json({ error: 'Could not delete blob.' }, { status: 500 });
  }
}
