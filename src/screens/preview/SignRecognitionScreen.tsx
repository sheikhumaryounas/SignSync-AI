import React, { useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { palette, radius, spacing, useDirection, themedStyles, weight } from '../../theme';
import { RootStackParamList } from '../../types';
import { AppText, Button, Card, Chip, Input, Screen, StatusPill } from '../../components/ui';
import { usePreview } from '../../context/PreviewContext';
import { useFeedback } from '../../context/FeedbackContext';
import { useI18n } from '../../i18n';
import { HeaderBar } from '../../components/preview/HeaderBar';
import { FullscreenSignCamera } from '../../components/preview/FullscreenSignCamera';
import { OutputItem, signName, signNameEn, signWords } from '../../services/preview/aiEngine';
import { useRecognisableSigns } from '../../services/recognition/useRecognisableSigns';
import { SignGuess, SignResult } from '../../services/recognition/signApi';
import { FAILURES_BEFORE_HELP, logRepeatedFailures } from '../../services/recognition/recognitionLog';
import { linesFor } from '../../utils/format';

type Props = NativeStackScreenProps<RootStackParamList, 'SignRecognition'>;

const TYPED_MAX = 200;

export default function SignRecognitionScreen({ navigation }: Props) {
  const { preferences, addSession, speakText, isSpeaking, stopSpeaking } = usePreview();
  const { notify, haptic } = useFeedback();
  const { t, lang } = useI18n();
  const { row } = useDirection();
  const openedAt = useRef(Date.now());
  const modelSigns = useRecognisableSigns();
  // Accepted signs and typed text, in the order the signer added them (SRS 3.2.2: one sequence).
  const [items, setItems] = useState<OutputItem[]>([]);
  // The camera is open only while recording a sign, full screen (closed after an accepted sign).
  const [cameraOpen, setCameraOpen] = useState(false);
  // After the first recording the button reads "Record again" (until Clear starts over).
  const [recordedOnce, setRecordedOnce] = useState(false);
  const [unclear, setUnclear] = useState(false);
  // Signs not accepted in a row (SRS EUC3 rule 2 and exception 2).
  const [failures, setFailures] = useState(0);
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState('');
  const [lastMs, setLastMs] = useState<number | null>(null);

  // Only the signs made, by name ("Hello", "Thank you, Water"), with no sentence built around them.
  const output = signWords(items);
  const lines = linesFor(preferences.outputLanguage, output.english, output.urdu);
  const signsOnly = items.filter((i): i is Extract<OutputItem, { kind: 'sign' }> => i.kind === 'sign');
  const last = items[items.length - 1];

  // Everything signed so far, in the user's output language, when audio feedback is on (SRS EUC1 step 10).
  const speakSentence = (next: OutputItem[], options: { auto: boolean }) => {
    const o = signWords(next);
    const l = linesFor(preferences.outputLanguage, o.english, o.urdu);
    if (l.ur) speakText(l.ur, options);
    if (l.en) speakText(l.en, options);
  };

  const add = (item: OutputItem) => {
    const next = [...items, item];
    setItems(next);
    setFailures(0);
    speakSentence(next, { auto: true });
  };

  // Only accepted answers reach the output. notify() gives the banner and vibration; the words
  // signed so far are spoken above.
  const accept = (guess: SignGuess) => {
    const name = signName(guess.sign, lang);
    notify({ tone: 'success', message: t('rec.recognised', { name, n: Math.round(guess.confidence * 100) }), speak: false });
    add({ kind: 'sign', guess });
  };

  // An answer the server did not accept never becomes output: the signer is asked to sign again.
  const onResult = ({ guesses, processingMs, accepted }: SignResult) => {
    setLastMs(processingMs);
    setRecordedOnce(true);
    if (accepted && guesses.length) {
      accept(guesses[0]);
      // Done: close the camera so the translation on the page is in view.
      setCameraOpen(false);
      return;
    }
    const n = failures + 1;
    setFailures(n);
    if (n === FAILURES_BEFORE_HELP) logRepeatedFailures('sign_to_text');
    // The repeat prompt is a popup the signer may not be looking at: a warning they can feel,
    // and hear when audio feedback is on (SRS EUC3).
    haptic('warning');
    speakText(t('rec.notRecognisedTitle'), { auto: true });
    setUnclear(true);
  };

  const addTyped = () => {
    const text = draft.trim();
    if (!text) return;
    add({ kind: 'text', text });
    setDraft('');
    setTyping(false);
    haptic('success');
  };

  const clear = () => {
    setItems([]);
    setRecordedOnce(false);
    setFailures(0);
    stopSpeaking();
  };

  const onSave = () => {
    if (items.length === 0) {
      notify({ tone: 'warning', message: t('preview.nothingToSave') });
      return;
    }
    const names = signsOnly.map((i) => signNameEn(i.guess.sign));
    const parts = items.map((i) => (i.kind === 'sign' ? signNameEn(i.guess.sign) : i.text));
    addSession({
      userId: preferences.userId,
      title: `${t('home.modeSign')}: ${parts.slice(0, 2).join(', ')}`,
      modality: 'sign_to_text',
      inputText: parts.join(', '),
      outputTextUrdu: output.urdu,
      outputTextEnglish: output.english,
      signSequence: names,
      signConfidences: signsOnly.map((i) => i.guess.confidence),
      averageConfidence: signsOnly.length ? signsOnly.reduce((sum, i) => sum + i.guess.confidence, 0) / signsOnly.length : 0,
      duration: `${Math.max(1, Math.round((Date.now() - openedAt.current) / 1000))}s`,
      feedbackGiven: 'up',
    });
    notify({ tone: 'success', message: t('preview.saved') });
  };

  const onSpeak = () => {
    if (isSpeaking) stopSpeaking();
    else speakSentence(items, { auto: false });
  };

  return (
    <Screen
      edges={['top', 'bottom']}
      contentStyle={styles.content}
      header={<HeaderBar title={t('home.modeSign')} onBack={navigation.goBack} />}
    >
      <Button
        title={recordedOnce ? t('rec.recordAgain') : t('signApi.record')}
        icon="videocam-outline"
        variant="teal"
        onPress={() => setCameraOpen(true)}
      />

      {/* The alternative input mode (SRS EUC3 rule 2), next to the camera because it is another
          way to say something. Typed words join the signed words in Translation below, where the
          hearing person reads and hears them. */}
      {typing ? (
        <Card style={styles.card}>
          <Input
            label={t('rec.typeLabel')}
            value={draft}
            onChangeText={setDraft}
            placeholder={t('rec.typePlaceholder')}
            maxLength={TYPED_MAX}
            returnKeyType="done"
            onSubmitEditing={addTyped}
            autoFocus
            urdu={lang === 'ur'}
            raised
          />
          <View style={[styles.actions, row]}>
            <Button title={t('common.cancel')} variant="ghost" style={styles.flex} onPress={() => setTyping(false)} />
            <Button title={t('rec.typeAdd')} style={styles.flex} disabled={!draft.trim()} onPress={addTyped} />
          </View>
        </Card>
      ) : (
        <Button title={t('rec.typeInstead')} icon="keypad-outline" variant="ghost" onPress={() => setTyping(true)} />
      )}

      <Card style={styles.card}>
        <View style={[styles.between, row]}>
          <AppText variant="heading" accessibilityRole="header">
            {t('rec.output')}
          </AppText>
          {/* The score of the last accepted sign; typed text has none. */}
          {last?.kind === 'sign' ? <StatusPill label={t('rec.confidence', { n: Math.round(last.guess.confidence * 100) })} tone="success" /> : null}
        </View>

        {items.length === 0 ? (
          <AppText variant="bodySm" color={palette.ink2}>
            {t('rec.placeholder')}
          </AppText>
        ) : (
          <View style={styles.output} accessibilityLiveRegion="polite">
            {lines.ur ? <AppText variant="urdu">{lines.ur}</AppText> : null}
            {lines.en ? <AppText style={styles.english}>{lines.en}</AppText> : null}
          </View>
        )}
        {lastMs !== null && signsOnly.length > 0 ? (
          <AppText variant="caption">{t('rec.processed', { s: (lastMs / 1000).toFixed(1) })}</AppText>
        ) : null}

        {items.length > 0 ? (
          <View style={styles.group}>
            <AppText variant="label">{t('rec.stream')}</AppText>
            <View style={[styles.chips, row]}>
              {items.map((item, i) => {
                const label = item.kind === 'sign' ? signName(item.guess.sign, lang) : item.text;
                return (
                  <View key={i} style={[styles.token, row]}>
                    {item.kind === 'text' ? <Ionicons name="keypad-outline" size={14} color={palette.tealInk} /> : null}
                    <AppText variant="caption" color={palette.tealInk} style={styles.tokenText} numberOfLines={1}>
                      {label}
                    </AppText>
                    <Pressable
                      onPress={() => setItems((prev) => prev.filter((_, at) => at !== i))}
                      hitSlop={10}
                      accessibilityRole="button"
                      accessibilityLabel={t('rec.remove', { name: label })}
                    >
                      <Ionicons name="close" size={15} color={palette.tealInk} />
                    </Pressable>
                  </View>
                );
              })}
            </View>
          </View>
        ) : null}

        {items.length > 0 ? (
          <View style={[styles.actions, row]}>
            <Button
              title={isSpeaking ? t('preview.stopSpeaking') : t('preview.speakAloud')}
              icon={isSpeaking ? 'stop' : 'volume-high-outline'}
              variant="ghost"
              style={styles.flex}
              onPress={onSpeak}
            />
            <Button title={t('preview.save')} style={styles.flex} onPress={onSave} />
          </View>
        ) : null}
        {items.length > 0 ? <Button title={t('preview.clear')} variant="danger" onPress={clear} /> : null}
      </Card>

      <Card style={styles.card}>
        <AppText variant="heading" accessibilityRole="header">
          {t('rec.modelTitle')}
        </AppText>
        <AppText variant="bodySm" color={palette.ink2}>
          {t('rec.modelNote', { n: modelSigns.length })}
        </AppText>
        <View style={[styles.chips, row]}>
          {modelSigns.map((sign) => (
            <Chip key={sign.id} label={signName(sign, lang)} />
          ))}
        </View>
      </Card>

      <FullscreenSignCamera
        visible={cameraOpen}
        onResult={onResult}
        unclear={unclear}
        failures={failures}
        onSignAgain={() => setUnclear(false)}
        onTypeInstead={() => {
          setUnclear(false);
          setCameraOpen(false);
          setTyping(true);
        }}
        onClose={() => {
          setUnclear(false);
          setCameraOpen(false);
        }}
      />
    </Screen>
  );
}

const styles = themedStyles(() => ({
  content: { paddingTop: spacing.md },
  card: { gap: spacing.md },
  between: { alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  output: { gap: spacing.xs },
  english: { ...weight.semibold, fontSize: 17, lineHeight: 24, color: palette.navyText },
  group: { gap: spacing.sm },
  chips: { flexWrap: 'wrap', gap: spacing.sm },
  token: {
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    maxWidth: '100%',
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: palette.tealSoft,
  },
  tokenText: { ...weight.medium, flexShrink: 1 },
  actions: { gap: spacing.sm },
  flex: { flex: 1 },
}));
