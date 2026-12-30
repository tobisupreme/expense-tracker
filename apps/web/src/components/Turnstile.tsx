import { colorScheme } from '../colorScheme';
import { useEffect, useRef } from 'react';

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string;
      remove: (id: string) => void;
    };
  }
}

const SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined;
/** Sent when the widget can't run (Cloudflare unreachable). The API only accepts it if siteverify is down too. */
export const TURNSTILE_UNAVAILABLE = 'unavailable';

/**
 * Cloudflare Turnstile (explicit render; script tag is in index.html).
 * Tokens are single-use: remount with a new `key` after each submit to get a fresh one.
 * ponytail: no wrapper library; the explicit-render API is three calls.
 */
export function Turnstile({ action, onToken }: Readonly<{ action: string; onToken: (token: string | null) => void }>) {
  const ref = useRef<HTMLDivElement>(null);
  const cb = useRef(onToken);
  cb.current = onToken;

  useEffect(() => {
    if (!SITE_KEY) {
      cb.current('turnstile-disabled'); // dev without a site key: API skips the check when it has no secret
      return;
    }
    let id: string | undefined;
    let tries = 0;
    let gotToken = false;
    // The widget can load and then never call back (Cloudflare hiccup): after 15s, fail open like an outage.
    const giveUp = setTimeout(() => !gotToken && cb.current(TURNSTILE_UNAVAILABLE), 15_000);
    const timer = setInterval(() => {
      if (window.turnstile && ref.current) {
        clearInterval(timer);
        id = window.turnstile.render(ref.current, {
          sitekey: SITE_KEY,
          action,
          theme: colorScheme() === 'system' ? 'auto' : colorScheme(), // match the app's light/dark choice
          callback: (t: string) => {
            gotToken = true;
            cb.current(t);
          },
          'expired-callback': () => cb.current(null),
          'error-callback': () => cb.current(TURNSTILE_UNAVAILABLE),
        });
      } else if (++tries > 40) {
        clearInterval(timer); // script never loaded (~10s): fail open, the API decides
        cb.current(TURNSTILE_UNAVAILABLE);
      }
    }, 250);
    return () => {
      clearInterval(timer);
      clearTimeout(giveUp);
      if (id) window.turnstile?.remove(id);
    };
  }, [action]);

  // The widget is a fixed 300px box: centred under full-width fields, it lines up with the full-width button below.
  return <div ref={ref} className="flex min-h-[65px] justify-center" />;
}
