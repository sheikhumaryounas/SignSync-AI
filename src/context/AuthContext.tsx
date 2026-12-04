import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { User, UserRole } from '../types';
import { api, AuthSession, ProfileUpdate, RegisterInput } from '../services/api';
import { clearSession, isExpired, readSession, writeSession } from '../services/session';

type AuthStatus = 'loading' | 'signedOut' | 'signedIn';

interface AuthContextValue {
  status: AuthStatus;
  user: User | null;
  accessToken: string | null;
  /**
   * Signs in. With requiredRole, the account must have that role: otherwise no session
   * is started and ApiError 'forbidden' is thrown.
   */
  login: (email: string, password: string, requiredRole?: UserRole) => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  logout: () => Promise<void>;
  /** Saves name, email and photo; throws ApiError (validation, email_taken) on failure. */
  updateProfile: (input: ProfileUpdate) => Promise<void>;
  /** Re-reads the signed-in user from the server (pull-to-refresh). */
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<User | null>(null);
  const tokenRef = useRef<string | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);

  const signOutLocally = useCallback(async () => {
    tokenRef.current = null;
    setAccessToken(null);
    setUser(null);
    setStatus('signedOut');
    await clearSession();
  }, []);

  const start = useCallback(async (session: AuthSession) => {
    tokenRef.current = session.accessToken;
    setAccessToken(session.accessToken);
    await writeSession({ accessToken: session.accessToken, refreshToken: session.refreshToken, lastActiveAt: Date.now() });
    setUser(session.user);
    setStatus('signedIn');
  }, []);

  // Restore the session on launch (TC-AUTH-06), unless it went 24 h without activity.
  useEffect(() => {
    (async () => {
      const stored = await readSession();
      if (!stored || isExpired(stored)) {
        await signOutLocally();
        return;
      }
      try {
        const me = await api.auth.me(stored.accessToken);
        tokenRef.current = stored.accessToken;
        setAccessToken(stored.accessToken);
        await writeSession({ ...stored, lastActiveAt: Date.now() });
        setUser(me);
        setStatus('signedIn');
      } catch {
        await signOutLocally();
      }
    })();
  }, [signOutLocally]);

  // Coming back to the app counts as activity; past the limit it signs out.
  useEffect(() => {
    const sub = AppState.addEventListener('change', async (state) => {
      if (state !== 'active' || !tokenRef.current) return;
      const stored = await readSession();
      if (!stored || isExpired(stored)) await signOutLocally();
      else await writeSession({ ...stored, lastActiveAt: Date.now() });
    });
    return () => sub.remove();
  }, [signOutLocally]);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      accessToken,
      // The server checks the role against the stored account, so only a real admin account
      // passes the admin sign-in; a non-admin one never gets a session.
      login: async (email, password, requiredRole) => start(await api.auth.login(email, password, requiredRole)),
      register: async (input) => start(await api.auth.register(input)),
      logout: async () => {
        const token = tokenRef.current;
        if (token) await api.auth.logout(token).catch(() => undefined);
        await signOutLocally();
      },
      updateProfile: async (input) => {
        const token = tokenRef.current;
        if (!token) return;
        setUser(await api.auth.updateProfile(token, input));
      },
      refreshUser: async () => {
        const token = tokenRef.current;
        if (!token) return;
        setUser(await api.auth.me(token));
      },
    }),
    [status, user, accessToken, start, signOutLocally]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
