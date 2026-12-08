import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { palette, spacing, themedStyles } from '../../theme';
import { AppText, Button, Card, Input, Notice, SectionLabel } from '../ui';
import { QrCode } from './QrCode';
import { useAuth } from '../../context/AuthContext';
import { apiErrorText, useI18n } from '../../i18n';
import { api, formatRoomCode, RoomPartner, roomQrText, validateEmail } from '../../services/api';

// Shown in a room until the other person arrives: the QR code and digits for someone standing
// here, and invites for someone far away.
export function RoomInviteCard({ roomId, code }: { roomId: string; code: string }) {
  const { accessToken } = useAuth();
  const { t } = useI18n();
  const [partners, setPartners] = useState<RoomPartner[]>([]);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    if (!accessToken) return;
    let active = true;
    api.rooms
      .recentPartners(accessToken)
      .then((list) => {
        if (active) setPartners(list);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [accessToken]);

  const invite = async (send: (token: string) => Promise<void>, success: string) => {
    if (!accessToken || busy) return;
    setBusy(true);
    setResult(null);
    try {
      await send(accessToken);
      setResult({ tone: 'success', message: success });
      setEmail('');
    } catch (e) {
      setResult({ tone: 'error', message: apiErrorText(e, t) });
    } finally {
      setBusy(false);
    }
  };

  const inviteEmail = () => {
    if (validateEmail(email)) {
      setResult({ tone: 'error', message: t('room.emailInvalid') });
      return;
    }
    // The same words whether or not the address has an account.
    invite((token) => api.rooms.inviteEmail(token, roomId, email.trim()), t('room.invitedEmail', { email: email.trim() }));
  };

  return (
    <>
      <Card style={styles.card}>
        <AppText variant="label" align="center" color={palette.ink2}>
          {t('room.nearby')}
        </AppText>
        <View style={styles.qr}>
          <QrCode value={roomQrText(code)} size={190} label={t('room.qrLabel')} />
        </View>
        <AppText variant="display" align="center" style={styles.code} accessibilityLabel={code.split('').join(' ')} selectable>
          {formatRoomCode(code)}
        </AppText>
        <AppText variant="bodySm" align="center" color={palette.ink2}>
          {t('room.shareHint')}
        </AppText>
      </Card>

      <Card style={styles.card}>
        <SectionLabel label={t('room.farAway')} />
        {partners.length > 0 ? (
          <View style={styles.group}>
            <AppText variant="caption" color={palette.ink2}>
              {t('room.recent')}
            </AppText>
            {partners.map((p) => (
              <Button
                key={p.userId}
                title={t('room.inviteName', { name: p.name })}
                variant="ghost"
                disabled={busy}
                onPress={() => invite((token) => api.rooms.inviteUser(token, roomId, p.userId), t('room.invitedName', { name: p.name }))}
              />
            ))}
          </View>
        ) : null}
        <Input
          label={t('room.emailLabel')}
          value={email}
          onChangeText={(v) => {
            setEmail(v);
            setResult(null);
          }}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="send"
          onSubmitEditing={inviteEmail}
          accessibilityLabel={t('room.emailLabel')}
        />
        <Button title={t('room.invite')} variant="teal" loading={busy} disabled={busy || !email.trim()} onPress={inviteEmail} />
        {result ? <Notice tone={result.tone} message={result.message} /> : null}
      </Card>
    </>
  );
}

const styles = themedStyles(() => ({
  card: { gap: spacing.md },
  group: { gap: spacing.xs },
  qr: { alignItems: 'center' },
  code: { fontSize: 32, lineHeight: 40, letterSpacing: 4, fontVariant: ['tabular-nums'] },
}));
