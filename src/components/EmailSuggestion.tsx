import React from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { palette, useDirection, themedStyles } from '../theme';
import { useI18n } from '../i18n';
import { AppText } from './ui';

/**
 * "Did you mean ali@gmail.com?" under an email field, with a tap to use the correction.
 * insist: the person pressed Continue/Save with the typo, so say that pressing again keeps it.
 */
export function EmailSuggestion({
  suggestion,
  onAccept,
  insist = false,
}: {
  suggestion: string | null;
  onAccept: (email: string) => void;
  insist?: boolean;
}) {
  const { t } = useI18n();
  const { row } = useDirection();
  if (!suggestion) return null;
  return (
    <View style={[styles.row, row]} accessibilityLiveRegion="polite">
      <Ionicons name="help-circle-outline" size={13} color={palette.warning} style={styles.icon} />
      <AppText variant="caption" color={palette.ink2} style={styles.text}>
        {t(insist ? 'email.checkAgain' : 'email.didYouMean', { email: suggestion })}{' '}
        <AppText variant="caption" color={palette.tealInk} style={styles.link} onPress={() => onAccept(suggestion)} accessibilityRole="link">
          {t('email.useSuggestion')}
        </AppText>
      </AppText>
    </View>
  );
}

const styles = themedStyles(() => ({
  row: { gap: 6, alignItems: 'flex-start' },
  icon: { marginTop: 2 },
  text: { flex: 1 },
  link: { textDecorationLine: 'underline' },
}));
