import { onlineManager } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { Icon } from './Icon';

const subscribe = (onChange: () => void) => onlineManager.subscribe(onChange);

/** React Query's own online flag, so the banner agrees with when queries pause and resume. */
export function OfflineBanner() {
  const online = useSyncExternalStore(subscribe, () => onlineManager.isOnline());
  if (online) return null;

  return (
    <div role="status" className="flex items-start gap-3 rounded-2xl bg-canvas px-4 py-3.5 text-[15px] text-text sm:px-5">
      <Icon name="wifi-off" size={20} className="mt-0.5 text-muted" />
      <p className="min-w-0 flex-1">
        <span className="font-semibold text-ink">You're offline.</span>{' '}
        You're seeing what was saved on this device. Changes need a connection for now.
      </p>
    </div>
  );
}
