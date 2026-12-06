import React, { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { palette, radius, spacing, useDirection, themedStyles, weight } from '../../theme';
import { AppText, Button, Input, Notice } from '../ui';
import { useI18n } from '../../i18n';
import { useFeedback } from '../../context/FeedbackContext';
import { OutputItem, signName, signWords } from '../../services/preview/aiEngine';
import { FAILURES_BEFORE_HELP, logRepeatedFailures } from '../../services/recognition/recognitionLog';
import { SignRecorder } from './SignRecorder';

interface SignCameraSheetProps {
  visible: boolean;
  onClose: () => void;
  /** The signer's message: accepted signs and typed text, in order. The sheet closes itself. */
  onSend: (items: OutputItem[]) => void;
}

const TYPED_MAX = 200;

// Bottom sheet with the camera, for one message from the signer inside the conversation. Signs are
// collected, by name, until Send. Only accepted signs are added (EUC1 rule 2); after a
// rejected sign the signer signs again, types instead (EUC3 rule 2) or carries on.
export function SignCameraSheet({ visible, onClose, onSend }: SignCameraSheetProps) {
  const { t, lang } = useI18n();
  const { haptic } = useFeedback();
  const { row } = useDirection();
  const insets = useSafeAreaInsets();
  // About half the screen (was a fixed 280), leaving room in the sheet for the title and Record button.
  const { height: windowHeight } = useWindowDimensions();
  const cameraHeight = Math.round(Math.min(480, Math.max(280, windowHeight * 0.45)));
  const [items, setItems] = useState<OutputItem[]>([]);
  const [unclear, setUnclear] = useState(false);
  const [failures, setFailures] = useState(0);
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState('');

  // Each opening starts a new message.
  useEffect(() => {
    if (!visible) return;
    setItems([]);
    setUnclear(false);
    setFailures(0);
    setTyping(false);
    setDraft('');
  }, [visible]);

  const add = (item: OutputItem) => {
    setItems((prev) => [...prev, item]);
    setUnclear(false);
    setFailures(0);
  };

  const addTyped = () => {
    const text = draft.trim();
    if (!text) return;
    add({ kind: 'text', text });
    setDraft('');
    setTyping(false);
    haptic('success');
  };

  const send = () => {
    if (!items.length) return;
    onSend(items);
    onClose();
  };

  // The same words the conversation will show once sent.
  const preview = signWords(items);
  const previewLine = lang === 'ur' ? preview.urdu : preview.english;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.scrim}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={t('common.cancel')} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.lg }]} accessibilityViewIsModal>
          <View style={styles.grab} />
          <View style={[styles.head, row]}>
            <AppText variant="title" accessibilityRole="header" style={styles.flex}>
              {t('chat.signTitle')}
            </AppText>
            <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button">
              <AppText variant="bodySm" color={palette.tealInk} style={styles.link}>
                {t('common.cancel')}
              </AppText>
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            {visible ? (
              <SignRecorder
                height={cameraHeight}
                onOpenSettings={onClose}
                paused={typing}
                onResult={({ guesses, accepted }) => {
                  // Same feel as Sign to text: success when the sign is taken, warning to sign again (SRS EUC3).
                  if (accepted && guesses.length) {
                    haptic('success');
                    add({ kind: 'sign', guess: guesses[0] });
                    return;
                  }
                  haptic('warning');
                  const n = failures + 1;
                  setFailures(n);
                  if (n === FAILURES_BEFORE_HELP) logRepeatedFailures('conversation');
                  setUnclear(true);
                }}
              />
            ) : null}

            {unclear ? (
              <Notice
                tone="warning"
                message={
                  failures >= FAILURES_BEFORE_HELP
                    ? t('rec.failedThree', { n: failures })
                    : `${t('rec.notRecognisedTitle')}. ${t('rec.notRecognisedBody')}`
                }
              />
            ) : null}

            {items.length ? (
              <View style={styles.group} accessibilityLiveRegion="polite">
                <AppText variant="label">{t('chat.yourMessage')}</AppText>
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
                <AppText variant="body">{previewLine}</AppText>
              </View>
            ) : null}

            {typing ? (
              <View style={styles.group}>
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
                <View style={[styles.row, row]}>
                  <Button title={t('common.cancel')} variant="ghost" style={styles.flex} onPress={() => setTyping(false)} />
                  <Button title={t('rec.typeAdd')} style={styles.flex} disabled={!draft.trim()} onPress={addTyped} />
                </View>
              </View>
            ) : (
              <Button title={t('rec.typeInstead')} icon="keypad-outline" variant="ghost" onPress={() => setTyping(true)} />
            )}

            <Button title={t('chat.sendMessage')} icon="send" disabled={!items.length} onPress={send} />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = themedStyles(() => ({
  scrim: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: {
    maxHeight: '94%',
    backgroundColor: palette.canvas,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    gap: spacing.md,
  },
  grab: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: palette.line },
  head: { alignItems: 'center', gap: spacing.md },
  flex: { flex: 1 },
  link: { ...weight.semibold },
  body: { gap: spacing.md },
  group: { gap: spacing.sm },
  row: { gap: spacing.sm },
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
}));
