import { useSyncExternalStore } from 'react';

/** "system" follows the OS; "light"/"dark" pin the scheme for this site. Stored in localStorage, applied via the
 *  <meta name="color-scheme"> tag that the CSS keys off (see packages/shared/theme.css and public/color-scheme.js). */
export type ColorScheme = 'system' | 'light' | 'dark';

const KEY = 'color-scheme';
const CHANGE = 'color-scheme-change';
const meta = () => document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');

export function colorScheme(): ColorScheme {
  const c = meta()?.content;
  return c === 'light' || c === 'dark' ? c : 'system';
}

function apply(s: ColorScheme) {
  const m = meta();
  if (m) m.content = s === 'system' ? 'light dark' : s;
  // The browser/status bar colour follows too: a pinned scheme keeps only its theme-color tag; "system" goes back to
  // the media queries in index.html (same rule as public/color-scheme.js, which runs before first paint).
  for (const tag of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    const scheme = tag.dataset.scheme;
    if (s === 'system') tag.media = `(prefers-color-scheme: ${scheme})`;
    else tag.media = scheme === s ? 'all' : 'not all';
  }
  window.dispatchEvent(new Event(CHANGE));
}

export function setColorScheme(s: ColorScheme) {
  try {
    if (s === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, s);
  } catch {
    // Storage blocked: still switch for this page view.
  }
  apply(s);
}

// Keep other tabs in step.
window.addEventListener('storage', (e) => {
  if (e.key === KEY) apply(e.newValue === 'light' || e.newValue === 'dark' ? e.newValue : 'system');
});

const subscribe = (cb: () => void) => {
  window.addEventListener(CHANGE, cb);
  return () => window.removeEventListener(CHANGE, cb);
};
export const useColorScheme = () => useSyncExternalStore(subscribe, colorScheme);

const darkQuery = '(prefers-color-scheme: dark)';
/** What the OS is set to right now (for the "System" option's label). */
export const useSystemIsDark = () =>
  useSyncExternalStore(
    (cb) => {
      const m = matchMedia(darkQuery);
      m.addEventListener('change', cb);
      return () => m.removeEventListener('change', cb);
    },
    () => matchMedia(darkQuery).matches,
  );
