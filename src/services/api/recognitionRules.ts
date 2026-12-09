// What recognition has to obey: the admin's confidence threshold (SRS EUC3) and the signs they
// retired (EUC9 rule 2). With Supabase these come from the database, so they apply on every phone;
// the last answer is kept for when it cannot be reached. Without Supabase, this device's mock data.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { isSupabaseConfigured, supabase } from '../supabase/client';
import * as mock from './mock/store';

interface Rules {
  minConfidence?: number;
  retired: string[];
}

const CACHE_KEY = 'signsync.recognitionRules.v1';
// A signer is waiting for the answer: rules this fresh are used as they are, and a slow
// database is given up on.
const FRESH_MS = 30000;
const WAIT_MS = 2500;

let latest: { rules: Rules; at: number } | null = null;

async function fetchRules(): Promise<Rules> {
  const [settings, vocab] = await Promise.all([
    supabase!.from('system_settings').select('min_confidence').maybeSingle<{ min_confidence: number }>(),
    supabase!.from('gesture_vocabulary').select('id').eq('status', 'retired'),
  ]);
  if (settings.error) throw settings.error;
  if (vocab.error) throw vocab.error;
  return {
    minConfidence: settings.data ? Math.round(settings.data.min_confidence * 100) / 100 : undefined,
    retired: (vocab.data ?? []).map((v: { id: string }) => v.id),
  };
}

async function rules(): Promise<Rules> {
  if (latest && Date.now() - latest.at < FRESH_MS) return latest.rules;
  try {
    const fetched = await Promise.race([
      fetchRules(),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), WAIT_MS)),
    ]);
    latest = { rules: fetched, at: Date.now() };
    AsyncStorage.setItem(CACHE_KEY, JSON.stringify(fetched)).catch(() => undefined);
    return fetched;
  } catch {
    if (latest) return latest.rules;
    const saved = await AsyncStorage.getItem(CACHE_KEY).catch(() => null);
    return saved ? (JSON.parse(saved) as Rules) : { retired: [] };
  }
}

/** Undefined until an admin sets one; the server then uses its own default. */
export async function recognitionThreshold(): Promise<number | undefined> {
  return isSupabaseConfigured ? (await rules()).minConfidence : mock.recognitionThreshold();
}

export async function retiredSignIds(): Promise<Set<string>> {
  return isSupabaseConfigured ? new Set((await rules()).retired) : mock.retiredSignIds();
}
