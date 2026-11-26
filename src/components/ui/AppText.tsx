import React, { useContext } from 'react';
import { StyleSheet, Text, TextProps, TextStyle } from 'react-native';
import { DirectionContext, fonts, palette, TextScaleContext, type, TextVariant } from '../../theme';

export interface AppTextProps extends TextProps {
  variant?: TextVariant;
  color?: string;
  align?: TextStyle['textAlign'];
}

const defaultColor = (): Partial<Record<TextVariant, string>> => ({
  display: palette.navyText,
  title: palette.navyText,
  heading: palette.ink,
  label: palette.muted,
  caption: palette.ink2,
  urdu: palette.ink,
  urduSm: palette.ink2,
});

const URDU_RE = /[؀-ۿ]/;
const strongVariants: TextVariant[] = ['display', 'title', 'heading', 'button', 'label'];

function containsUrdu(children: React.ReactNode): boolean {
  if (typeof children === 'string') return URDU_RE.test(children);
  if (Array.isArray(children)) return children.some(containsUrdu);
  return false;
}

// The system Latin fonts have no Nastaliq, so any Urdu string switches to Nastaliq with the taller line
// height that script needs. Callers pass translated strings and never pick fonts themselves.
function urduStyle(variant: TextVariant, scale: number, align?: TextStyle['textAlign']): TextStyle {
  const base = StyleSheet.flatten(type[variant]);
  // Nastaliq reads smaller than Latin at the same point size, so small text gets a floor.
  const size = Math.max(base?.fontSize ?? 14, 13.5) * scale;
  return {
    fontFamily: strongVariants.includes(variant) ? fonts.urduSemibold : fonts.urdu,
    fontSize: variant === 'label' ? size + 2 : size,
    lineHeight: Math.round(size * 2.1),
    letterSpacing: 0,
    textTransform: 'none',
    writingDirection: 'rtl',
    textAlign: align ?? 'right',
  };
}

export function AppText({ variant = 'body', color, align, style, children, ...rest }: AppTextProps) {
  const scale = useContext(TextScaleContext);
  const isRTL = useContext(DirectionContext);
  const isUrduVariant = variant === 'urdu' || variant === 'urduSm';
  const autoUrdu = !isUrduVariant && containsUrdu(children);
  const urdu = autoUrdu ? urduStyle(variant, scale, align) : null;
  const base = type[variant];
  const scaled =
    scale !== 1 && base.fontSize ? { fontSize: base.fontSize * scale, lineHeight: (base.lineHeight ?? base.fontSize * 1.4) * scale } : null;

  return (
    <Text
      {...rest}
      style={[
        base,
        scaled,
        { color: color ?? defaultColor()[variant] ?? palette.ink },
        urdu,
        align ? { textAlign: align } : isRTL ? { textAlign: 'right' } : null,
        style,
        // A caller's Latin font must never win over Nastaliq for Urdu text. Nastaliq's weights are
        // separate families, and a fontWeight on a bundled font makes Android fall back to Roboto.
        urdu ? { fontFamily: urdu.fontFamily, fontWeight: 'normal' } : isUrduVariant ? { fontWeight: 'normal' } : null,
      ]}
    >
      {children}
    </Text>
  );
}
