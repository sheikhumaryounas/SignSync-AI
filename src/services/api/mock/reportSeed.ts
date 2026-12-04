// Test results of the deployed model, copied from SignSync_Report.pdf (section 4, test set of
// 1,266 recordings from 4 signers the model never saw). Used once, to seed the admin metrics.
// After that, admins publish new results from the app (Model performance → Update results).
import { EvaluationResults, ModelVersion } from '../types';

export const REPORT_VERSION: ModelVersion = {
  id: 'mv_asl20_conformer_v1',
  version: 'ASL-20 Conformer v1',
  status: 'production',
  releasedAt: '2026-11-18',
  serverModel: 'asl20_conformer_face',
};

// sign, precision, recall, F1 (percent), test recordings
const perSign: [string, number, number, number, number][] = [
  ['bye', 81.7, 95.7, 88.2, 70],
  ['callonphone', 88.9, 88.9, 88.9, 54],
  ['drink', 94.2, 85.5, 89.7, 76],
  ['fine', 79.2, 69.1, 73.8, 55],
  ['happy', 75.0, 77.3, 76.1, 66],
  ['hello', 98.2, 96.6, 97.4, 58],
  ['home', 95.5, 95.5, 95.5, 66],
  ['hungry', 73.5, 84.7, 78.7, 59],
  ['no', 98.0, 90.6, 94.1, 53],
  ['please', 87.3, 71.6, 78.7, 67],
  ['sad', 93.6, 67.7, 78.6, 65],
  ['see', 100.0, 80.0, 88.9, 65],
  ['sick', 98.2, 91.8, 94.9, 61],
  ['sleep', 84.1, 86.6, 85.3, 67],
  ['thankyou', 67.2, 88.2, 76.3, 51],
  ['time', 60.0, 95.5, 73.7, 66],
  ['wait', 84.5, 74.2, 79.0, 66],
  ['water', 100.0, 91.0, 95.3, 67],
  ['where', 87.7, 91.4, 89.5, 70],
  ['yes', 88.5, 84.4, 86.4, 64],
];

export const REPORT_RESULTS: Omit<EvaluationResults, 'updatedAt' | 'updatedBy'> = {
  accuracy: 0.853,
  // Macro averages over the 20 signs.
  precision: 0.868,
  recall: 0.853,
  f1: 0.854,
  trainAccuracy: 0.975,
  valAccuracy: 0.968,
  stressAccuracy: 0.84,
  testRecordings: 1266,
  testSigners: 4,
  perSign: perSign.map(([sign, p, r, f, recordings]) => ({ sign, precision: p / 100, recall: r / 100, f1: f / 100, recordings })),
  mistakes: [
    { actual: 'sad', predicted: 'wait', count: 9 },
    { actual: 'yes', predicted: 'time', count: 8 },
    { actual: 'sad', predicted: 'sleep', count: 8 },
    { actual: 'please', predicted: 'hungry', count: 8 },
    { actual: 'fine', predicted: 'time', count: 7 },
    { actual: 'happy', predicted: 'thankyou', count: 7 },
  ],
};
