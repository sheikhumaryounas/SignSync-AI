import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { User, UserRole } from '../types';
import { api, ApiError, AuthSession, ProfileUpdate, RegisterInput, setApiHooks } from '../services/api';
import { withRetry } from '../services/api/retry';
import { clearSession, isExpired, readSession, StoredSession, writeSession } from '../services/session';

type AuthStatus = 'loading' | 'signedOut' | 'signedIn';

/** Why the user is on the sign-in screen, when it is not their own choice. */
export type SignedOutReason = 'expired' | 'offline';

interface AuthContextValue {
  status: AuthStatus;
  user: User | null;
  accessToken: string | null;
  /** Set when the app signed the user out by itself; the sign-in screen explains it. */
  signedOutReason: SignedOutReason | null;
  /**
   * Signs in with an email address or a phone number. With requiredRole, the account must have
   * that role: otherwise no session is started and ApiError 'forbidden' is thrown.
   */
  login: (identifier: string, password: string, requiredRole?: UserRole) => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  logout: () => Promise<void>;
  /** Saves name, email and photo; throws ApiError (validation, email_taken) on failure. */
  updateProfile: (input: ProfileUpdate) => Promise<void>;
  /** Re-reads the signed-in user from the server (pull-to-refresh). */
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

// Writing the activity time on every call would be wasteful; once a minute is plenty for a 24 h rule.
const ACTIVITY_WRITE_MS = 60 * 1000;

const withoutPhoto = ({ avatarUrl: _photo, ...rest }: User) => rest;

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<User | null>(null);
  const [signedOutReason, setSignedOutReason] = useState<SignedOutReason | null>(null);
  const tokenRef = useRef<string | null>(null);
  const lastActivityWrite = useRef(0);
  const [accessToken, setAccessToken] = useState<string | null>(null);

  const signOutLocally = useCallback(async (reason: SignedOutReason | null = null) => {
    tokenRef.current = null;
    setAccessToken(null);
    setUser(null);
    setSignedOutReason(reason);
    setStatus('signedOut');
    await clearSession();
  }, []);

  const start = useCallback(async (session: AuthSession) => {
    tokenRef.current = session.accessToken;
    setAccessToken(session.accessToken);
    lastActivityWrite.current = Date.now();
    await writeSession({
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
      lastActiveAt: Date.now(),
      user: withoutPhoto(session.user),
    });
    setUser(session.user);
    setSignedOutReason(null);
    setStatus('signedIn');
  }, []);

  // Keeps the stored copy of the user in step with edits, for opening without a connection.
  const remember = useCallback(async (next: User) => {
    setUser(next);
    const stored = await readSession();
    if (stored) await writeSession({ ...stored, user: withoutPhoto(next) });
  }, []);

  // Every API call reports back here (src/services/api/index.ts).
  useEffect(() => {
    setApiHooks({
      // SRS EUC5 exception 2: the session ended mid-use, so ask the user to sign in again.
      onUnauthorized: () => {
        if (tokenRef.current) signOutLocally('expired');
      },
      // SRS EUC5 rule 2: using the app is activity, not only opening it.
      onActivity: () => {
        if (!tokenRef.current || Date.now() - lastActivityWrite.current < ACTIVITY_WRITE_MS) return;
        lastActivityWrite.current = Date.now();
        readSession().then((s) => (s ? writeSession({ ...s, lastActiveAt: Date.now() }) : undefined));
      },
    });
  }, [signOutLocally]);

  // Restore the session on launch (TC-AUTH-06), unless it went 24 h without activity.
  useEffect(() => {
    (async () => {
      const stored = await readSession();
      if (!stored || isExpired(stored)) {
        await signOutLocally(stored ? 'expired' : null);
        return;
      }
      const resume = async (me: User, session: StoredSession) => {
        tokenRef.current = session.accessToken;
        setAccessToken(session.accessToken);
        lastActivityWrite.current = Date.now();
        await writeSession({ ...session, lastActiveAt: Date.now(), user: withoutPhoto(me) });
        setUser(me);
        setStatus('signedIn');
      };
      try {
        // One retry before giving up (SRS EUC5 exception 1).
        await resume(await withRetry(() => api.auth.me(stored.accessToken)), stored);
      } catch (e) {
        if (e instanceof ApiError && e.code === 'unauthorized') {
          await signOutLocally('expired');
        } else if (stored.user) {
          // No connection: open with the user as last seen instead of signing them out.
          await resume(stored.user, stored);
        } else {
          await signOutLocally('offline');
        }
      }
    })();
  }, [signOutLocally]);

  // Coming back to the app counts as activity; past the limit it signs out.
  useEffect(() => {
    const sub = AppState.addEventListener('change', async (state) => {
      if (state !== 'active' || !tokenRef.current) return;
      const stored = await readSession();
      if (!stored || isExpired(stored)) await signOutLocally('expired');
      else await writeSession({ ...stored, lastActiveAt: Date.now() });
    });
    return () => sub.remove();
  }, [signOutLocally]);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      accessToken,
      signedOutReason,
      // The server checks the role against the stored account, so only a real admin account
      // passes the admin sign-in; a non-admin one never gets a session. A dropped connection is
      // retried once before the user sees an error (SRS EUC5 exception 1).
      login: async (identifier, password, requiredRole) =>
        start(await withRetry(() => api.auth.login(identifier, password, requiredRole))),
      register: async (input) => start(await withRetry(() => api.auth.register(input))),
      logout: async () => {
        const token = tokenRef.current;
        if (token) await api.auth.logout(token).catch(() => undefined);
        await signOutLocally();
      },
      updateProfile: async (input) => {
        const token = tokenRef.current;
        if (!token) return;
        await remember(await api.auth.updateProfile(token, input));
      },
      refreshUser: async () => {
        const token = tokenRef.current;
        if (!token) return;
        await remember(await api.auth.me(token));
      },
    }),
    [status, user, accessToken, signedOutReason, start, signOutLocally, remember]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
