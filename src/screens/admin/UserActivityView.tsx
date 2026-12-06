import React, { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { palette, radius, spacing, themedStyles } from '../../theme';
import { AppText, Card, Chip, EmptyState, FadeIn, IconName, Notice, usePullRefresh } from '../../components/ui';
import { apiErrorText, StringKey, useI18n } from '../../i18n';
import { api, UserActivity, UserEvent, UserEventAction } from '../../services/api';
import { whenLabel } from '../../utils/format';

const eventIcon: Record<UserEventAction, IconName> = {
  user_signup: 'person-add-outline',
  user_login: 'log-in-outline',
  user_logout: 'log-out-outline',
  profile_update: 'create-outline',
  sign: 'hand-left-outline',
};

// Every account with how often it signed in, when it last signed in and out, and how many signs it
// made. A tap opens that account's recent history. Which sign a user made is never shown, only
// that they signed (SRS EUC5, EUC8 rule 1).
export function UserActivityView({ accessToken, header }: { accessToken: string; header: React.ReactElement }) {
  const { t, lang } = useI18n();
  const [list, setList] = useState<UserActivity[] | null>(null);
  const [error, setError] = useState<string>();
  const [open, setOpen] = useState<string | null>(null);
  const [events, setEvents] = useState<Record<string, UserEvent[] | 'loading' | 'error'>>({});

  const load = useCallback(async () => {
    try {
      setList(await api.userActivity.list(accessToken));
      setEvents({});
      setError(undefined);
    } catch (e) {
      setError(apiErrorText(e, t));
    }
  }, [accessToken, t]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );
  const refreshControl = usePullRefresh(load);

  const toggle = async (id: string) => {
    if (open === id) {
      setOpen(null);
      return;
    }
    setOpen(id);
    if (Array.isArray(events[id])) return;
    setEvents((prev) => ({ ...prev, [id]: 'loading' }));
    try {
      const rows = await api.userActivity.events(accessToken, id);
      setEvents((prev) => ({ ...prev, [id]: rows }));
    } catch {
      setEvents((prev) => ({ ...prev, [id]: 'error' }));
    }
  };

  const when = (iso: string | null) => (iso ? whenLabel(iso, t, lang) : t('users.never'));

  return (
    <FlatList
      data={list ?? []}
      keyExtractor={(u) => u.id}
      contentContainerStyle={styles.list}
      refreshControl={refreshControl}
      ListHeaderComponent={
        <View style={styles.header}>
          {header}
          <Notice tone="info" message={t('users.privacy')} />
          {error ? <Notice tone="error" message={error} /> : null}
        </View>
      }
      ListEmptyComponent={list ? <EmptyState icon="people-outline" title={t('users.empty')} message={t('users.emptyMsg')} /> : undefined}
      renderItem={({ item: u, index }) => {
        const history = events[u.id];
        const expanded = open === u.id;
        return (
          <FadeIn index={Math.min(index, 8)}>
            <Card onPress={() => toggle(u.id)} accessibilityLabel={`${u.name}, ${u.email}`} style={styles.card}>
              <View style={styles.row}>
                <View style={styles.flex}>
                  <AppText variant="bodySm" numberOfLines={1}>
                    {u.name}
                  </AppText>
                  <AppText variant="caption" numberOfLines={1}>
                    {u.email}
                  </AppText>
                </View>
                <Chip label={t(`profile.role.${u.role}` as StringKey)} tone={u.role === 'admin' ? 'teal' : undefined} />
                <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={16} color={palette.muted} />
              </View>

              <View style={styles.stats}>
                <Stat icon="log-in-outline" value={String(u.logins)} label={t('users.logins')} />
                <Stat icon="hand-left-outline" value={u.signs === null ? '—' : String(u.signs)} label={t('users.signs')} />
              </View>

              <AppText variant="caption">{t('users.lastLogin', { when: when(u.lastLoginAt) })}</AppText>
              <AppText variant="caption">{t('users.lastLogout', { when: when(u.lastLogoutAt) })}</AppText>
              {u.signs === null ? (
                <AppText variant="caption">{t('users.signsNotCounted')}</AppText>
              ) : (
                <AppText variant="caption">{t('users.lastSign', { when: when(u.lastSignAt) })}</AppText>
              )}

              {expanded ? (
                <View style={styles.history}>
                  <AppText variant="label">{t('users.history')}</AppText>
                  {history === 'loading' || history === undefined ? (
                    <ActivityIndicator color={palette.teal} />
                  ) : history === 'error' ? (
                    <AppText variant="caption" color={palette.error}>
                      {t('error.unknown')}
                    </AppText>
                  ) : history.length === 0 ? (
                    <AppText variant="caption">{t('users.noHistory')}</AppText>
                  ) : (
                    history.map((e) => (
                      <View key={e.id} style={styles.event}>
                        <Ionicons name={eventIcon[e.action]} size={14} color={palette.ink2} />
                        <AppText variant="caption" style={styles.flex}>
                          {t(`logs.${e.action}` as StringKey, { subject: '' })}
                        </AppText>
                        <AppText variant="caption">{whenLabel(e.at, t, lang)}</AppText>
                      </View>
                    ))
                  )}
                </View>
              ) : null}
            </Card>
          </FadeIn>
        );
      }}
    />
  );
}

function Stat({ icon, value, label }: { icon: IconName; value: string; label: string }) {
  return (
    <View style={styles.stat}>
      <Ionicons name={icon} size={16} color={palette.tealInk} />
      <AppText variant="heading">{value}</AppText>
      <AppText variant="caption">{label}</AppText>
    </View>
  );
}

const styles = themedStyles(() => ({
  list: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.sm },
  header: { gap: spacing.md, paddingBottom: spacing.sm },
  card: { gap: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  flex: { flex: 1, minWidth: 0 },
  stats: { flexDirection: 'row', gap: spacing.md, paddingVertical: spacing.xs },
  stat: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.sm,
    backgroundColor: palette.tealTint,
  },
  history: { gap: spacing.xs, marginTop: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: palette.line2 },
  event: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
}));
