export interface FormattedAuthError {
  message: string;
  offerNewTabFallback: boolean;
}

function readFirebaseErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string') {
    return (err as { code: string }).code;
  }
  if (err instanceof Error) {
    const match = err.message.match(/\((auth\/[a-z0-9-]+)\)/i);
    if (match) return match[1].toLowerCase();
  }
  return '';
}

export function formatGoogleSignInError(err: unknown): FormattedAuthError {
  const code = readFirebaseErrorCode(err);
  const rawMessage = err instanceof Error ? err.message : '';

  if (code === 'auth/popup-closed-by-user' || rawMessage.includes('popup-closed-by-user')) {
    return {
      message: 'Google sign-in popup was closed before completing sign-in.',
      offerNewTabFallback: false,
    };
  }

  if (code === 'auth/cancelled-popup-request' || rawMessage.includes('cancelled-popup-request')) {
    return {
      message: 'Sign-in was cancelled. Click Sign in with Google to try again.',
      offerNewTabFallback: false,
    };
  }

  if (
    code === 'auth/popup-blocked' ||
    rawMessage.includes('popup-blocked') ||
    code === 'auth/operation-not-supported-in-this-environment' ||
    rawMessage.includes('operation-not-supported-in-this-environment')
  ) {
    return {
      message:
        'Popups are blocked in this embedded preview window. Allow popups for this site or open the app in a new tab to sign in.',
      offerNewTabFallback: true,
    };
  }

  if (code === 'auth/unauthorized-domain' || rawMessage.includes('unauthorized-domain')) {
    return {
      message:
        'This domain is not authorized for Google sign-in yet. Open the authorized app URL or refresh after authorizing the domain.',
      offerNewTabFallback: true,
    };
  }

  if (code === 'auth/network-request-failed' || rawMessage.includes('network-request-failed')) {
    return {
      message: 'Network error during Google sign-in. Check your connection and try again.',
      offerNewTabFallback: false,
    };
  }

  return {
    message:
      'Unable to complete Google sign-in from this preview window. Try allowing popups or opening the app in a new tab.',
    offerNewTabFallback: true,
  };
}
