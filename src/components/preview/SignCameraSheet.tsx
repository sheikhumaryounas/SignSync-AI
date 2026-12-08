import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StatusBar, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { palette, radius, spacing, useDirection, themedStyles, weight } from '../../theme';
import { AppText, Button, IconButton, Input, Notice } from '../ui';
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

// Full-screen camera for one message from the signer inside the conversation, laid out like Sign to
// text: the camera fills the screen and every control floats over it. Signs are collected, by
// name, until Send. Only accepted signs are added (EUC1 rule 2); after a
// rejected sign the signer signs again, types instead (EUC3 rule 2) or carries on.
export function SignCameraSheet({ visible, onClose, onSend }: SignCameraSheetProps) {
  const { t, lang } = useI18n();
  const { haptic } = useFeedback();
  const { row } = useDirection();
  const insets = useSafeAreaInsets();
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
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose} statusBarTranslucent>
      <StatusBar barStyle="light-content" />
      <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined} accessibilityViewIsModal>
        {visible ? (
          <SignRecorder
            fill
            insets={{ top: insets.top, bottom: insets.bottom }}
            topRight={<IconButton icon="close" tone="glass" onPress={onClose} accessibilityLabel={t('rec.closeCamera')} />}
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
            footer={
              <View style={styles.footer}>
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

                {/* The message so far, by name; each piece can be taken out again. */}
                {items.length ? (
                  <View style={[styles.chips, row]} accessibilityLiveRegion="polite" accessibilityLabel={`${t('chat.yourMessage')}: ${previewLine}`}>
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
                ) : null}

                {typing ? (
                  <View style={styles.group}>
                    <Input
                      value={draft}
                      onChangeText={setDraft}
                      placeholder={t('rec.typePlaceholder')}
                      accessibilityLabel={t('rec.typeLabel')}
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
                  <View style={[styles.row, row]}>
                    <Button title={t('rec.typeInstead')} variant="ghost" style={styles.flex} onPress={() => setTyping(true)} />
                    <Button title={t('chat.send')} icon="send" style={styles.flex} disabled={!items.length} onPress={send} />
                  </View>
                )}
              </View>
            }
          />
        ) : null}
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = themedStyles(() => ({
  root: { flex: 1, backgroundColor: palette.navy },
  flex: { flex: 1 },
  footer: { gap: spacing.sm },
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
    backgroundColor: palette.surface,
  },
  tokenText: { ...weight.medium, flexShrink: 1 },
}));
