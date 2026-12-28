import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { App } from './App';
import { AuthProvider } from './auth';
import { ToastProvider } from './components/Toast';
import { CACHE_MAX_AGE, CACHE_VERSION, persister } from './persist';
import './index.css';

// Native <input switch> is Safari-only. The polyfill fetches its stylesheet relative to its own URL,
// which doesn't exist after bundling, so let Vite ship the CSS alongside it.
if (!('switch' in HTMLInputElement.prototype)) {
  void import('input-switch-polyfill/input-switch-polyfill.css');
  void import('input-switch-polyfill');
}

// gcTime matches the snapshot's age: a query dropped from memory is dropped from the snapshot too.
const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, gcTime: CACHE_MAX_AGE } },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* Restores the last session's data from IndexedDB before queries run, then keeps it saved. */}
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{ persister, maxAge: CACHE_MAX_AGE, buster: CACHE_VERSION }}
    >
      <AuthProvider>
        <ToastProvider>
          <App />
        </ToastProvider>
      </AuthProvider>
    </PersistQueryClientProvider>
  </StrictMode>,
);
