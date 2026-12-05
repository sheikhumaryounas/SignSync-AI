// Supabase history adapter (EUC8): tables communication_sessions and translation_records.
// Row level security limits every query to the signed-in user's own rows (business rule 1).
import { HISTORY_PAGE_SIZE, HistoryApi } from '../history';
import { ApiError, SessionDetail, SessionSummary, SignToken, TranslationRecord } from '../types';
import { db, requireSession, toApiError } from './authSupabase';

interface SessionRow {
  id: string;
  title: string;
  modality: SessionSummary['modality'];
  started_at: string;
  ended_at: string;
  avg_confidence: number | null;
  sign_count: number;
  preview_en: string;
  preview_ur: string;
}

interface RecordRow {
  id: string;
  speaker: TranslationRecord['speaker'];
  speaker_name: string;
  input_mode: TranslationRecord['inputMode'];
  output_en: string;
  output_ur: string;
  sign_sequence: SignToken[] | null;
  created_at: string;
}

const SESSION_COLUMNS = 'id, title, modality, started_at, ended_at, avg_confidence, sign_count, preview_en, preview_ur';
const RECORD_COLUMNS = 'id, speaker, speaker_name, input_mode, output_en, output_ur, sign_sequence, created_at';

const toSummary = (r: SessionRow): SessionSummary => ({
  id: r.id,
  title: r.title,
  modality: r.modality,
  startedAt: r.started_at,
  endedAt: r.ended_at,
  avgConfidence: r.avg_confidence,
  signCount: r.sign_count,
  previewEn: r.preview_en,
  previewUr: r.preview_ur,
});

const toRecord = (r: RecordRow): TranslationRecord => ({
  id: r.id,
  speaker: r.speaker,
  speakerName: r.speaker_name,
  inputMode: r.input_mode,
  outputEn: r.output_en,
  outputUr: r.output_ur,
  signSequence: Array.isArray(r.sign_sequence) ? r.sign_sequence : [],
  createdAt: r.created_at,
});

// Characters that have a meaning inside a PostgREST filter or an ILIKE pattern.
const cleanSearch = (q: string) => q.replace(/[%_,()*\\"]/g, ' ').trim();

export const supabaseHistory: HistoryApi = {
  async list(_token, query = {}) {
    await requireSession();
    const limit = query.limit ?? HISTORY_PAGE_SIZE;
    const offset = query.cursor ? Number(query.cursor) || 0 : 0;

    let request = db()
      .from('communication_sessions')
      .select(SESSION_COLUMNS)
      .order('started_at', { ascending: false })
      // One row more than the page tells whether there is a next page.
      .range(offset, offset + limit);
    if (query.modality) request = request.eq('modality', query.modality);

    const q = query.q ? cleanSearch(query.q) : '';
    if (q) {
      // Matches the title, or any line said in the conversation (English or Urdu).
      const { data: hits, error } = await db()
        .from('translation_records')
        .select('session_id')
        .or(`output_en.ilike.*${q}*,output_ur.ilike.*${q}*`)
        .limit(200);
      if (error) throw toApiError(error);
      const ids = [...new Set((hits ?? []).map((h: { session_id: string }) => h.session_id))];
      request = request.or(ids.length ? `title.ilike.*${q}*,id.in.(${ids.join(',')})` : `title.ilike.*${q}*`);
    }

    const { data, error } = await request.returns<SessionRow[]>();
    if (error) throw toApiError(error);
    const rows = data ?? [];
    return {
      items: rows.slice(0, limit).map(toSummary),
      nextCursor: rows.length > limit ? String(offset + limit) : null,
    };
  },

  async get(_token, id) {
    await requireSession();
    const { data, error } = await db()
      .from('communication_sessions')
      .select(`${SESSION_COLUMNS}, translation_records(${RECORD_COLUMNS})`)
      .eq('id', id)
      .order('created_at', { referencedTable: 'translation_records', ascending: true })
      .maybeSingle<SessionRow & { translation_records: RecordRow[] }>();
    // An id that is not a uuid (an old on-device record) is simply not found.
    if (error && error.code !== '22P02') throw toApiError(error);
    if (!data) throw new ApiError('not_found', 'This conversation no longer exists.');
    return { ...toSummary(data), records: (data.translation_records ?? []).map(toRecord) };
  },

  async create(token, session) {
    await requireSession();
    const { data: id, error } = await db().rpc('create_session', { p_session: session });
    if (error) throw toApiError(error);
    return this.get(token, id as string) as Promise<SessionDetail>;
  },

  async remove(_token, id) {
    await requireSession();
    // The session's records go with it (on delete cascade).
    const { error } = await db().from('communication_sessions').delete().eq('id', id);
    if (error && error.code !== '22P02') throw toApiError(error);
  },
};
