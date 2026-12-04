import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { palette, radius, spacing, themedStyles, weight } from '../../theme';
import { AppText, BrandBand, Button, Card, Chip, ConfirmDialog, Notice, SectionLabel, Stagger, StatusPill, usePullRefresh } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useFeedback } from '../../context/FeedbackContext';
import { apiErrorText, StringKey, useI18n } from '../../i18n';
import { api, FlaggedLog, LATENCY_BUDGET_MS, MetricsSummary, ModelVersion } from '../../services/api';
import { whenLabel } from '../../utils/format';
import { latencyParts, pct, signed, signLabel } from './metricsFormat';
import { DeployedModelCard } from './DeployedModelCard';

const RANGES = [7, 30, 90];
const FLAGS_PREVIEW = 3;
const SIGNS_PREVIEW = 5;
const newVisitId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const cacheKey = (versionId: string, days: number) => `signsync.metrics.cache.${versionId}.${days}`;

// Fetch a summary; if the service fails, fall back to the last copy with a stale notice (EUC4 exception 1).
async function loadSummary(token: string, versionId: string, days: number, audit: boolean, visitId: string): Promise<MetricsSummary> {
  try {
    const fresh = await api.metrics.summary(token, versionId, days, { audit, visitId });
    AsyncStorage.setItem(cacheKey(versionId, days), JSON.stringify(fresh)).catch(() => undefined);
    return fresh;
  } catch (e) {
    const cached = await AsyncStorage.getItem(cacheKey(versionId, days)).catch(() => null);
    if (cached) return { ...(JSON.parse(cached) as MetricsSummary), stale: true };
    throw e;
  }
}

export default function MetricsScreen() {
  const navigation = useNavigation<any>();
  const { accessToken } = useAuth();
  const { notify } = useFeedback();
  const { t, lang } = useI18n();
  const [versions, setVersions] = useState<ModelVersion[]>([]);
  const [versionId, setVersionId] = useState<string | null>(null);
  const [days, setDays] = useState(30);
  const [summary, setSummary] = useState<MetricsSummary | null>(null);
  const [previous, setPrevious] = useState<MetricsSummary | null>(null);
  const [error, setError] = useState<string>();
  const [flags, setFlags] = useState<FlaggedLog[]>([]);
  const [showAllFlags, setShowAllFlags] = useState(false);
  const [resolving, setResolving] = useState<FlaggedLog | null>(null);
  const [modelRefresh, setModelRefresh] = useState(0);
  const [showAllSigns, setShowAllSigns] = useState(false);
  // Bumped each time the screen comes back into view (not the first time), for example after
  // an admin published or corrected results.
  const [returns, setReturns] = useState(0);
  const firstFocus = useRef(true);
  const knownIds = useRef<Set<string>>(new Set());
  // One id per opening of the dashboard, so each opening is logged once (SRS EUC4 post-condition 2).
  const visitId = useRef(newVisitId());

  useEffect(
    () =>
      navigation.addListener('focus', () => {
        if (firstFocus.current) firstFocus.current = false;
        else {
          visitId.current = newVisitId();
          setReturns((n) => n + 1);
        }
      }),
    [navigation]
  );

  useEffect(() => {
    if (!accessToken) return;
    api.metrics
      .versions(accessToken)
      .then((list) => {
        const production = (list.find((v) => v.status === 'production') ?? list[0])?.id ?? null;
        const added = knownIds.current.size > 0 && list.some((v) => !knownIds.current.has(v.id));
        knownIds.current = new Set(list.map((v) => v.id));
        setVersions(list);
        // A newly published version is shown straight away; otherwise keep the admin's choice.
        setVersionId((cur) => (!added && cur && list.some((v) => v.id === cur) ? cur : production));
      })
      .catch((e) => setError(apiErrorText(e, t)));
  }, [accessToken, t, returns]);

  // The previous release is the baseline for the deltas shown next to each figure.
  const prevVersion = versions[versions.findIndex((v) => v.id === versionId) + 1];

  const refresh = useCallback(async () => {
    if (!accessToken || !versionId) return;
    setError(undefined);
    // SRS EUC4 step 6: the date range filters latency, inference time and flagged results.
    api.metrics.flagged(accessToken, days).then(setFlags).catch(() => undefined);
    try {
      const [cur, prev] = await Promise.all([
        loadSummary(accessToken, versionId, days, true, visitId.current),
        // The previous version only gives the baseline for the deltas: not a view of its own.
        prevVersion ? loadSummary(accessToken, prevVersion.id, days, false, visitId.current) : Promise.resolve(null),
      ]);
      setSummary(cur);
      setPrevious(prev);
    } catch (e) {
      setError(apiErrorText(e, t));
    }
  }, [accessToken, versionId, days, prevVersion, t]);

  // Pull down: re-read the figures and the flagged predictions.
  const refreshControl = usePullRefresh(() => {
    setModelRefresh((n) => n + 1);
    return refresh();
  });

  useEffect(() => {
    refresh();
  }, [refresh, returns]);

  const openFlags = flags.filter((f) => !f.resolved).sort((a, b) => a.confidence - b.confidence);
  const shownFlags = showAllFlags ? openFlags : openFlags.slice(0, FLAGS_PREVIEW);
  const delta = (k: 'accuracy' | 'precision' | 'recall' | 'f1') =>
    summary && previous ? signed((summary[k] - previous[k]) * 100) : null;

  const onResolve = async () => {
    if (!accessToken || !resolving) return;
    await api.metrics.resolveFlag(accessToken, resolving.id);
    setFlags((list) => list.map((f) => (f.id === resolving.id ? { ...f, resolved: true } : f)));
    setResolving(null);
    notify({ tone: 'success', message: t('metrics.resolved') });
  };

  const version = versions.find((v) => v.id === versionId);
  const lat = summary?.latency;
  const overBudget = !!lat && lat.totalMs > LATENCY_BUDGET_MS;
  const results = summary?.results;
  // Weakest first: those are the signs that need more training data.
  const signs = [...(results?.perSign ?? [])].sort((a, b) => a.f1 - b.f1);
  const shownSigns = showAllSigns ? signs : signs.slice(0, SIGNS_PREVIEW);
  const opt = (x?: number) => (x === undefined ? '—' : pct(x));

  return (
    <View style={styles.root}>
      <BrandBand circuitPosition="top">
        <View>
          <AppText variant="caption" color={palette.onNavyMuted}>
            {t('admin.label')} · {t('metrics.title')}
          </AppText>
          <View style={styles.versionRow}>
            <AppText variant="title" color={palette.onNavy} numberOfLines={1} adjustsFontSizeToFit style={styles.shrink}>
              {version?.version ?? '—'}
            </AppText>
            {version ? <StatusPill label={t(`metrics.${version.status}` as StringKey)} tone={version.status === 'production' ? 'live' : 'info'} /> : null}
          </View>
        </View>
        <View>
          <AppText style={styles.big}>{summary ? pct(summary.accuracy) : '—'}</AppText>
          <AppText variant="caption" color={palette.onNavyMuted}>
            {t('metrics.accuracy')}
            {delta('accuracy') && prevVersion ? ` · ${t('metrics.vsPrev', { delta: delta('accuracy')!, version: prevVersion.version })}` : ''}
          </AppText>
        </View>
        {versions.length > 1 ? (
          <View style={styles.chips}>
            <Chip
              label={t('metrics.compare')}
              tone="glass"
              onPress={() => navigation.navigate('CompareVersions', { a: versionId, b: prevVersion?.id, days })}
            />
          </View>
        ) : null}
      </BrandBand>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} refreshControl={refreshControl}>
        <Stagger delay={120}>
        {error ? <Notice tone="error" message={error} /> : null}
        {summary?.stale ? <Notice tone="warning" message={t('metrics.stale')} /> : null}

        <View style={styles.gap}>
          <AppText variant="label">{t('metrics.version')}</AppText>
          <View style={styles.chips}>
            {versions.map((v) => (
              <Chip key={v.id} label={v.version} selected={v.id === versionId} onPress={() => setVersionId(v.id)} />
            ))}
          </View>
        </View>

        <View style={styles.kpis}>
          {(['precision', 'recall', 'f1'] as const).map((k) => (
            <Card key={k} style={styles.kpi}>
              <AppText variant="label" numberOfLines={1}>
                {t(`metrics.${k}` as StringKey)}
              </AppText>
              <AppText style={styles.kpiValue}>{summary ? pct(summary[k]) : '—'}</AppText>
              {delta(k) ? (
                <AppText variant="caption" color={delta(k)!.startsWith('+') ? palette.success : palette.error}>
                  {delta(k)}
                </AppText>
              ) : null}
            </Card>
          ))}
        </View>
        <AppText variant="caption">{t('metrics.kpiNote')}</AppText>

        {results ? (
          <Card style={styles.gap}>
            <View style={styles.between}>
              <AppText variant="label">{t('metrics.results')}</AppText>
              <Pressable
                onPress={() => navigation.navigate('UpdateResults', { versionId: versionId ?? undefined })}
                hitSlop={8}
                accessibilityRole="button"
              >
                <AppText variant="caption" color={palette.tealInk} style={styles.link}>
                  {t('metrics.editResults')}
                </AppText>
              </Pressable>
            </View>
            <AppText variant="caption">
              {t('metrics.resultsLine', { n: results.testRecordings.toLocaleString('en-US'), signers: results.testSigners })}
            </AppText>
            {results.trainAccuracy !== undefined || results.valAccuracy !== undefined || results.stressAccuracy !== undefined ? (
              <AppText variant="caption">
                {t('metrics.splits', { train: opt(results.trainAccuracy), val: opt(results.valAccuracy), stress: opt(results.stressAccuracy) })}
              </AppText>
            ) : null}

            <View style={[styles.signRow, styles.signHead]}>
              <AppText variant="label" style={styles.signName}>
                {t('metrics.colSign')}
              </AppText>
              {(['results.colP', 'results.colR', 'results.colF'] as const).map((k) => (
                <AppText key={k} variant="label" style={styles.signNum}>
                  {t(k).replace(' %', '')}
                </AppText>
              ))}
            </View>
            {shownSigns.map((s) => (
              <View key={s.sign} style={styles.signRow}>
                <AppText variant="bodySm" style={styles.signName} numberOfLines={1}>
                  {signLabel(s.sign, lang)}
                </AppText>
                {[s.precision, s.recall, s.f1].map((x, i) => (
                  <AppText key={i} style={[styles.signNum, styles.num, i === 2 && x < 0.8 ? { color: palette.warning } : null]}>
                    {pct(x)}
                  </AppText>
                ))}
              </View>
            ))}
            {signs.length > SIGNS_PREVIEW ? (
              <Pressable onPress={() => setShowAllSigns((v) => !v)} hitSlop={8} accessibilityRole="button">
                <AppText variant="caption" color={palette.tealInk} style={styles.link}>
                  {showAllSigns ? t('metrics.showLess') : t('metrics.showAll', { n: signs.length })}
                </AppText>
              </Pressable>
            ) : null}

            {results.mistakes.length ? (
              <View style={styles.gapXs}>
                <AppText variant="label">{t('metrics.mistakes')}</AppText>
                {results.mistakes.map((m) => (
                  <View key={`${m.actual}-${m.predicted}`} style={styles.between}>
                    <AppText variant="bodySm" style={styles.flex} numberOfLines={1}>
                      {t('metrics.mistakeLine', { actual: signLabel(m.actual, lang), predicted: signLabel(m.predicted, lang) })}
                    </AppText>
                    <AppText style={styles.num}>×{m.count}</AppText>
                  </View>
                ))}
              </View>
            ) : null}

            <AppText variant="caption" color={palette.muted}>
              {t('metrics.updatedBy', { when: whenLabel(results.updatedAt, t, lang), name: results.updatedBy })}
            </AppText>
            <Button title={t('metrics.newResults')} variant="ghost" onPress={() => navigation.navigate('UpdateResults')} />
          </Card>
        ) : null}

        <View style={[styles.gap, styles.section]}>
          <AppText variant="heading">{t('metrics.usage')}</AppText>
          <View style={styles.chips}>
            {RANGES.map((d) => (
              <Chip key={d} label={t('metrics.days', { n: d })} selected={d === days} onPress={() => setDays(d)} />
            ))}
          </View>
          <AppText variant="caption">{t('metrics.usageNote')}</AppText>
        </View>
        <DeployedModelCard refreshKey={modelRefresh} production={versions.find((v) => v.status === 'production')} />

        {summary ? (
          <Card style={styles.gap}>
            <View style={styles.between}>
              <AppText variant="label">{t('metrics.latency')}</AppText>
              {lat ? (
                <AppText style={styles.latValue}>
                  {(lat.totalMs / 1000).toFixed(2)} s{' '}
                  <AppText variant="caption" color={palette.muted}>
                    {t('metrics.ofBudget', { s: LATENCY_BUDGET_MS / 1000 })}
                  </AppText>
                </AppText>
              ) : null}
            </View>
            {lat ? (
              <>
                <View style={styles.stack} accessibilityLabel={`${t('metrics.latency')} ${(lat.totalMs / 1000).toFixed(2)} s`}>
                  {latencyParts.map((p) => (
                    <View key={p.key} style={{ width: `${(lat[p.key] / Math.max(LATENCY_BUDGET_MS, lat.totalMs)) * 100}%`, backgroundColor: p.color }} />
                  ))}
                </View>
                <View style={styles.legend}>
                  {latencyParts.map((p) => (
                    <View key={p.key} style={styles.legendItem}>
                      <View style={[styles.swatch, { backgroundColor: p.color }]} />
                      <AppText variant="caption">
                        {t(p.label)} {lat[p.key]} ms
                      </AppText>
                    </View>
                  ))}
                </View>
                <View style={styles.between}>
                  <AppText variant="bodySm">{t('metrics.inferenceTime')}</AppText>
                  <AppText style={styles.num}>{lat.inferenceMs} ms</AppText>
                </View>
                {overBudget ? <Notice tone="warning" message={t('metrics.overBudget')} /> : null}
                <AppText variant="caption" color={palette.muted}>
                  {t('metrics.sessions', { n: summary.sessions })}
                  {summary.models.length ? ` · ${t('metrics.servedBy', { model: summary.models.join(', ') })}` : ''}
                </AppText>
              </>
            ) : (
              <AppText variant="caption">{t('metrics.noLatency')}</AppText>
            )}
          </Card>
        ) : null}

        <SectionLabel
          label={t('metrics.flagged')}
          actionLabel={openFlags.length > FLAGS_PREVIEW ? (showAllFlags ? t('metrics.showLess') : t('metrics.showAll', { n: openFlags.length })) : undefined}
          onAction={() => setShowAllFlags((s) => !s)}
        />
        {openFlags.length === 0 ? (
          <AppText variant="caption">{t('metrics.allClear')}</AppText>
        ) : (
          shownFlags.map((f) => (
            <Card key={f.id} onPress={() => setResolving(f)} style={styles.flag} accessibilityLabel={`${f.predictedSign} ${f.confidence.toFixed(2)}`}>
              <View style={styles.flex}>
                <AppText variant="heading">{signLabel(f.predictedSign, lang)}</AppText>
                <AppText variant="caption" numberOfLines={1}>
                  {f.confirmedSign ? `${t('metrics.confirmedAs', { sign: f.confirmedSign })} · ` : ''}
                  {t('metrics.flagLine', { ref: f.sessionRef, when: whenLabel(f.createdAt, t, lang) })}
                </AppText>
              </View>
              <View style={styles.conf}>
                <AppText style={styles.confText}>{f.confidence.toFixed(2)}</AppText>
              </View>
            </Card>
          ))
        )}
        {openFlags.length ? (
          <AppText variant="caption" color={palette.muted}>
            {t('metrics.open', { n: openFlags.length })}
          </AppText>
        ) : null}
        </Stagger>
      </ScrollView>

      <ConfirmDialog
        visible={!!resolving}
        title={t('metrics.resolveTitle')}
        message={t('metrics.resolveMsg')}
        confirmLabel={t('metrics.resolve')}
        cancelLabel={t('common.cancel')}
        onCancel={() => setResolving(null)}
        onConfirm={onResolve}
      />
    </View>
  );
}

const styles = themedStyles(() => ({
  root: { flex: 1, backgroundColor: palette.canvas },
  versionRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: 2 },
  shrink: { flexShrink: 1 },
  section: { marginTop: spacing.sm },
  big: { ...weight.bold, fontSize: 34, lineHeight: 40, letterSpacing: -0.6, color: palette.onNavy },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  gap: { gap: spacing.sm },
  kpis: { flexDirection: 'row', gap: spacing.sm },
  kpi: { flex: 1, gap: 2, padding: spacing.md - 2 },
  kpiValue: { ...weight.bold, fontSize: 18, lineHeight: 24, color: palette.navyText },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  latValue: { ...weight.bold, fontSize: 14, lineHeight: 20, color: palette.navyText },
  stack: { flexDirection: 'row', height: 10, borderRadius: radius.sm, overflow: 'hidden', backgroundColor: palette.line2 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 4 },
  legendItem: { width: '50%', flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 8, height: 8, borderRadius: 2 },
  flag: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  conf: { backgroundColor: palette.errorSoft, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 3 },
  confText: { ...weight.semibold, fontSize: 11, lineHeight: 14, color: palette.error },
  flex: { flex: 1, minWidth: 0 },
  gapXs: { gap: spacing.xs },
  link: { ...weight.semibold },
  signRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  signHead: { paddingTop: spacing.xs },
  signName: { flex: 1.6, minWidth: 0 },
  signNum: { flex: 1, textAlign: 'right' },
  num: { ...weight.semibold, fontSize: 13, lineHeight: 18, color: palette.navyText },
}));
