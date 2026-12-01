import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { palette, spacing, useDirection, themedStyles, weight } from '../../theme';
import { AppText } from './AppText';
import { IconName } from './icons';

// Settings-style lists, as in the phone's own Settings or WhatsApp: full-width white rows on the
// grey canvas, a plain icon, hairline dividers. Used instead of cards for menus, settings and history.

const GUTTER = spacing.lg; // matches Screen's side padding, which a group bleeds through
const ICON = 22;
const ICON_GAP = spacing.lg;

/**
 * Small sentence-case heading above a group (not the uppercase label style). Pass `bleed` when it
 * sits over full-width rows, so it lines up with the row text instead of the screen edge.
 */
export function ListSectionTitle({ title, bleed = false }: { title: string; bleed?: boolean }) {
  return (
    <AppText
      variant="caption"
      color={palette.muted}
      accessibilityRole="header"
      style={[styles.sectionTitle, bleed ? styles.gutter : null]}
    >
      {title}
    </AppText>
  );
}

interface ListGroupProps {
  title?: string;
  /** A line under the group, e.g. a rule that applies to its rows. */
  footer?: string;
  footerTone?: 'muted' | 'warning';
  /** Inset the dividers past the row icons (default), or run them from the edge when rows have none. */
  inset?: boolean;
  children: React.ReactNode;
}

export function ListGroup({ title, footer, footerTone = 'muted', inset = true, children }: ListGroupProps) {
  const { isRTL } = useDirection();
  const items = React.Children.toArray(children).filter(Boolean);
  const dividerInset = GUTTER + (inset ? ICON + ICON_GAP : 0);
  return (
    <View style={styles.group}>
      {title ? <ListSectionTitle title={title} bleed /> : null}
      <View style={styles.box}>
        {items.map((child, i) => (
          <React.Fragment key={i}>
            {i > 0 ? <View style={[styles.divider, isRTL ? { marginRight: dividerInset } : { marginLeft: dividerInset }]} /> : null}
            {child}
          </React.Fragment>
        ))}
      </View>
      {footer ? (
        <AppText variant="caption" color={footerTone === 'warning' ? palette.warning : palette.muted} style={styles.footer}>
          {footer}
        </AppText>
      ) : null}
    </View>
  );
}

interface ListRowProps {
  title: string;
  icon?: IconName;
  /** Replaces the icon, e.g. an avatar. */
  leading?: React.ReactNode;
  subtitle?: string;
  /** Short grey text on the trailing side, e.g. the current value. */
  value?: string;
  /** A control on the trailing side, e.g. a Toggle. */
  trailing?: React.ReactNode;
  onPress?: () => void;
  /** Trailing checkmark, for pick-one lists. */
  checked?: boolean;
  tone?: 'default' | 'accent' | 'danger';
  accessibilityLabel?: string;
  accessibilityHint?: string;
}

export function ListRow({
  title,
  icon,
  leading,
  subtitle,
  value,
  trailing,
  onPress,
  checked,
  tone = 'default',
  accessibilityLabel,
  accessibilityHint,
}: ListRowProps) {
  const { row, forward } = useDirection();
  const color = tone === 'danger' ? palette.error : tone === 'accent' ? palette.tealInk : palette.ink;
  const showChevron = !!onPress && checked === undefined && !trailing && tone === 'default';

  const content = (
    <>
      {leading ?? (icon ? <Ionicons name={icon} size={ICON} color={tone === 'default' ? palette.ink2 : color} /> : null)}
      <View style={styles.text}>
        <AppText color={color} numberOfLines={1} style={tone !== 'default' ? weight.medium : null}>
          {title}
        </AppText>
        {subtitle ? (
          <AppText variant="caption" color={palette.muted} numberOfLines={1}>
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {value ? (
        <AppText variant="bodySm" color={palette.muted} numberOfLines={1}>
          {value}
        </AppText>
      ) : null}
      {trailing}
      {checked ? <Ionicons name="checkmark" size={20} color={palette.tealInk} /> : null}
      {showChevron ? <Ionicons name={forward} size={18} color={palette.outline} /> : null}
    </>
  );

  if (!onPress) {
    return (
      <View style={[styles.row, row]} accessibilityLabel={accessibilityLabel}>
        {content}
      </View>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={checked === undefined ? 'button' : 'radio'}
      accessibilityState={checked === undefined ? undefined : { checked }}
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityHint={accessibilityHint}
      android_ripple={{ color: palette.line }}
      style={({ pressed }) => [styles.row, row, pressed ? styles.pressed : null]}
    >
      {content}
    </Pressable>
  );
}

const styles = themedStyles(() => ({
  group: { marginHorizontal: -GUTTER, gap: 6 },
  sectionTitle: { ...weight.medium },
  gutter: { paddingHorizontal: GUTTER },
  box: {
    backgroundColor: palette.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: palette.line,
  },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: palette.line },
  footer: { paddingHorizontal: GUTTER },
  row: {
    alignItems: 'center',
    gap: ICON_GAP,
    minHeight: 52,
    paddingHorizontal: GUTTER,
    paddingVertical: spacing.md,
    backgroundColor: palette.surface,
  },
  pressed: { backgroundColor: palette.line2 },
  text: { flex: 1, minWidth: 0, gap: 1 },
}));
