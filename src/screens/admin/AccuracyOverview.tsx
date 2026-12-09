import React from 'react';
import { View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { palette, spacing, themedStyles, weight } from '../../theme';
import { AppText } from '../../components/ui';
import { StringKey, useI18n } from '../../i18n';
import { EvaluationResults } from '../../services/api';
import { pct } from './metricsFormat';

const RING = 104;
const RING_STROKE = 11;

function Ring({ value }: { value: number }) {
  const r = (RING - RING_STROKE) / 2;
  const c = 2 * Math.PI * r;
  return (
    <View style={styles.ring}>
      <Svg width={RING} height={RING}>
        <Circle cx={RING / 2} cy={RING / 2} r={r} stroke={palette.line2} strokeWidth={RING_STROKE} fill="none" />
        <Circle
          cx={RING / 2}
          cy={RING / 2}
          r={r}
          stroke={palette.tealInk}
          strokeWidth={RING_STROKE}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={`${c * Math.max(0, Math.min(1, value))} ${c}`}
          transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
        />
      </Svg>
      <View style={styles.ringText} pointerEvents="none">
        <AppText style={styles.ringValue}>{pct(value)}</AppText>
      </View>
    </View>
  );
}

/**
 * The headline accuracy of the model, and how it differs between the data splits. The signs one by
 * one are in SignGrid.
 */
export function AccuracyOverview({ results, vsPrev }: { results: EvaluationResults; vsPrev?: string | null }) {
  const { t } = useI18n();
  const overall = results.accuracy;
  const splits = [
    { key: 'metrics.splitTrain', value: results.trainAccuracy },
    { key: 'metrics.splitVal', value: results.valAccuracy },
    { key: 'metrics.splitTest', value: results.accuracy, headline: true },
    { key: 'metrics.splitStress', value: results.stressAccuracy },
  ].filter((s): s is { key: string; value: number; headline?: boolean } => s.value !== undefined);

  return (
    <View style={styles.wrap}>
      {/* 1. The headline */}
      <View style={styles.hero}>
        <Ring value={overall} />
        <View style={styles.heroText}>
          <AppText variant="heading">{t('metrics.accHeroTitle')}</AppText>
          <AppText variant="caption">
            {t('metrics.accHeroShort', { n: results.testRecordings.toLocaleString('en-US'), signers: results.testSigners })}
          </AppText>
          {vsPrev ? (
            <AppText variant="caption" color={palette.muted}>
              {vsPrev}
            </AppText>
          ) : null}
        </View>
      </View>

      {/* 2. The same figure on each data split */}
      {splits.length > 1 ? (
        <View style={styles.block}>
          <AppText variant="label">{t('metrics.splitTitle')}</AppText>
          <View style={styles.columns}>
            {splits.map((s) => (
              <View key={s.key} style={styles.column} accessible accessibilityLabel={`${t(s.key as StringKey)} ${pct(s.value)}`}>
                <AppText variant="caption" style={[styles.columnValue, s.headline ? styles.columnValueHead : null]}>
                  {pct(s.value)}
                </AppText>
                <View style={styles.columnArea}>
                  <View
                    style={[
                      styles.columnBar,
                      { height: `${Math.max(0, Math.min(1, s.value)) * 100}%`, backgroundColor: s.headline ? palette.tealInk : palette.chartBlue },
                    ]}
                  />
                </View>
                <AppText variant="caption" color={s.headline ? palette.navyText : palette.muted} style={s.headline ? styles.columnNameHead : null}>
                  {t(s.key as StringKey)}
                </AppText>
              </View>
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = themedStyles(() => ({
  wrap: { gap: spacing.lg },
  hero: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  heroText: { flex: 1, minWidth: 0, gap: 4 },
  ring: { width: RING, height: RING },
  ringText: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center' },
  ringValue: { ...weight.bold, fontSize: 21, lineHeight: 26, letterSpacing: -0.4, color: palette.navyText },
  block: { gap: spacing.sm },

  columns: { flexDirection: 'row', gap: spacing.md, paddingTop: spacing.xs },
  column: { flex: 1, alignItems: 'center', gap: 4 },
  columnArea: { width: '100%', height: 84, justifyContent: 'flex-end', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: palette.line },
  columnBar: { width: '58%', maxWidth: 44, borderTopLeftRadius: 6, borderTopRightRadius: 6 },
  columnValue: { ...weight.semibold, color: palette.ink2 },
  columnValueHead: { color: palette.navyText, ...weight.bold },
  columnNameHead: { ...weight.semibold },
}));
