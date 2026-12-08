import React from 'react';
import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { palette, radius, shadow, spacing, useDirection, themedStyles } from '../../theme';
import { OutputLanguage } from '../../types';
import { AppText, FadeIn, IconBadge, IconName } from '../ui';
import { useI18n } from '../../i18n';
import { isUrduText, linesFor, timeLabel } from '../../utils/format';

interface ChatBubbleProps {
  /** Signer bubbles are white with a hand, speaker bubbles navy-tinted with a microphone. */
  signer: boolean;
  /** Which edge the bubble hangs from: start (left in English) or end. */
  align: 'start' | 'end';
  label: string;
  textEn: string;
  textUr: string;
  at: string;
  outputLanguage: OutputLanguage;
  /** One small icon in the bubble's top line, such as "Speak aloud". Kept quiet so a long thread is not a wall of buttons. */
  action?: { icon: IconName; label: string; onPress: () => void };
  /** Touch and hold the message, as in other chat apps, e.g. to delete it. */
  onLongPress?: () => void;
  /** What touch and hold does, for screen readers (they get it as an action). */
  longPressLabel?: string;
}

// One message in a conversation thread. Each new one slides up into the thread.
export function ChatBubble({ signer, align, label, textEn, textUr, at, outputLanguage, action, onLongPress, longPressLabel }: ChatBubbleProps) {
  const { lang } = useI18n();
  const { row, start, end, isRTL } = useDirection();
  const lines = linesFor(outputLanguage, textEn, textUr);
  // Typed text is the same in both fields: show it once, in its own script.
  const single = textEn === textUr;
  const ur = single ? (isUrduText(textUr) ? textUr : undefined) : lines.ur;
  const en = single ? (isUrduText(textUr) ? undefined : textEn) : lines.en;
  const atStart = align === 'start';

  return (
    <FadeIn offset={14}>
      <Pressable
        onLongPress={onLongPress}
        delayLongPress={350}
        accessibilityActions={onLongPress && longPressLabel ? [{ name: 'longpress', label: longPressLabel }] : undefined}
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === 'longpress') onLongPress?.();
        }}
        style={({ pressed }) => [
          styles.bubble,
          signer ? styles.signerBubble : styles.speakerBubble,
          { alignSelf: atStart ? start : end },
          atStart !== isRTL ? styles.tailLeft : styles.tailRight,
          pressed ? styles.held : null,
        ]}
      >
        <View style={[styles.head, row]}>
          <IconBadge icon={signer ? 'hand-left-outline' : 'mic-outline'} tone={signer ? 'teal' : 'navy'} size="sm" />
          <AppText variant="caption" style={styles.flex} color={palette.ink2} numberOfLines={1}>
            {label}
          </AppText>
          <AppText variant="caption" color={palette.ink2}>
            {timeLabel(at, lang)}
          </AppText>
          {action ? (
            <Pressable
              onPress={action.onPress}
              accessibilityRole="button"
              accessibilityLabel={action.label}
              hitSlop={12}
              style={({ pressed }) => [styles.action, pressed ? styles.pressed : null]}
            >
              <Ionicons name={action.icon} size={18} color={palette.navyText} />
            </Pressable>
          ) : null}
        </View>
        {ur ? <AppText variant="urdu">{ur}</AppText> : null}
        {en ? <AppText variant="body">{en}</AppText> : null}
      </Pressable>
    </FadeIn>
  );
}

/** The text a bubble shows, for "Speak aloud": every language shown. */
export function spokenText(outputLanguage: OutputLanguage, textEn: string, textUr: string): string {
  if (textEn === textUr) return textEn;
  const lines = linesFor(outputLanguage, textEn, textUr);
  // One line per language: speakText says each in its own voice, English first.
  return [lines.en, lines.ur].filter(Boolean).join('\n');
}

const styles = themedStyles(() => ({
  flex: { flex: 1 },
  bubble: { maxWidth: '90%', minWidth: '70%', borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  signerBubble: { backgroundColor: palette.surface, boxShadow: shadow.card },
  speakerBubble: { backgroundColor: palette.navySoft },
  tailLeft: { borderTopLeftRadius: 5 },
  tailRight: { borderTopRightRadius: 5 },
  head: { alignItems: 'center', gap: spacing.sm },
  action: { padding: spacing.xs, borderRadius: radius.sm },
  pressed: { opacity: 0.6 },
  held: { opacity: 0.75, transform: [{ scale: 0.98 }] },
}));
