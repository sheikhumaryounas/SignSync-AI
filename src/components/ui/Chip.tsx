import React from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { palette, radius, spacing, themedStyles, weight } from '../../theme';
import { AppText } from './AppText';
import { useFeedback } from '../../context/FeedbackContext';

export type ChipTone = 'default' | 'teal' | 'dashed' | 'glass' | 'tealSolid';

interface ChipProps {
  label: string;
  selected?: boolean;
  tone?: ChipTone;
  onPress?: () => void;
  onLongPress?: () => void;
  accessibilityHint?: string;
}

export function Chip({ label, selected = false, tone = 'default', onPress, onLongPress, accessibilityHint }: ChipProps) {
  const { haptic } = useFeedback();
  const cleanLabel = (label ?? '').replace(/(\s*[·•,]\s*)+$/, '').trim();
  if (!cleanLabel) return null;

  const look = selected ? styles.selected : styles[tone];
  const color = selected
    ? palette.white
    : tone === 'teal'
      ? palette.tealInk
      : tone === 'glass'
        ? palette.white
        : tone === 'tealSolid'
          ? palette.onTeal
          : palette.ink2;

  return (
    <Pressable
      onPress={onPress}
      // A tap says the long press was caught, as the platform does.
      onLongPress={
        onLongPress
          ? () => {
              haptic('tap');
              onLongPress();
            }
          : undefined
      }
      accessibilityHint={accessibilityHint}
      disabled={!onPress && !onLongPress}
      accessibilityRole={onPress ? 'button' : 'text'}
      accessibilityState={onPress ? { selected } : undefined}
      hitSlop={4}
      style={({ pressed }) => [styles.base, look, pressed ? { opacity: 0.8 } : null]}
    >
      <AppText variant="caption" color={color} style={styles.text}>
        {cleanLabel}
      </AppText>
    </Pressable>
  );
}

const styles = themedStyles(() => ({
  base: {
    minHeight: 36, // 44 px touch target with hitSlop
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  text: { ...weight.medium },
  default: { backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.line },
  teal: { backgroundColor: palette.tealSoft },
  dashed: { borderWidth: 1, borderStyle: 'dashed', borderColor: palette.outline },
  glass: { backgroundColor: palette.glass },
  tealSolid: { backgroundColor: palette.teal },
  selected: { backgroundColor: palette.navy },
}));
