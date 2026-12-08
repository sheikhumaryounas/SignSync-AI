import { OutputLanguage, User, UserRole } from '../../types';

export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  user: User;
}

export interface ProfileUpdate {
  name: string;
  email: string;
  /** A data: URI for a new photo, null to remove it, undefined to leave it as is. */
  avatarUrl?: string | null;
  /** Required to change the sign-in email: whoever holds the phone must still know the password. */
  currentPassword?: string;
}

export type SelfRegisterRole = Exclude<UserRole, 'admin'>;

export interface RegisterInput {
  name: string;
  email: string;
  /** Optional (SRS 3.2.1 "email/phone"); stored as +<country><number>, e.g. +923001234567. */
  phone?: string;
  password: string;
  role: SelfRegisterRole;
  outputLanguage: OutputLanguage;
}

// ---------- Preferences (EUC3, table user_preferences) ----------

export type FontSize = 'small' | 'normal' | 'large';

export interface Preferences {
  outputLanguage: OutputLanguage;
  visualFeedback: boolean;
  audioFeedback: boolean;
  hapticFeedback: boolean;
  fontSize: FontSize;
  updatedAt: string;
}

export type PreferenceSettings = Omit<Preferences, 'updatedAt'>;

export interface PreferenceProfile {
  id: string;
  name: string;
  settings: PreferenceSettings;
  createdAt: string;
}

// ---------- History (EUC8, tables communication_sessions + translation_records) ----------

export type Modality = 'sign_to_text' | 'speech_to_sign' | 'text_to_sign' | 'bidirectional';

export interface SignToken {
  sign: string;
  // Present for recognised signs; absent for signs mapped from speech or text.
  confidence?: number;
}

export interface TranslationRecord {
  id: string;
  speaker: 'self' | 'other';
  speakerName: string;
  inputMode: 'sign' | 'speech' | 'text';
  outputEn: string;
  outputUr: string;
  signSequence: SignToken[];
  createdAt: string;
}

export interface SessionSummary {
  id: string;
  title: string;
  modality: Modality;
  startedAt: string;
  endedAt: string;
  avgConfidence: number | null;
  signCount: number;
  previewEn: string;
  previewUr: string;
}

export interface SessionDetail extends SessionSummary {
  records: TranslationRecord[];
}

export interface NewSession {
  title: string;
  modality: Modality;
  startedAt: string;
  endedAt: string;
  records: Omit<TranslationRecord, 'id'>[];
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export interface HistoryQuery {
  cursor?: string | null;
  modality?: Modality;
  q?: string;
  limit?: number;
}

// ---------- SignSync Connect rooms (SRS extension, see rooms.ts) ----------

/** What a person does in a room. Each phone keeps its own side for the whole conversation. */
export type RoomSide = 'signer' | 'speaker';

export interface Room {
  id: string;
  /** Six digits, e.g. "482913". Shown as "482 913". Unique among open rooms. */
  code: string;
  createdBy: string;
  status: 'open' | 'ended';
  createdAt: string;
  endedAt?: string;
}

/** A room this user is in that has not ended, so it can be continued. */
export interface OpenRoom {
  room: Room;
  /** The side this user chose when they first entered it. */
  side: RoomSide;
  /** Missing until someone else has joined. */
  partnerName?: string;
}

/** Someone asking this user into their room. */
export interface RoomInvite {
  id: string;
  fromName: string;
  fromSide: RoomSide;
  createdAt: string;
}

/** Someone this user has shared a room with before. */
export interface RoomPartner {
  userId: string;
  name: string;
}

export interface RoomParticipant {
  userId: string;
  name: string;
  side: RoomSide;
  /** True while that person has the room open on their phone (realtime presence). */
  online: boolean;
}

export interface RoomMessage {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  side: RoomSide;
  inputMode: 'sign' | 'speech' | 'text';
  textEn: string;
  textUr: string;
  /** Recognised signs with their scores; empty for typed or spoken messages. */
  signSequence: SignToken[];
  createdAt: string;
}

export type NewRoomMessage = Pick<RoomMessage, 'inputMode' | 'textEn' | 'textUr' | 'signSequence'>;

export type RoomConnection = 'connecting' | 'live' | 'offline';

export interface RoomEvents {
  /** A new message from either person, including this phone's own once the server has it. */
  onMessage: (message: RoomMessage) => void;
  /** Its sender deleted a message: it goes from both phones. */
  onMessageDeleted: (messageId: string) => void;
  /** The full participant list, whenever someone joins, leaves or goes on or offline. */
  onParticipants: (participants: RoomParticipant[]) => void;
  /** Someone ended the room. Nothing more can be sent. */
  onEnded: () => void;
  /** State of this phone's realtime link, for the "reconnecting" notice. */
  onConnection?: (state: RoomConnection) => void;
}

// ---------- Vocabulary & dataset (EUC9, tables gesture_vocabulary + dataset_samples) ----------

export type VocabCategory = 'greetings' | 'daily' | 'medical' | 'emergency' | 'questions' | 'feelings' | 'numbers';
export type VocabStatus = 'active' | 'training' | 'retired';
export type GestureType = 'single_hand' | 'two_hand' | 'body';

export interface VocabEntry {
  id: string;
  nameEn: string;
  nameUr: string;
  category: VocabCategory;
  gestureType: GestureType;
  status: VocabStatus;
  clipCount: number;
  updatedAt: string;
  /** An active sign marked for the next training run. It stays active and recognised meanwhile. */
  retrainQueuedAt?: string;
}

export interface VocabInput {
  nameEn: string;
  nameUr: string;
  category: VocabCategory;
  gestureType: GestureType;
}

export interface NewSample {
  fileName: string;
  sizeBytes: number;
  mimeType: string;
  source: 'project' | 'public_dataset';
  consentRecorded: boolean;
  /** Where the clip itself is kept (the app's documents folder in the mock; the dataset store later). */
  fileUri?: string;
}

export interface DatasetSample extends NewSample {
  id: string;
  vocabId: string;
  uploadedAt: string;
}

// ---------- Monitoring (EUC4, tables ai_model_versions + evaluation_runs + performance_logs) ----------

export interface ModelVersion {
  id: string;
  version: string;
  status: 'production' | 'staging' | 'deprecated';
  releasedAt: string;
  /** The model id the recognition server reports for this version, e.g. "asl20_conformer_face". */
  serverModel?: string;
}

/** Averages over real recognitions in the chosen period. */
export interface LatencyBreakdown {
  /** Upload and download: total minus the server's own time. */
  networkMs: number;
  /** On the server: hand, face and body landmarks (MediaPipe). */
  landmarkMs: number;
  /** On the server: the recognition model alone (SRS "inference time"). */
  inferenceMs: number;
  /** From the end of recording to the answer. */
  totalMs: number;
}

/** One sign's test results. Recall is the same as that sign's accuracy. */
export interface SignScore {
  /** Model class name, for example "thankyou". */
  sign: string;
  precision: number;
  recall: number;
  f1: number;
  /** Test recordings of this sign. */
  recordings: number;
}

/**
 * Test results of one model version, as an admin enters them from the evaluation report.
 * Fractions 0–1. Precision, recall and F1 are macro averages over the signs.
 */
export interface EvaluationResults {
  accuracy: number;
  precision: number;
  recall: number;
  f1: number;
  trainAccuracy?: number;
  valAccuracy?: number;
  stressAccuracy?: number;
  testRecordings: number;
  testSigners: number;
  perSign: SignScore[];
  /** Most common mistakes on the test set: true sign → predicted sign. */
  mistakes: { actual: string; predicted: string; count: number }[];
  updatedAt: string;
  updatedBy: string;
}

export interface EvaluationInput extends Omit<EvaluationResults, 'updatedAt' | 'updatedBy'> {
  version: string;
  releasedAt: string;
  serverModel?: string;
}

export interface MetricsSummary {
  version: ModelVersion;
  days: number;
  /** The version's test results, from its evaluation report. */
  results: EvaluationResults;
  accuracy: number;
  precision: number;
  recall: number;
  f1: number;
  perClass: { sign: string; accuracy: number }[];
  /** Real recognitions in the chosen period; null when there were none. */
  latency: LatencyBreakdown | null;
  /** Signs recognised in the chosen period. */
  sessions: number;
  /** Models that answered in the chosen period (SRS EUC4 rule 2: metrics tied to a model). */
  models: string[];
  computedAt: string;
  /** Set when the dashboard shows the last cached result because the service did not answer. */
  stale?: boolean;
  /** Mock and seeded figures are flagged so the UI never presents them as real results. */
  example?: boolean;
}

export interface FlaggedLog {
  id: string;
  sessionRef: string;
  predictedSign: string;
  confirmedSign?: string;
  confidence: number;
  createdAt: string;
  resolved: boolean;
}

// ---------- System settings (SRS EUC3 special requirement 2) ----------

export interface SystemSettings {
  /** Signs below this confidence (0–1) are rejected and the signer is asked to repeat. */
  minConfidence: number;
  updatedAt?: string;
  updatedBy?: string;
}

// ---------- Audit log (SRS EUC4 post-condition 2 and exception 2, EUC9 business rule 3) ----------

/**
 * change: admin edits to vocabulary, dataset or results. view: metrics opened.
 * user: sign-up, sign-in and profile changes. recognition: signs a user made.
 * security: wrong passwords, paused sign-in and denied admin access.
 */
export type AuditCategory = 'change' | 'view' | 'user' | 'recognition' | 'security';

export interface AuditEntry {
  id: string;
  at: string;
  /** Who did it: the admin, or for access denied the account that tried. */
  actorName: string;
  /** For example "vocab_retired", "results_publish", "metrics_view", "access_denied". */
  action: string;
  category: AuditCategory;
  /** What it was about, such as a sign or a model version, in English and Urdu. */
  subject?: string;
  subjectUr?: string;
  /** metrics_view: the date range that was opened. */
  days?: number;
  /** sample_add: the clip's file name. */
  fileName?: string;
  /** User events: the account's email (or the email typed for a failed sign-in). */
  email?: string;
  /** user_signup: the role chosen. */
  role?: string;
  /** profile_update: what changed. */
  oldEmail?: string;
  nameChanged?: boolean;
  photoChanged?: boolean;
  /** login_failed: tries left before sign-in is paused. */
  attemptsLeft?: number;
  /** Recognitions: the model's confidence in its answer. */
  confidence?: number;
}

// ---------- User activity (admin only) ----------

/** One account as the admin Users screen shows it. Signs are counted, never named. */
export interface UserActivity {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: string;
  logins: number;
  lastLoginAt: string | null;
  lastLogoutAt: string | null;
  /** Accepted signs; null where they are not recorded per user (the on-device mock). */
  signs: number | null;
  lastSignAt: string | null;
}

/** A moment in one account's history. "sign" says that the user signed, not what. */
export type UserEventAction = 'user_signup' | 'user_login' | 'user_logout' | 'profile_update' | 'sign';

export interface UserEvent {
  id: string;
  action: UserEventAction;
  at: string;
}

// Error codes shared by the mock adapter and the FastAPI backend ({"error": {"code", "message"}}).
export type ApiErrorCode =
  | 'validation'
  | 'invalid_credentials'
  | 'rate_limited'
  | 'email_taken'
  | 'unauthorized'
  | 'not_found'
  | 'forbidden'
  | 'duplicate'
  | 'network'
  /** SignSync Connect: the room already has two people in it. */
  | 'room_full'
  /** SignSync Connect: the room was ended and can no longer be joined or written to. */
  | 'room_ended'
  | 'unknown';

export class ApiError extends Error {
  code: ApiErrorCode;
  details?: { attemptsLeft?: number; retryAfterSec?: number; field?: string; validation?: string };

  constructor(code: ApiErrorCode, message: string, details?: ApiError['details']) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.details = details;
  }
}
