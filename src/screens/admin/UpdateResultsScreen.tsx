import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { palette, radius, spacing, themedStyles, useDirection, weight } from '../../theme';
import { AppText, Button, Card, IconButton, Input, Notice, Screen } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useFeedback } from '../../context/FeedbackContext';
import { apiErrorText, useI18n } from '../../i18n';
import { api, EvaluationInput, EvaluationResults, ModelVersion } from '../../services/api';
import { RootStackParamList } from '../../types';
import { pct, signLabel } from './metricsFormat';

type Props = NativeStackScreenProps<RootStackParamList, 'UpdateResults'>;

interface Row {
  sign: string;
  p: string;
  r: string;
  f: string;
  n: string;
}

// Percent text ("85.3" or "85.3%") to a fraction; NaN when it is not a number from 0 to 100.
function toFraction(text: string): number {
  const v = Number(text.replace('%', '').replace(',', '.').trim());
  return text.trim() !== '' && Number.isFinite(v) && v >= 0 && v <= 100 ? v / 100 : NaN;
}

function toCount(text: string): number {
  const v = Number(text.trim());
  return text.trim() !== '' && Number.isInteger(v) && v >= 0 ? v : NaN;
}

const asPercent = (x: number | undefined) => (x === undefined ? '' : String(Math.round(x * 1000) / 10));
const today = () => new Date().toISOString().slice(0, 10);
const MISTAKE_RE = /^\s*(\S+)\s*(?:>|->|→)\s*(\S+)\s+(\d+)\s*$/;

// Admins keep the test results up to date: either a new model version, or a correction.
// The overall figures are worked out from the per-sign table, so they always agree with it.
export default function UpdateResultsScreen({ navigation, route }: Props) {
  const { accessToken } = useAuth();
  const { notify } = useFeedback();
  const { t, lang } = useI18n();
  const { row, back } = useDirection();
  const editId = route.params?.versionId;

  const [current, setCurrent] = useState<ModelVersion | null>(null);
  const [version, setVersion] = useState('');
  const [releasedAt, setReleasedAt] = useState(today());
  // The model id the recognition server reports for this version (shown on the Deployed model card).
  const [serverModel, setServerModel] = useState('');
  const [signers, setSigners] = useState('');
  const [train, setTrain] = useState('');
  const [val, setVal] = useState('');
  const [stress, setStress] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [newSign, setNewSign] = useState('');
  const [mistakes, setMistakes] = useState('');
  // Overall figures as printed in the report. The table gives the same numbers up to rounding,
  // so they are typed in and the table's figures are offered as a check.
  const [overallText, setOverallText] = useState({ accuracy: '', precision: '', recall: '', f1: '' });
  const [showErrors, setShowErrors] = useState(false);
  const [formError, setFormError] = useState<string>();
  const [saving, setSaving] = useState(false);

  // Start from the version being corrected, or from production when adding new results,
  // so the admin only changes what moved.
  useEffect(() => {
    if (!accessToken) return;
    (async () => {
      try {
        const versions = await api.metrics.versions(accessToken);
        const base = versions.find((v) => v.id === editId) ?? versions.find((v) => v.status === 'production') ?? versions[0];
        if (!base) return;
        // Prefills the form; not a dashboard view.
        const { results } = await api.metrics.summary(accessToken, base.id, 30, { audit: false });
        setCurrent(base);
        fill(results);
        setServerModel(base.serverModel ?? '');
        if (editId) {
          setVersion(base.version);
          setReleasedAt(base.releasedAt);
        }
      } catch (e) {
        setFormError(apiErrorText(e, t));
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken, editId]);

  const fill = (r: EvaluationResults) => {
    setSigners(String(r.testSigners));
    setTrain(asPercent(r.trainAccuracy));
    setVal(asPercent(r.valAccuracy));
    setStress(asPercent(r.stressAccuracy));
    setRows(r.perSign.map((s) => ({ sign: s.sign, p: asPercent(s.precision), r: asPercent(s.recall), f: asPercent(s.f1), n: String(s.recordings) })));
    setMistakes(r.mistakes.map((m) => `${m.actual} > ${m.predicted} ${m.count}`).join('\n'));
    setOverallText({ accuracy: asPercent(r.accuracy), precision: asPercent(r.precision), recall: asPercent(r.recall), f1: asPercent(r.f1) });
  };

  const parsed = useMemo(
    () => rows.map((r) => ({ sign: r.sign, precision: toFraction(r.p), recall: toFraction(r.r), f1: toFraction(r.f), recordings: toCount(r.n) })),
    [rows]
  );
  const tableOk = parsed.length > 0 && parsed.every((s) => [s.precision, s.recall, s.f1, s.recordings].every(Number.isFinite));
  const total = tableOk ? parsed.reduce((sum, s) => sum + s.recordings, 0) : 0;
  const mean = (k: 'precision' | 'recall' | 'f1') => parsed.reduce((sum, s) => sum + s[k], 0) / parsed.length;
  // Accuracy is correct answers over all recordings: each sign's recall weighted by its recordings.
  const fromTable =
    tableOk && total > 0
      ? { accuracy: parsed.reduce((sum, s) => sum + s.recall * s.recordings, 0) / total, precision: mean('precision'), recall: mean('recall'), f1: mean('f1') }
      : null;

  const setCell = (i: number, key: keyof Omit<Row, 'sign'>, value: string) =>
    setRows((list) => list.map((r, j) => (j === i ? { ...r, [key]: value } : r)));

  const addSign = () => {
    const label = newSign.trim().toLowerCase();
    if (!label || rows.some((r) => r.sign === label)) return;
    setRows((list) => [...list, { sign: label, p: '', r: '', f: '', n: '' }]);
    setNewSign('');
  };

  const optional = (text: string) => (text.trim() === '' ? undefined : toFraction(text));

  const onSave = async () => {
    if (!accessToken) return;
    setShowErrors(true);
    setFormError(undefined);

    const lines = mistakes.split('\n').filter((l) => l.trim());
    const badLine = lines.findIndex((l) => !MISTAKE_RE.test(l));
    if (badLine >= 0) {
      setFormError(t('results.invalidMistake', { n: badLine + 1 }));
      return;
    }
    const extra = [optional(train), optional(val), optional(stress)];
    const signerCount = toCount(signers);
    const overall = {
      accuracy: toFraction(overallText.accuracy),
      precision: toFraction(overallText.precision),
      recall: toFraction(overallText.recall),
      f1: toFraction(overallText.f1),
    };
    if (
      !version.trim() ||
      !tableOk ||
      !Object.values(overall).every(Number.isFinite) ||
      !Number.isFinite(signerCount) ||
      signerCount < 1 ||
      extra.some((x) => x !== undefined && Number.isNaN(x))
    ) {
      setFormError(t('results.invalid'));
      return;
    }

    const input: EvaluationInput = {
      version: version.trim(),
      releasedAt: releasedAt.trim(),
      serverModel: serverModel.trim() || undefined,
      ...overall,
      trainAccuracy: extra[0],
      valAccuracy: extra[1],
      stressAccuracy: extra[2],
      testRecordings: total,
      testSigners: signerCount,
      perSign: parsed,
      mistakes: lines.map((l) => {
        const [, actual, predicted, count] = l.match(MISTAKE_RE)!;
        return { actual: actual.toLowerCase(), predicted: predicted.toLowerCase(), count: Number(count) };
      }),
    };

    setSaving(true);
    try {
      const saved = await api.metrics.publishResults(accessToken, input, editId);
      notify({ tone: 'success', message: editId ? t('results.saved') : t('results.published', { version: saved.version }) });
      navigation.goBack();
    } catch (e) {
      setFormError(apiErrorText(e, t));
      setSaving(false);
    }
  };

  const bad = (text: string, parse: (s: string) => number) => showErrors && !Number.isFinite(parse(text));

  return (
    <Screen
      edges={['top', 'bottom']}
      footer={<Button title={editId ? t('results.save') : t('results.publish')} onPress={onSave} loading={saving} disabled={!rows.length} />}
    >
      <View style={[styles.head, row]}>
        <IconButton icon={back} onPress={navigation.goBack} accessibilityLabel={t('common.back')} />
        <AppText variant="title" accessibilityRole="header" style={styles.flex}>
          {editId ? t('results.titleEdit') : t('results.titleNew')}
        </AppText>
      </View>
      <AppText variant="bodySm" color={palette.ink2}>
        {editId ? t('results.introEdit', { version: current?.version ?? '' }) : t('results.introNew', { current: current?.version ?? '' })}
      </AppText>

      <Input
        label={t('results.version')}
        value={version}
        onChangeText={setVersion}
        placeholder={t('results.versionHint')}
        error={showErrors && !version.trim() ? t('results.invalid') : undefined}
        maxLength={60}
        raised
      />
      <Input
        label={t('results.serverModel')}
        value={serverModel}
        onChangeText={setServerModel}
        hint={t('results.serverModelHint')}
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={80}
        raised
      />
      <Input label={t('results.date')} value={releasedAt} onChangeText={setReleasedAt} keyboardType="numbers-and-punctuation" maxLength={10} raised />
      <Input
        label={t('results.signers')}
        value={signers}
        onChangeText={setSigners}
        keyboardType="number-pad"
        error={bad(signers, toCount) ? t('results.invalid') : undefined}
        maxLength={4}
        raised
      />

      <View style={styles.gap}>
        <AppText variant="label">{t('results.splits')}</AppText>
        <View style={[styles.splitRow, row]}>
          {(
            [
              ['results.train', train, setTrain],
              ['results.val', val, setVal],
              ['results.stress', stress, setStress],
            ] as const
          ).map(([label, value, set]) => (
            <View key={label} style={styles.flex}>
              <AppText variant="caption">{t(label)}</AppText>
              <TextInput
                value={value}
                onChangeText={set}
                keyboardType="decimal-pad"
                style={[styles.cell, showErrors && value.trim() !== '' && Number.isNaN(toFraction(value)) ? styles.cellBad : null]}
                accessibilityLabel={`${t(label)} %`}
                maxLength={5}
              />
            </View>
          ))}
        </View>
      </View>

      <View style={styles.gap}>
        <AppText variant="label">{t('results.perSign')}</AppText>
        <AppText variant="caption">{t('results.perSignHint')}</AppText>
      </View>
      <Card style={styles.table}>
        <View style={[styles.tr, row]}>
          <AppText variant="label" style={styles.signCol}>
            {t('metrics.colSign')}
          </AppText>
          {(['results.colP', 'results.colR', 'results.colF', 'results.colN'] as const).map((k) => (
            <AppText key={k} variant="label" style={styles.numCol} align="center">
              {t(k)}
            </AppText>
          ))}
          <View style={styles.removeCol} />
        </View>
        {rows.map((r, i) => (
          <View key={r.sign} style={[styles.tr, styles.rowLine, row]}>
            <AppText variant="bodySm" style={styles.signCol} numberOfLines={1}>
              {signLabel(r.sign, lang)}
            </AppText>
            {(['p', 'r', 'f', 'n'] as const).map((k) => (
              <TextInput
                key={k}
                value={r[k]}
                onChangeText={(v) => setCell(i, k, v)}
                keyboardType={k === 'n' ? 'number-pad' : 'decimal-pad'}
                style={[styles.cell, styles.numCol, bad(r[k], k === 'n' ? toCount : toFraction) ? styles.cellBad : null]}
                accessibilityLabel={`${signLabel(r.sign, lang)} ${k === 'n' ? 'n' : k === 'f' ? 'F1' : k.toUpperCase()}`}
                maxLength={5}
              />
            ))}
            <Pressable
              onPress={() => setRows((list) => list.filter((_, j) => j !== i))}
              hitSlop={8}
              style={styles.removeCol}
              accessibilityRole="button"
              accessibilityLabel={t('results.remove', { sign: signLabel(r.sign, lang) })}
            >
              <Ionicons name="close" size={16} color={palette.muted} />
            </Pressable>
          </View>
        ))}
        <View style={[styles.tr, styles.rowLine, row]}>
          <TextInput
            value={newSign}
            onChangeText={setNewSign}
            placeholder={t('results.newSign')}
            placeholderTextColor={palette.muted}
            autoCapitalize="none"
            autoCorrect={false}
            onSubmitEditing={addSign}
            style={[styles.cell, styles.flex, styles.left]}
            maxLength={40}
          />
          <Button title={t('results.addSign')} variant="ghost" fullWidth={false} onPress={addSign} disabled={!newSign.trim()} />
        </View>
      </Card>

      <Card style={styles.gap}>
        <AppText variant="label">{t('results.overall')}</AppText>
        <View style={[styles.splitRow, row]}>
          {(['accuracy', 'precision', 'recall', 'f1'] as const).map((k) => (
            <View key={k} style={styles.flex}>
              <AppText variant="caption" numberOfLines={1}>
                {t(`metrics.${k}`)}
              </AppText>
              <TextInput
                value={overallText[k]}
                onChangeText={(v) => setOverallText((o) => ({ ...o, [k]: v }))}
                keyboardType="decimal-pad"
                style={[styles.cell, bad(overallText[k], toFraction) ? styles.cellBad : null]}
                accessibilityLabel={`${t(`metrics.${k}`)} %`}
                maxLength={5}
              />
            </View>
          ))}
        </View>
        <AppText variant="caption">{t('results.recordings', { n: total })}</AppText>
        {fromTable ? (
          <View style={[styles.splitRow, row, styles.center]}>
            <AppText variant="caption" style={styles.flex}>
              {t('results.fromTable', { a: pct(fromTable.accuracy), p: pct(fromTable.precision), r: pct(fromTable.recall), f: pct(fromTable.f1) })}
            </AppText>
            <Pressable
              onPress={() =>
                setOverallText({
                  accuracy: asPercent(fromTable.accuracy),
                  precision: asPercent(fromTable.precision),
                  recall: asPercent(fromTable.recall),
                  f1: asPercent(fromTable.f1),
                })
              }
              hitSlop={8}
              accessibilityRole="button"
            >
              <AppText variant="caption" color={palette.tealInk} style={styles.link}>
                {t('results.useTable')}
              </AppText>
            </Pressable>
          </View>
        ) : null}
      </Card>

      <Input
        label={t('results.mistakes')}
        value={mistakes}
        onChangeText={setMistakes}
        hint={t('results.mistakesHint')}
        multiline
        autoCapitalize="none"
        autoCorrect={false}
        raised
      />

      {formError ? <Notice tone="error" message={formError} /> : null}
    </Screen>
  );
}

const styles = themedStyles(() => ({
  head: { alignItems: 'center', gap: spacing.sm },
  flex: { flex: 1, minWidth: 0 },
  gap: { gap: spacing.xs },
  splitRow: { gap: spacing.sm },
  table: { paddingVertical: spacing.xs },
  tr: { alignItems: 'center', gap: 6, paddingVertical: 6 },
  rowLine: { borderTopWidth: 1, borderTopColor: palette.line2 },
  signCol: { flex: 1.6, minWidth: 0 },
  numCol: { flex: 1 },
  removeCol: { width: 20, alignItems: 'center' },
  cell: {
    height: 36,
    borderWidth: 1,
    borderColor: palette.line,
    borderRadius: radius.sm,
    backgroundColor: palette.surface,
    color: palette.ink,
    paddingHorizontal: 6,
    fontSize: 14,
    textAlign: 'center',
  },
  left: { textAlign: 'left' },
  cellBad: { borderColor: palette.error, backgroundColor: palette.errorSoft },
  center: { alignItems: 'center' },
  link: { ...weight.semibold },
}));
