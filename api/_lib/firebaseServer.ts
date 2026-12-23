import { createRemoteJWKSet, jwtVerify } from 'jose';

const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'gen-lang-client-0290408139';
const FIRESTORE_DATABASE_ID =
  process.env.FIREBASE_FIRESTORE_DATABASE_ID || 'ai-studio-f3941efd-d52a-40fd-8176-31f02959906f';

const FIREBASE_JWKS = createRemoteJWKSet(
  new URL(
    'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com',
  ),
);

export async function verifyFirebaseUser(request: Request): Promise<string> {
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

export async function ownsWallpaperForUpload(
  request: Request,
  wallpaperId: string,
  uid: string,
): Promise<boolean> {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(wallpaperId)) return false;
  const authorization = request.headers.get('authorization');
  if (!authorization) return false;

  const base = 'https://firestore.googleapis.com/v1';
  const database = encodeURIComponent(FIRESTORE_DATABASE_ID);
  const projectsPath = ['projects', FIREBASE_PROJECT_ID, 'databases', database].join('/');
  const response = await fetch([base, projectsPath, 'documents', 'wallpapers', wallpaperId].join('/'), {
    headers: { Authorization: authorization },
    signal: AbortSignal.timeout(5000),
  });
  if ([401, 403, 404].includes(response.status)) return false;
  if (!response.ok) throw new Error('Could not verify wallpaper ownership.');
  const data = await response.json() as {
    fields?: { uploaderUid?: { stringValue?: string } };
  };
  return data.fields?.uploaderUid?.stringValue === uid;
}
