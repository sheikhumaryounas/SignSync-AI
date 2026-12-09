// Shared helpers for mock adapters: per-user JSON stored in AsyncStorage, plus the
// token → user lookup the backend will do from the JWT.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { UserRole } from '../../../types';
import { supabase } from '../../supabase/client';
import { ApiError } from '../types';

export const ACCOUNTS_KEY = 'signsync.mock.accounts.v1';
// v2: v1 held made-up example signs and is no longer read.
export const VOCAB_KEY = 'signsync.mock.vocabulary.v2';

/**
 * Ids of signs an admin retired. SRS EUC9 rule 2: retired signs stop being recognised straight
 * away, so recognition drops them. Mock: read from this device; the backend will do it server-side.
 */
export async function retiredSignIds(): Promise<Set<string>> {
  try {
    const list = (await readJson<{ id: string; status: string }[]>(VOCAB_KEY)) ?? [];
    return new Set(list.filter((v) => v.status === 'retired').map((v) => v.id));
  } catch {
    return new Set();
  }
}

export const delay = (ms = 350) => new Promise((r) => setTimeout(r, ms));

// Roles of accounts that live in Supabase, not in the mock accounts. The Supabase auth adapter
// records them at sign-in so the adapters still on mock data (preferences, admin) can look them up.
const externalRoles = new Map<string, UserRole>();
export function rememberRole(userId: string, role: UserRole) {
  externalRoles.set(userId, role);
}

// Reads the user id ("sub") from a Supabase JWT. Only used to key on-device data, never to trust
// a role: the signature is checked by Supabase, not here.
function subFromJwt(token: string): string | null {
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
    const sub = JSON.parse(atob(b64)).sub;
    return typeof sub === 'string' && sub ? sub : null;
  } catch {
    return null;
  }
}

export function userIdFromToken(accessToken: string): string {
  const [kind, userId] = accessToken.split('.');
  if (kind === 'mock' && userId) return userId;
  const sub = subFromJwt(accessToken);
  if (sub) return sub;
  throw new ApiError('unauthorized', 'Your session has ended. Sign in again.');
}

export async function readJson<T>(key: string): Promise<T | null> {
  const raw = await AsyncStorage.getItem(key);
  return raw ? (JSON.parse(raw) as T) : null;
}

export async function writeJson(key: string, value: unknown): Promise<void> {
  await AsyncStorage.setItem(key, JSON.stringify(value));
}

export async function roleOfUser(userId: string): Promise<UserRole> {
  const accounts = (await readJson<Record<string, { user: { id: string; role: UserRole } }>>(ACCOUNTS_KEY)) ?? {};
  const found = Object.values(accounts).find((a) => a.user.id === userId);
  if (!found && externalRoles.has(userId)) return externalRoles.get(userId)!;
  if (!found) throw new ApiError('unauthorized', 'Your session has ended. Sign in again.');
  return found.user.role;
}

export const newId = (prefix: string) => `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const SETTINGS_KEY = 'signsync.mock.settings.v1';

/**
 * The admin's confidence threshold, sent with every clip so the server judges answers against it.
 * Undefined until an admin sets one; the server then uses its own default. Mock: this device only.
 */
export async function recognitionThreshold(): Promise<number | undefined> {
  try {
    const s = await readJson<{ minConfidence?: number }>(SETTINGS_KEY);
    return typeof s?.minConfidence === 'number' ? s.minConfidence : undefined;
  } catch {
    return undefined;
  }
}

export const AUDIT_KEY = 'signsync.mock.audit.v1';

// history_corrupt: damaged history records were skipped (SRS EUC8 exception 2), an integrity incident.
export const SECURITY_ACTIONS = new Set(['access_denied', 'login_failed', 'login_locked', 'login_blocked', 'history_corrupt']);
export const USER_ACTIONS = new Set(['user_signup', 'user_login', 'user_logout', 'profile_update']);

// Retention. Security events and admin changes (SRS EUC9 rule 3) are kept for a year; dashboard
// views and user sign-ins, which happen far more often, for 90 days. Each group has its own cap,
// so a flood of views or sign-ins can never push a security event or a change out of the log.
const DAY_MS = 86400000;
const KEEP = {
  important: { days: 365, max: 1000 },
  routine: { days: 90, max: 2000 },
};
const isRoutine = (action: string) => action === 'metrics_view' || USER_ACTIONS.has(action);

function prune(log: StoredAudit[], now = Date.now()): StoredAudit[] {
  const count = { important: 0, routine: 0 };
  return log.filter((e) => {
    const group = isRoutine(e.action) ? 'routine' : 'important';
    if (now - Date.parse(e.at) > KEEP[group].days * DAY_MS) return false;
    return ++count[group] <= KEEP[group].max;
  });
}

export interface StoredAudit {
  id: string;
  /** User id, or the typed email for a failed sign-in to an account that does not exist. */
  actorId: string;
  action: string;
  entity: string;
  entityId: string;
  details?: Record<string, unknown>;
  at: string;
}

/**
 * Appends to the audit log the admin reads under Logs. Never stores a password. Never throws:
 * a failed log write must not break sign-in or an admin action.
 */
export async function writeAudit(actorId: string, action: string, entity: string, entityId: string, details?: Record<string, unknown>) {
  // Account events are already in account_events; the database logs vocabulary and settings
  // changes itself and ignores anything else it does not accept from the app.
  if (supabase && !USER_ACTIONS.has(action)) {
    supabase
      .rpc('log_event', { p_action: action, p_entity: entity, p_entity_id: entityId, p_details: details ?? {} })
      .then(undefined, () => undefined);
  }
  try {
    const log = (await readJson<StoredAudit[]>(AUDIT_KEY)) ?? [];
    log.unshift({ id: newId('aud'), actorId, action, entity, entityId, details, at: new Date().toISOString() });
    await writeJson(AUDIT_KEY, prune(log));
  } catch {
    // Logging is best effort.
  }
}
