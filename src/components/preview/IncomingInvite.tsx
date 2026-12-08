import React, { useEffect, useRef, useState } from 'react';
import { useNavigation, NavigationProp } from '@react-navigation/native';
import { ConfirmDialog } from '../ui';
import { useFeedback } from '../../context/FeedbackContext';
import { apiErrorText, useI18n } from '../../i18n';
import { useInvites } from '../../services/rooms/useInvites';
import { RootStackParamList } from '../../types';

// The "someone wants to talk" prompt, over whatever screen is open. Not shown on the Connect
// screens: the lobby lists invites itself, and a conversation in progress is not interrupted.
export function IncomingInvite() {
  const navigation = useNavigation<NavigationProp<RootStackParamList>>();
  const { notify, haptic } = useFeedback();
  const { t } = useI18n();
  const { invites, accept, decline } = useInvites();
  // "Later" hides an invite until the app is restarted; it stays listed in the lobby.
  const [later, setLater] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [inConnect, setInConnect] = useState(false);

  useEffect(
    () =>
      navigation.addListener('state', () => {
        const state = navigation.getState();
        const name = state?.routes[state.index]?.name;
        setInConnect(name === 'RoomChat' || name === 'RoomLobby');
      }),
    [navigation]
  );

  const invite = inConnect ? undefined : invites.find((i) => !later.includes(i.id));

  const buzzed = useRef<string | null>(null);
  useEffect(() => {
    if (!invite || buzzed.current === invite.id) return;
    buzzed.current = invite.id;
    haptic('message');
  }, [invite, haptic]);

  if (!invite) return null;

  const join = async () => {
    setBusy(true);
    try {
      const { room, side } = await accept(invite);
      navigation.navigate('RoomChat', { roomId: room.id, code: room.code, side });
    } catch (e) {
      setLater((list) => [...list, invite.id]);
      notify({ tone: 'error', message: apiErrorText(e, t) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <ConfirmDialog
      visible
      title={t('room.incomingTitle', { name: invite.fromName })}
      message={t('room.incomingBody')}
      confirmLabel={t('room.join')}
      cancelLabel={t('room.later')}
      busy={busy}
      extra={{ quiet: true, label: t('room.decline'), onPress: () => decline(invite).catch(() => undefined) }}
      onConfirm={join}
      onCancel={() => setLater((list) => [...list, invite.id])}
    />
  );
}
