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
