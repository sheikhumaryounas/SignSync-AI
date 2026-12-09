import { palette } from '../../theme';
import { LatencyBreakdown } from '../../services/api';
import { StringKey } from '../../i18n';
import { aslSign } from '../../services/recognition/aslSigns';
import { signName } from '../../services/preview/aiEngine';

/** A model class name ("thankyou") as people read it ("Thank you" / "شکریہ"). */
export const signLabel = (label: string, lang: 'en' | 'ur') => {
  const sign = aslSign(label);
  return sign ? signName(sign, lang) : label;
};

export const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

export const signed = (x: number, digits = 1) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(digits)}`;

export const latencyParts: { key: keyof Omit<LatencyBreakdown, 'totalMs'>; label: StringKey; color: string }[] = [
  { key: 'networkMs', label: 'metrics.network', get color() { return palette.chartBlue; } },
  { key: 'landmarkMs', label: 'metrics.landmarks', get color() { return palette.teal; } },
  { key: 'inferenceMs', label: 'metrics.inference', get color() { return palette.navyText; } },
];

/** How good a sign is, by its accuracy: the bars take the colour, the legend gives the words. */
export const accuracyTiers = [
  { key: 'strong', min: 0.9, label: 'metrics.tierStrong', legend: 'metrics.legStrong', short: 'metrics.fStrong', get color() { return palette.success; }, get soft() { return palette.successSoft; }, get ink() { return palette.success; } },
  { key: 'good', min: 0.8, label: 'metrics.tierGood', legend: 'metrics.legGood', short: 'metrics.fGood', get color() { return palette.chartBlue; }, get soft() { return palette.navySoft; }, get ink() { return palette.navyText; } },
  { key: 'weak', min: 0, label: 'metrics.tierWeak', legend: 'metrics.legWeak', short: 'metrics.fWeak', get color() { return palette.chartAmber; }, get soft() { return palette.warningSoft; }, get ink() { return palette.warning; } },
] as const satisfies readonly { key: string; min: number; label: StringKey; legend: StringKey; short: StringKey; color: string; soft: string; ink: string }[];

export const tierOf = (accuracy: number) => accuracyTiers.find((t) => accuracy >= t.min) ?? accuracyTiers[accuracyTiers.length - 1];
