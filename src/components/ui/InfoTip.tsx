import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { palette, radius, spacing, themedStyles } from '../../theme';
import { AppText } from './AppText';

/** A round "i" button. Pressing it shows or hides the explanation, so the page stays short. */
export function InfoButton({ open, onPress, label }: { open: boolean; onPress: () => void; label: string }) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ expanded: open }}
      style={[styles.button, open ? styles.buttonOn : null]}
    >
      <Ionicons name="information" size={16} color={open ? palette.onNavy : palette.navyText} />
    </Pressable>
  );
}

export function InfoText({ children }: { children: React.ReactNode }) {
  return (
    <View style={styles.box}>
      <AppText variant="bodySm" color={palette.ink2}>
        {children}
      </AppText>
    </View>
  );
}

/** The button plus its text, for places where the button sits on its own line. */
export function useInfo() {
  const [open, setOpen] = useState(false);
  return { open, toggle: () => setOpen((o) => !o) };
}

const styles = themedStyles(() => ({
  button: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.navySoft,
  },
  buttonOn: { backgroundColor: palette.navyText },
  box: { padding: spacing.md, borderRadius: radius.md, backgroundColor: palette.navySoft },
}));
