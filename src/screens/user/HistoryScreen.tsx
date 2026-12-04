import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, RefreshControl, SectionList, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { palette, spacing, useDirection, themedStyles, weight } from '../../theme';
import { AppText, Button, Chip, EmptyState, FadeIn, Input, ListSectionTitle, Stagger } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { usePreferences } from '../../context/PreferencesContext';
import { apiErrorText, StringKey, useI18n } from '../../i18n';
import { api, Modality, SessionSummary } from '../../services/api';
import { dayKey, dayLabel, linesFor, modalityIcon, timeLabel } from '../../utils/format';

const filters: { value: Modality | undefined; label: StringKey }[] = [
  { value: undefined, label: 'history.all' },
  { value: 'sign_to_text', label: 'mod.sign_to_text' },
  { value: 'speech_to_sign', label: 'mod.speech_to_sign' },
  { value: 'text_to_sign', label: 'mod.text_to_sign' },
  // Conversations are saved too, so they need their own filter.
  { value: 'bidirectional', label: 'mod.bidirectional' },
];

export default function HistoryScreen() {
  const navigation = useNavigation<any>();
  const { accessToken } = useAuth();
  const { prefs } = usePreferences();
  const { t, lang } = useI18n();
  const { row, isRTL } = useDirection();
  const [modality, setModality] = useState<Modality | undefined>();
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<SessionSummary[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  // The real reason, not always "unable to connect".
  const [errorText, setErrorText] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const loadingMore = useRef(false);

  // Debounce typing so each keystroke doesn't hit the API.
  useEffect(() => {
    const id = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(id);
  }, [search]);

  const load = useCallback(
    async (mode: 'reset' | 'more' | 'refresh') => {
      if (!accessToken) return;
      if (mode === 'more' && (!cursor || loadingMore.current)) return;
      if (mode === 'more') loadingMore.current = true;
      if (mode === 'refresh') setRefreshing(true);
      try {
        const page = await api.history.list(accessToken, { modality, q: query || undefined, cursor: mode === 'more' ? cursor : null });
        setItems((prev) => (mode === 'more' ? [...prev, ...page.items] : page.items));
        setCursor(page.nextCursor);
        setState('ready');
      } catch (e) {
        if (mode !== 'more') {
          setErrorText(apiErrorText(e, t));
          setState('error');
        }
      } finally {
        loadingMore.current = false;
        setRefreshing(false);
      }
    },
    [accessToken, modality, query, cursor, t]
  );

  // Reload when filters change and whenever the tab comes back into view (e.g. after a delete).
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    loadRef.current('reset');
  }, [modality, query]);
  useFocusEffect(
    useCallback(() => {
      loadRef.current('reset');
    }, [])
  );

  // Newest first, grouped by day (EUC8 step 3).
  const sections = useMemo(() => {
    const groups: { title: string; key: string; data: SessionSummary[] }[] = [];
    for (const s of items) {
      const k = dayKey(s.startedAt);
      const last = groups[groups.length - 1];
      if (last && last.key === k) last.data.push(s);
      else groups.push({ key: k, title: dayLabel(s.startedAt, t, lang), data: [s] });
    }
    return groups;
  }, [items, t, lang]);

  const filtered = !!modality || !!query;

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View style={styles.head}>
        <Stagger>
        <AppText variant="title" accessibilityRole="header">
          {t('history.title')}
        </AppText>
        <Input icon="search-outline" raised placeholder={t('history.search')} value={search} onChangeText={setSearch} maxLength={100} returnKeyType="search" accessibilityLabel={t('history.search')} />
        <View style={[styles.chips, row]}>
          {filters.map((f) => (
            <Chip key={f.label} label={t(f.label)} selected={modality === f.value} onPress={() => setModality(f.value)} />
          ))}
        </View>
        </Stagger>
      </View>

      <SectionList
        sections={sections}
        keyExtractor={(s) => s.id}
        contentContainerStyle={styles.list}
        stickySectionHeadersEnabled={false}
        onEndReached={() => load('more')}
        onEndReachedThreshold={0.4}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load('refresh')} tintColor={palette.teal} colors={[palette.teal]} />}
        renderSectionHeader={({ section }) => (
          <View style={styles.sectionHead}>
            <ListSectionTitle title={section.title} bleed />
          </View>
        )}
        ItemSeparatorComponent={() => <View style={[styles.separator, isRTL ? styles.separatorRtl : styles.separatorLtr]} />}
        // A chat-list row, as in WhatsApp: icon, title and time, then one line of what was said.
        renderItem={({ item, index }) => {
          const lines = linesFor(prefs.outputLanguage, item.previewEn, item.previewUr);
          const preview = prefs.outputLanguage === 'urdu' ? lines.ur ?? lines.en : lines.en ?? lines.ur;
          const sign = item.modality === 'sign_to_text';
          return (
            <FadeIn index={index + 2}>
              <Pressable
                onPress={() => navigation.navigate('SessionDetail', { id: item.id })}
                accessibilityRole="button"
                accessibilityLabel={[item.title, t(`mod.${item.modality}` as StringKey), timeLabel(item.startedAt, lang), preview].filter(Boolean).join(', ')}
                android_ripple={{ color: palette.line }}
                style={({ pressed }) => [styles.item, row, pressed ? styles.pressed : null]}
              >
                <View style={[styles.avatar, { backgroundColor: sign ? palette.tealSoft : palette.navySoft }]}>
                  <Ionicons name={modalityIcon[item.modality]} size={22} color={sign ? palette.tealInk : palette.navyText} />
                </View>
                <View style={styles.flex}>
                  <View style={[styles.itemHead, row]}>
                    <AppText numberOfLines={1} style={[styles.flex, styles.itemTitle]}>
                      {item.title}
                    </AppText>
                    <AppText variant="caption" color={palette.muted}>
                      {timeLabel(item.startedAt, lang)}
                    </AppText>
                  </View>
                  {preview ? (
                    <AppText variant="bodySm" color={palette.muted} numberOfLines={1}>
                      {preview}
                    </AppText>
                  ) : null}
                </View>
              </Pressable>
            </FadeIn>
          );
        }}
        ListEmptyComponent={
          state === 'loading' ? undefined : <View style={styles.emptyWrap}>{state === 'error' ? (
            <View style={styles.empty}>
              <EmptyState icon="cloud-offline-outline" title={t('history.loadError')} message={errorText || t('error.network')} />
              <Button title={t('common.retry')} variant="ghost" onPress={() => load('reset')} />
            </View>
          ) : filtered ? (
            <EmptyState icon="search-outline" title={t('history.noResults')} message={t('history.noResultsMsg')} />
          ) : (
            <EmptyState
              icon="time-outline"
              title={t('history.emptyTitle')}
              message={t('history.emptyMsg')}
              actionLabel={t('history.emptyAction')}
              onAction={() => navigation.navigate('Conversation')}
            />
          )}</View>
        }
      />
    </SafeAreaView>
  );
}

// Rows run edge to edge, so the list has no side padding; the header and empty states keep the gutter.
const AVATAR = 46;
const styles = themedStyles(() => ({
  root: { flex: 1, backgroundColor: palette.canvas },
  head: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, gap: spacing.md, paddingBottom: spacing.sm },
  chips: { flexWrap: 'wrap', gap: spacing.sm },
  list: { paddingBottom: spacing.xxl },
  sectionHead: { paddingTop: spacing.lg, paddingBottom: 6 },
  item: {
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: palette.surface,
  },
  pressed: { backgroundColor: palette.line2 },
  avatar: { width: AVATAR, height: AVATAR, borderRadius: AVATAR / 2, alignItems: 'center', justifyContent: 'center' },
  itemHead: { alignItems: 'center', gap: spacing.sm },
  itemTitle: { ...weight.semibold },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: palette.line },
  separatorLtr: { marginLeft: spacing.lg + AVATAR + spacing.md },
  separatorRtl: { marginRight: spacing.lg + AVATAR + spacing.md },
  emptyWrap: { paddingHorizontal: spacing.lg, gap: spacing.md },
  empty: { gap: spacing.md },
  flex: { flex: 1, minWidth: 0 },
}));
