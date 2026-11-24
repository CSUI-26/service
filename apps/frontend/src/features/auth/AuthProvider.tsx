import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Permission } from '@zenith/shared';
import { api } from '@/lib/api';
import { AuthContext } from '@/features/auth/useAuth';
import type { AuthUser } from '@/features/auth/types';

export interface AuthState {
  user: AuthUser | null;
  loading: boolean;
  error: string | null;
  login: () => void;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  setSessionUser: (nextUser: AuthUser | null) => void;
  hasPermission: (permission: Permission) => boolean;
  hasAnyPermission: (permissions: readonly Permission[]) => boolean;
  hasAdminAccess: boolean;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const refreshSeqRef = useRef(0);

  const setSessionUser = useCallback((nextUser: AuthUser | null) => {
    refreshSeqRef.current += 1;
    setUser(nextUser);
    setError(null);
    setLoading(false);
  }, []);

  const refresh = useCallback(async () => {
    const currentSeq = ++refreshSeqRef.current;
    const fetchSession = async (retryCount: number): Promise<void> => {
      if (retryCount === 0) {
        setLoading(true);
      }
      try {
        const res = await api<{ data: AuthUser }>('/auth/me');
        if (currentSeq !== refreshSeqRef.current) return;
        setUser(res.data);
        setError(null);
      } catch (err) {
        if (currentSeq !== refreshSeqRef.current) return;
        // Retry once after a short delay to handle cookie race condition
        if (retryCount < 1) {
          await new Promise(resolve => setTimeout(resolve, 300));
          if (currentSeq !== refreshSeqRef.current) return;
          await fetchSession(retryCount + 1);
          return;
        }
        setUser(null);
        setError(err instanceof Error ? err.message : 'Sesi tidak valid');
      } finally {
        if (retryCount === 0 && currentSeq === refreshSeqRef.current) {
          setLoading(false);
        }
      }
    };
    await fetchSession(0);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const normalizedBase = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');
    const isCallbackPath =
      window.location.pathname.startsWith('/auth/callback') ||
      (normalizedBase !== '' && window.location.pathname.startsWith(`${normalizedBase}/auth/callback`));
    if (isCallbackPath && params.has('ticket')) {
      return;
    }
    void refresh();
  }, [refresh]);

  const login = useCallback(() => {
    window.location.href = '/api/v1/auth/login';
  }, []);

  const logout = useCallback(async () => {
    const normalizedBase = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');
    const loginFallback = `${normalizedBase}/login`;
    try {
      const res = await api<{ data: { logoutUrl?: string } }>('/auth/logout', { method: 'POST' });
      setUser(null);
      window.location.replace(res.data?.logoutUrl ?? loginFallback);
    } catch {
      setUser(null);
      window.location.replace(loginFallback);
    }
  }, []);

  const hasPermission = useCallback(
    (permission: Permission): boolean =>
      Boolean(
        user?.isWhitelisted &&
          (user.isSuperAdmin || user.permissions?.includes(permission)),
      ),
    [user],
  );

  const hasAnyPermission = useCallback(
    (permissions: readonly Permission[]): boolean => {
      if (permissions.length === 0) return false;
      return Boolean(
        user?.isWhitelisted &&
          (user.isSuperAdmin ||
            permissions.some((permission) => user.permissions?.includes(permission))),
      );
    },
    [user],
  );

  const hasAdminAccess = useMemo(
    () =>
      Boolean(
        user?.isWhitelisted &&
          (user.isSuperAdmin || (user.permissions?.length ?? 0) > 0),
      ),
    [user],
  );

  const value = useMemo<AuthState>(
    () => ({
      user,
      loading,
      error,
      login,
      logout,
      refresh,
      setSessionUser,
      hasPermission,
      hasAnyPermission,
      hasAdminAccess,
    }),
    [
      user,
      loading,
      error,
      login,
      logout,
      refresh,
      setSessionUser,
      hasPermission,
      hasAnyPermission,
      hasAdminAccess,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

