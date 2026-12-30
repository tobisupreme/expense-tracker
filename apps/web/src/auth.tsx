import { useIsRestoring, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { AuthResponse, User } from 'shared';
import { api, refreshSession, setAccessToken, setOnSessionLost } from './api';
import { discardAllFor, pendingFor } from './outbox';
import { persister } from './persist';

type Auth = {
  user: User | null;
  loading: boolean;
  signIn: (s: AuthResponse) => void;
  setUser: (u: User) => void;
  signOut: () => Promise<void>;
  /** Re-run refresh (used after Google OAuth sets the cookie). */
  restore: () => Promise<User | null>;
};

const AuthContext = createContext<Auth | null>(null);

/** The last signed-in user, kept in the saved query cache so an offline launch knows who it is. */
const LAST_USER = ['last-user'];

export function AuthProvider({ children }: Readonly<{ children: ReactNode }>) {
  const queryClient = useQueryClient();
  const isRestoring = useIsRestoring();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const remember = useCallback(
    (next: User) => {
      // A different account must never see the previous one's saved data.
      if (queryClient.getQueryData<User>(LAST_USER)?.id !== next.id) queryClient.clear();
      queryClient.setQueryData(LAST_USER, next);
      setUser(next);
    },
    [queryClient],
  );

  const restore = useCallback(async () => {
    const session = await refreshSession();
    // No answer from the API (offline, or it's down): carry on as the last user, from saved data.
    // Their session is checked again on the first request that gets through.
    const next =
      session === 'unreachable' ? (queryClient.getQueryData<User>(LAST_USER) ?? null) : (session?.user ?? null);
    if (next) remember(next);
    else setUser(null);
    return next;
  }, [queryClient, remember]);

  useEffect(() => {
    // Wait for the saved cache to load from IndexedDB: restore reads the last user from it.
    if (isRestoring) return;
    setOnSessionLost(() => {
      setAccessToken(null);
      setUser(null);
    });
    restore().finally(() => setLoading(false));
  }, [isRestoring, restore]);

  const signIn = useCallback(
    (s: AuthResponse) => {
      setAccessToken(s.accessToken);
      remember(s.user);
    },
    [remember],
  );

  const signOut = useCallback(async () => {
    const unsent = user ? pendingFor(user.id).length : 0;
    if (unsent) {
      const what = unsent === 1 ? '1 change hasn’t' : `${unsent} changes haven’t`;
      const it = unsent === 1 ? 'it' : 'them';
      if (!window.confirm(`${what} synced yet. Signing out deletes ${it} from this device. Sign out anyway?`)) return;
      discardAllFor(user!.id);
    }
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    setAccessToken(null);
    setUser(null);
    // Signing out leaves none of this account's data on the device.
    queryClient.clear();
    try {
      await persister.removeClient();
    } catch {
      // IndexedDB unavailable (e.g. blocked by the browser): then nothing was saved to remove.
    }
  }, [queryClient, user]);

  const auth = useMemo(
    () => ({ user, loading, signIn, setUser: remember, signOut, restore }),
    [user, loading, signIn, remember, signOut, restore],
  );
  return <AuthContext.Provider value={auth}>{children}</AuthContext.Provider>;
}

export function useAuth(): Auth {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth outside AuthProvider');
  return ctx;
}
