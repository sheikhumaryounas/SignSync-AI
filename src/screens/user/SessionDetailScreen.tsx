import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { palette, radius, shadow, spacing, useDirection, themedStyles, weight } from '../../theme';
import { AppText, Chip, ConfirmDialog, EmptyState, IconButton, Screen } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { usePreferences } from '../../context/PreferencesContext';
import { useFeedback } from '../../context/FeedbackContext';
import { apiErrorText, StringKey, useI18n } from '../../i18n';
import { api, SessionDetail, TranslationRecord } from '../../services/api';
import { OutputLanguage, RootStackParamList } from '../../types';
import { durationLabel, linesFor, whenLabel } from '../../utils/format';

type Props = NativeStackScreenProps<RootStackParamList, 'SessionDetail'>;

export default function SessionDetailScreen({ navigation, route }: Props) {
  const { accessToken } = useAuth();
  const { prefs } = usePreferences();
  const { notify } = useFeedback();
  const { t, lang } = useI18n();
  const { row, back } = useDirection();
  const [session, setSession] = useState<SessionDetail | null>(null);
  const [missing, setMissing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!accessToken) return;
    api.history
      .get(accessToken, route.params.id)
      .then(setSession)
      .catch(() => setMissing(true));
  }, [accessToken, route.params.id]);

  const onDelete = async () => {
    if (!accessToken || !session) return;
    setDeleting(true);
    try {
      await api.history.remove(accessToken, session.id);
      setConfirming(false);
      notify({ tone: 'success', message: t('session.deleted') });
      navigation.goBack();
    } catch (e) {
      setDeleting(false);
      setConfirming(false);
      notify({ tone: 'error', message: apiErrorText(e, t) });
    }
  };

  return (
    <Screen edges={['top', 'bottom']}>
      <View style={[styles.head, row]}>
        <IconButton icon={back} onPress={navigation.goBack} accessibilityLabel={t('common.back')} />
        {session ? (
          <IconButton
            icon="trash-outline"
            tone="danger"
            onPress={() => setConfirming(true)}
            accessibilityLabel={t('session.delete')}
          />
        ) : null}
      </View>

      {missing ? (
        <EmptyState icon="alert-circle-outline" title={t('session.notFound')} message={t('history.noResultsMsg')} />
      ) : session ? (
        // Title and chips, then the thread: one block, so the screen's own spacing does not
        // apply inside it. The gaps below set the rhythm instead.
        <View style={styles.body}>
          <View style={styles.titleBlock}>
            <AppText variant="title" accessibilityRole="header">
              {session.title}
            </AppText>
            <View style={[styles.chips, row]}>
              <Chip label={t(`mod.${session.modality}` as StringKey)} tone="teal" />
              <Chip label={whenLabel(session.startedAt, t, lang)} />
              <Chip label={durationLabel(session.startedAt, session.endedAt)} />
            </View>
          </View>
          <View style={styles.thread}>
            {session.records.map((r) => (
              <Bubble key={r.id} record={r} outputLanguage={prefs.outputLanguage} />
            ))}
          </View>
        </View>
      ) : null}

      <ConfirmDialog
        visible={confirming}
        title={t('session.deleteTitle')}
        message={t('session.deleteMsg')}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        destructive
        busy={deleting}
        onCancel={() => setConfirming(false)}
        onConfirm={onDelete}
      />
    </Screen>
  );
}

function Bubble({ record, outputLanguage }: { record: TranslationRecord; outputLanguage: OutputLanguage }) {
  const { t } = useI18n();
  const { row, isRTL, start, end } = useDirection();
  const mine = record.speaker === 'self';
  const lines = linesFor(outputLanguage, record.outputEn, record.outputUr);
  const who = `${mine ? t('session.you') : record.speakerName} · ${t(`session.via.${record.inputMode}` as StringKey)}`;
  return (
    <View style={[styles.bubble, mine ? styles.mine : styles.theirs, { alignSelf: mine ? start : end }, mine === isRTL ? styles.tailRight : styles.tailLeft]}>
      <AppText variant="label" color={mine ? palette.muted : palette.onNavyMuted}>
        {who}
      </AppText>
      {record.signSequence.length ? (
        <View style={[styles.tokens, row]}>
          {record.signSequence.map((s, i) => (
            <View key={`${s.sign}-${i}`} style={[styles.token, mine ? null : styles.tokenOnNavy]}>
              <AppText style={[styles.tokenText, { color: mine ? palette.tealInk : palette.tealOnNavy }]}>
                {s.sign}
                {s.confidence != null ? (
                  <AppText
                    style={[styles.tokenText, { color: mine ? palette.ink2 : palette.onNavyMuted }]}
                  >{` .${Math.round(s.confidence * 100)}`}</AppText>
                ) : null}
              </AppText>
            </View>
          ))}
        </View>
      ) : null}
      {lines.en ? (
        <AppText variant="body" color={mine ? palette.ink : palette.onNavy}>
          {lines.en}
        </AppText>
      ) : null}
      {lines.ur ? (
        <AppText variant="urduSm" color={mine ? palette.ink2 : palette.onNavyMuted}>
          {lines.ur}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = themedStyles(() => ({
  head: {
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  // More space between the title block and the thread than between messages, so each reads as a group.
  body: { gap: spacing.xl },
  titleBlock: { gap: spacing.sm },
  thread: { gap: spacing.md },
  chips: { flexWrap: 'wrap', gap: spacing.sm },
  bubble: {
    maxWidth: '88%',
    borderRadius: radius.lg,
    padding: spacing.md,
    gap: 6,
  },
  tailLeft: { borderTopLeftRadius: 5 },
  tailRight: { borderTopRightRadius: 5 },
  mine: {
    backgroundColor: palette.surface,
    boxShadow: shadow.card,
  },
  theirs: {
    backgroundColor: palette.navy,
  },
  tokens: { flexWrap: 'wrap', gap: 4 },
  token: {
    backgroundColor: palette.tealSoft,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  tokenOnNavy: { backgroundColor: 'rgba(0,179,196,0.18)' },
  tokenText: {
    ...weight.medium,
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 0.3,
  },
}));
