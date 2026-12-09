// Supabase adapters for the admin's vocabulary and dataset (EUC9), confidence threshold (EUC3) and
// activity log: tables gesture_vocabulary, dataset_samples, system_settings and audit_log in
// supabase/schema.sql. Row level security lets only administrators write; database triggers log
// each change, so this file never writes the log for them.
import {
  AuditApi,
  DEFAULT_MIN_CONFIDENCE,
  findDuplicate,
  MIN_CONFIDENCE_RANGE,
  SAMPLE_MAX_BYTES,
  SAMPLE_MIME,
  SettingsApi,
  VocabularyApi,
} from '../admin';
import {
  ApiError,
  AuditCategory,
  AuditEntry,
  DatasetSample,
  SystemSettings,
  VocabEntry,
  VocabInput,
} from '../types';
import { readRecognitionLog } from '../../recognition/recognitionLog';
import { SECURITY_ACTIONS, USER_ACTIONS } from '../mock/store';
import { mockMetrics } from '../mock/adminMock';
import { db, requireSession, toApiError } from './authSupabase';

async function requireAdmin() {
  await requireSession();
  const { data, error } = await db().rpc('is_admin');
  if (error) throw toApiError(error);
  if (data !== true) throw new ApiError('forbidden', 'Only administrators can open this.');
}

// ---------- Vocabulary ----------

interface VocabRow {
  id: string;
  name_en: string;
  name_ur: string;
  category: VocabEntry['category'];
  gesture_type: VocabEntry['gestureType'];
  status: VocabEntry['status'];
  clip_count: number;
  retrain_queued_at: string | null;
  updated_at: string;
}

const toEntry = (r: VocabRow): VocabEntry => ({
  id: r.id,
  nameEn: r.name_en,
  nameUr: r.name_ur,
  category: r.category,
  gestureType: r.gesture_type,
  status: r.status,
  clipCount: r.clip_count,
  updatedAt: r.updated_at,
  ...(r.retrain_queued_at ? { retrainQueuedAt: r.retrain_queued_at } : {}),
});

async function loadVocab(): Promise<VocabEntry[]> {
  const { data, error } = await db().from('gesture_vocabulary').select('*').order('name_en');
  if (error) throw toApiError(error);
  return ((data ?? []) as VocabRow[]).map(toEntry);
}

/** Checks the names and that no other sign has the English one, then returns the columns to save. */
async function columnsFor(input: VocabInput, exceptId?: string) {
  if (!input.nameEn.trim()) throw new ApiError('validation', 'Enter the English name.', { field: 'nameEn', validation: 'sign_name_required' });
  if (!input.nameUr.trim()) throw new ApiError('validation', 'Enter the Urdu name.', { field: 'nameUr', validation: 'sign_urdu_required' });
  // EUC9 alt-flow 4.1: duplicates are blocked and the existing sign is named.
  const dup = findDuplicate(await loadVocab(), input.nameEn, exceptId);
  if (dup) throw new ApiError('duplicate', `"${dup.nameEn}" already exists.`, { field: 'nameEn', validation: dup.id });
  return {
    name_en: input.nameEn.trim(),
    name_ur: input.nameUr.trim(),
    category: input.category,
    gesture_type: input.gestureType,
  };
}

async function change(id: string, columns: Record<string, unknown>): Promise<VocabEntry> {
  const { data, error } = await db()
    .from('gesture_vocabulary')
    .update({ ...columns, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('*')
    .maybeSingle<VocabRow>();
  if (error) throw toApiError(error);
  if (!data) throw new ApiError('not_found', 'This sign no longer exists.');
  return toEntry(data);
}

interface SampleRow {
  id: string;
  vocab_id: string;
  file_name: string;
  size_bytes: number;
  mime_type: string;
  source: DatasetSample['source'];
  consent_recorded: boolean;
  file_uri: string | null;
  uploaded_at: string;
}

const toSample = (r: SampleRow): DatasetSample => ({
  id: r.id,
  vocabId: r.vocab_id,
  fileName: r.file_name,
  sizeBytes: Number(r.size_bytes),
  mimeType: r.mime_type,
  source: r.source,
  consentRecorded: r.consent_recorded,
  uploadedAt: r.uploaded_at,
  ...(r.file_uri ? { fileUri: r.file_uri } : {}),
});

export const supabaseVocabulary: VocabularyApi = {
  async list() {
    await requireAdmin();
    return loadVocab();
  },

  async create(_token, input) {
    await requireAdmin();
    const { data, error } = await db().from('gesture_vocabulary').insert(await columnsFor(input)).select('*').single<VocabRow>();
    if (error) throw toApiError(error);
    return toEntry(data);
  },

  async update(_token, id, input) {
    await requireAdmin();
    return change(id, await columnsFor(input, id));
  },

  async setStatus(_token, id, status) {
    await requireAdmin();
    // Retiring never deletes: the sign and its clips stay for audit and can be restored.
    return change(id, { status });
  },

  async queueForTraining(_token, id) {
    await requireAdmin();
    return change(id, { retrain_queued_at: new Date().toISOString() });
  },

  async listSamples(_token, id) {
    await requireAdmin();
    const { data, error } = await db().from('dataset_samples').select('*').eq('vocab_id', id).order('uploaded_at');
    if (error) throw toApiError(error);
    return ((data ?? []) as SampleRow[]).map(toSample);
  },

  async addSample(_token, id, sample) {
    await requireAdmin();
    // EUC9 exception 2 and special requirement 1.
    if (sample.mimeType !== SAMPLE_MIME && !sample.fileName.toLowerCase().endsWith('.mp4')) {
      throw new ApiError('validation', 'Reference clips must be MP4 videos.', { field: 'sample', validation: 'sample_format' });
    }
    if (sample.sizeBytes > SAMPLE_MAX_BYTES) {
      throw new ApiError('validation', 'Each clip can be at most 50 MB.', { field: 'sample', validation: 'sample_size' });
    }
    if (sample.source === 'project' && !sample.consentRecorded) {
      throw new ApiError('validation', 'Record signer consent before adding project clips.', { field: 'consent', validation: 'sample_consent' });
    }
    const { data, error } = await db()
      .from('dataset_samples')
      .insert({
        vocab_id: id,
        file_name: sample.fileName,
        size_bytes: sample.sizeBytes,
        mime_type: sample.mimeType,
        source: sample.source,
        consent_recorded: sample.consentRecorded,
        file_uri: sample.fileUri ?? null,
      })
      .select('*')
      .single<SampleRow>();
    if (error) throw toApiError(error);
    return toSample(data);
  },
};

// ---------- System settings ----------

interface SettingsRow {
  min_confidence: number;
  updated_at: string;
  updated_by: string | null;
}

const SETTINGS_COLUMNS = 'min_confidence, updated_at, updated_by';

// The column is a 4-byte float, so 0.55 comes back as 0.550000011920929.
const twoPlaces = (x: number) => Math.round(x * 100) / 100;

const toSettings = (r: SettingsRow): SystemSettings => ({
  minConfidence: twoPlaces(r.min_confidence),
  updatedAt: r.updated_at,
  ...(r.updated_by ? { updatedBy: r.updated_by } : {}),
});

export const supabaseSettings: SettingsApi = {
  async get() {
    await requireAdmin();
    const { data, error } = await db().from('system_settings').select(SETTINGS_COLUMNS).maybeSingle<SettingsRow>();
    if (error) throw toApiError(error);
    return data ? toSettings(data) : { minConfidence: DEFAULT_MIN_CONFIDENCE };
  },

  async update(_token, { minConfidence }) {
    await requireAdmin();
    const { min, max } = MIN_CONFIDENCE_RANGE;
    if (!Number.isFinite(minConfidence) || minConfidence < min - 1e-9 || minConfidence > max + 1e-9) {
      throw new ApiError('validation', `The threshold must be between ${min * 100}% and ${max * 100}%.`, { field: 'minConfidence', validation: 'threshold_range' });
    }
    const row = { min_confidence: twoPlaces(minConfidence) };
    // Update, or create on the first save. Not an upsert, which would log the save twice.
    const updated = await db().from('system_settings').update(row).eq('id', 1).select(SETTINGS_COLUMNS).maybeSingle<SettingsRow>();
    if (updated.error) throw toApiError(updated.error);
    if (updated.data) return toSettings(updated.data);
    const created = await db().from('system_settings').insert({ id: 1, ...row }).select(SETTINGS_COLUMNS).single<SettingsRow>();
    if (created.error) throw toApiError(created.error);
    return toSettings(created.data);
  },
};

// ---------- Activity log ----------

const AUDIT_LIMIT = 300;

const categoryOf = (action: string): AuditCategory =>
  action === 'repeated_failures'
    ? 'recognition'
    : SECURITY_ACTIONS.has(action)
      ? 'security'
      : USER_ACTIONS.has(action)
        ? 'user'
        : action === 'metrics_view'
          ? 'view'
          : 'change';

interface LogRow {
  id: number;
  actor_id: string | null;
  action: string;
  entity_id?: string;
  details: Record<string, unknown> | null;
  created_at: string;
}

export const supabaseAudit: AuditApi = {
  async list(token) {
    await requireAdmin();
    const newest = { ascending: false };
    const [admin, account, people, vocab, versions, recognitions] = await Promise.all([
      db().from('audit_log').select('id, actor_id, action, entity_id, details, created_at').order('created_at', newest).limit(AUDIT_LIMIT),
      // Sign-ups, sign-ins, sign-outs and profile changes are already kept per account.
      db().from('account_events').select('id, actor_id:user_id, action, details, created_at').order('created_at', newest).limit(AUDIT_LIMIT),
      db().from('profiles').select('id, name, email'),
      loadVocab(),
      // Model versions are still kept on the device (the Metrics screen is not connected yet).
      mockMetrics.versions(token).catch(() => []),
      readRecognitionLog(),
    ]);
    if (admin.error) throw toApiError(admin.error);
    if (account.error) throw toApiError(account.error);
    if (people.error) throw toApiError(people.error);

    const profiles = new Map((people.data ?? []).map((p: { id: string; name: string; email: string }) => [p.id, p]));
    const signs = new Map(vocab.map((v) => [v.id, v]));
    const versionName = (id: string) => versions.find((v) => v.id === id)?.version;

    const toAudit = (e: LogRow, prefix: string): AuditEntry => {
      const d = e.details ?? {};
      const text = (key: string) => (typeof d[key] === 'string' ? (d[key] as string) : undefined);
      const person = e.actor_id ? profiles.get(e.actor_id) : undefined;
      const entry: AuditEntry = {
        id: `${prefix}${e.id}`,
        at: e.created_at,
        actorName: person?.name ?? text('email') ?? '',
        action: e.action,
        category: categoryOf(e.action),
      };
      const sign = (id: string | undefined) => (id ? signs.get(id) : undefined);
      if (e.action.startsWith('vocab_')) {
        const v = sign(e.entity_id);
        entry.subject = v?.nameEn ?? text('nameEn');
        entry.subjectUr = v?.nameUr ?? text('nameUr');
      } else if (e.action === 'sample_add') {
        const v = sign(text('vocabId'));
        entry.subject = v?.nameEn;
        entry.subjectUr = v?.nameUr;
        entry.fileName = text('fileName');
      } else if (e.action === 'results_publish' || e.action === 'results_update') {
        entry.subject = text('version') ?? versionName(e.entity_id ?? '');
      } else if (e.action === 'metrics_view') {
        entry.subject = versionName(e.entity_id ?? '');
        entry.days = typeof d.days === 'number' ? d.days : undefined;
      } else if (e.action === 'settings_update') {
        const pct = (x: unknown) => (typeof x === 'number' ? `${Math.round(x * 100)}%` : '?');
        entry.subject = `${pct(d.from)} → ${pct(d.to)}`;
      } else if (USER_ACTIONS.has(e.action) || SECURITY_ACTIONS.has(e.action)) {
        entry.email = text('email') ?? person?.email;
        entry.role = text('role');
        entry.oldEmail = text('oldEmail');
        entry.nameChanged = d.nameChanged as boolean | undefined;
        entry.photoChanged = d.photoChanged as boolean | undefined;
        entry.attemptsLeft = d.attemptsLeft as number | undefined;
      }
      return entry;
    };

    // Signs made, from this device's recognition log: it records no user, and which sign someone
    // made is deliberately never sent to the database (SRS EUC4 rule 1, EUC8 rule 1).
    const made = recognitions.map((r): AuditEntry => {
      const v = signs.get(`asl_${r.label}`);
      return {
        id: r.id,
        at: r.at,
        actorName: '',
        action: r.accepted ? 'sign_recognised' : 'sign_rejected',
        category: 'recognition',
        subject: v?.nameEn ?? r.label,
        subjectUr: v?.nameUr ?? r.label,
        confidence: r.confidence,
      };
    });

    return [
      ...((admin.data ?? []) as LogRow[]).map((e) => toAudit(e, 'a')),
      ...((account.data ?? []) as unknown as LogRow[]).map((e) => toAudit(e, 'u')),
      ...made,
    ].sort((a, b) => b.at.localeCompare(a.at));
  },
};
