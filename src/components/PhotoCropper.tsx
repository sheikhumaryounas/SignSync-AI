import React, { useEffect, useRef, useState } from 'react';
import { Animated, GestureResponderEvent, Image, Modal, PanResponder, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { palette, spacing, themedStyles, useDirection } from '../theme';
import { AppText, Button } from './ui';
import { useI18n } from '../i18n';

interface PhotoCropperProps {
  /** The picked photo; null keeps the cropper closed. */
  uri: string | null;
  onCancel: () => void;
  /** The cropped square photo as a data: URI. The app shows it in a circle. */
  onDone: (dataUri: string) => void;
}

const MAX_ZOOM = 4;
const OUTPUT_SIZE = 512;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

type Touch = { pageX: number; pageY: number };
const touchesOf = (e: GestureResponderEvent): readonly Touch[] =>
  e.nativeEvent.touches?.length ? e.nativeEvent.touches : [{ pageX: e.nativeEvent.pageX, pageY: e.nativeEvent.pageY }];
const distance = (a: Touch, b: Touch) => Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY);

// Full-screen crop with a round frame, so the photo is framed the way the avatar shows it.
// Drag moves the photo, pinch zooms it; the photo always covers the circle.
export function PhotoCropper({ uri, onCancel, onDone }: PhotoCropperProps) {
  const { t } = useI18n();
  const { row } = useDirection();
  const insets = useSafeAreaInsets();
  const [area, setArea] = useState({ w: 0, h: 0 });
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [saving, setSaving] = useState(false);

  // Current offset of the photo's centre from the circle's centre, and zoom (1 = just covers the circle).
  const pan = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const zoom = useRef(new Animated.Value(1)).current;
  const state = useRef({ tx: 0, ty: 0, z: 1 });
  const gesture = useRef({ count: 0, x0: 0, y0: 0, d0: 1, tx0: 0, ty0: 0, z0: 1 });

  const diameter = Math.max(0, Math.min(area.w - spacing.xxl * 2, area.h - spacing.xxl * 2, 360));
  const baseScale = natural ? diameter / Math.min(natural.w, natural.h) : 0;
  const geo = useRef({ diameter, baseScale, natural });
  geo.current = { diameter, baseScale, natural };
  const cancelRef = useRef(onCancel);
  cancelRef.current = onCancel;

  // A new photo starts centred, at the smallest zoom that covers the circle.
  useEffect(() => {
    setNatural(null);
    setSaving(false);
    state.current = { tx: 0, ty: 0, z: 1 };
    pan.setValue({ x: 0, y: 0 });
    zoom.setValue(1);
    if (!uri) return;
    Image.getSize(
      uri,
      (w, h) => setNatural({ w, h }),
      () => cancelRef.current()
    );
  }, [uri, pan, zoom]);

  // Keeps the photo covering the whole circle at the given zoom.
  const apply = (tx: number, ty: number, z: number) => {
    const { diameter: d, baseScale: s0, natural: n } = geo.current;
    if (!n) return;
    const zz = clamp(z, 1, MAX_ZOOM);
    const maxX = Math.max(0, (n.w * s0 * zz - d) / 2);
    const maxY = Math.max(0, (n.h * s0 * zz - d) / 2);
    const next = { tx: clamp(tx, -maxX, maxX), ty: clamp(ty, -maxY, maxY), z: zz };
    state.current = next;
    pan.setValue({ x: next.tx, y: next.ty });
    zoom.setValue(next.z);
  };

  // Starts a fresh baseline whenever the number of fingers changes, so 1 → 2 → 1 never jumps.
  const begin = (touches: readonly Touch[]) => {
    const [a, b] = touches;
    const two = touches.length >= 2 && b;
    gesture.current = {
      count: two ? 2 : 1,
      x0: two ? (a.pageX + b.pageX) / 2 : a.pageX,
      y0: two ? (a.pageY + b.pageY) / 2 : a.pageY,
      d0: two ? Math.max(1, distance(a, b)) : 1,
      tx0: state.current.tx,
      ty0: state.current.ty,
      z0: state.current.z,
    };
  };

  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => begin(touchesOf(e)),
      onPanResponderMove: (e) => {
        const touches = touchesOf(e);
        const count = touches.length >= 2 ? 2 : 1;
        if (count !== gesture.current.count) begin(touches);
        const g = gesture.current;
        if (count === 2) {
          const [a, b] = touches;
          const mx = (a.pageX + b.pageX) / 2;
          const my = (a.pageY + b.pageY) / 2;
          const ratio = distance(a, b) / g.d0;
          const z = clamp(g.z0 * ratio, 1, MAX_ZOOM);
          const k = z / g.z0;
          // Zoom about the circle's centre, and follow the fingers as they move together.
          apply(g.tx0 * k + (mx - g.x0), g.ty0 * k + (my - g.y0), z);
        } else {
          apply(g.tx0 + touches[0].pageX - g.x0, g.ty0 + touches[0].pageY - g.y0, g.z0);
        }
      },
    })
  ).current;

  const save = async () => {
    if (!uri || !natural || saving) return;
    setSaving(true);
    try {
      const { tx, ty, z } = state.current;
      const s = baseScale * z;
      const size = Math.min(natural.w, natural.h, Math.round(diameter / s));
      const originX = clamp(Math.round(natural.w / 2 - tx / s - size / 2), 0, natural.w - size);
      const originY = clamp(Math.round(natural.h / 2 - ty / s - size / 2), 0, natural.h - size);
      const out = Math.min(size, OUTPUT_SIZE);
      const image = await ImageManipulator.manipulate(uri)
        .crop({ originX, originY, width: size, height: size })
        .resize({ width: out, height: out })
        .renderAsync();
      const result = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.6, base64: true });
      // Stored as a data: URI so it survives cache clean-up and works on web too.
      onDone(result.base64 ? `data:image/jpeg;base64,${result.base64}` : result.uri);
    } catch {
      setSaving(false);
      onCancel();
    }
  };

  const cx = area.w / 2;
  const cy = area.h / 2;
  const r = diameter / 2;
  const hole = `M0 0H${area.w}V${area.h}H0Z M${cx - r} ${cy}a${r} ${r} 0 1 0 ${diameter} 0a${r} ${r} 0 1 0 ${-diameter} 0Z`;

  return (
    <Modal visible={!!uri} animationType="fade" presentationStyle="fullScreen" onRequestClose={onCancel} statusBarTranslucent>
      <View style={[styles.root, { paddingTop: insets.top + spacing.lg, paddingBottom: insets.bottom + spacing.lg }]}>
        <View style={styles.text}>
          <AppText variant="title" color={palette.white} accessibilityRole="header" style={styles.center}>
            {t('photoCrop.title')}
          </AppText>
          <AppText variant="bodySm" color="rgba(255,255,255,0.75)" style={styles.center}>
            {t('photoCrop.hint')}
          </AppText>
        </View>

        <View
          style={styles.area}
          onLayout={(e) => setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
          {...responder.panHandlers}
        >
          {uri && natural && diameter > 0 ? (
            <Animated.Image
              source={{ uri }}
              resizeMode="stretch"
              style={{
                position: 'absolute',
                width: natural.w * baseScale,
                height: natural.h * baseScale,
                left: cx - (natural.w * baseScale) / 2,
                top: cy - (natural.h * baseScale) / 2,
                transform: [{ translateX: pan.x }, { translateY: pan.y }, { scale: zoom }],
              }}
            />
          ) : null}
          {area.w > 0 ? (
            <Svg width={area.w} height={area.h} style={StyleSheet.absoluteFill} pointerEvents="none">
              <Path d={hole} fill="rgba(0,0,0,0.6)" fillRule="evenodd" />
              <Circle cx={cx} cy={cy} r={r} stroke={palette.white} strokeWidth={2} fill="none" />
            </Svg>
          ) : null}
        </View>

        <View style={[styles.actions, row]}>
          <Button title={t('common.cancel')} variant="ghost" onPress={onCancel} disabled={saving} style={styles.action} />
          <Button title={t('photoCrop.use')} variant="teal" onPress={save} loading={saving} disabled={!natural} style={styles.action} />
        </View>
      </View>
    </Modal>
  );
}

const styles = themedStyles(() => ({
  root: { flex: 1, backgroundColor: '#000000', gap: spacing.lg },
  text: { gap: spacing.xs, paddingHorizontal: spacing.lg },
  center: { textAlign: 'center' },
  area: { flex: 1, overflow: 'hidden' },
  actions: { gap: spacing.md, paddingHorizontal: spacing.lg },
  action: { flex: 1 },
}));
