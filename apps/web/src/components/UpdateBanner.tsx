import { useEffect, useState } from 'react';
import { Icon } from './Icon';

/**
 * A new version of the app, installed and waiting (vite.config.ts: registerType 'prompt'). Left alone
 * it only takes over once every tab and the installed app are closed, which on a phone can be never:
 * the device keeps running the old version, missing whatever shipped since.
 */
function useWaitingWorker() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);
  useEffect(() => {
    const container = navigator.serviceWorker;
    if (!container) return; // unsupported, or not a secure context
    let registration: ServiceWorkerRegistration | undefined;
    // With no controller this is the first install, not an update.
    const check = () => container.controller && registration?.waiting && setWaiting(registration.waiting);
    void container.ready.then((ready) => {
      registration = ready;
      check();
      ready.addEventListener('updatefound', () => {
        const installing = ready.installing;
        installing?.addEventListener('statechange', () => installing.state === 'installed' && check());
      });
    });
    // An installed app resumed from the background never navigates, so the browser never looks for
    // a new version by itself: look each time the app comes back into view.
    const lookForUpdate = () => document.visibilityState === 'visible' && void registration?.update().catch(() => {});
    document.addEventListener('visibilitychange', lookForUpdate);
    return () => document.removeEventListener('visibilitychange', lookForUpdate);
  }, []);
  return waiting;
}

export function UpdateBanner() {
  const waiting = useWaitingWorker();
  if (!waiting) return null;
  const reload = () => {
    // ponytail: only this tab reloads; other open tabs keep the old page until they're reloaded.
    navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
    waiting.postMessage({ type: 'SKIP_WAITING' }); // Workbox's worker takes over on this message
  };
  return (
    <output className="flex items-center gap-3 rounded-2xl bg-canvas px-4 py-3.5 text-[15px] text-text sm:px-5">
      <Icon name="repeat" size={20} className="shrink-0 text-muted" />
      <span className="min-w-0 flex-1">A new version of the app is ready.</span>
      <button type="button" className="shrink-0 font-semibold text-blue-text hover:underline" onClick={reload}>
        Reload
      </button>
    </output>
  );
}
