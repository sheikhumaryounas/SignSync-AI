import React, { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { SafeAreaView } from 'react-native-safe-area-context';
import { palette, shadow, spacing, useDirection, themedStyles } from '../../theme';
import { RootStackParamList, SignVocabularyItem } from '../../types';
import { AppText, Button, ConfirmDialog, EmptyState, FadeIn, IconButton, Input } from '../../components/ui';
import { usePreview } from '../../context/PreviewContext';
import { useFeedback } from '../../context/FeedbackContext';
import { useI18n } from '../../i18n';
import { HeaderBar } from '../../components/preview/HeaderBar';
import { SignAvatarComponent } from '../../components/preview/SignAvatarComponent';
import { SignCameraSheet } from '../../components/preview/SignCameraSheet';
import { ChatBubble, spokenText } from '../../components/preview/ChatBubble';
import { SignGuess } from '../../services/recognition/signApi';
import { bilingualText, mapTextToSignSequence, OutputItem, signNameEn, signWords } from '../../services/preview/aiEngine';
import { isUrduText } from '../../utils/format';
import { SAMPLE_SPEECH } from '../../services/preview/mockData';

type Side = 'signer' | 'speaker';

interface ChatTurn {
  id: string;
  side: Side;
  textUrdu: string;
  textEnglish: string;
  at: string;
  /** Signs the camera recognised for this message, with their scores; saved with the conversation. */
  signs?: SignGuess[];
}

export default function BidirectionalChatScreen() {
  const { preferences, vocabulary, addSession, speakText } = usePreview();
  const { notify, haptic } = useFeedback();
  const { t } = useI18n();
  const { row } = useDirection();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const openedAt = useRef(Date.now());
  const scroller = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const [view, setView] = useState<'chat' | 'guide'>('chat');
  const [side, setSide] = useState<Side>('signer');
  const [status, setStatus] = useState<'idle' | 'listening'>('idle');
  const [draft, setDraft] = useState('');
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [cameraOpen, setCameraOpen] = useState(false);
  // The message held down, waiting for Delete or Cancel.
  const [toDelete, setToDelete] = useState<string | null>(null);
  // Signs recognised by the camera model in this conversation, saved with their scores. Kept on each
  // message, so deleting a message takes its signs out too.
  const signed = turns.flatMap((m) => m.signs ?? []);
  const [guideSigns, setGuideSigns] = useState<SignVocabularyItem[]>(() => vocabulary.slice(0, 3));

  useEffect(
    () => () => {
      timers.current.forEach(clearTimeout);
    },
    []
  );

  const addTurn = (turn: Omit<ChatTurn, 'id' | 'at'>) => {
    setTurns((prev) => [...prev, { ...turn, id: `turn_${Date.now()}_${prev.length}`, at: new Date().toISOString() }]);
  };

  // The signer's message: only the signs made (and any typed words), by name, with no sentence built
  // around them. Shown in the thread and spoken for the hearing person.
  const sendSigned = (items: OutputItem[]) => {
    const guesses = items.flatMap((i) => (i.kind === 'sign' ? [i.guess as SignGuess] : []));
    const words = signWords(items);
    addTurn({ side: 'signer', textUrdu: words.urdu, textEnglish: words.english, signs: guesses });
    // The signer cannot hear their message being spoken: this confirms it went.
    haptic('success');
    speakText(spokenText(preferences.outputLanguage, words.english, words.urdu), { auto: true });
  };

  const sendText = () => {
    const text = draft.trim();
    if (!text) return;
    const both = bilingualText(text);
    // A signer may type instead of signing: spoken for the hearing person, like their signs.
    if (side === 'signer') {
      addTurn({ side: 'signer', textUrdu: both.urdu, textEnglish: both.english });
      haptic('success');
      speakText(spokenText(preferences.outputLanguage, both.english, both.urdu), { auto: true });
      setDraft('');
      return;
    }
    addTurn({ side: 'speaker', textUrdu: both.urdu, textEnglish: both.english });
    // The signer may be looking away: a knock tells them the other person has written.
    haptic('message');
    const { supportedSigns } = mapTextToSignSequence(text);
    if (supportedSigns.length > 0) setGuideSigns(supportedSigns);
    setDraft('');
  };

  // There is no real speech recognition yet: the microphone stands in a sample sentence.
  const simulateSpeech = () => {
    setStatus('listening');
    timers.current.push(
      setTimeout(() => {
        addTurn({ side: 'speaker', textUrdu: SAMPLE_SPEECH.ur, textEnglish: SAMPLE_SPEECH.en });
        haptic('message');
        setGuideSigns(mapTextToSignSequence(SAMPLE_SPEECH.en).supportedSigns);
        setStatus('idle');
      }, 1800)
    );
  };

  const onSave = () => {
    const label = (s: Side) => (s === 'signer' ? t('chat.signer') : t('chat.speaker'));
    addSession({
      userId: preferences.userId,
      title: `${t('home.modeChat')} (${turns.length})`,
      modality: 'bidirectional',
      inputText: turns.map((m) => m.textEnglish).join(' / '),
      outputTextUrdu: turns.map((m) => `${label(m.side)}: ${m.textUrdu}`).join('\n'),
      outputTextEnglish: turns.map((m) => `${label(m.side)}: ${m.textEnglish}`).join('\n'),
      signSequence: signed.length ? signed.map((g) => signNameEn(g.sign)) : guideSigns.map(signNameEn),
      signConfidences: signed.length ? signed.map((g) => g.confidence) : undefined,
      averageConfidence: signed.length ? signed.reduce((sum, g) => sum + g.confidence, 0) / signed.length : 1,
      duration: `${Math.max(1, Math.round((Date.now() - openedAt.current) / 1000))}s`,
      feedbackGiven: 'up',
    });
    notify({ tone: 'success', message: t('preview.saved') });
  };

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <HeaderBar
        title={t('home.modeChat')}
        rightAction={
          turns.length > 0 ? <Button title={t('preview.save')} variant="ghost" fullWidth={false} style={styles.save} onPress={onSave} /> : undefined
        }
      />
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        <View style={[styles.switcher, row]}>
          <View style={[styles.iconSwitch, row]} accessibilityRole="radiogroup" accessibilityLabel={t('chat.viewSwitch')}>
            <IconButton icon="chatbubbles-outline" tone="outline" selected={view === 'chat'} accessibilityLabel={t('chat.messagesTab')} onPress={() => setView('chat')} />
            <IconButton icon="body-outline" tone="outline" selected={view === 'guide'} accessibilityLabel={t('chat.guide')} onPress={() => setView('guide')} />
          </View>
          <View style={styles.flex} />
          {/* SignSync Connect: the other person talks from their own phone. */}
          <Button
            title={t('room.title')}
            icon="phone-portrait-outline"
            variant="ghost"
            fullWidth={false}
            style={styles.connect}
            accessibilityHint={t('room.connect')}
            onPress={() => navigation.navigate('RoomLobby')}
          />
        </View>

        <ScrollView
          ref={scroller}
          style={styles.flex}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          onContentSizeChange={() => {
            if (view === 'chat') scroller.current?.scrollToEnd({ animated: true });
          }}
        >
          {view === 'guide' ? (
            <FadeIn>
              <SignAvatarComponent signs={guideSigns} />
            </FadeIn>
          ) : turns.length === 0 ? (
            <EmptyState icon="chatbubbles-outline" title={t('chat.emptyTitle')} message={t('chat.emptyMsg')} />
          ) : (
            turns.map((turn) => {
              const signer = turn.side === 'signer';
              const mapped = signer ? [] : mapTextToSignSequence(turn.textEnglish).supportedSigns;
              return (
                <ChatBubble
                  key={turn.id}
                  signer={signer}
                  align={signer ? 'start' : 'end'}
                  label={signer ? t('chat.signer') : t('chat.speaker')}
                  textEn={turn.textEnglish}
                  textUr={turn.textUrdu}
                  at={turn.at}
                  outputLanguage={preferences.outputLanguage}
                  onLongPress={() => {
                    haptic('tap');
                    setToDelete(turn.id);
                  }}
                  longPressLabel={t('chat.deleteMessage')}
                  action={
                    signer
                      ? {
                          icon: 'volume-high-outline',
                          label: t('preview.speakAloud'),
                          onPress: () => speakText(spokenText(preferences.outputLanguage, turn.textEnglish, turn.textUrdu)),
                        }
                      : mapped.length > 0
                        ? {
                            icon: 'play-circle-outline',
                            label: t('chat.showGuide'),
                            onPress: () => {
                              setGuideSigns(mapped);
                              setView('guide');
                            },
                          }
                        : undefined
                  }
                />
              );
            })
          )}
          {status !== 'idle' ? (
            <AppText variant="caption" align="center" color={palette.ink2} accessibilityLiveRegion="polite">
              {t('chat.listening')}
            </AppText>
          ) : null}
        </ScrollView>

        <View style={styles.composer}>
          <View style={[styles.inputRow, row]}>
            {/* Who is talking: the signer (hand) or the hearing person (ear). */}
            <View style={[styles.iconSwitch, row]} accessibilityRole="radiogroup" accessibilityLabel={t('chat.composerSide')}>
              <IconButton icon="hand-left-outline" tone="outline" selected={side === 'signer'} accessibilityLabel={t('chat.signer')} onPress={() => setSide('signer')} />
              <IconButton icon="ear-outline" tone="outline" selected={side === 'speaker'} accessibilityLabel={t('chat.speaker')} onPress={() => setSide('speaker')} />
            </View>
            {side === 'signer' ? (
              <View style={styles.flex}>
                <Button title={t('chat.openCamera')} variant="teal" onPress={() => setCameraOpen(true)} />
              </View>
            ) : (
              <>
                <View style={styles.flex}>
                  <Input
                    raised
                    value={draft}
                    onChangeText={setDraft}
                    urdu={isUrduText(draft)}
                    placeholder={t('chat.placeholder')}
                    maxLength={500}
                    accessibilityLabel={t('chat.placeholder')}
                    returnKeyType="send"
                    onSubmitEditing={sendText}
                  />
                </View>
                {draft.trim() ? (
                  <IconButton icon="send" tone="outline" accessibilityLabel={t('chat.send')} onPress={sendText} />
                ) : (
                  <IconButton icon="mic" tone="outline" accessibilityLabel={t('speech.start')} onPress={simulateSpeech} />
                )}
              </>
            )}
          </View>
          {side === 'signer' ? (
            <View style={[styles.inputRow, row]}>
              <View style={styles.flex}>
                <Input
                  raised
                  value={draft}
                  onChangeText={setDraft}
                  urdu={isUrduText(draft)}
                  placeholder={t('chat.signerPlaceholder')}
                  maxLength={500}
                  accessibilityLabel={t('chat.signerPlaceholder')}
                  returnKeyType="send"
                  onSubmitEditing={sendText}
                />
              </View>
              <IconButton icon="send" tone="outline" accessibilityLabel={t('chat.send')} onPress={sendText} />
            </View>
          ) : null}
        </View>
      </KeyboardAvoidingView>
      <SignCameraSheet visible={cameraOpen} onClose={() => setCameraOpen(false)} onSend={sendSigned} />
      <ConfirmDialog
        visible={toDelete !== null}
        title={t('chat.deleteTitle')}
        message={t('chat.deleteBody')}
        confirmLabel={t('chat.deleteMessage')}
        cancelLabel={t('common.cancel')}
        destructive
        onConfirm={() => {
          setTurns((prev) => prev.filter((m) => m.id !== toDelete));
          setToDelete(null);
        }}
        onCancel={() => setToDelete(null)}
      />
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  root: { flex: 1, backgroundColor: palette.canvas },
  flex: { flex: 1 },
  save: { minHeight: 44, paddingHorizontal: spacing.md },
  switcher: { alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.sm },
  list: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md, gap: spacing.md },
  composer: {
    backgroundColor: palette.surface,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    gap: spacing.md,
    boxShadow: shadow.bar,
  },
  inputRow: { alignItems: 'center', gap: spacing.sm },
  iconSwitch: { gap: spacing.xs + 2 },
  connect: { minHeight: 40, paddingHorizontal: spacing.md },
}));
