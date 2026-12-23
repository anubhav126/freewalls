export const THEME_COLORS = {
  light: '#FAFAFA',
  dark: '#09090B',
} as const;

/** Returns the browser theme-color hex string for the active color scheme. */
export function getThemeColor(isDark: boolean): string {
  return isDark ? THEME_COLORS.dark : THEME_COLORS.light;
}

/**
 * Updates `<meta name="theme-color">` to match the active theme, or creates it
 * in `doc.head` if missing. Safely no-ops during SSR or when `head` is absent.
 */
export function syncThemeColorMeta(isDark: boolean, doc?: Document): string {
  const color = getThemeColor(isDark);
  const targetDoc = doc ?? (typeof document !== 'undefined' ? document : undefined);
  if (!targetDoc || typeof targetDoc.querySelector !== 'function') {
    return color;
  }

  const existing = targetDoc.querySelector('meta[name="theme-color"]');
  if (existing) {
    existing.setAttribute('content', color);
    return color;
  }

  if (!targetDoc.head || typeof targetDoc.createElement !== 'function') {
    return color;
  }

  const meta = targetDoc.createElement('meta');
  meta.setAttribute('name', 'theme-color');
  meta.setAttribute('content', color);
  targetDoc.head.appendChild(meta);
  return color;
}
