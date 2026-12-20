const RELAY_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Free Walls — Returning to App</title>
    <style>
      :root {
        color-scheme: light dark;
      }
      body {
        margin: 0;
        min-height: 100vh;
        display: grid;
        place-items: center;
        padding: 24px;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        background: #09090b;
        color: #fafafa;
      }
      .card {
        width: 100%;
        max-width: 380px;
        padding: 24px;
        border-radius: 18px;
        border: 1px solid rgba(255, 255, 255, 0.12);
        background: #141417;
        text-align: center;
      }
      h1 {
        margin: 0 0 8px;
        font-size: 18px;
        font-weight: 700;
      }
      p {
        margin: 0 0 18px;
        font-size: 14px;
        line-height: 1.5;
        color: #a1a1aa;
      }
      a.btn {
        display: inline-block;
        padding: 11px 18px;
        border-radius: 12px;
        background: #fafafa;
        color: #09090b;
        font-size: 14px;
        font-weight: 600;
        text-decoration: none;
      }
      .hidden {
        display: none;
      }
    </style>
  </head>
  <body>
    <main class="card">
      <h1 id="title">Returning to Free Walls…</h1>
      <p id="message">Completing your Google sign-in in the app.</p>
      <a id="continue-link" class="btn hidden" rel="noopener">Open Free Walls</a>
    </main>
    <script>
      (function () {
        var titleEl = document.getElementById('title');
        var msgEl = document.getElementById('message');
        var linkEl = document.getElementById('continue-link');

        function showError(title, detail) {
          titleEl.textContent = title;
          msgEl.textContent = detail;
        }

        function isAllowedAppRedirect(raw) {
          if (typeof raw !== 'string' || !raw || raw.length > 512) return false;
          if (/[\\r\\n\\s]/.test(raw)) return false;
          try {
            var parsed = new URL(raw);
            return (
              parsed.protocol === 'exp:' ||
              parsed.protocol === 'exps:' ||
              parsed.protocol === 'freewalls:'
            );
          } catch (_) {
            return false;
          }
        }

        var searchParams = new URLSearchParams(window.location.search.slice(1));
        var hashParams = new URLSearchParams((window.location.hash || '').slice(1));

        function readParam(name) {
          return hashParams.get(name) || searchParams.get(name) || '';
        }

        var rawState = readParam('state');
        if (!rawState) {
          showError(
            'Free Walls Mobile Auth',
            'Start Google sign-in from the Free Walls mobile app to continue.'
          );
          return;
        }

        var returnUrl = '';
        var csrfState = '';
        try {
          var decoded = JSON.parse(rawState);
          if (decoded && typeof decoded.r === 'string' && typeof decoded.s === 'string') {
            returnUrl = decoded.r;
            csrfState = decoded.s;
          }
        } catch (_) {
          // Handled below
        }

        if (!isAllowedAppRedirect(returnUrl) || !csrfState) {
          showError(
            'Invalid redirect target',
            'Could not verify the Free Walls app callback URL.'
          );
          return;
        }

        var outParams = new URLSearchParams();
        outParams.set('state', csrfState);

        var idToken = readParam('id_token');
        var error = readParam('error');
        var errorDesc = readParam('error_description');
        if (idToken) outParams.set('id_token', idToken);
        if (error) outParams.set('error', error);
        if (errorDesc) outParams.set('error_description', errorDesc);

        var baseReturnUrl = returnUrl.split('#')[0];
        var targetUrl = baseReturnUrl + '#' + outParams.toString();

        linkEl.setAttribute('href', targetUrl);
        linkEl.classList.remove('hidden');

        window.location.replace(targetUrl);
      })();
    </script>
  </body>
</html>
`;

/**
 * OAuth relay callback for Expo Go and standalone mobile builds.
 * Receives Google's #id_token fragment on an authorized HTTPS URL and forwards it
 * client-side to the app's exp:// or freewalls:// redirect URI.
 */
export async function GET(): Promise<Response> {
  return new Response(RELAY_HTML, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store, max-age=0',
      'X-Robots-Tag': 'noindex',
    },
  });
}
