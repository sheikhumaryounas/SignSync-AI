import React, { useState } from 'react';
import { AccessibilityInfo, Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { palette, spacing, useDirection, themedStyles } from '../../theme';
import {
  AppText,
  Button,
  ConfirmDialog,
  IconButton,
  IconName,
  Input,
  ListGroup,
  ListRow,
  Screen,
  Toggle,
} from '../../components/ui';
import { usePreferences } from '../../context/PreferencesContext';
import { FeedbackChannel, useFeedback } from '../../context/FeedbackContext';
import { apiErrorText, StringKey, useI18n } from '../../i18n';
import { hasFeedbackChannel, PreferenceProfile, PreferenceSettings, sameSettings } from '../../services/api';
import { OutputLanguage } from '../../types';
import { useThemeMode } from '../../context/ThemeContext';

type ChannelKey = 'visualFeedback' | 'audioFeedback' | 'hapticFeedback';

const channels: { key: ChannelKey; channel: FeedbackChannel; icon: IconName; title: StringKey }[] = [
  { key: 'visualFeedback', channel: 'visual', icon: 'eye-outline', title: 'fb.visual' },
  { key: 'audioFeedback', channel: 'audio', icon: 'volume-medium-outline', title: 'fb.audio' },
  { key: 'hapticFeedback', channel: 'haptic', icon: 'phone-portrait-outline', title: 'fb.haptic' },
];

const languages: { value: OutputLanguage; label: StringKey }[] = [
  { value: 'english', label: 'register.langEnglish' },
  { value: 'urdu', label: 'register.langUrdu' },
  { value: 'bilingual', label: 'register.langBoth' },
];

const sizes: { value: PreferenceSettings['fontSize']; label: StringKey }[] = [
  { value: 'small', label: 'prefs.small' },
  { value: 'normal', label: 'prefs.normal' },
  { value: 'large', label: 'prefs.large' },
];

const PROFILE_NAME_MAX = 30;

export default function PreferencesScreen() {
  const { t } = useI18n();
  const { row: dirRow, back } = useDirection();
  const navigation = useNavigation();
  // Users open settings as a stacked screen (needs a back button); admins have it as a tab.
  const stacked = navigation.getState()?.type === 'stack';
  const { prefs, profiles, save, createProfile, deleteProfile, applyProfile, reload } = usePreferences();
  const { notify, preview, haptic } = useFeedback();
  const { isDark, setMode } = useThemeMode();
  const [blocked, setBlocked] = useState(false);
  const [naming, setNaming] = useState(false);
  const [profileName, setProfileName] = useState('');
  const [profileError, setProfileError] = useState<string>();
  const [toDelete, setToDelete] = useState<PreferenceProfile | null>(null);

  // Every change applies and saves on the spot (no Save button). The context applies it first,
  // so a failed sync only needs a warning: the change is kept on this phone and syncs later.
  const update = async (next: PreferenceSettings) => {
    const ok = await save(next);
    if (!ok) notify({ tone: 'warning', message: t('prefs.saveFailed') });
  };

  const setChannel = (key: ChannelKey, channel: FeedbackChannel, on: boolean) => {
    const next = { ...prefs, [key]: on };
    // EUC3 business rule 1 / TC-ACC-03: the last channel can't be switched off.
    if (!hasFeedbackChannel(next)) {
      setBlocked(true);
      // A screen-reader user would otherwise hear nothing when the switch refuses.
      AccessibilityInfo.announceForAccessibility(t('prefs.ruleBlocked'));
      haptic('warning');
      return;
    }
    setBlocked(false);
    update(next);
    if (on) preview(channel, channel === 'audio' ? t('prefs.previewAudio') : t('prefs.previewVisual'));
  };

  const onApply = async (p: PreferenceProfile) => {
    setBlocked(false);
    const ok = await applyProfile(p);
    notify(ok ? { tone: 'success', message: t('prefs.profileApplied', { name: p.name }) } : { tone: 'warning', message: t('prefs.saveFailed') });
  };

  const onCreateProfile = async () => {
    const clean = profileName.trim();
    if (!clean) return setProfileError(t('error.profile_name_required'));
    if (clean.length > PROFILE_NAME_MAX) return setProfileError(t('error.profile_name_long'));
    if (profiles.some((p) => p.name.toLowerCase() === clean.toLowerCase())) return setProfileError(t('error.profile_name_taken'));
    try {
      const created = await createProfile(profileName);
      setNaming(false);
      setProfileName('');
      setProfileError(undefined);
      notify({ tone: 'success', message: t('prefs.profileSaved', { name: created.name }) });
    } catch (e) {
      setProfileError(apiErrorText(e, t));
    }
  };

  return (
    <Screen edges={stacked ? ['top', 'bottom'] : ['top']} onRefresh={reload} contentStyle={styles.content}>
      <View style={[styles.header, dirRow]}>
        {stacked ? <IconButton icon={back} onPress={navigation.goBack} accessibilityLabel={t('common.back')} /> : null}
        <AppText variant="title" accessibilityRole="header" style={styles.flex}>
          {t('prefs.title')}
        </AppText>
      </View>

      {/* Pick-one lists with a checkmark, as in the phone's own Settings. */}
      <ListGroup title={t('register.outputLanguage')} inset={false}>
        {languages.map((l) => (
          <ListRow
            key={l.value}
            title={t(l.label)}
            checked={prefs.outputLanguage === l.value}
            onPress={() => update({ ...prefs, outputLanguage: l.value })}
          />
        ))}
      </ListGroup>

      <ListGroup
        title={t('prefs.feedback')}
        footer={blocked ? t('prefs.ruleBlocked') : t('prefs.ruleHint')}
        footerTone={blocked ? 'warning' : 'muted'}
      >
        {channels.map((c) => (
          <ListRow
            key={c.key}
            icon={c.icon}
            title={t(c.title)}
            trailing={<Toggle value={prefs[c.key]} onValueChange={(on) => setChannel(c.key, c.channel, on)} accessibilityLabel={t(c.title)} />}
          />
        ))}
      </ListGroup>

      <ListGroup title={t('prefs.textSize')} inset={false}>
        {sizes.map((s) => (
          <ListRow key={s.value} title={t(s.label)} checked={prefs.fontSize === s.value} onPress={() => update({ ...prefs, fontSize: s.value })} />
        ))}
      </ListGroup>

      <ListGroup title={t('prefs.appearance')}>
        <ListRow
          icon="moon-outline"
          title={t('prefs.darkMode')}
          trailing={<Toggle value={isDark} onValueChange={(on) => setMode(on ? 'dark' : 'light')} accessibilityLabel={t('prefs.darkMode')} />}
        />
      </ListGroup>

      <View style={styles.group}>
        <ListGroup title={t('prefs.profiles')}>
          {profiles.map((p) => (
            <ListRow
              key={p.id}
              icon="bookmark-outline"
              title={p.name}
              checked={sameSettings(p.settings, prefs)}
              onPress={() => onApply(p)}
              accessibilityHint={t('prefs.profileHint')}
              trailing={
                <Pressable
                  onPress={() => setToDelete(p)}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={t('prefs.deleteProfile', { name: p.name })}
                >
                  <Ionicons name="trash-outline" size={19} color={palette.muted} />
                </Pressable>
              }
            />
          ))}
          {!naming ? <ListRow icon="add" title={t('prefs.newProfile')} tone="accent" onPress={() => setNaming(true)} /> : null}
        </ListGroup>
        {naming ? (
          <View style={styles.group}>
            <Input
              label={t('prefs.profileName')}
              value={profileName}
              onChangeText={(v) => {
                setProfileName(v);
                setProfileError(undefined);
              }}
              error={profileError}
              maxLength={PROFILE_NAME_MAX}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={onCreateProfile}
            />
            <View style={[styles.footer, dirRow]}>
              <Button title={t('common.cancel')} variant="ghost" onPress={() => { setNaming(false); setProfileError(undefined); }} style={styles.flex} />
              <Button title={t('prefs.profileSave')} variant="teal" onPress={onCreateProfile} style={styles.flex} />
            </View>
          </View>
        ) : null}
      </View>


      <ConfirmDialog
        visible={!!toDelete}
        title={t('prefs.profileDeleteTitle', { name: toDelete?.name ?? '' })}
        message={t('prefs.profileDeleteMsg')}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        destructive
        onCancel={() => setToDelete(null)}
        onConfirm={async () => {
          if (toDelete) await deleteProfile(toDelete.id);
          setToDelete(null);
        }}
      />
    </Screen>
  );
}

const styles = themedStyles(() => ({
  content: { gap: spacing.xxl },
  header: { alignItems: 'center', justifyContent: 'space-between', minHeight: 40, gap: spacing.md },
  group: { gap: spacing.md },
  footer: { gap: spacing.md },
  flex: { flex: 1 },
}));
