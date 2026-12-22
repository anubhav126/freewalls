import { createRemoteJWKSet, importPKCS8, jwtVerify, SignJWT } from 'jose';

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

interface ServiceAccountCreds {
  client_email: string;
  private_key: string;
}

function getServiceAccount(): ServiceAccountCreds | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ServiceAccountCreds>;
    if (typeof parsed.client_email === 'string' && typeof parsed.private_key === 'string') {
      return { client_email: parsed.client_email, private_key: parsed.private_key };
    }
    return null;
  } catch {
    return null;
  }
}

async function getGoogleAccessToken(sa: ServiceAccountCreds): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const key = await importPKCS8(sa.private_key, 'RS256');
  const assertion = await new SignJWT({
    scope: 'https://www.googleapis.com/auth/datastore',
  })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(sa.client_email)
    .setAudience('https://oauth2.googleapis.com/token')
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key);

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });

  if (!tokenRes.ok) {
    throw new Error('Could not obtain Google service account access token.');
  }
  const body = (await tokenRes.json()) as { access_token?: string };
  if (!body.access_token) {
    throw new Error('Missing access_token from Google OAuth.');
  }
  return body.access_token;
}

export async function updateWallpaperProcessingState(
  wallpaperId: string,
  expectedOwnerUid: string,
  fields: {
    status: 'processing' | 'published' | 'failed';
    visibility?: 'public' | 'private';
    imageUrl?: string;
    thumbnailUrl?: string;
    previewUrl?: string;
    fileSizeBytes?: number;
    processingError?: string;
  },
): Promise<boolean> {
  const sa = getServiceAccount();
  if (!sa || !/^[a-zA-Z0-9_-]{1,128}$/.test(wallpaperId)) return false;

  const accessToken = await getGoogleAccessToken(sa);
  const docUrl = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/${FIRESTORE_DATABASE_ID}/documents/wallpapers/${wallpaperId}`;

  // Verify ownership before mutating
  const existingRes = await fetch(docUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!existingRes.ok) return false;
  const existingDoc = (await existingRes.json()) as {
    fields?: { uploaderUid?: { stringValue?: string } };
  };
  if (existingDoc.fields?.uploaderUid?.stringValue !== expectedOwnerUid) {
    throw new Error('Forbidden wallpaper record.');
  }

  const firestoreFields: Record<string, unknown> = {
    status: { stringValue: fields.status },
    updatedAt: { timestampValue: new Date().toISOString() },
  };
  const maskParams = ['status', 'updatedAt'];

  if (fields.visibility) {
    firestoreFields.visibility = { stringValue: fields.visibility };
    maskParams.push('visibility');
  }
  if (fields.imageUrl) {
    firestoreFields.imageUrl = { stringValue: fields.imageUrl.slice(0, 500) };
    maskParams.push('imageUrl');
  }
  if (fields.thumbnailUrl !== undefined) {
    firestoreFields.thumbnailUrl = { stringValue: fields.thumbnailUrl.slice(0, 500) };
    maskParams.push('thumbnailUrl');
  }
  if (fields.previewUrl !== undefined) {
    firestoreFields.previewUrl = { stringValue: fields.previewUrl.slice(0, 500) };
    maskParams.push('previewUrl');
  }
  if (typeof fields.fileSizeBytes === 'number') {
    firestoreFields.fileSizeBytes = { integerValue: String(Math.round(fields.fileSizeBytes)) };
    maskParams.push('fileSizeBytes');
  }
  if (fields.processingError !== undefined) {
    firestoreFields.processingError = { stringValue: fields.processingError.slice(0, 200) };
    maskParams.push('processingError');
  }

  const patchUrl = `${docUrl}?${maskParams.map((f) => `updateMask.fieldPaths=${encodeURIComponent(f)}`).join('&')}`;
  const patchRes = await fetch(patchUrl, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields: firestoreFields }),
  });

  return patchRes.ok;
}
