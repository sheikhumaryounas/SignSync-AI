import { AuthApi } from './auth';
import { HistoryApi } from './history';
import { PreferencesApi } from './preferences';
import { AuditApi, MetricsApi, SettingsApi, VocabularyApi } from './admin';
import { mockAuth } from './mock/authMock';
import { mockHistory } from './mock/historyMock';
import { mockPreferences } from './mock/preferencesMock';
import { mockAudit, mockMetrics, mockSettings, mockVocabulary } from './mock/adminMock';

// Single entry point for data. Screens call `api.*` and never know which adapter is behind it.
// Phase D swaps each module from its mock adapter to the HTTP adapter one at a time.
export const api: {
  auth: AuthApi;
  preferences: PreferencesApi;
  history: HistoryApi;
  vocabulary: VocabularyApi;
  metrics: MetricsApi;
  audit: AuditApi;
  settings: SettingsApi;
} = {
  auth: mockAuth,
  preferences: mockPreferences,
  history: mockHistory,
  vocabulary: mockVocabulary,
  metrics: mockMetrics,
  audit: mockAudit,
  settings: mockSettings,
};

export * from './types';
export { validateEmail, validatePassword, validateName, passwordStrength, PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH, NAME_MAX_LENGTH, EMAIL_MAX_LENGTH } from './auth';
export type { ValidationCode } from './auth';
export { hasFeedbackChannel, defaultSettingsFor, sameSettings } from './preferences';
export { HISTORY_PAGE_SIZE } from './history';
export { DEFAULT_MIN_CONFIDENCE, findDuplicate, LATENCY_BUDGET_MS, MIN_CONFIDENCE_RANGE, SAMPLE_MAX_BYTES, SAMPLE_MIME } from './admin';
