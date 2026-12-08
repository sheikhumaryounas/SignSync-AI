import React, { useState } from 'react';
import { KeyboardAvoidingView, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { palette, spacing, useDirection, themedStyles } from '../../theme';
import { RootStackParamList } from '../../types';
import { AppText, Button, Card, IconBadge, Input, Notice, SectionLabel, SegmentedControl } from '../../components/ui';
import { HeaderBar } from '../../components/preview/HeaderBar';
import { useAuth } from '../../context/AuthContext';
import { useFeedback } from '../../context/FeedbackContext';
import { apiErrorText, useI18n } from '../../i18n';
import { api, ApiError, normalizeRoomCode, Room, ROOM_CODE_LENGTH, RoomSide } from '../../services/api';

type Props = NativeStackScreenProps<RootStackParamList, 'RoomLobby'>;

// SignSync Connect, step 1: say how you will talk, then start a room or join one by code.
export default function RoomLobbyScreen({ navigation }: Props) {
  const { user, accessToken } = useAuth();
  const { haptic } = useFeedback();
  const { t } = useI18n();
  const { row } = useDirection();
  // A Deaf user usually signs; everyone else usually speaks or types. They can change it.
  const [side, setSide] = useState<RoomSide>(user?.role === 'deaf_mute' ? 'signer' : 'speaker');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'create' | 'join' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const open = (room: Room) => {
    haptic('success');
    // Replace the lobby, so Back from the room returns to the conversation tab.
    navigation.replace('RoomChat', { roomId: room.id, code: room.code, side });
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

  const join = async () => {
    if (!accessToken || busy) return;
    const clean = normalizeRoomCode(code);
    if (clean.length !== ROOM_CODE_LENGTH) {
      setError(t('room.codeShort'));
      haptic('warning');
      return;
    }
    setBusy('join');
    setError(null);
    try {
      open(await api.rooms.join(accessToken, clean, side));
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
              onSubmitEditing={join}
              accessibilityLabel={t('room.codeLabel')}
            />
            <Button title={t('room.join')} loading={busy === 'join'} disabled={busy !== null} onPress={join} />
          </Card>

          {error ? <Notice tone="error" message={error} /> : null}
        </ScrollView>
      </KeyboardAvoidingView>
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
