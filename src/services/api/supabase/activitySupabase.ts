// Supabase user-activity adapter for the admin Users screen. Reads account_events and
// sign_events, which hold no sign names, through the admin policies in supabase/schema.sql.
import { UserRole } from '../../../types';
import { USER_EVENTS_LIMIT, UserActivityApi } from '../admin';
import { ApiError, UserEvent, UserEventAction } from '../types';
import { db, requireSession, toApiError } from './authSupabase';

interface ActivityRow {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  created_at: string;
  logins: number;
  last_login_at: string | null;
  last_logout_at: string | null;
  signs: number;
  last_sign_at: string | null;
}

const ACCOUNT_ACTIONS: UserEventAction[] = ['user_signup', 'user_login', 'user_logout', 'profile_update'];

async function requireAdmin() {
  await requireSession();
  const { data, error } = await db().rpc('is_admin');
  if (error) throw toApiError(error);
  if (data !== true) throw new ApiError('forbidden', 'Only administrators can open this.');
}

export const supabaseActivity: UserActivityApi = {
  async list() {
    await requireAdmin();
    const { data, error } = await db().rpc('admin_user_activity');
    if (error) throw toApiError(error);
    // The list is for watching users, so administrator accounts are left out.
    return ((data ?? []) as ActivityRow[]).filter((r) => r.role !== 'admin').map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email,
      role: r.role,
      createdAt: r.created_at,
      logins: Number(r.logins),
      lastLoginAt: r.last_login_at,
      lastLogoutAt: r.last_logout_at,
      signs: Number(r.signs),
      lastSignAt: r.last_sign_at,
    }));
  },

  async events(_token, userId) {
    await requireAdmin();
    const [account, signs] = await Promise.all([
      db()
        .from('account_events')
        .select('id, action, created_at')
        .eq('user_id', userId)
        .in('action', ACCOUNT_ACTIONS)
        .order('created_at', { ascending: false })
        .limit(USER_EVENTS_LIMIT),
      db()
        .from('sign_events')
        .select('id, created_at')
        .eq('user_id', userId)
        .eq('accepted', true)
        .order('created_at', { ascending: false })
        .limit(USER_EVENTS_LIMIT),
    ]);
    if (account.error) throw toApiError(account.error);
    if (signs.error) throw toApiError(signs.error);
    const events: UserEvent[] = [
      ...(account.data ?? []).map((e: { id: number; action: UserEventAction; created_at: string }) => ({
        id: `a${e.id}`,
        action: e.action,
        at: e.created_at,
      })),
      ...(signs.data ?? []).map((s: { id: number; created_at: string }) => ({ id: `s${s.id}`, action: 'sign' as const, at: s.created_at })),
    ];
    return events.sort((a, b) => b.at.localeCompare(a.at)).slice(0, USER_EVENTS_LIMIT);
  },
};
