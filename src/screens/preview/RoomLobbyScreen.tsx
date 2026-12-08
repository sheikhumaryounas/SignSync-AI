import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { palette, spacing, useDirection, themedStyles } from '../../theme';
import { RootStackParamList } from '../../types';
import { AppText, Button, Card, IconBadge, Input, Notice, SectionLabel, SegmentedControl } from '../../components/ui';
import { HeaderBar } from '../../components/preview/HeaderBar';
import { useAuth } from '../../context/AuthContext';
import { useFeedback } from '../../context/FeedbackContext';
import { apiErrorText, useI18n } from '../../i18n';
import { api, ApiError, formatRoomCode, normalizeRoomCode, OpenRoom, Room, ROOM_CODE_LENGTH, RoomSide } from '../../services/api';
import { saveEndedRooms } from '../../services/rooms/unsavedRooms';
import { useInvites } from '../../services/rooms/useInvites';
import { QrScannerModal } from '../../components/preview/QrScannerModal';

type Props = NativeStackScreenProps<RootStackParamList, 'RoomLobby'>;

// SignSync Connect, step 1: say how you will talk, then start a room or join one by code.
export default function RoomLobbyScreen({ navigation }: Props) {
  const { user, accessToken } = useAuth();
  const { haptic, notify } = useFeedback();
  const { t } = useI18n();
  const { row } = useDirection();
  // A Deaf user usually signs; everyone else usually speaks or types. They can change it.
  const [side, setSide] = useState<RoomSide>(user?.role === 'deaf_mute' ? 'signer' : 'speaker');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'create' | 'join' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [openRooms, setOpenRooms] = useState<OpenRoom[]>([]);
  const { invites, accept, decline } = useInvites();
  const [scanning, setScanning] = useState(false);

  // Rooms left open can be continued; ones the other person ended meanwhile go to History.
  useEffect(() => {
    if (!accessToken || !user) return;
    let active = true;
    api.rooms
      .listOpen(accessToken)
      .then(async (list) => {
        if (active) setOpenRooms(list);
        const saved = await saveEndedRooms(
          accessToken,
          user.id,
          list.map((o) => o.room.id),
          (name) => t('room.historyTitle', { name: name ?? t('room.otherPerson') })
        );
        if (saved > 0) notify({ tone: 'success', message: t('room.saved') });
      })
      .catch((e) => {
        if (active) setError(apiErrorText(e, t));
      });
    return () => {
      active = false;
    };
    // Once per visit: the lobby is opened afresh each time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const open = (room: Room, as: RoomSide = side) => {
    haptic('success');
    // Replace the lobby, so Back from the room returns to the conversation tab.
    navigation.replace('RoomChat', { roomId: room.id, code: room.code, side: as });
  };

  const create = async () => {
    if (!accessToken || busy) return;
    setBusy('create');
    setError(null);
    try {
      open(await api.rooms.create(accessToken, side));
    } catch (e) {
      setError(apiErrorText(e, t));
      haptic('error');
    } finally {
      setBusy(null);
    }
  };

  const join = async (typed: string = code) => {
    if (!accessToken || busy) return;
    const clean = normalizeRoomCode(typed);
    if (clean.length !== ROOM_CODE_LENGTH) {
      setError(t('room.codeShort'));
      haptic('warning');
      return;
    }
    setBusy('join');
    setError(null);
    try {
      const room = await api.rooms.join(accessToken, clean, side);
      // Someone coming back keeps the side they had, whatever is selected now.
      const mine = await api.rooms.listOpen(accessToken).catch(() => []);
      open(room, mine.find((o) => o.room.id === room.id)?.side);
    } catch (e) {
      // The general "not found" text speaks of an item, which means nothing when typing a code.
      setError(e instanceof ApiError && e.code === 'not_found' ? t('room.codeUnknown') : apiErrorText(e, t));
      haptic('error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <HeaderBar title={t('room.title')} onBack={navigation.goBack} />
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <AppText variant="body" color={palette.ink2}>
            {t('room.intro')}
          </AppText>

          {invites.length > 0 ? (
            <View style={styles.group}>
              <SectionLabel label={t('room.invitesTitle')} />
              {invites.map((invite) => (
                <Card key={invite.id} style={styles.card}>
                  <AppText variant="heading">{t('room.incomingTitle', { name: invite.fromName })}</AppText>
                  <Button
                    title={t('room.join')}
                    variant="teal"
                    disabled={busy !== null}
                    onPress={() =>
                      accept(invite)
                        .then(({ room, side: as }) => open(room, as))
                        .catch((e) => setError(apiErrorText(e, t)))
                    }
                  />
                  <Button title={t('room.decline')} variant="ghost" onPress={() => decline(invite).catch((e) => setError(apiErrorText(e, t)))} />
                </Card>
              ))}
            </View>
          ) : null}

          {openRooms.length > 0 ? (
            <View style={styles.group}>
              <SectionLabel label={t('room.continueTitle')} />
              {openRooms.map((o) => (
                <Card key={o.room.id} style={styles.card}>
                  <View style={[styles.cardHead, row]}>
                    <IconBadge icon="chatbubbles-outline" tone="teal" />
                    <View style={styles.flex}>
                      <AppText variant="heading">{o.partnerName ?? t('room.statusWaiting')}</AppText>
                      <AppText variant="caption" color={palette.ink2}>
                        {`${t('room.chatTitle', { code: formatRoomCode(o.room.code) })} · ${t(o.side === 'signer' ? 'room.youSign' : 'room.youSpeak')}`}
                      </AppText>
                    </View>
                  </View>
                  <Button title={t('room.continue')} variant="teal" disabled={busy !== null} onPress={() => open(o.room, o.side)} />
                </Card>
              ))}
            </View>
          ) : null}

          <View style={styles.group}>
            <SectionLabel label={t('room.youWill')} />
            <SegmentedControl<RoomSide>
              accessibilityLabel={t('room.youWill')}
              value={side}
              onChange={setSide}
              options={[
                { value: 'signer', label: t('room.sideSigner') },
                { value: 'speaker', label: t('room.sideSpeaker') },
              ]}
            />
            <AppText variant="caption" color={palette.ink2}>
              {side === 'signer' ? t('room.sideSignerHint') : t('room.sideSpeakerHint')}
            </AppText>
          </View>

          <Card style={styles.card}>
            <View style={[styles.cardHead, row]}>
              <IconBadge icon="add-circle-outline" tone="teal" />
              <View style={styles.flex}>
                <AppText variant="heading">{t('room.createTitle')}</AppText>
                <AppText variant="caption" color={palette.ink2}>
                  {t('room.createHint')}
                </AppText>
              </View>
            </View>
            <Button title={t('room.create')} variant="teal" loading={busy === 'create'} disabled={busy !== null} onPress={create} />
          </Card>

          <Card style={styles.card}>
            <View style={[styles.cardHead, row]}>
              <IconBadge icon="enter-outline" tone="navy" />
              <View style={styles.flex}>
                <AppText variant="heading">{t('room.joinTitle')}</AppText>
                <AppText variant="caption" color={palette.ink2}>
                  {t('room.joinHint')}
                </AppText>
              </View>
            </View>
            <Input
              label={t('room.codeLabel')}
              value={code}
              onChangeText={(v) => {
                setCode(v);
                setError(null);
              }}
              placeholder="482 913"
              keyboardType="number-pad"
              maxLength={7}
              returnKeyType="go"
              onSubmitEditing={() => join()}
              accessibilityLabel={t('room.codeLabel')}
            />
            <Button title={t('room.join')} loading={busy === 'join'} disabled={busy !== null} onPress={() => join()} />
            {/* A browser camera cannot be relied on to read QR codes. */}
            {Platform.OS === 'web' ? null : (
              <Button title={t('room.scan')} icon="qr-code-outline" variant="ghost" disabled={busy !== null} onPress={() => setScanning(true)} />
            )}
          </Card>

          {error ? <Notice tone="error" message={error} /> : null}
        </ScrollView>
      </KeyboardAvoidingView>
      <QrScannerModal
        visible={scanning}
        onClose={() => setScanning(false)}
        onCode={(scanned) => {
          setScanning(false);
          setCode(scanned);
          join(scanned);
        }}
      />
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  root: { flex: 1, backgroundColor: palette.canvas },
  flex: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.lg },
  group: { gap: spacing.sm },
  card: { gap: spacing.md },
  cardHead: { alignItems: 'center', gap: spacing.md },
}));
