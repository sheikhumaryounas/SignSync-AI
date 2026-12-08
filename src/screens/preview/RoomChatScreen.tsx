import React, { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { palette, shadow, spacing, useDirection, themedStyles } from '../../theme';
import { RootStackParamList, SignVocabularyItem } from '../../types';
import {
  AppText,
  Button,
  Card,
  ConfirmDialog,
  FadeIn,
  IconButton,
  Input,
  Notice,
} from '../../components/ui';
import { HeaderBar } from '../../components/preview/HeaderBar';
import { ChatBubble, spokenText } from '../../components/preview/ChatBubble';
import { SignAvatarComponent } from '../../components/preview/SignAvatarComponent';
import { SignCameraSheet } from '../../components/preview/SignCameraSheet';
import { useAuth } from '../../context/AuthContext';
import { useFeedback } from '../../context/FeedbackContext';
import { usePreview } from '../../context/PreviewContext';
import { apiErrorText, useI18n } from '../../i18n';
import {
  api,
  ApiError,
  formatRoomCode,
  NewRoomMessage,
  RoomConnection,
  RoomMessage,
  RoomParticipant,
} from '../../services/api';
import { bilingualText, mapTextToSignSequence, OutputItem, signNameEn, signWords } from '../../services/preview/aiEngine';
import { SAMPLE_SPEECH } from '../../services/preview/mockData';
import { roomHistory, trackRoom, untrackRoom } from '../../services/rooms/unsavedRooms';
import { isUrduText } from '../../utils/format';

type Props = NativeStackScreenProps<RootStackParamList, 'RoomChat'>;

const signTokens = (signs: SignVocabularyItem[]) => signs.map((s) => ({ sign: signNameEn(s).toUpperCase() }));

// SignSync Connect, step 2: the live thread. This phone keeps one side (signer or speaker)
// and turns what the other phone sends into its own output: speech for a signer's message, the
// sign guide and a vibration for a speaker's.
export default function RoomChatScreen({ navigation, route }: Props) {
  const { roomId, code, side } = route.params;
  const { user, accessToken } = useAuth();
  const { preferences, vocabulary, speakText } = usePreview();
  const { notify, haptic } = useFeedback();
  const { t } = useI18n();
  const { row } = useDirection();
  const me = user?.id ?? '';

  const scroller = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const [messages, setMessages] = useState<RoomMessage[]>([]);
  const [participants, setParticipants] = useState<RoomParticipant[]>([]);
  const [connection, setConnection] = useState<RoomConnection>('connecting');
  const [ended, setEnded] = useState<'self' | 'other' | null>(null);
  const [view, setView] = useState<'chat' | 'guide'>('chat');
  // The sign guide shows a speaker's words in signs, for the signer. A speaker's phone never needs it.
  const showsGuide = side === 'signer';
  const [draft, setDraft] = useState('');
  const [listening, setListening] = useState(false);
  const [sending, setSending] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [ending, setEnding] = useState(false);
  // Your own message held down, waiting for Delete or Cancel.
  const [toDelete, setToDelete] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  // Set while this phone ends the room, so its own "ended" event is not taken for the other person's.
  const endingHere = useRef(false);
  const [guideSigns, setGuideSigns] = useState<SignVocabularyItem[]>(() => vocabulary.slice(0, 3));

  // The subscription lives for the whole screen; these refs give its callbacks the latest values.
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const partnerRef = useRef<RoomParticipant | undefined>(undefined);
  const react = useRef<(m: RoomMessage) => void>(() => undefined);
  react.current = (m: RoomMessage) => {
    if (m.senderId === me) return;
    // The signer may be looking away: a knock says the other person has said something.
    haptic('message');
    if (m.side === 'signer') {
      speakText(spokenText(preferences.outputLanguage, m.textEn, m.textUr), { auto: true });
    } else {
      if (!showsGuide) return;
      const mapped = mapTextToSignSequence(m.textEn).supportedSigns;
      if (mapped.length > 0) setGuideSigns(mapped);
    }
  };

  const addMessage = useCallback((m: RoomMessage) => {
    setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
  }, []);

  useEffect(() => {
    if (me) trackRoom(me, roomId).catch(() => undefined);
  }, [me, roomId]);

  useEffect(() => {
    if (!accessToken) return;
    let active = true;
    api.rooms
      .messages(accessToken, roomId)
      .then((backlog) => {
        if (!active) return;
        setMessages((prev) => {
          const seen = new Set(backlog.map((m) => m.id));
          return [...backlog, ...prev.filter((m) => !seen.has(m.id))];
        });
      })
      .catch(() => undefined);
    const stop = api.rooms.subscribe(accessToken, roomId, {
      onMessage: (m) => {
        const isNew = !messagesRef.current.some((x) => x.id === m.id);
        addMessage(m);
        if (isNew) react.current(m);
      },
      onMessageDeleted: (id) => setMessages((prev) => prev.filter((m) => m.id !== id)),
      onParticipants: setParticipants,
      onEnded: () => setEnded((prev) => prev ?? (endingHere.current ? 'self' : 'other')),
      onConnection: setConnection,
    });
    return () => {
      active = false;
      stop();
    };
  }, [accessToken, roomId, addMessage]);

  useEffect(
    () => () => {
      timers.current.forEach(clearTimeout);
    },
    []
  );

  const partner = participants.find((p) => p.userId !== me);
  partnerRef.current = partner;

  // When the room ends, by either person, this phone saves the conversation to its own history.
  // Called directly when this phone ends it, since the screen closes straight after.
  const saved = useRef(false);
  const saveHistory = useCallback(() => {
    const list = messagesRef.current;
    if (saved.current || !accessToken || list.length === 0) return;
    saved.current = true;
    const other = partnerRef.current?.name ?? t('room.otherPerson');
    api.history
      .create(accessToken, roomHistory(list, me, t('room.historyTitle', { name: other })))
      .then(() => {
        untrackRoom(me, roomId).catch(() => undefined);
        notify({ tone: 'success', message: t('room.saved') });
      })
      .catch(() => notify({ tone: 'error', message: t('room.saveFailed') }));
  }, [accessToken, me, roomId, notify, t]);

  useEffect(() => {
    if (ended === 'other') saveHistory();
  }, [ended, saveHistory]);

  // Leaving a live room always asks first, Android Back included: leave it open, or end it.
  const allowLeave = useRef(false);
  useEffect(
    () =>
      navigation.addListener('beforeRemove', (e) => {
        if (allowLeave.current || ended) return;
        e.preventDefault();
        setConfirmEnd(true);
      }),
    [navigation, ended]
  );

  const leave = () => {
    allowLeave.current = true;
    navigation.goBack();
  };

  const endRoom = async () => {
    if (!accessToken) return;
    setEnding(true);
    endingHere.current = true;
    try {
      await api.rooms.end(accessToken, roomId);
      setEnded('self');
      saveHistory();
      setConfirmEnd(false);
      leave();
    } catch (e) {
      endingHere.current = false;
      notify({ tone: 'error', message: apiErrorText(e, t) });
    } finally {
      setEnding(false);
    }
  };

  // Deletes your message from both phones; the other phone hears of it through onMessageDeleted.
  const deleteMessage = async () => {
    if (!accessToken || !toDelete) return;
    setDeleting(true);
    try {
      await api.rooms.deleteMessage(accessToken, roomId, toDelete);
      const id = toDelete;
      setMessages((prev) => prev.filter((m) => m.id !== id));
      setToDelete(null);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'room_ended') setEnded((prev) => prev ?? 'other');
      setToDelete(null);
      notify({ tone: 'error', message: apiErrorText(e, t) });
    } finally {
      setDeleting(false);
    }
  };

  const send = async (message: NewRoomMessage): Promise<boolean> => {
    if (!accessToken || ended) return false;
    setSending(true);
    try {
      addMessage(await api.rooms.send(accessToken, roomId, message));
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.code === 'room_ended') setEnded((prev) => prev ?? 'other');
      notify({ tone: 'error', message: apiErrorText(e, t) });
      return false;
    } finally {
      setSending(false);
    }
  };

  // Only the signs made, by name, as in the one-phone conversation.
  const sendSigned = async (items: OutputItem[]) => {
    const words = signWords(items);
    const signSequence = items.flatMap((i) =>
      i.kind === 'sign' ? [{ sign: signNameEn(i.guess.sign).toUpperCase(), confidence: i.guess.confidence }] : []
    );
    // The signer cannot hear their message arrive: this confirms it went.
    if (await send({ inputMode: 'sign', textEn: words.english, textUr: words.urdu, signSequence })) haptic('success');
  };

  const sendText = async () => {
    const text = draft.trim();
    if (!text || sending) return;
    const both = bilingualText(text);
    const signs = mapTextToSignSequence(text).supportedSigns;
    if (await send({ inputMode: 'text', textEn: both.english, textUr: both.urdu, signSequence: signTokens(signs) })) {
      setDraft('');
    }
  };

  // There is no real speech recognition yet: the microphone stands in a sample sentence.
  const simulateSpeech = () => {
    setListening(true);
    timers.current.push(
      setTimeout(() => {
        setListening(false);
        const signs = mapTextToSignSequence(SAMPLE_SPEECH.en).supportedSigns;
        send({ inputMode: 'speech', textEn: SAMPLE_SPEECH.en, textUr: SAMPLE_SPEECH.ur, signSequence: signTokens(signs) });
      }, 1800)
    );
  };

  // A plain sentence about the other person; green only once they are actually here.
  const partnerHere = !ended && connection !== 'connecting' && !!partner?.online;
  const status = ended
    ? t('room.statusEnded')
    : connection === 'connecting'
      ? t('room.statusConnecting')
      : !partner
        ? t('room.statusWaiting')
        : partner.online
          ? t('room.statusHere', { name: partner.name })
          : t('room.statusAway', { name: partner.name });

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <HeaderBar
        title={t('room.chatTitle', { code: formatRoomCode(code) })}
        onBack={() => (ended ? leave() : setConfirmEnd(true))}
        rightAction={
          ended ? null : (
            <Button title={t('room.end')} variant="ghost" fullWidth={false} style={styles.headerButton} onPress={() => setConfirmEnd(true)} />
          )
        }
      />
      <View style={[styles.statusRow, row]} accessibilityLiveRegion="polite">
        <AppText variant="bodySm" color={partnerHere ? palette.success : palette.ink2} style={styles.flex} numberOfLines={1}>
          {status}
        </AppText>
        <AppText variant="caption" color={palette.ink2}>
          {side === 'signer' ? t('room.youSign') : t('room.youSpeak')}
        </AppText>
      </View>

      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        {showsGuide ? (
          <View style={[styles.switcher, row]}>
            <View style={[styles.iconSwitch, row]} accessibilityRole="radiogroup" accessibilityLabel={t('chat.viewSwitch')}>
              <IconButton icon="chatbubbles-outline" tone="outline" selected={view === 'chat'} accessibilityLabel={t('chat.messagesTab')} onPress={() => setView('chat')} />
              <IconButton icon="body-outline" tone="outline" selected={view === 'guide'} accessibilityLabel={t('chat.guide')} onPress={() => setView('guide')} />
            </View>
          </View>
        ) : null}

        <ScrollView
          ref={scroller}
          style={styles.flex}
          contentContainerStyle={[styles.list, showsGuide ? null : styles.listTop]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          onContentSizeChange={() => {
            if (view === 'chat') scroller.current?.scrollToEnd({ animated: true });
          }}
        >
          {connection === 'offline' && !ended ? <Notice tone="warning" message={t('room.reconnecting')} /> : null}

          {/* Until the other phone joins, the code is the main thing on screen. */}
          {!partner && !ended && view === 'chat' ? (
            <FadeIn>
              <Card style={styles.codeCard}>
                <AppText variant="label" align="center" color={palette.ink2}>
                  {t('room.codeLabel')}
                </AppText>
                <AppText variant="display" align="center" style={styles.code} accessibilityLabel={code.split('').join(' ')} selectable>
                  {formatRoomCode(code)}
                </AppText>
                <AppText variant="bodySm" align="center" color={palette.ink2}>
                  {t('room.shareHint')}
                </AppText>
              </Card>
            </FadeIn>
          ) : null}

          {showsGuide && view === 'guide' ? (
            <FadeIn>
              <SignAvatarComponent signs={guideSigns} />
            </FadeIn>
          ) : (
            messages.map((m) => {
              const mine = m.senderId === me;
              const signer = m.side === 'signer';
              const mapped = signer || !showsGuide ? [] : mapTextToSignSequence(m.textEn).supportedSigns;
              return (
                <ChatBubble
                  key={m.id}
                  signer={signer}
                  align={mine ? 'end' : 'start'}
                  label={mine ? t('room.you') : m.senderName}
                  textEn={m.textEn}
                  textUr={m.textUr}
                  at={m.createdAt}
                  outputLanguage={preferences.outputLanguage}
                  // Only your own messages, and only while the room is open: the other person's are theirs.
                  onLongPress={
                    mine && !ended
                      ? () => {
                          haptic('tap');
                          setToDelete(m.id);
                        }
                      : undefined
                  }
                  longPressLabel={t('chat.deleteMessage')}
                  action={
                    signer
                      ? {
                          icon: 'volume-high-outline',
                          label: t('preview.speakAloud'),
                          onPress: () => speakText(spokenText(preferences.outputLanguage, m.textEn, m.textUr)),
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
          {listening ? (
            <AppText variant="caption" align="center" color={palette.ink2} accessibilityLiveRegion="polite">
              {t('chat.listening')}
            </AppText>
          ) : null}
        </ScrollView>

        <View style={styles.composer}>
          {ended ? (
            <>
              <Notice
                tone="info"
                message={ended === 'other' ? t('room.endedByOther', { name: partner?.name ?? t('room.otherPerson') }) : t('room.statusEnded')}
              />
              <Button title={t('room.done')} onPress={leave} />
            </>
          ) : (
            <>
              {side === 'signer' ? (
                <Button title={t('chat.openCamera')} variant="teal" disabled={sending} onPress={() => setCameraOpen(true)} />
              ) : null}
              <View style={[styles.inputRow, row]}>
                <View style={styles.flex}>
                  <Input
                    raised
                    value={draft}
                    onChangeText={setDraft}
                    urdu={isUrduText(draft)}
                    placeholder={t(side === 'signer' ? 'chat.signerPlaceholder' : 'chat.placeholder')}
                    maxLength={500}
                    accessibilityLabel={t(side === 'signer' ? 'chat.signerPlaceholder' : 'chat.placeholder')}
                    returnKeyType="send"
                    onSubmitEditing={sendText}
                  />
                </View>
                {/* The microphone is for the speaker only. */}
                {draft.trim() || side === 'signer' ? (
                  <IconButton icon="send" tone="outline" accessibilityLabel={t('chat.send')} onPress={sendText} />
                ) : (
                  <IconButton icon="mic" tone="outline" accessibilityLabel={t('speech.start')} onPress={simulateSpeech} />
                )}
              </View>
            </>
          )}
        </View>
      </KeyboardAvoidingView>

      <SignCameraSheet visible={cameraOpen} onClose={() => setCameraOpen(false)} onSend={sendSigned} />
      <ConfirmDialog
        visible={toDelete !== null}
        title={t('chat.deleteTitle')}
        message={t('room.deleteBody')}
        confirmLabel={t('chat.deleteMessage')}
        cancelLabel={t('common.cancel')}
        destructive
        busy={deleting}
        onConfirm={deleteMessage}
        onCancel={() => setToDelete(null)}
      />
      <ConfirmDialog
        visible={confirmEnd}
        title={t('room.endTitle')}
        message={t('room.endMessage')}
        confirmLabel={t('room.end')}
        cancelLabel={t('room.keepTalking')}
        destructive
        extra={{
          label: t('room.leaveForNow'),
          onPress: () => {
            setConfirmEnd(false);
            leave();
          },
        }}
        busy={ending}
        onConfirm={endRoom}
        onCancel={() => setConfirmEnd(false)}
      />
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  root: { flex: 1, backgroundColor: palette.canvas },
  flex: { flex: 1 },
  headerButton: { minHeight: 44, paddingHorizontal: spacing.md },
  statusRow: { alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, paddingHorizontal: spacing.lg },
  switcher: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.sm },
  iconSwitch: { gap: spacing.xs + 2 },
  // Without the view switch above it, the thread needs its own space under the status line.
  listTop: { paddingTop: spacing.md },
  list: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md, gap: spacing.md },
  codeCard: { gap: spacing.sm, alignItems: 'center', paddingVertical: spacing.xl },
  code: { fontSize: 40, lineHeight: 48, letterSpacing: 4, fontVariant: ['tabular-nums'] },
  composer: {
    backgroundColor: palette.surface,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    gap: spacing.md,
    boxShadow: shadow.bar,
  },
  inputRow: { alignItems: 'center', gap: spacing.sm },
}));
