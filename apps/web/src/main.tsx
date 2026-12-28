import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from './App';
import { AuthProvider } from './auth';
import { ToastProvider } from './components/Toast';
import './index.css';

// Native <input switch> is Safari-only. The polyfill fetches its stylesheet relative to its own URL,
// which doesn't exist after bundling, so let Vite ship the CSS alongside it.
if (!('switch' in HTMLInputElement.prototype)) {
  void import('input-switch-polyfill/input-switch-polyfill.css');
  void import('input-switch-polyfill');
}

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <ToastProvider>
          <App />
        </ToastProvider>
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
);
