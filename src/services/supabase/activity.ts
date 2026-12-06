import { supabase } from './client';

/**
 * Records that the signed-in user made a sign, for the admin's per-user sign count. Only the user,
 * the time and whether it was accepted are stored: never which sign it was (SRS EUC5, EUC8 rule 1).
 * Does nothing without Supabase or without a session. Never throws: recognition must not break.
 */
export async function recordSignEvent(accepted: boolean): Promise<void> {
  if (!supabase) return;
  try {
    const { data } = await supabase.auth.getSession();
    if (!data.session) return;
    await supabase.from('sign_events').insert({ accepted });
  } catch {
    // Best effort.
  }
}
