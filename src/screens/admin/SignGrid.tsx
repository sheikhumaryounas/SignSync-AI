import React, { useState } from 'react';
import { Modal, Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { palette, radius, spacing, themedStyles, weight } from '../../theme';
import { AppText, Card } from '../../components/ui';
import { useI18n } from '../../i18n';
import { EvaluationResults, SignScore } from '../../services/api';
import { accuracyTiers, pct, signLabel, tierOf } from './metricsFormat';

const GAP = spacing.sm;

type Filter = 'all' | (typeof accuracyTiers)[number]['key'];

/**
 * The accuracy of every sign as a grid of tiles, best first. A tile is one sign: its name, its
 * accuracy and a thin bar, tinted by how good it is. Nothing else is on the page, so it can be
 * read at a glance; tapping a tile opens that sign's precision, recall and F1.
 */
export function SignGrid({ results }: { results: EvaluationResults }) {
  const { t, lang } = useI18n();
  const [filter, setFilter] = useState<Filter>('all');
  const [picked, setPicked] = useState<SignScore | null>(null);

  const all = [...results.perSign].sort((a, b) => b.recall - a.recall);
  const shown = filter === 'all' ? all : all.filter((s) => tierOf(s.recall).key === filter);
  const count = (key: Filter) => (key === 'all' ? all.length : all.filter((s) => tierOf(s.recall).key === key).length);
  const chips: { key: Filter; label: string; color: string }[] = [
    { key: 'all', label: t('metrics.fAll'), color: palette.navyText },
    ...accuracyTiers.map((tier) => ({ key: tier.key as Filter, label: t(tier.short), color: tier.color })),
  ];
  const tier = picked ? tierOf(picked.recall) : null;
  const confused = picked ? results.mistakes.find((m) => m.actual === picked.sign) : undefined;

  return (
    <View style={styles.wrap}>
      {/* The filter is also the legend: each colour is named once, here */}
      <View style={styles.chips}>
        {chips.map((c) => {
          const on = c.key === filter;
          return (
            <Pressable
              key={c.key}
              onPress={() => setFilter(c.key)}
              accessibilityRole="radio"
              accessibilityState={{ checked: on, selected: on }}
              accessibilityLabel={`${c.label} ${count(c.key)}`}
              hitSlop={6}
              style={[styles.chip, on ? styles.chipOn : null]}
            >
              <View style={[styles.dot, { backgroundColor: c.color }]} />
              <AppText variant="bodySm" numberOfLines={1} style={on ? styles.chipTextOn : styles.chipText}>
                {c.label} {count(c.key)}
              </AppText>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.grid}>
        {shown.map((s) => {
          const level = tierOf(s.recall);
          return (
            <View key={s.sign} style={styles.cell}>
              <Pressable
                onPress={() => setPicked(s)}
                accessibilityRole="button"
                accessibilityLabel={`${signLabel(s.sign, lang)} ${pct(s.recall)}`}
                style={({ pressed }) => [styles.tile, { backgroundColor: level.soft }, pressed ? styles.pressed : null]}
              >
                <AppText variant="bodySm" numberOfLines={1} color={palette.ink2}>
                  {signLabel(s.sign, lang)}
                </AppText>
                <AppText style={[styles.value, { color: level.ink }]}>{pct(s.recall)}</AppText>
                <View style={styles.meter}>
                  <View style={[styles.meterFill, { width: `${Math.max(0, Math.min(1, s.recall)) * 100}%`, backgroundColor: level.color }]} />
                </View>
              </Pressable>
            </View>
          );
        })}
      </View>

      <AppText variant="caption" color={palette.muted} align="center">
        {accuracyTiers.map((x) => t(x.legend)).join('  ·  ')}
      </AppText>

      {results.mistakes.length ? (
        <Card style={styles.mistakes}>
          <AppText variant="label">{t('metrics.mistakes')}</AppText>
          {results.mistakes.slice(0, 3).map((m) => (
            <View key={`${m.actual}-${m.predicted}`} style={styles.mistake}>
              <AppText variant="bodySm" style={styles.mistakeText} numberOfLines={1}>
                {t('metrics.mistakeLine', { actual: signLabel(m.actual, lang), predicted: signLabel(m.predicted, lang) })}
              </AppText>
              <AppText style={styles.mistakeCount}>×{m.count}</AppText>
            </View>
          ))}
        </Card>
      ) : null}

      {/* One sign in detail, over the page */}
      <Modal visible={!!picked} transparent animationType="fade" onRequestClose={() => setPicked(null)}>
        <View style={styles.scrim}>
          <Pressable style={styles.dismiss} onPress={() => setPicked(null)} accessibilityLabel={t('room.done')} />
          {picked && tier ? (
            <View style={styles.sheet}>
              <View style={styles.sheetHead}>
                <View style={styles.sheetTitle}>
                  <AppText variant="title" numberOfLines={1}>
                    {signLabel(picked.sign, lang)}
                  </AppText>
                  <AppText variant="caption" color={palette.muted}>
                    {t('metrics.detailN', { n: picked.recordings })}
                  </AppText>
                </View>
                <Pressable onPress={() => setPicked(null)} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('room.done')}>
                  <Ionicons name="close" size={24} color={palette.ink2} />
                </Pressable>
              </View>

              <View style={[styles.hero, { backgroundColor: tier.soft }]}>
                <AppText style={[styles.heroValue, { color: tier.ink }]}>{pct(picked.recall)}</AppText>
                <AppText variant="bodySm" color={palette.ink2}>
                  {t('metrics.sheetAccuracy', { level: t(tier.short) })}
                </AppText>
              </View>

              <View style={styles.stats}>
                {([['metrics.precision', picked.precision], ['metrics.recall', picked.recall], ['metrics.f1', picked.f1]] as const).map(([key, v]) => (
                  <View key={key} style={styles.stat}>
                    <AppText variant="caption" color={palette.muted} numberOfLines={1}>
                      {t(key)}
                    </AppText>
                    <AppText style={styles.statValue}>{pct(v)}</AppText>
                  </View>
                ))}
              </View>

              {confused ? (
                <AppText variant="bodySm" color={palette.ink2}>
                  {t('metrics.confusedWith', { name: signLabel(confused.predicted, lang), n: confused.count })}
                </AppText>
              ) : null}
            </View>
          ) : null}
        </View>
      </Modal>
    </View>
  );
}

const styles = themedStyles(() => ({
  wrap: { gap: spacing.md },
  // One row of four equal chips, so the filter never wraps onto a second line on a phone
  chips: { flexDirection: 'row', gap: 6 },
  chip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    minHeight: 38,
    paddingHorizontal: 4,
    borderRadius: radius.pill,
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.line,
  },
  chipOn: { backgroundColor: palette.navySoft, borderColor: palette.navyText },
  chipText: { color: palette.ink2, ...weight.medium },
  chipTextOn: { color: palette.navyText, ...weight.semibold },
  dot: { width: 10, height: 10, borderRadius: 5 },

  // Three tiles to a row; the cell's padding makes the gap between tiles
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -GAP / 2 },
  cell: { width: '33.3333%', padding: GAP / 2 },
  tile: { borderRadius: radius.md, paddingHorizontal: spacing.md, paddingTop: spacing.md, paddingBottom: spacing.md, gap: 2 },
  pressed: { opacity: 0.75 },
  value: { ...weight.bold, fontSize: 21, lineHeight: 27, letterSpacing: -0.3 },
  meter: { height: 4, borderRadius: 2, marginTop: spacing.sm, backgroundColor: palette.surface, overflow: 'hidden' },
  meterFill: { height: 4, borderRadius: 2 },

  mistakes: { gap: spacing.sm },
  mistake: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  mistakeText: { flex: 1, minWidth: 0 },
  mistakeCount: { ...weight.semibold, fontSize: 13, lineHeight: 18, color: palette.navyText },

  scrim: { flex: 1, justifyContent: 'flex-end', backgroundColor: palette.scrim },
  dismiss: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 },
  sheet: {
    gap: spacing.lg,
    padding: spacing.xl,
    paddingBottom: spacing.xxl,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    backgroundColor: palette.surface,
  },
  sheetHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.md },
  sheetTitle: { flex: 1, minWidth: 0, gap: 2 },
  hero: { alignItems: 'center', gap: 2, paddingVertical: spacing.lg, borderRadius: radius.lg },
  heroValue: { ...weight.bold, fontSize: 40, lineHeight: 48, letterSpacing: -0.8 },
  stats: { flexDirection: 'row', gap: spacing.sm },
  stat: { flex: 1, gap: 2, padding: spacing.md, borderRadius: radius.md, backgroundColor: palette.canvas },
  statValue: { ...weight.bold, fontSize: 18, lineHeight: 24, color: palette.navyText },
}));
