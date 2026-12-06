// Mock auth adapter. Mirrors the backend rules (validation, duplicate email, 5 tries per
// 15 minutes) so screens can be built before Phase D1. Accounts persist in AsyncStorage.
// Passwords are stored only as salted hashes (SRS EUC5 business rule 1), see passwordHash.ts.
import { User, UserRole } from '../../../types';
import {
  AuthApi,
  isEmailIdentifier,
  LOGIN_MAX_ATTEMPTS,
  normalizePhone,
  LOGIN_WINDOW_MS,
  validateEmail,
  validateName,
  validatePassword,
  validationMessages,
} from '../auth';
import { ApiError, AuthSession } from '../types';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ACCOUNTS_KEY, readJson, userIdFromToken, writeAudit, writeJson } from './store';
import { seedPreferences } from './preferencesMock';
import { hashPassword, newSalt, samePassword } from './passwordHash';

interface MockAccount {
  user: User;
  salt: string;
  passwordHash: string;
  /** Plain text from before hashing; converted on the next load and then removed. */
  password?: string;
}

function withPassword(user: User, password: string): MockAccount {
  const salt = newSalt();
  return { user, salt, passwordHash: hashPassword(password, salt) };
}

export const DEMO_PASSWORD = 'password123';

export const DEMO_ACCOUNTS: Record<UserRole, { email: string; name: string }> = {
  deaf_mute: { email: 'burhan.raza@signsync.ai', name: 'Burhan Raza' },
  blind_hearing: { email: 'dr.ali.khan@gmail.com', name: 'Dr. Ali Khan' },
  normal: { email: 'saad.dev@signsync.ai', name: 'Muhammad Saad' },
  admin: { email: 'admin@signsync.ai', name: 'Mr. M Shahbaz Ayyaz' },
};

// Photos live under their own key so the accounts blob stays small.
const avatarKey = (uid: string) => `signsync.mock.avatar.${uid}`;

async function withAvatar(user: User): Promise<User> {
  const avatarUrl = await readJson<string>(avatarKey(user.id)).catch(() => null);
  return avatarUrl ? { ...user, avatarUrl } : user;
}

const failedAttempts = new Map<string, number[]>();
const delay = (ms = 450) => new Promise((r) => setTimeout(r, ms));
const norm = (email: string) => email.trim().toLowerCase();

function seed(): Record<string, MockAccount> {
  const accounts: Record<string, MockAccount> = {};
  (Object.keys(DEMO_ACCOUNTS) as UserRole[]).forEach((role) => {
    const { email, name } = DEMO_ACCOUNTS[role];
    accounts[email] = withPassword({ id: `usr_${role}_demo`, name, email, role, createdAt: '2026-10-01' }, DEMO_PASSWORD);
  });
  return accounts;
}

async function load(): Promise<Record<string, MockAccount>> {
  const stored = await readJson<Record<string, MockAccount>>(ACCOUNTS_KEY);
  if (stored) {
    // Accounts saved before hashing still hold the plain password: hash it once and drop it.
    const plain = Object.keys(stored).filter((k) => typeof stored[k].password === 'string');
    if (plain.length) {
      plain.forEach((k) => (stored[k] = withPassword(stored[k].user, stored[k].password!)));
      await writeJson(ACCOUNTS_KEY, stored);
    }
    return stored;
  }
  const seeded = seed();
  await writeJson(ACCOUNTS_KEY, seeded);
  return seeded;
}

async function save(accounts: Record<string, MockAccount>) {
  await writeJson(ACCOUNTS_KEY, accounts);
}

function issue(user: User): AuthSession {
  const stamp = Date.now().toString(36);
  return { accessToken: `mock.${user.id}.${stamp}`, refreshToken: `mockr.${user.id}.${stamp}`, user };
}

function recentFailures(email: string): number[] {
  const cutoff = Date.now() - LOGIN_WINDOW_MS;
  const list = (failedAttempts.get(email) ?? []).filter((t) => t > cutoff);
  failedAttempts.set(email, list);
  return list;
}

export const mockAuth: AuthApi = {
  async register(input) {
    await delay();
    const email = norm(input.email);
    const checks: [string, ReturnType<typeof validateEmail>][] = [
      ['name', validateName(input.name)],
      ['email', validateEmail(email)],
      ['password', validatePassword(input.password)],
    ];
    for (const [field, code] of checks) {
      if (code) throw new ApiError('validation', validationMessages[code], { field, validation: code });
    }
    // Sign-up never creates an admin, whatever role the request carries. The type already
    // excludes it, but types are gone at runtime, so the check stays. Admin accounts are
    // made by the system, not by the person signing up.
    if ((input.role as UserRole) === 'admin') {
      throw new ApiError('validation', 'Choose how you will use SignSync.', { field: 'role' });
    }

    // Optional phone (SRS 3.2.1): one account per number, stored in one format.
    let phone: string | undefined;
    if (input.phone?.trim()) {
      phone = normalizePhone(input.phone) ?? undefined;
      if (!phone) throw new ApiError('validation', validationMessages.phone_invalid, { field: 'phone', validation: 'phone_invalid' });
    }

    const accounts = await load();
    if (accounts[email]) {
      throw new ApiError('email_taken', 'An account with this email address already exists.', { field: 'email' });
    }
    if (phone && Object.values(accounts).some((a) => a.user.phone === phone)) {
      throw new ApiError('validation', validationMessages.phone_taken, { field: 'phone', validation: 'phone_taken' });
    }
    const user: User = {
      id: `usr_${Date.now().toString(36)}`,
      name: input.name.trim(),
      email,
      ...(phone ? { phone } : {}),
      role: input.role,
      createdAt: new Date().toISOString().slice(0, 10),
    };
    accounts[email] = withPassword(user, input.password);
    await save(accounts);
    await seedPreferences(user.id, input.role, input.outputLanguage);
    await writeAudit(user.id, 'user_signup', 'users', user.id, { email, role: user.role });
    return issue(user);
  },

  // Signs in with an email address or a phone number (SRS 3.2.1).
  async login(rawIdentifier, password, requiredRole) {
    await delay();
    const accounts = await load();
    const phone = isEmailIdentifier(rawIdentifier) ? null : normalizePhone(rawIdentifier);
    const byPhone = phone ? Object.entries(accounts).find(([, a]) => a.user.phone === phone)?.[0] : undefined;
    // Accounts are keyed by email; a phone number is looked up to its account's email.
    const email = byPhone ?? (phone ? phone : norm(rawIdentifier));
    // SRS EUC5 special requirement 2: 5 tries per 15 minutes per account, whichever way it is named.
    const failures = recentFailures(email);
    // The audit log names the account when there is one, otherwise what was typed.
    const actor = accounts[email]?.user.id ?? email;
    if (failures.length >= LOGIN_MAX_ATTEMPTS) {
      await writeAudit(actor, 'login_blocked', 'users', email, { email });
      const retryAfterSec = Math.ceil((failures[0] + LOGIN_WINDOW_MS - Date.now()) / 1000);
      throw new ApiError('rate_limited', `Too many unsuccessful attempts. Please try again in ${Math.ceil(retryAfterSec / 60)} minutes.`, {
        retryAfterSec,
        attemptsLeft: 0,
      });
    }

    const account = accounts[email];
    if (!account || !samePassword(password, account.salt, account.passwordHash)) {
      failures.push(Date.now());
      const attemptsLeft = LOGIN_MAX_ATTEMPTS - failures.length;
      await writeAudit(actor, attemptsLeft > 0 ? 'login_failed' : 'login_locked', 'users', email, {
        email,
        attemptsLeft,
        knownAccount: !!account,
      });
      throw new ApiError(
        'invalid_credentials',
        attemptsLeft > 0
          ? `The email or password you entered is incorrect. You have ${attemptsLeft} ${attemptsLeft === 1 ? 'attempt' : 'attempts'} remaining.`
          : 'The email or password you entered is incorrect. For your security, sign-in is paused for 15 minutes.',
        { attemptsLeft }
      );
    }
    failedAttempts.delete(email);
    // "Sign in as admin" with a non-admin account: right password, but no session, and the
    // attempt is a security event (SRS EUC4 exception 2).
    if (requiredRole && account.user.role !== requiredRole) {
      await writeAudit(account.user.id, 'access_denied', 'admin', '', { email });
      throw new ApiError('forbidden', `This account does not have the ${requiredRole} role.`);
    }
    // The other way round: an administrator account signs in only through "Sign in as admin",
    // never through the normal sign-in, and gets no session there.
    if (!requiredRole && account.user.role === 'admin') {
      throw new ApiError('forbidden', 'Administrator accounts sign in with Sign in as admin.', { validation: 'use_admin_signin' });
    }
    await writeAudit(account.user.id, 'user_login', 'users', account.user.id, { email });
    return issue(await withAvatar(account.user));
  },

  async me(accessToken) {
    await delay(150);
    const userId = userIdFromToken(accessToken);
    const account = Object.values(await load()).find((a) => a.user.id === userId);
    if (!account) throw new ApiError('unauthorized', 'Your session has expired. Please sign in again.');
    return withAvatar(account.user);
  },

  async updateProfile(accessToken, input) {
    await delay();
    const userId = userIdFromToken(accessToken);
    const email = norm(input.email);
    const checks: [string, ReturnType<typeof validateEmail>][] = [
      ['name', validateName(input.name)],
      ['email', validateEmail(email)],
    ];
    for (const [field, code] of checks) {
      if (code) throw new ApiError('validation', validationMessages[code], { field, validation: code });
    }

    const accounts = await load();
    const oldEmail = Object.keys(accounts).find((k) => accounts[k].user.id === userId);
    if (!oldEmail) throw new ApiError('unauthorized', 'Your session has expired. Please sign in again.');
    if (email !== oldEmail && accounts[email]) {
      throw new ApiError('email_taken', 'An account with this email address already exists.', { field: 'email' });
    }
    // Accounts are keyed by email, so a new email moves the record.
    const account = accounts[oldEmail];
    // The email is how the account signs in: changing it needs the current password.
    if (email !== oldEmail) {
      if (!input.currentPassword) {
        throw new ApiError('validation', validationMessages.current_password_required, { field: 'currentPassword', validation: 'current_password_required' });
      }
      if (!samePassword(input.currentPassword, account.salt, account.passwordHash)) {
        throw new ApiError('validation', validationMessages.current_password_wrong, { field: 'currentPassword', validation: 'current_password_wrong' });
      }
    }
    const change = {
      email,
      oldEmail: email !== oldEmail ? oldEmail : undefined,
      nameChanged: input.name.trim() !== account.user.name,
      photoChanged: input.avatarUrl !== undefined,
    };
    delete accounts[oldEmail];
    account.user = { ...account.user, name: input.name.trim(), email };
    accounts[email] = account;
    await save(accounts);

    if (input.avatarUrl) await writeJson(avatarKey(userId), input.avatarUrl);
    else if (input.avatarUrl === null) await AsyncStorage.removeItem(avatarKey(userId));
    await writeAudit(userId, 'profile_update', 'users', userId, change);
    return withAvatar(account.user);
  },

  async logout(accessToken) {
    await delay(100);
    try {
      const userId = userIdFromToken(accessToken);
      await writeAudit(userId, 'user_logout', 'users', userId);
    } catch {
      // A token that is no longer valid has nobody to log.
    }
  },
};
