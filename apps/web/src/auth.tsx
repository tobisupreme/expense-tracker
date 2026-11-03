import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { AuthResponse, User } from 'shared';
import { api, refreshSession, setAccessToken, setOnSessionLost } from './api';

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

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const restore = useCallback(async () => {
    const session = await refreshSession();
    setUser(session?.user ?? null);
    return session?.user ?? null;
  }, []);

  useEffect(() => {
    setOnSessionLost(() => {
      setAccessToken(null);
      setUser(null);
    });
    restore().finally(() => setLoading(false));
  }, [restore]);

  const signIn = useCallback((s: AuthResponse) => {
    setAccessToken(s.accessToken);
    setUser(s.user);
  }, []);

  const signOut = useCallback(async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    setAccessToken(null);
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, signIn, setUser, signOut, restore }}>{children}</AuthContext.Provider>
  );
}

export function useAuth(): Auth {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth outside AuthProvider');
  return ctx;
}
