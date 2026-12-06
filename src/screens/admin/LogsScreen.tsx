import React, { useCallback, useState } from 'react';
import { FlatList, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { palette, radius, spacing, themedStyles } from '../../theme';
import { AppText, Card, Chip, EmptyState, FadeIn, IconName, Notice, SegmentedControl, Stagger, Toggle, usePullRefresh } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { apiErrorText, StringKey, useI18n } from '../../i18n';
import { en } from '../../i18n/en';
import { api, AuditCategory, AuditEntry } from '../../services/api';
import { whenLabel } from '../../utils/format';
import { UserActivityView } from './UserActivityView';

type Filter = 'all' | 'admin' | 'users' | 'security';
type View_ = 'log' | 'accounts';

// The four filters group the five kinds of entry so they fit on a phone.
const inFilter: Record<Filter, (c: AuditCategory) => boolean> = {
  all: () => true,
  admin: (c) => c === 'change' || c === 'view',
  users: (c) => c === 'user' || c === 'recognition',
  security: (c) => c === 'security',
};

const look: Record<AuditCategory, { icon: IconName; bg: string; fg: string }> = {
  get change() {
    return { icon: 'create-outline' as IconName, bg: palette.tealTint, fg: palette.tealInk };
  },
  get view() {
    return { icon: 'eye-outline' as IconName, bg: palette.line2, fg: palette.ink2 };
  },
  get user() {
    return { icon: 'person-outline' as IconName, bg: palette.line2, fg: palette.navyText };
  },
  get recognition() {
    return { icon: 'hand-left-outline' as IconName, bg: palette.tealTint, fg: palette.tealInk };
  },
  get security() {
    return { icon: 'shield-outline' as IconName, bg: palette.errorSoft, fg: palette.error };
  },
};

// The audit trail the SRS asks for: dashboard views (EUC4 post-condition 2), denied access as a
// security event (EUC4 exception 2) and every vocabulary or dataset change with the admin's
// identity and time (EUC9 business rule 3). It also shows user activity: sign-up, sign-in,
// wrong passwords and profile changes. Signs made in the app are shown without any user, as the
// SRS keeps a user's communication private (EUC5, EUC8 rule 1). Passwords and videos are never
// logged. Read-only: entries cannot be edited or removed.
export default function LogsScreen() {
  const { accessToken } = useAuth();
  const { t, lang } = useI18n();
  const [list, setList] = useState<AuditEntry[] | null>(null);
  const [error, setError] = useState<string>();
  const [filter, setFilter] = useState<Filter>('all');
  // The event log, or one card per account with its sign-ins, sign-outs and sign count.
  const [view, setView] = useState<View_>('log');
  // Signs users made are usage, not audit events: hidden unless the admin asks for them.
  const [showSigns, setShowSigns] = useState(false);

  const load = useCallback(async () => {
    if (!accessToken) return;
    try {
      setList(await api.audit.list(accessToken));
      setError(undefined);
    } catch (e) {
      setError(apiErrorText(e, t));
    }
  }, [accessToken, t]);

  // New entries are written from the other tabs, so read the log each time this tab opens.
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );
  const refreshControl = usePullRefresh(load);

  const signsApply = filter === 'all' || filter === 'users';
  const rows = (list ?? []).filter((e) => inFilter[filter](e.category) && (e.category !== 'recognition' || showSigns));

  const title = (e: AuditEntry) => {
    const subject = (lang === 'ur' ? e.subjectUr ?? e.subject : e.subject) ?? t('logs.unknownSubject');
    const key = `logs.${e.action}`;
    return key in en ? t(key as StringKey, { subject }) : t('logs.other', { action: e.action });
  };

  // What changed in a profile, in a few words.
  const profileChange = (e: AuditEntry) =>
    [
      e.oldEmail ? t('logs.emailChanged', { from: e.oldEmail, to: e.email ?? '' }) : null,
      e.nameChanged ? t('logs.nameChanged') : null,
      e.photoChanged ? t('logs.photoChanged') : null,
    ]
      .filter(Boolean)
      .join(', ');

  const detail = (e: AuditEntry) =>
    [
      // Recognitions are anonymous: they say "A user", never who.
      e.actorName || (e.category === 'recognition' ? t('logs.anonymousUser') : null),
      whenLabel(e.at, t, lang),
      e.days ? t('logs.days', { n: e.days }) : null,
      e.fileName ?? null,
      e.action === 'profile_update' ? profileChange(e) || null : e.email && e.email !== e.actorName ? e.email : null,
      e.role ? t(`profile.role.${e.role}` as StringKey) : null,
      e.action === 'login_failed' && e.attemptsLeft !== undefined ? t('logs.attemptsLeft', { n: e.attemptsLeft }) : null,
      e.confidence !== undefined ? t('logs.confidence', { n: Math.round(e.confidence * 100) }) : null,
    ]
      .filter(Boolean)
      .join(' · ');

  const viewSwitch = (
    <SegmentedControl<View_>
      accessibilityLabel={t('logs.viewSwitch')}
      value={view}
      onChange={setView}
      options={[
        { value: 'log', label: t('logs.title') },
        { value: 'accounts', label: t('users.title') },
      ]}
    />
  );

  if (view === 'accounts' && accessToken) {
    return (
      <SafeAreaView style={styles.root} edges={['top']}>
        <View style={styles.head}>
          <AppText variant="caption">{t('admin.label')}</AppText>
          <AppText variant="title" accessibilityRole="header">
            {t('users.title')}
          </AppText>
        </View>
        <UserActivityView accessToken={accessToken} header={viewSwitch} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View style={styles.head}>
        <Stagger>
          <View style={styles.titleRow}>
            <View style={styles.flex}>
              <AppText variant="caption">{t('admin.label')}</AppText>
              <AppText variant="title" accessibilityRole="header">
                {t('logs.title')}
              </AppText>
            </View>
            {list ? <Chip label={t('logs.count', { n: rows.length })} tone="teal" /> : null}
          </View>
          {viewSwitch}
          <SegmentedControl<Filter>
            accessibilityLabel={t('logs.title')}
            value={filter}
            onChange={setFilter}
            size="sm"
            options={[
              { value: 'all', label: t('logs.all') },
              { value: 'admin', label: t('logs.admin') },
              { value: 'users', label: t('logs.users') },
              { value: 'security', label: t('logs.security') },
            ]}
          />
          {signsApply ? (
            <View style={styles.toggleRow}>
              <AppText variant="bodySm" style={styles.flex}>
                {t('logs.showSigns')}
              </AppText>
              <Toggle value={showSigns} onValueChange={setShowSigns} accessibilityLabel={t('logs.showSigns')} />
            </View>
          ) : null}
          {error ? <Notice tone="error" message={error} /> : null}
        </Stagger>
      </View>

      <FlatList
        data={rows}
        keyExtractor={(e) => e.id}
        contentContainerStyle={styles.list}
        refreshControl={refreshControl}
        initialNumToRender={20}
        ListEmptyComponent={list ? <EmptyState icon="receipt-outline" title={t('logs.empty')} message={t('logs.emptyMsg')} /> : undefined}
        renderItem={({ item, index }) => {
          const l = look[item.category];
          return (
            <FadeIn index={Math.min(index, 8) + 3}>
              <Card style={styles.row} accessibilityLabel={`${title(item)}. ${detail(item)}`}>
                <View style={[styles.icon, { backgroundColor: l.bg }]}>
                  <Ionicons name={l.icon} size={16} color={l.fg} />
                </View>
                <View style={styles.flex}>
                  <AppText variant="bodySm" numberOfLines={2}>
                    {title(item)}
                  </AppText>
                  <AppText variant="caption" numberOfLines={2}>
                    {detail(item)}
                  </AppText>
                </View>
              </Card>
            </FadeIn>
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  root: { flex: 1, backgroundColor: palette.canvas },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  head: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.sm, gap: spacing.md },
  list: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  icon: { width: 32, height: 32, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1, minWidth: 0 },
}));
