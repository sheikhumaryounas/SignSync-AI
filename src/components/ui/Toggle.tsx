import React from 'react';
import { Platform, Switch } from 'react-native';
import { palette } from '../../theme';

interface ToggleProps {
  value: boolean;
  onValueChange?: (next: boolean) => void;
  accessibilityLabel: string;
  disabled?: boolean;
}

// The phone's own switch (iOS or Android look and feel), in the brand teal.
export function Toggle({ value, onValueChange, accessibilityLabel, disabled = false }: ToggleProps) {
  return (
    <Switch
      value={value}
      onValueChange={onValueChange}
      disabled={disabled}
      accessibilityLabel={accessibilityLabel}
      trackColor={{ false: palette.toggleOff, true: palette.teal }}
      thumbColor={Platform.OS === 'android' ? palette.white : undefined}
      ios_backgroundColor={palette.toggleOff}
    />
  );
}
