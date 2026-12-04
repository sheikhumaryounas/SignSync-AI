// Mock admin adapters for EUC9 (vocabulary & dataset) and EUC4 (monitoring). The data is real:
// the vocabulary is the 20 signs the deployed model recognises, the test results come from
// SignSync_Report.pdf and are then kept up to date by admins, and latency, usage and flags come
// from the recognitions this device has made (services/recognition/recognitionLog.ts).
import { checkEvaluation, findDuplicate, MetricsApi, SAMPLE_MAX_BYTES, SAMPLE_MIME, VocabularyApi } from '../admin';
import {
  ApiError,
  DatasetSample,
  EvaluationResults,
  FlaggedLog,
  GestureType,
  MetricsSummary,
  ModelVersion,
  VocabCategory,
  VocabEntry,
  VocabInput,
} from '../types';
import { ASL_SIGNS } from '../../recognition/aslSigns';
import { readRecognitionLog, RecognitionLogEntry } from '../../recognition/recognitionLog';
import { ACCOUNTS_KEY, delay, newId, readJson, roleOfUser, userIdFromToken, VOCAB_KEY, writeJson } from './store';
import { REPORT_RESULTS, REPORT_VERSION } from './reportSeed';

// v2 keys: v1 held made-up example data and is no longer read.
const SAMPLES_KEY = 'signsync.mock.samples.v2';
const EVAL_KEY = 'signsync.mock.evaluations.v1';
const RESOLVED_KEY = 'signsync.mock.flagsResolved.v1';
const AUDIT_KEY = 'signsync.mock.audit.v1';

async function requireAdmin(token: string): Promise<string> {
  const uid = userIdFromToken(token);
  if ((await roleOfUser(uid)) !== 'admin') {
    await audit(uid, 'access_denied', 'admin', '');
    throw new ApiError('forbidden', 'Only administrators can open this.');
  }
  return uid;
}

// EUC9 business rule 3: every change records who made it and when.
async function audit(actorId: string, action: string, entity: string, entityId: string, details?: object) {
  const log = (await readJson<object[]>(AUDIT_KEY)) ?? [];
  log.unshift({ id: newId('aud'), actorId, action, entity, entityId, details, at: new Date().toISOString() });
  await writeJson(AUDIT_KEY, log.slice(0, 500));
}

async function nameOf(uid: string): Promise<string> {
  const accounts = (await readJson<Record<string, { user: { id: string; name: string } }>>(ACCOUNTS_KEY)) ?? {};
  return Object.values(accounts).find((a) => a.user.id === uid)?.user.name ?? 'Admin';
}

// ---------- Vocabulary ----------

// The 20 signs of the deployed model. Clip counts start at 0: they count the reference clips
// admins add here, not the Kaggle recordings the model was trained on.
async function loadVocab(): Promise<VocabEntry[]> {
  const stored = await readJson<VocabEntry[]>(VOCAB_KEY);
  if (stored) return stored;
  const now = new Date().toISOString();
  const seeded: VocabEntry[] = ASL_SIGNS.map((s) => ({
    id: s.id,
    nameEn: s.signNameEnglish,
    nameUr: s.signNameUrdu,
    category: s.category as VocabCategory,
    gestureType: (s.gestureType === 'body_movement' ? 'body' : s.gestureType) as GestureType,
    status: 'active',
    clipCount: 0,
    updatedAt: now,
  }));
  await writeJson(VOCAB_KEY, seeded);
  return seeded;
}

function validateInput(input: VocabInput) {
  if (!input.nameEn.trim()) throw new ApiError('validation', 'Enter the English name.', { field: 'nameEn', validation: 'sign_name_required' });
  if (!input.nameUr.trim()) throw new ApiError('validation', 'Enter the Urdu name.', { field: 'nameUr', validation: 'sign_urdu_required' });
}

export const mockVocabulary: VocabularyApi = {
  async list(token) {
    await delay(250);
    await requireAdmin(token);
    return (await loadVocab()).sort((a, b) => a.nameEn.localeCompare(b.nameEn));
  },

  async create(token, input) {
    await delay();
    const uid = await requireAdmin(token);
    validateInput(input);
    const list = await loadVocab();
    // EUC9 alt-flow 4.1: duplicates are blocked and the existing sign is named.
    const dup = findDuplicate(list, input.nameEn);
    if (dup) throw new ApiError('duplicate', `"${dup.nameEn}" already exists.`, { field: 'nameEn', validation: dup.id });
    const entry: VocabEntry = { ...input, nameEn: input.nameEn.trim(), nameUr: input.nameUr.trim(), id: newId('voc'), status: 'training', clipCount: 0, updatedAt: new Date().toISOString() };
    await writeJson(VOCAB_KEY, [...list, entry]);
    await audit(uid, 'vocab_create', 'gesture_vocabulary', entry.id, { nameEn: entry.nameEn });
    return entry;
  },

  async update(token, id, input) {
    await delay();
    const uid = await requireAdmin(token);
    validateInput(input);
    const list = await loadVocab();
    const dup = findDuplicate(list, input.nameEn, id);
    if (dup) throw new ApiError('duplicate', `"${dup.nameEn}" already exists.`, { field: 'nameEn', validation: dup.id });
    const current = list.find((v) => v.id === id);
    if (!current) throw new ApiError('not_found', 'This sign no longer exists.');
    const updated = { ...current, ...input, nameEn: input.nameEn.trim(), nameUr: input.nameUr.trim(), updatedAt: new Date().toISOString() };
    await writeJson(VOCAB_KEY, list.map((v) => (v.id === id ? updated : v)));
    await audit(uid, 'vocab_update', 'gesture_vocabulary', id, input);
    return updated;
  },

  async setStatus(token, id, status) {
    await delay();
    const uid = await requireAdmin(token);
    const list = await loadVocab();
    const current = list.find((v) => v.id === id);
    if (!current) throw new ApiError('not_found', 'This sign no longer exists.');
    // Retiring never deletes: the sign and its clips stay for audit and can be restored.
    const updated = { ...current, status, updatedAt: new Date().toISOString() };
    await writeJson(VOCAB_KEY, list.map((v) => (v.id === id ? updated : v)));
    await audit(uid, `vocab_${status}`, 'gesture_vocabulary', id);
    return updated;
  },

  async listSamples(token, id) {
    await delay(200);
    await requireAdmin(token);
    return ((await readJson<DatasetSample[]>(SAMPLES_KEY)) ?? []).filter((s) => s.vocabId === id);
  },

  async addSample(token, id, sample) {
    await delay(500);
    const uid = await requireAdmin(token);
    // EUC9 exception 2 and special requirement 1.
    if (sample.mimeType !== SAMPLE_MIME && !sample.fileName.toLowerCase().endsWith('.mp4')) {
      throw new ApiError('validation', 'Reference clips must be MP4 videos.', { field: 'sample', validation: 'sample_format' });
    }
    if (sample.sizeBytes > SAMPLE_MAX_BYTES) {
      throw new ApiError('validation', 'Each clip can be at most 50 MB.', { field: 'sample', validation: 'sample_size' });
    }
    // SRS 1.5.6: clips from people need recorded consent.
    if (sample.source === 'project' && !sample.consentRecorded) {
      throw new ApiError('validation', 'Record signer consent before adding project clips.', { field: 'consent', validation: 'sample_consent' });
    }
    const saved: DatasetSample = { ...sample, id: newId('smp'), vocabId: id, uploadedAt: new Date().toISOString() };
    await writeJson(SAMPLES_KEY, [...((await readJson<DatasetSample[]>(SAMPLES_KEY)) ?? []), saved]);
    const list = await loadVocab();
    await writeJson(VOCAB_KEY, list.map((v) => (v.id === id ? { ...v, clipCount: v.clipCount + 1, updatedAt: saved.uploadedAt } : v)));
    await audit(uid, 'sample_add', 'dataset_samples', saved.id, { vocabId: id, fileName: sample.fileName });
    return saved;
  },
};

// ---------- Metrics ----------

interface EvalStore {
  /** Newest first. */
  versions: ModelVersion[];
  results: Record<string, EvaluationResults>;
}

async function loadEvals(): Promise<EvalStore> {
  const stored = await readJson<EvalStore>(EVAL_KEY);
  if (stored) return stored;
  const seeded: EvalStore = {
    versions: [REPORT_VERSION],
    results: { [REPORT_VERSION.id]: { ...REPORT_RESULTS, updatedAt: '2026-11-18T00:00:00.000Z', updatedBy: 'SignSync_Report.pdf' } },
  };
  await writeJson(EVAL_KEY, seeded);
  return seeded;
}

const DAY_MS = 86400000;
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

async function recentRecognitions(days?: number): Promise<RecognitionLogEntry[]> {
  const log = await readRecognitionLog();
  if (!days) return log;
  const since = Date.now() - days * DAY_MS;
  return log.filter((r) => Date.parse(r.at) >= since);
}

export const mockMetrics: MetricsApi = {
  async versions(token) {
    await delay(150);
    await requireAdmin(token);
    return (await loadEvals()).versions;
  },

  async summary(token, versionId, days) {
    await delay(300);
    const uid = await requireAdmin(token);
    const store = await loadEvals();
    const version = store.versions.find((v) => v.id === versionId);
    const results = store.results[versionId];
    if (!version || !results) throw new ApiError('not_found', 'Unknown model version.');

    // Latency, inference time and usage: real recognitions on this device in the chosen period.
    const recent = await recentRecognitions(days);
    const avg = (pick: (r: RecognitionLogEntry) => number | undefined) => {
      const xs = recent.map(pick).filter((x): x is number => typeof x === 'number');
      return xs.length ? mean(xs) : 0;
    };
    let latency: MetricsSummary['latency'] = null;
    if (recent.length) {
      const totalMs = avg((r) => r.totalMs);
      const serverMs = avg((r) => r.serverMs);
      const inferenceMs = avg((r) => r.inferenceMs);
      // Older servers only sent their total; then the whole server time counts as landmarks.
      const landmarkMs = avg((r) => r.landmarkMs ?? (r.serverMs !== undefined ? r.serverMs - (r.inferenceMs ?? 0) : undefined));
      latency = {
        totalMs: Math.round(totalMs),
        networkMs: Math.max(0, Math.round(totalMs - serverMs)),
        landmarkMs: Math.round(landmarkMs),
        inferenceMs: Math.round(inferenceMs * 10) / 10,
      };
    }
    const models = [...new Set(recent.map((r) => r.model).filter((m): m is string => !!m))];

    // EUC4 post-condition 2: every dashboard view is logged.
    await audit(uid, 'metrics_view', 'ai_model_versions', versionId, { days });
    return {
      version,
      days,
      results,
      accuracy: results.accuracy,
      precision: results.precision,
      recall: results.recall,
      f1: results.f1,
      perClass: results.perSign.map((s) => ({ sign: s.sign, accuracy: s.recall })),
      latency,
      sessions: recent.length,
      models,
      computedAt: new Date().toISOString(),
    };
  },

  // Real recognitions the server judged unreliable, so the signer was asked to sign again.
  // SRS EUC4 step 6: the date range filters these too.
  async flagged(token, days) {
    await delay(200);
    await requireAdmin(token);
    const resolved = new Set((await readJson<string[]>(RESOLVED_KEY)) ?? []);
    return (await recentRecognitions(days))
      .filter((r) => !r.accepted)
      .map((r) => ({
        id: r.id,
        sessionRef: r.id.slice(-4).toUpperCase(),
        predictedSign: r.label,
        confidence: r.confidence,
        createdAt: r.at,
        resolved: resolved.has(r.id),
      }));
  },

  async resolveFlag(token, id) {
    await delay(200);
    const uid = await requireAdmin(token);
    const resolved = (await readJson<string[]>(RESOLVED_KEY)) ?? [];
    if (!resolved.includes(id)) await writeJson(RESOLVED_KEY, [...resolved, id]);
    await audit(uid, 'flag_resolve', 'performance_logs', id);
  },

  async publishResults(token, input, versionId) {
    await delay();
    const uid = await requireAdmin(token);
    const bad = checkEvaluation(input);
    if (bad) throw new ApiError('validation', `Check the value of ${bad}.`, { field: bad, validation: 'results_invalid' });

    const store = await loadEvals();
    const name = input.version.trim();
    const clash = store.versions.find((v) => v.id !== versionId && v.version.toLowerCase() === name.toLowerCase());
    if (clash) throw new ApiError('duplicate', `"${clash.version}" already exists.`, { field: 'version', validation: clash.id });

    const { version: _v, releasedAt, ...figures } = input;
    const results: EvaluationResults = { ...figures, updatedAt: new Date().toISOString(), updatedBy: await nameOf(uid) };

    let saved: ModelVersion;
    if (versionId) {
      const current = store.versions.find((v) => v.id === versionId);
      if (!current) throw new ApiError('not_found', 'Unknown model version.');
      saved = { ...current, version: name, releasedAt };
      store.versions = store.versions.map((v) => (v.id === versionId ? saved : v));
    } else {
      // The new results become production; the previous production version is kept for comparison.
      saved = { id: newId('mv'), version: name, status: 'production', releasedAt };
      store.versions = [saved, ...store.versions.map((v) => (v.status === 'production' ? { ...v, status: 'deprecated' as const } : v))];
    }
    store.results[saved.id] = results;
    await writeJson(EVAL_KEY, store);
    await audit(uid, versionId ? 'results_update' : 'results_publish', 'evaluation_runs', saved.id, { version: name, accuracy: input.accuracy });
    return saved;
  },
};
