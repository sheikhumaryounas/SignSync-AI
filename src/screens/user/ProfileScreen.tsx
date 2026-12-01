import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { palette, spacing, useDirection, themedStyles, weight } from '../../theme';
import { AppText, Avatar, ConfirmDialog, IconName, ListGroup, ListRow, Screen } from '../../components/ui';
import { LanguageToggle } from '../../components/LanguageToggle';
import { useAuth } from '../../context/AuthContext';
import { StringKey, useI18n } from '../../i18n';

export default function ProfileScreen() {
  const navigation = useNavigation<any>();
  const { user, logout, refreshUser } = useAuth();
  const { t, lang } = useI18n();
  const { row: dirRow, forward } = useDirection();
  const [confirming, setConfirming] = useState(false);

  if (!user) return null;
  const since = new Date(user.createdAt).toLocaleDateString(lang === 'ur' ? 'ur-PK' : 'en-PK', { month: 'long', year: 'numeric' });

  type Row = { icon: IconName; label: StringKey; onPress: () => void };
  const rows: Row[] = [
    { icon: 'person-outline', label: 'editProfile.title', onPress: () => navigation.navigate('EditProfile') },
    { icon: 'settings-outline', label: 'profile.preferences', onPress: () => navigation.navigate('Preferences') },
    { icon: 'help-circle-outline', label: 'profile.help', onPress: () => navigation.navigate('HelpSupport') },
  ];
  const legalRows: Row[] = [
    { icon: 'document-text-outline', label: 'profile.terms', onPress: () => navigation.navigate('Legal', { doc: 'terms' }) },
    { icon: 'shield-checkmark-outline', label: 'profile.privacy', onPress: () => navigation.navigate('Legal', { doc: 'privacy' }) },
  ];

  return (
    <Screen onRefresh={refreshUser} contentStyle={styles.content}>
      <AppText variant="title" accessibilityRole="header">
        {t('profile.title')}
      </AppText>

      {/* Who is signed in, as the top row of the phone's own Settings. */}
      <ListGroup footer={`${t(`profile.role.${user.role}` as StringKey)} · ${t('profile.memberSince', { date: since })}`}>
        <Pressable
          onPress={() => navigation.navigate('EditProfile')}
          accessibilityRole="button"
          accessibilityLabel={t('editProfile.title')}
          android_ripple={{ color: palette.line }}
          style={({ pressed }) => [styles.identity, dirRow, pressed ? styles.pressed : null]}
        >
          <Avatar name={user.name} uri={user.avatarUrl} size={60} />
          <View style={styles.flex}>
            <AppText style={styles.name} numberOfLines={1}>
              {user.name}
            </AppText>
            <AppText variant="bodySm" color={palette.muted} numberOfLines={1}>
              {user.email}
            </AppText>
          </View>
          <Ionicons name={forward} size={18} color={palette.outline} />
        </Pressable>
      </ListGroup>

      <ListGroup>
        {rows.map((r) => (
          <ListRow key={r.label} icon={r.icon} title={t(r.label)} onPress={r.onPress} />
        ))}
        <ListRow icon="language-outline" title={t('profile.language')} trailing={<LanguageToggle />} />
      </ListGroup>

      <ListGroup title={t('profile.legal')}>
        {legalRows.map((r) => (
          <ListRow key={r.label} icon={r.icon} title={t(r.label)} onPress={r.onPress} />
        ))}
      </ListGroup>

      <ListGroup>
        <ListRow icon="log-out-outline" title={t('profile.signOut')} tone="danger" onPress={() => setConfirming(true)} />
      </ListGroup>

      <ConfirmDialog
        visible={confirming}
        title={t('profile.signOutTitle')}
        message={t('profile.signOutMsg')}
        confirmLabel={t('profile.signOut')}
        cancelLabel={t('common.cancel')}
        destructive
        onCancel={() => setConfirming(false)}
        // The root navigator switches to Welcome once the session is cleared.
        onConfirm={logout}
      />
    </Screen>
  );
}

const styles = themedStyles(() => ({
  content: { gap: spacing.xxl },
  identity: {
    alignItems: 'center',
    gap: spacing.lg,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: palette.surface,
  },
  pressed: { backgroundColor: palette.line2 },
  name: { ...weight.semibold, fontSize: 18, lineHeight: 24, color: palette.ink },
  flex: { flex: 1, minWidth: 0 },
}));
