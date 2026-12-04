// A record of every sign the recognition server answered on this device. The admin metrics read
// it for real latency, usage counts and low-confidence flags. No video or image is kept, only
// the model's answer and how long it took. It records no user: admins see aggregated figures only
// (SRS EUC4 rule 1), and a user's signs stay private to them (EUC5, EUC8 rule 1, 2.5.5).
// Moves to the backend's performance_logs table in D5.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { writeAudit } from '../api/mock/store';

const KEY = 'signsync.recognitions.v1';
const MAX_ENTRIES = 1000;
// The dashboard's longest date range is 90 days, so older entries are not needed.
const KEEP_MS = 90 * 86400000;

export interface RecognitionLogEntry {
  id: string;
  at: string;
  /** Model class name of the best answer, for example "thankyou". */
  label: string;
  confidence: number;
  /** False when the server judged the answer unreliable and the app asked to sign again. */
  accepted: boolean;
  /** Time on the server: landmark extraction plus the model. Missing from older servers. */
  serverMs?: number;
  /** Part of serverMs: MediaPipe landmark extraction. */
  landmarkMs?: number;
  /** Part of serverMs: the recognition model alone (SRS "inference time"). */
  inferenceMs?: number;
  /** Model that answered, for example "asl20_conformer_face" (SRS EUC4 business rule 2). */
  model?: string;
  /** From the start of the upload to the answer, as the signer waits for it. */
  totalMs: number;
}

export async function readRecognitionLog(): Promise<RecognitionLogEntry[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as RecognitionLogEntry[]) : [];
  } catch {
    return [];
  }
}

/** Never throws: a failed write must not break recognition for the signer. */
export async function logRecognition(entry: Omit<RecognitionLogEntry, 'id' | 'at'>): Promise<void> {
  try {
    const at = new Date().toISOString();
    const id = `rcg_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const list = await readRecognitionLog();
    // Entries from before recognitions became anonymous may carry a userId: drop it on the way.
    const kept = list
      .filter((e) => Date.now() - Date.parse(e.at) <= KEEP_MS)
      .map(({ userId: _drop, ...e }: RecognitionLogEntry & { userId?: string }) => e);
    await AsyncStorage.setItem(KEY, JSON.stringify([{ ...entry, id, at }, ...kept].slice(0, MAX_ENTRIES)));
  } catch {
    // Logging is best effort.
  }
}

/** After this many signs in a row are not accepted, the app suggests checking the lighting. */
export const FAILURES_BEFORE_HELP = 3;

/**
 * SRS EUC3 exception 2: repeated failures (3 attempts) are logged and the user is told to check
 * the lighting. Logged without any user, like every recognition.
 */
export function logRepeatedFailures(where: 'sign_to_text' | 'conversation'): void {
  writeAudit('', 'repeated_failures', 'recognition', where, { attempts: FAILURES_BEFORE_HELP });
}
