import { TextStyle } from 'react-native';

// Latin text uses the phone's own font (San Francisco on iOS, Roboto on Android), like the system
// apps people use every day: no fontFamily, only a weight. Spread one into a style: { ...weight.semibold }.
export const weight = {
  light: { fontWeight: '300' },
  regular: { fontWeight: '400' },
  medium: { fontWeight: '500' },
  semibold: { fontWeight: '600' },
  bold: { fontWeight: '700' },
  extrabold: { fontWeight: '800' },
} as const satisfies Record<string, TextStyle>;

// Urdu is the one bundled font (registered by useAppFonts()): the system fonts have no Nastaliq.
// Each weight is its own family, so set fontFamily instead of fontWeight.
export const fonts = {
  urdu: 'NotoNastaliqUrdu_400Regular',
  urduSemibold: 'NotoNastaliqUrdu_600SemiBold',
} as const;

export type TextVariant =
  | 'display'
  | 'title'
  | 'heading'
  | 'body'
  | 'bodySm'
  | 'caption'
  | 'label'
  | 'button'
  | 'urdu'
  | 'urduSm';

export const type: Record<TextVariant, TextStyle> = {
  display: { ...weight.bold, fontSize: 26, lineHeight: 32, letterSpacing: -0.5 },
  title: { ...weight.bold, fontSize: 20, lineHeight: 26, letterSpacing: -0.2 },
  heading: { ...weight.semibold, fontSize: 16, lineHeight: 22 },
  body: { ...weight.regular, fontSize: 15, lineHeight: 22 },
  bodySm: { ...weight.regular, fontSize: 13.5, lineHeight: 20 },
  caption: { ...weight.regular, fontSize: 12.5, lineHeight: 18 },
  label: { ...weight.semibold, fontSize: 12, lineHeight: 16, letterSpacing: 0.8, textTransform: 'uppercase' },
  button: { ...weight.semibold, fontSize: 15, lineHeight: 20 },
  // Nastaliq needs roughly twice the line height of Latin text.
  urdu: { fontFamily: fonts.urdu, fontSize: 16, lineHeight: 34, writingDirection: 'rtl', textAlign: 'right' },
  urduSm: { fontFamily: fonts.urdu, fontSize: 13, lineHeight: 27, writingDirection: 'rtl', textAlign: 'right' },
};
