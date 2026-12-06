import {
  AuditEntry,
  SystemSettings,
  DatasetSample,
  EvaluationInput,
  FlaggedLog,
  MetricsSummary,
  ModelVersion,
  NewSample,
  UserActivity,
  UserEvent,
  VocabEntry,
  VocabInput,
  VocabStatus,
} from './types';

// Contracts for EUC9 (vocabulary & dataset) and EUC4 (monitoring). Admin role only:
// every call rejects with code 'forbidden' for other users (TC-ADM-05). Mock now, HTTP in D4/D5.
export interface VocabularyApi {
  list(accessToken: string): Promise<VocabEntry[]>;
  create(accessToken: string, input: VocabInput): Promise<VocabEntry>;
  update(accessToken: string, id: string, input: VocabInput): Promise<VocabEntry>;
  setStatus(accessToken: string, id: string, status: VocabStatus): Promise<VocabEntry>;
  /** Queues an active sign for the next training run (SRS EUC9 step 5) without taking it out of use. */
  queueForTraining(accessToken: string, id: string): Promise<VocabEntry>;
  listSamples(accessToken: string, id: string): Promise<DatasetSample[]>;
  addSample(accessToken: string, id: string, sample: NewSample): Promise<DatasetSample>;
}

export interface MetricsApi {
  versions(accessToken: string): Promise<ModelVersion[]>;
  /**
   * audit (default true): log this as a dashboard view (SRS EUC4 post-condition 2). Pass false
   * for figures loaded only as a baseline or to prefill a form, which are not views.
   * visitId: one id per opening of the screen. Every opening is logged; reloads inside the same
   * opening (refresh, pull down, another date range) are not logged again.
   */
  summary(accessToken: string, versionId: string, days: number, options?: { audit?: boolean; visitId?: string }): Promise<MetricsSummary>;
  /** Low-confidence results; with days, only those from the last `days` days. */
  flagged(accessToken: string, days?: number): Promise<FlaggedLog[]>;
  resolveFlag(accessToken: string, id: string): Promise<void>;
  /**
   * Publishes test results. Without versionId it adds a new version, which becomes production
   * and moves the old production version to deprecated. With versionId it corrects that version.
   */
  publishResults(accessToken: string, input: EvaluationInput, versionId?: string): Promise<ModelVersion>;
}

// SRS EUC3 special requirement 2: the confidence threshold is tunable by the administrator.
// The server's own default is 50%; outside 30–95% the server ignores the value.
export const DEFAULT_MIN_CONFIDENCE = 0.5;
export const MIN_CONFIDENCE_RANGE = { min: 0.3, max: 0.95, step: 0.05 };

// Admin role only.
export interface SettingsApi {
  get(accessToken: string): Promise<SystemSettings>;
  /** Throws 'validation' outside MIN_CONFIDENCE_RANGE. The change is audit-logged. */
  update(accessToken: string, settings: Pick<SystemSettings, 'minConfidence'>): Promise<SystemSettings>;
}

// Admin role only. Newest first.
export interface AuditApi {
  list(accessToken: string): Promise<AuditEntry[]>;
}

/**
 * Admin role only: every non-admin account with its sign-in, sign-out and sign counts, and one account's
 * recent history. Which sign a user made is never available here (SRS EUC5, EUC8 rule 1).
 */
export interface UserActivityApi {
  list(accessToken: string): Promise<UserActivity[]>;
  /** Newest first, at most USER_EVENTS_LIMIT. */
  events(accessToken: string, userId: string): Promise<UserEvent[]>;
}

export const USER_EVENTS_LIMIT = 50;

/** Fractions 0–1: the inputs take percentages, the store keeps fractions. */
export function checkEvaluation(input: EvaluationInput): string | null {
  const frac = (x: number | undefined) => x === undefined || (Number.isFinite(x) && x >= 0 && x <= 1);
  if (!input.version.trim()) return 'version';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.releasedAt) || Number.isNaN(Date.parse(input.releasedAt))) return 'releasedAt';
  for (const k of ['accuracy', 'precision', 'recall', 'f1', 'trainAccuracy', 'valAccuracy', 'stressAccuracy'] as const) {
    if (!frac(input[k])) return k;
  }
  if (!Number.isInteger(input.testRecordings) || input.testRecordings < 1) return 'testRecordings';
  if (!Number.isInteger(input.testSigners) || input.testSigners < 1) return 'testSigners';
  for (const s of input.perSign) {
    if (![s.precision, s.recall, s.f1].every((x) => frac(x)) || !Number.isInteger(s.recordings) || s.recordings < 0) return `sign:${s.sign}`;
  }
  return null;
}

// EUC9 special requirement 1: reference clips are MP4, at most 50 MB each.
export const SAMPLE_MAX_BYTES = 50 * 1024 * 1024;
export const SAMPLE_MIME = 'video/mp4';

// SRS 3.3.1: capture to displayed text within 3 seconds.
export const LATENCY_BUDGET_MS = 3000;

export function normalizeSignName(name: string) {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function findDuplicate(list: VocabEntry[], nameEn: string, exceptId?: string) {
  const n = normalizeSignName(nameEn);
  return list.find((v) => v.id !== exceptId && normalizeSignName(v.nameEn) === n);
}
