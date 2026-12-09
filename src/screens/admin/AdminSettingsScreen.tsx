import React, { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { palette, spacing, themedStyles, useDirection, weight } from '../../theme';
import { AppText, Button, Card, IconButton, InfoButton, InfoText, ListGroup, ListRow, Notice, Screen, Toggle, useInfo } from '../../components/ui';
import { SignServerSetting } from '../../components/preview/SignServerSetting';
import { useAuth } from '../../context/AuthContext';
import { useFeedback } from '../../context/FeedbackContext';
import { useThemeMode } from '../../context/ThemeContext';
import { apiErrorText, useI18n } from '../../i18n';
import { api, DEFAULT_MIN_CONFIDENCE, MIN_CONFIDENCE_RANGE, SystemSettings } from '../../services/api';
import { whenLabel } from '../../utils/format';

const pctOf = (x: number) => Math.round(x * 100);

// Admin settings: system settings the SRS gives the administrator, plus the admin's own
// appearance. The users' translation preferences (output language, feedback channels, text size,
// preference profiles) stay on their own Settings screen; they do not apply to admin work.
export default function AdminSettingsScreen() {
  const { accessToken } = useAuth();
  const { notify } = useFeedback();
  const { t, lang } = useI18n();
  const { row } = useDirection();
  const { isDark, setMode } = useThemeMode();

  const info = useInfo();
  const [saved, setSaved] = useState<SystemSettings | null>(null);
  const [value, setValue] = useState(DEFAULT_MIN_CONFIDENCE);
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!accessToken) return;
    try {
      const s = await api.settings.get(accessToken);
      setSaved(s);
      setValue(s.minConfidence);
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

  const { min, max, step } = MIN_CONFIDENCE_RANGE;
  // Whole percentages, so repeated 0.05 steps never drift (0.30000000000000004).
  const nudge = (dir: 1 | -1) => setValue((v) => Math.min(max, Math.max(min, Math.round((v + dir * step) * 100) / 100)));
  const dirty = !!saved && pctOf(value) !== pctOf(saved.minConfidence);

  const onSave = async () => {
    if (!accessToken) return;
    setSaving(true);
    setError(undefined);
    try {
      const s = await api.settings.update(accessToken, { minConfidence: value });
      setSaved(s);
      notify({ tone: 'success', message: t('adminSettings.saved', { n: pctOf(s.minConfidence) }) });
    } catch (e) {
      setError(apiErrorText(e, t));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen onRefresh={load} contentStyle={styles.content}>
      <View>
        <AppText variant="caption">{t('admin.label')}</AppText>
        <AppText variant="title" accessibilityRole="header">
          {t('prefs.title')}
        </AppText>
      </View>

      {/* SRS EUC3 special requirement 2: the confidence threshold is tunable by the administrator. */}
      <Card style={styles.gap}>
        <View style={[styles.titleRow, row]}>
          <AppText variant="label">{t('adminSettings.threshold')}</AppText>
          <InfoButton open={info.open} onPress={info.toggle} label={t('adminSettings.threshold')} />
        </View>
        {info.open ? (
          <InfoText>
            {t('adminSettings.thresholdHint')} {t('adminSettings.strictNote')}
          </InfoText>
        ) : null}

        <View style={[styles.stepper, row]}>
          <IconButton icon="remove" tone="outline" onPress={() => nudge(-1)} accessibilityLabel={t('adminSettings.lower')} />
          <View style={styles.valueBox} accessibilityLiveRegion="polite">
            <AppText style={styles.value}>{pctOf(value)}%</AppText>
            <AppText variant="caption">{t('adminSettings.default', { n: pctOf(DEFAULT_MIN_CONFIDENCE) })}</AppText>
          </View>
          <IconButton icon="add" tone="outline" onPress={() => nudge(1)} accessibilityLabel={t('adminSettings.higher')} />
        </View>

        {error ? <Notice tone="error" message={error} /> : null}

        <View style={[styles.actions, row]}>
          <Button
            title={t('adminSettings.reset')}
            variant="ghost"
            fullWidth={false}
            disabled={pctOf(value) === pctOf(DEFAULT_MIN_CONFIDENCE)}
            onPress={() => setValue(DEFAULT_MIN_CONFIDENCE)}
            style={styles.flex}
          />
          <Button title={t('adminSettings.save')} fullWidth={false} disabled={!dirty} loading={saving} onPress={onSave} style={styles.flex} />
        </View>

        {saved?.updatedAt && saved.updatedBy ? (
          <AppText variant="caption" color={palette.muted}>
            {t('adminSettings.lastChanged', { when: whenLabel(saved.updatedAt, t, lang), name: saved.updatedBy })}
          </AppText>
        ) : null}
      </Card>

      {/* The recognition server address: admins test the server, and the recorder sends them here. */}
      <SignServerSetting />

      <ListGroup title={t('prefs.appearance')}>
        <ListRow
          icon="moon-outline"
          title={t('prefs.darkMode')}
          trailing={<Toggle value={isDark} onValueChange={(on) => setMode(on ? 'dark' : 'light')} accessibilityLabel={t('prefs.darkMode')} />}
        />
      </ListGroup>
    </Screen>
  );
}

const styles = themedStyles(() => ({
  content: { gap: spacing.lg },
  gap: { gap: spacing.sm },
  titleRow: { alignItems: 'center', justifyContent: 'space-between' },
  stepper: { alignItems: 'center', justifyContent: 'space-between', paddingVertical: spacing.xs },
  valueBox: { alignItems: 'center', flex: 1 },
  value: { ...weight.bold, fontSize: 34, lineHeight: 40, color: palette.navyText },
  actions: { gap: spacing.sm },
  flex: { flex: 1 },
}));
