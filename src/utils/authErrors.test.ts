import assert from 'node:assert/strict';
import test from 'node:test';
import { formatGoogleSignInError } from './authErrors';

test('formatGoogleSignInError classifies Firebase popup, domain, network, and generic errors accurately', () => {
  const closed = formatGoogleSignInError({ code: 'auth/popup-closed-by-user' });
  assert.match(closed.message, /popup was closed/i);
  assert.equal(closed.offerNewTabFallback, false);

  const blocked = formatGoogleSignInError(new Error('Firebase: Error (auth/popup-blocked).'));
  assert.match(blocked.message, /Popups are blocked/i);
  assert.equal(blocked.offerNewTabFallback, true);

  const unsupported = formatGoogleSignInError({
    code: 'auth/operation-not-supported-in-this-environment',
  });
  assert.match(unsupported.message, /new tab/i);
  assert.equal(unsupported.offerNewTabFallback, true);

  const unauthorized = formatGoogleSignInError({ code: 'auth/unauthorized-domain' });
  assert.match(unauthorized.message, /not authorized/i);
  assert.equal(unauthorized.offerNewTabFallback, true);

  const network = formatGoogleSignInError({ code: 'auth/network-request-failed' });
  assert.match(network.message, /Network error/i);
  assert.equal(network.offerNewTabFallback, false);

  const unknown = formatGoogleSignInError(new Error('unexpected failure'));
  assert.match(unknown.message, /new tab/i);
  assert.equal(unknown.offerNewTabFallback, true);
});
