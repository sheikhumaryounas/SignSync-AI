// Supabase auth adapter: accounts live in Supabase Auth, profile fields in public.profiles and
// the account history in public.account_events (see supabase/schema.sql). Same contract and the
// same error codes as the mock adapter, so the screens do not change.
import { AuthError, Session } from '@supabase/supabase-js';
import { User, UserRole } from '../../../types';
import { supabase } from '../../supabase/client';
import {
  AuthApi,
  isEmailIdentifier,
  LOGIN_MAX_ATTEMPTS,
  LOGIN_WINDOW_MS,
  normalizePhone,
  validateEmail,
  validateName,
  validatePassword,
  validationMessages,
} from '../auth';
import { ApiError, AuthSession } from '../types';
import { rememberRole, writeAudit } from '../mock/store';
import { seedPreferences } from '../mock/preferencesMock';

interface ProfileRow {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: UserRole;
  avatar_url: string | null;
  created_at: string;
}

const PROFILE_COLUMNS = 'id, name, email, phone, role, avatar_url, created_at';
const norm = (email: string) => email.trim().toLowerCase();
const expired = () => new ApiError('unauthorized', 'Your session has expired. Please sign in again.');

export function db() {
  if (!supabase) throw new ApiError('unknown', 'Supabase is not configured.');
  return supabase;
}

/** Turns a Supabase error into the app's ApiError codes. */
export function toApiError(e: unknown): ApiError {
  if (e instanceof ApiError) return e;
  const err = e as Partial<AuthError> & { message?: string; code?: string; name?: string; status?: number };
  const message = err?.message ?? 'Something went wrong. Please try again.';
  if (err?.name === 'AuthRetryableFetchError' || /network request failed|failed to fetch/i.test(message)) {
    return new ApiError('network', 'Could not reach the server. Check your connection and try again.');
  }
  switch (err?.code) {
    case 'invalid_credentials':
      return new ApiError('invalid_credentials', 'The email or password you entered is incorrect.');
    case 'user_already_exists':
    case 'email_exists':
      return new ApiError('email_taken', 'An account with this email address already exists.', { field: 'email' });
    case 'over_request_rate_limit':
    case 'over_email_send_rate_limit':
      return new ApiError('rate_limited', 'Too many attempts. Please wait a few minutes and try again.');
    case 'email_not_confirmed':
      return new ApiError('validation', 'Confirm your email address first: open the link we sent you.', { validation: 'email_not_confirmed' });
    case 'session_not_found':
    case 'refresh_token_not_found':
    case 'bad_jwt':
    case 'PGRST301':
      return expired();
    case 'PGRST202':
    case 'PGRST205':
      // A function or table the app needs is not in the database yet.
      return new ApiError('forbidden', 'The database is not fully set up. Run supabase/schema.sql again.', { validation: 'db_setup_missing' });
    case '42501':
      // A table without GRANTs for signed-in users: a setup problem, not worth retrying.
      return new ApiError('forbidden', 'The database is missing permissions. Run supabase/schema.sql again.');
    case '23505':
      return new ApiError('validation', validationMessages.phone_taken, { field: 'phone', validation: 'phone_taken' });
  }
  if (err?.status === 401) return expired();
  return new ApiError('unknown', message);
}

/** The current Supabase session, refreshed if needed. Throws 'unauthorized' when there is none. */
export async function requireSession(): Promise<Session> {
  const { data, error } = await db().auth.getSession();
  if (error) throw toApiError(error);
  if (!data.session) throw expired();
  return data.session;
}

async function loadProfile(userId: string): Promise<User> {
  const { data, error } = await db().from('profiles').select(PROFILE_COLUMNS).eq('id', userId).maybeSingle<ProfileRow>();
  if (error) throw toApiError(error);
  if (!data) throw expired();
  rememberRole(data.id, data.role);
  return {
    id: data.id,
    name: data.name,
    email: data.email,
    ...(data.phone ? { phone: data.phone } : {}),
    role: data.role,
    ...(data.avatar_url ? { avatarUrl: data.avatar_url } : {}),
    createdAt: data.created_at.slice(0, 10),
  };
}

/** Adds to the account history. Best effort: a failed write never breaks sign-in. */
async function logEvent(userId: string, action: string, details: Record<string, unknown> = {}) {
  await db().from('account_events').insert({ user_id: userId, action, details }).then(
    () => undefined,
    () => undefined
  );
  // The admin Logs screen still reads the on-device audit log.
  await writeAudit(userId, action, 'users', userId, details);
}

const toAuthSession = (session: Session, user: User): AuthSession => ({
  accessToken: session.access_token,
  refreshToken: session.refresh_token,
  user,
});

// SRS EUC5 special requirement 2: 5 tries per 15 minutes per account, on this device.
// Supabase also limits sign-in attempts on its side.
const failedAttempts = new Map<string, number[]>();
function recentFailures(key: string): number[] {
  const cutoff = Date.now() - LOGIN_WINDOW_MS;
  const list = (failedAttempts.get(key) ?? []).filter((t) => t > cutoff);
  failedAttempts.set(key, list);
  return list;
}

export const supabaseAuth: AuthApi = {
  async register(input) {
    const email = norm(input.email);
    const checks: [string, ReturnType<typeof validateEmail>][] = [
      ['name', validateName(input.name)],
      ['email', validateEmail(email)],
      ['password', validatePassword(input.password)],
    ];
    for (const [field, code] of checks) {
      if (code) throw new ApiError('validation', validationMessages[code], { field, validation: code });
    }
    if ((input.role as UserRole) === 'admin') {
      throw new ApiError('validation', 'Choose how you will use SignSync.', { field: 'role' });
    }
    let phone: string | undefined;
    if (input.phone?.trim()) {
      phone = normalizePhone(input.phone) ?? undefined;
      if (!phone) throw new ApiError('validation', validationMessages.phone_invalid, { field: 'phone', validation: 'phone_invalid' });
      const { data: owner } = await db().rpc('email_for_phone', { p_phone: phone });
      if (owner) throw new ApiError('validation', validationMessages.phone_taken, { field: 'phone', validation: 'phone_taken' });
    }

    // The profile row is made by the on_auth_user_created trigger from this metadata.
    const { data, error } = await db().auth.signUp({
      email,
      password: input.password,
      options: { data: { name: input.name.trim(), role: input.role, ...(phone ? { phone } : {}) } },
    });
    if (error) throw toApiError(error);
    // With "Confirm email" on, Supabase sends a link and gives no session until it is opened.
    // An existing email also comes back this way (no identities), so it is not disclosed here.
    if (!data.session || !data.user) {
      throw new ApiError('validation', 'Check your email and open the confirmation link, then sign in.', { validation: 'email_not_confirmed' });
    }
    // The account exists from here on. Nothing below may fail in a way that makes the app retry
    // the sign-up: a second try would find the email or phone taken and hide the real error.
    let user: User;
    try {
      user = await loadProfile(data.user.id);
    } catch (e) {
      const err = toApiError(e);
      throw err.code === 'network' || err.code === 'unknown' ? new ApiError('forbidden', err.message) : err;
    }
    await seedPreferences(user.id, user.role, input.outputLanguage).catch(() => undefined);
    await logEvent(user.id, 'user_signup', { email, role: user.role });
    return toAuthSession(data.session, user);
  },

  async login(rawIdentifier, password, requiredRole) {
    let email = norm(rawIdentifier);
    if (!isEmailIdentifier(rawIdentifier)) {
      const phone = normalizePhone(rawIdentifier);
      if (!phone) throw new ApiError('validation', validationMessages.phone_invalid, { field: 'identifier', validation: 'phone_invalid' });
      const { data, error } = await db().rpc('email_for_phone', { p_phone: phone });
      if (error) throw toApiError(error);
      // An unknown number fails like a wrong password, so it does not reveal which numbers exist.
      email = typeof data === 'string' ? data : phone;
    }

    const failures = recentFailures(email);
    if (failures.length >= LOGIN_MAX_ATTEMPTS) {
      const retryAfterSec = Math.ceil((failures[0] + LOGIN_WINDOW_MS - Date.now()) / 1000);
      await writeAudit(email, 'login_blocked', 'users', email, { email });
      throw new ApiError('rate_limited', `Too many unsuccessful attempts. Please try again in ${Math.ceil(retryAfterSec / 60)} minutes.`, {
        retryAfterSec,
        attemptsLeft: 0,
      });
    }

    // A phone number with no account has no email to try: it counts as a wrong password.
    const result = email.includes('@') ? await db().auth.signInWithPassword({ email, password }) : null;
    const session = result?.data.session;
    const authUser = result?.data.user;
    if (!session || !authUser) {
      if (result?.error) {
        const apiError = toApiError(result.error);
        if (apiError.code !== 'invalid_credentials') throw apiError;
      }
      failures.push(Date.now());
      const attemptsLeft = LOGIN_MAX_ATTEMPTS - failures.length;
      await writeAudit(email, attemptsLeft > 0 ? 'login_failed' : 'login_locked', 'users', email, { email, attemptsLeft });
      throw new ApiError(
        'invalid_credentials',
        attemptsLeft > 0
          ? `The email or password you entered is incorrect. You have ${attemptsLeft} ${attemptsLeft === 1 ? 'attempt' : 'attempts'} remaining.`
          : 'The email or password you entered is incorrect. For your security, sign-in is paused for 15 minutes.',
        { attemptsLeft }
      );
    }
    failedAttempts.delete(email);

    const user = await loadProfile(authUser.id);
    // Same role rules as the mock: admin sign-in only for admins, and admins only through it.
    if ((requiredRole && user.role !== requiredRole) || (!requiredRole && user.role === 'admin')) {
      await db().auth.signOut().catch(() => undefined);
      if (requiredRole) {
        await writeAudit(user.id, 'access_denied', 'admin', '', { email });
        throw new ApiError('forbidden', `This account does not have the ${requiredRole} role.`);
      }
      throw new ApiError('forbidden', 'Administrator accounts sign in with Sign in as admin.', { validation: 'use_admin_signin' });
    }
    await logEvent(user.id, 'user_login', { email });
    return toAuthSession(session, user);
  },

  // The Supabase client keeps and refreshes its own session, so the token passed in is not needed.
  async me() {
    const session = await requireSession();
    return loadProfile(session.user.id);
  },

  async updateProfile(_token, input) {
    const session = await requireSession();
    const userId = session.user.id;
    const email = norm(input.email);
    const checks: [string, ReturnType<typeof validateEmail>][] = [
      ['name', validateName(input.name)],
      ['email', validateEmail(email)],
    ];
    for (const [field, code] of checks) {
      if (code) throw new ApiError('validation', validationMessages[code], { field, validation: code });
    }

    const current = await loadProfile(userId);
    const emailChanged = email !== current.email;
    if (emailChanged) {
      if (!input.currentPassword) {
        throw new ApiError('validation', validationMessages.current_password_required, { field: 'currentPassword', validation: 'current_password_required' });
      }
      // Re-checks the password before the sign-in email changes.
      const check = await db().auth.signInWithPassword({ email: current.email, password: input.currentPassword });
      if (check.error) {
        const e = toApiError(check.error);
        if (e.code !== 'invalid_credentials') throw e;
        throw new ApiError('validation', validationMessages.current_password_wrong, { field: 'currentPassword', validation: 'current_password_wrong' });
      }
      const { error } = await db().auth.updateUser({ email });
      if (error) throw toApiError(error);
    }

    const patch: Record<string, unknown> = { name: input.name.trim() };
    // With "Secure email change" on, the new email takes effect only after the user confirms it;
    // until then the profile keeps the old one, matching what they can sign in with.
    if (emailChanged) {
      const { data } = await db().auth.getUser();
      if (data.user?.email === email) patch.email = email;
    }
    if (input.avatarUrl !== undefined) patch.avatar_url = input.avatarUrl;

    const { error } = await db().from('profiles').update(patch).eq('id', userId);
    if (error) throw toApiError(error);

    await logEvent(userId, 'profile_update', {
      email,
      oldEmail: emailChanged ? current.email : undefined,
      nameChanged: input.name.trim() !== current.name,
      photoChanged: input.avatarUrl !== undefined,
    });
    return loadProfile(userId);
  },

  async logout() {
    // Logged while the session still exists, so the row belongs to this user.
    const { data } = await db().auth.getSession().catch(() => ({ data: { session: null } }));
    if (data.session) await logEvent(data.session.user.id, 'user_logout');
    await db().auth.signOut().catch(() => undefined);
  },
};
