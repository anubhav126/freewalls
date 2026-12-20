import { Platform } from 'react-native';
import { makeRedirectUri } from 'expo-auth-session';
import * as Crypto from 'expo-crypto';
import * as WebBrowser from 'expo-web-browser';
import { GoogleAuthProvider, signInWithPopup, type User } from 'firebase/auth';
import {
  API_BASE_URL,
  auth,
  ensureUserProfile,
  FIREBASE_CONFIG,
  signInWithGoogleIdToken,
} from './firebase';

const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';

function parseCallbackParams(callbackUrl: string): URLSearchParams {
  const hashIndex = callbackUrl.indexOf('#');
  if (hashIndex !== -1) {
    return new URLSearchParams(callbackUrl.slice(hashIndex + 1));
  }
  const queryIndex = callbackUrl.indexOf('?');
  if (queryIndex !== -1) {
    return new URLSearchParams(callbackUrl.slice(queryIndex + 1));
  }
  return new URLSearchParams();
}

/**
 * Signs in with Google without requiring a native iOS Client ID or EAS build.
 * On native (Expo Go / standalone), routes Google's OAuth callback through
 * `${API_BASE_URL}/api/mobile-auth` because Google rejects `exp://` redirect URIs.
 * Returns `null` if the user dismissed the browser prompt.
 */
export async function signInWithGoogleInExpo(): Promise<User | null> {
  if (Platform.OS === 'web') {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const result = await signInWithPopup(auth, provider);
    await ensureUserProfile(result.user);
    return result.user;
  }

  const returnUrl = makeRedirectUri({ path: 'auth-callback' });
  const relayRedirectUri = `${API_BASE_URL}/api/mobile-auth`;
  const clientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || FIREBASE_CONFIG.webClientId;

  const csrfState = Crypto.randomUUID();
  const nonce = Crypto.randomUUID();

  const authParams = new URLSearchParams({
    client_id: clientId,
    redirect_uri: relayRedirectUri,
    response_type: 'id_token',
    scope: 'openid profile email',
    prompt: 'select_account',
    nonce,
    state: JSON.stringify({ r: returnUrl, s: csrfState }),
  });

  const authUrl = `${GOOGLE_AUTH_ENDPOINT}?${authParams.toString()}`;
  const result = await WebBrowser.openAuthSessionAsync(authUrl, returnUrl);

  if (result.type === 'cancel' || result.type === 'dismiss') {
    return null;
  }
  if (result.type !== 'success' || !result.url) {
    throw new Error('Google sign-in could not be completed.');
  }

  const params = parseCallbackParams(result.url);
  const returnedState = params.get('state');
  if (returnedState !== csrfState) {
    throw new Error('Google sign-in verification failed. Please try again.');
  }

  const errorCode = params.get('error');
  if (errorCode) {
    if (errorCode === 'access_denied') {
      return null;
    }
    throw new Error(params.get('error_description') || `Google sign-in error: ${errorCode}`);
  }

  const idToken = params.get('id_token');
  if (!idToken) {
    throw new Error('Google sign-in did not return an ID token.');
  }

  return signInWithGoogleIdToken(idToken);
}
