import { AuthApi } from './auth';
import { HistoryApi } from './history';
import { PreferencesApi } from './preferences';
import { AuditApi, MetricsApi, SettingsApi, UserActivityApi, VocabularyApi } from './admin';
import { mockActivity } from './mock/activityMock';
import { supabaseActivity } from './supabase/activitySupabase';
import { mockAuth } from './mock/authMock';
import { mockHistory } from './mock/historyMock';
import { mockPreferences } from './mock/preferencesMock';
import { mockAudit, mockMetrics, mockSettings, mockVocabulary } from './mock/adminMock';
import { supabaseAuth } from './supabase/authSupabase';
import { supabaseHistory } from './supabase/historySupabase';
import { RoomsApi } from './rooms';
import { createMockRooms } from './mock/roomsMock';
import { supabaseRooms } from './supabase/roomsSupabase';
import { supabaseAudit, supabaseSettings, supabaseVocabulary } from './supabase/adminSupabase';
import { isSupabaseConfigured } from '../supabase/client';
import { ApiError } from './types';

/**
 * Hooks the auth layer sets once. onUnauthorized: any call found the session expired or revoked
 * (SRS EUC5 exception 2), so the user is signed out and asked to sign in again. onActivity: a call
 * succeeded, which counts as activity for the 24-hour inactivity rule (EUC5 rule 2).
 */
const hooks: { onUnauthorized?: () => void; onActivity?: () => void } = {};
export function setApiHooks(next: typeof hooks) {
  Object.assign(hooks, next);
}

// Wraps every method of an adapter with the hooks above; the adapters themselves do not change.
function guarded<T extends object>(adapter: T): T {
  const out = {} as T;
  for (const key of Object.keys(adapter) as (keyof T)[]) {
    const fn = adapter[key];
    if (typeof fn !== 'function') {
      out[key] = fn;
      continue;
    }
    out[key] = (async (...args: unknown[]) => {
      try {
        const result = await (fn as (...a: unknown[]) => Promise<unknown>).apply(adapter, args);
        hooks.onActivity?.();
        return result;
      } catch (e) {
        if (e instanceof ApiError && e.code === 'unauthorized') hooks.onUnauthorized?.();
        throw e;
      }
    }) as T[keyof T];
  }
  return out;
}

// Single entry point for data. Screens call `api.*` and never know which adapter is behind it.
// Phase D swaps each module from its mock adapter to the HTTP adapter one at a time.
// With .env set, accounts, history, Connect rooms, vocabulary, the threshold and the activity log use
// Supabase. Preferences and model metrics are still mock.
export const usingSupabase = isSupabaseConfigured;

const authAdapter = usingSupabase ? supabaseAuth : mockAuth;
const rooms = usingSupabase ? supabaseRooms : createMockRooms(async (token) => (await authAdapter.me(token)).name);

export const api: {
  auth: AuthApi;
  preferences: PreferencesApi;
  history: HistoryApi;
  vocabulary: VocabularyApi;
  metrics: MetricsApi;
  audit: AuditApi;
  settings: SettingsApi;
  userActivity: UserActivityApi;
  rooms: RoomsApi;
} = {
  auth: guarded(authAdapter),
  preferences: guarded(mockPreferences),
  history: guarded(usingSupabase ? supabaseHistory : mockHistory),
  vocabulary: guarded(usingSupabase ? supabaseVocabulary : mockVocabulary),
  metrics: guarded(mockMetrics),
  audit: guarded(usingSupabase ? supabaseAudit : mockAudit),
  settings: guarded(usingSupabase ? supabaseSettings : mockSettings),
  userActivity: guarded(usingSupabase ? supabaseActivity : mockActivity),
  // subscribe returns its stop function straight away, so it stays outside the async guard.
  rooms: { ...guarded(rooms), subscribe: rooms.subscribe, watchInvites: rooms.watchInvites },
};

export * from './types';
export { suggestEmail, validateEmail, validatePassword, validatePasswordConfirm, validateName, validatePhone, validateIdentifier, normalizePhone, isEmailIdentifier, passwordStrength, PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH, NAME_MAX_LENGTH, EMAIL_MAX_LENGTH } from './auth';
export type { ValidationCode } from './auth';
export { hasFeedbackChannel, defaultSettingsFor, sameSettings } from './preferences';
export { HISTORY_PAGE_SIZE } from './history';
export { codeFromQr, formatRoomCode, normalizeRoomCode, ROOM_CODE_LENGTH, roomQrText } from './rooms';
export { DEFAULT_MIN_CONFIDENCE, findDuplicate, LATENCY_BUDGET_MS, MIN_CONFIDENCE_RANGE, SAMPLE_MAX_BYTES, SAMPLE_MIME } from './admin';
