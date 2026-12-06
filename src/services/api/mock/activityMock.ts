// Mock user-activity adapter: accounts and sign-ins from this device's mock store. Signs are
// logged on the device without a user, so they are not counted per user here (signs: null).
import { User } from '../../../types';
import { USER_EVENTS_LIMIT, UserActivityApi } from '../admin';
import { ApiError, UserEvent, UserEventAction } from '../types';
import { ACCOUNTS_KEY, AUDIT_KEY, delay, readJson, roleOfUser, StoredAudit, userIdFromToken } from './store';

const ACCOUNT_ACTIONS = new Set<string>(['user_signup', 'user_login', 'user_logout', 'profile_update']);

async function requireAdmin(token: string) {
  if ((await roleOfUser(userIdFromToken(token))) !== 'admin') {
    throw new ApiError('forbidden', 'Only administrators can open this.');
  }
}

const latest = (entries: StoredAudit[], action: string) => entries.find((e) => e.action === action)?.at ?? null;

export const mockActivity: UserActivityApi = {
  async list(token) {
    await delay(250);
    await requireAdmin(token);
    const accounts = (await readJson<Record<string, { user: User }>>(ACCOUNTS_KEY)) ?? {};
    // The audit log is newest first.
    const log = (await readJson<StoredAudit[]>(AUDIT_KEY)) ?? [];
    // The list is for watching users, so administrator accounts are left out.
    return Object.values(accounts)
      .filter(({ user }) => user.role !== 'admin')
      .map(({ user }) => {
        const mine = log.filter((e) => e.actorId === user.id);
        return {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          createdAt: user.createdAt,
          logins: mine.filter((e) => e.action === 'user_login').length,
          lastLoginAt: latest(mine, 'user_login'),
          lastLogoutAt: latest(mine, 'user_logout'),
          signs: null,
          lastSignAt: null,
        };
      })
      .sort((a, b) => (b.lastLoginAt ?? '').localeCompare(a.lastLoginAt ?? ''));
  },

  async events(token, userId) {
    await delay(200);
    await requireAdmin(token);
    const log = (await readJson<StoredAudit[]>(AUDIT_KEY)) ?? [];
    return log
      .filter((e) => e.actorId === userId && ACCOUNT_ACTIONS.has(e.action))
      .slice(0, USER_EVENTS_LIMIT)
      .map((e): UserEvent => ({ id: e.id, action: e.action as UserEventAction, at: e.at }));
  },
};
