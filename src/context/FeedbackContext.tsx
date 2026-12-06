import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import * as Speech from 'expo-speech';
import { palette, spacing, themedStyles } from '../theme';
import { Notice, NoticeTone } from '../components/ui/Notice';
import { usePreferences } from './PreferencesContext';
import { useAuth } from './AuthContext';
import { useI18n } from '../i18n';
import { useThemeMode } from './ThemeContext';

export interface FeedbackEvent {
  tone: NoticeTone;
  message: string;
  /**
   * Spoken text when it should differ from the banner (shorter, or without symbols).
   * false: the screen speaks for itself (for example the whole sentence), so notify() stays quiet.
   */
  speak?: string | false;
}

export type FeedbackChannel = 'visual' | 'audio' | 'haptic';

/**
 * tap: recording started or stopped. success: a sign was accepted or a translation is ready.
 * warning: a sign was not accepted, or some words cannot be signed. error: something failed.
 * message: the other person in a conversation said or typed something.
 */
export type HapticKind = 'tap' | 'success' | 'warning' | 'error' | 'message';

interface FeedbackValue {
  /** One call fans out to every channel the user has on (SRS 3.1.6, EUC3). */
  notify: (event: FeedbackEvent) => void;
  /**
   * Vibration only, for moments that already show or say something on screen (a new chat
   * bubble, the repeat prompt). Does nothing when the user has haptic feedback off. Before sign
   * in there is no preference yet, so it always vibrates (a failed sign in or registration).
   */
  haptic: (kind: HapticKind) => void;
  /** Plays a single channel, used when the user switches it on in Preferences. */
  preview: (channel: FeedbackChannel, message: string) => void;
}

const FeedbackContext = createContext<FeedbackValue | undefined>(undefined);

// Each kind feels different, so a user who cannot see or hear the phone can tell them apart.
function vibrate(kind: HapticKind) {
  const done = (p: Promise<void>) => p.catch(() => undefined); // no haptics on web or some devices
  switch (kind) {
    case 'tap':
      return done(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
    case 'success':
      return done(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
    case 'warning':
      return done(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning));
    case 'error':
      return done(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error));
    case 'message':
      // Two firm knocks, unlike any of the others.
      done(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy));
      setTimeout(() => done(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy)), 160);
  }
}

// An info notice is neither good nor bad news: a light tap, not the success pattern.
const hapticFor: Record<NoticeTone, HapticKind> = {
  success: 'success',
  info: 'tap',
  warning: 'warning',
  error: 'error',
};

export function FeedbackProvider({ children }: { children: React.ReactNode }) {
  const { prefs } = usePreferences();
  const { lang } = useI18n();
  const insets = useSafeAreaInsets();
  useThemeMode(); // re-render the toast when the theme changes
  const [toast, setToast] = useState<FeedbackEvent | null>(null);
  const y = useRef(new Animated.Value(-120)).current;
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback(
    (event: FeedbackEvent) => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
      setToast(event);
      Animated.spring(y, { toValue: 0, useNativeDriver: true, friction: 8 }).start();
      hideTimer.current = setTimeout(() => {
        Animated.timing(y, { toValue: -120, duration: 220, useNativeDriver: true }).start(() => setToast(null));
      }, 2800);
    },
    [y]
  );

  useEffect(() => () => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
  }, []);

  const speak = useCallback(
    (text: string) => {
      Speech.stop().catch(() => undefined);
      Speech.speak(text, { language: lang === 'ur' ? 'ur-PK' : 'en-US', rate: 1 });
    },
    [lang]
  );

  // Read through a ref so a notify() fired right after saving uses the new channels.
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const { user } = useAuth();
  const signedInRef = useRef(!!user);
  signedInRef.current = !!user;

  const notify = useCallback(
    (event: FeedbackEvent) => {
      const p = prefsRef.current;
      // Errors and warnings are always shown: a vibration alone cannot say what went wrong.
      if (p.visualFeedback || event.tone === 'error' || event.tone === 'warning') showToast(event);
      if (p.audioFeedback && event.speak !== false) speak(event.speak ?? event.message);
      if (p.hapticFeedback) vibrate(hapticFor[event.tone]);
    },
    [showToast, speak]
  );

  const haptic = useCallback((kind: HapticKind) => {
    if (!signedInRef.current || prefsRef.current.hapticFeedback) vibrate(kind);
  }, []);

  const preview = useCallback(
    (channel: FeedbackChannel, message: string) => {
      if (channel === 'visual') showToast({ tone: 'info', message });
      if (channel === 'audio') speak(message);
      if (channel === 'haptic') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    },
    [showToast, speak]
  );

  const value = useMemo(() => ({ notify, haptic, preview }), [notify, haptic, preview]);

  return (
    <FeedbackContext.Provider value={value}>
      {children}
      {toast ? (
        <Animated.View
          pointerEvents="none"
          style={[styles.toast, { top: insets.top + spacing.sm, transform: [{ translateY: y }] }]}
          accessibilityLiveRegion="polite"
        >
          <Notice tone={toast.tone} message={toast.message} />
        </Animated.View>
      ) : null}
    </FeedbackContext.Provider>
  );
}

export function useFeedback(): FeedbackValue {
  const ctx = useContext(FeedbackContext);
  if (!ctx) throw new Error('useFeedback must be used inside FeedbackProvider');
  return ctx;
}

const styles = themedStyles(() => ({
  toast: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    borderRadius: 12,
    backgroundColor: palette.surface,
    boxShadow: '0px 12px 28px -10px rgba(0, 35, 88, 0.35)',
  },
}));
