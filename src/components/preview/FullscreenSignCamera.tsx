import React, { useEffect, useState } from 'react';
import { Modal, StatusBar, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { palette, radius, spacing, themedStyles, useDirection } from '../../theme';
import { AppText, Button, IconButton } from '../ui';
import { StringKey, useI18n } from '../../i18n';
import { SignResult } from '../../services/recognition/signApi';
import { FAILURES_BEFORE_HELP } from '../../services/recognition/recognitionLog';
import { SignRecorder } from './SignRecorder';

// One tip per failed try, the likeliest cause first; from the third try the lighting advice
// takes over (SRS EUC3 exception 2).
const tipFor = (failures: number): StringKey =>
  failures >= FAILURES_BEFORE_HELP ? 'rec.failedThree' : failures === 2 ? 'rec.tipHold' : 'rec.tipFrame';

interface FullscreenSignCameraProps {
  visible: boolean;
  onClose: () => void;
  /** Every answer from the server; the screen decides whether to close (accepted) or not. */
  onResult: (result: SignResult) => void;
  /** The last sign was not accepted: the repeat panel shows over the camera. */
  unclear: boolean;
  /** Signs not accepted in a row; from FAILURES_BEFORE_HELP on, the lighting advice leads. */
  failures: number;
  onSignAgain: () => void;
  onTypeInstead: () => void;
}

// The camera opens only when the user taps Record. It fills the whole screen, edge to edge, with
// every control floating over it, and starts the countdown by itself. An accepted sign closes it
// (the screen does that) and the translation shows on the page. A sign that is not accepted shows
// a short sheet over the paused camera: record again or type instead (SRS EUC3 rule 2). Close (the
// cross over the camera) skips the sign (alt 5.1). Low-confidence guesses are never offered
// (EUC1 rule 2).
export function FullscreenSignCamera({
  visible,
  onClose,
  onResult,
  unclear,
  failures,
  onSignAgain,
  onTypeInstead,
}: FullscreenSignCameraProps) {
  const { t } = useI18n();
  const { row } = useDirection();
  const insets = useSafeAreaInsets();
  // Each attempt remounts the recorder, so it counts down and records again by itself.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (visible) setAttempt((n) => n + 1);
  }, [visible]);

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose} statusBarTranslucent>
      <StatusBar barStyle="light-content" />
      <View style={styles.root} accessibilityLabel={t('rec.cameraTitle')}>
        {visible ? (
          <SignRecorder
            key={attempt}
            fill
            autoStart
            insets={{ top: insets.top, bottom: insets.bottom }}
            topRight={<IconButton icon="close" tone="glass" onPress={onClose} accessibilityLabel={t('rec.closeCamera')} />}
            onResult={onResult}
            paused={unclear}
            onOpenSettings={onClose}
          />
        ) : null}

        {unclear ? (
          <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.lg }]} accessibilityViewIsModal accessibilityLiveRegion="assertive">
            <AppText variant="heading" accessibilityRole="header">
              {t('rec.notRecognisedTitle')}
            </AppText>
            <AppText variant="bodySm" color={palette.ink2}>
              {t('rec.notRecognisedBody')}
            </AppText>
            <AppText variant="bodySm" color={failures >= FAILURES_BEFORE_HELP ? palette.warning : palette.ink}>
              {t(tipFor(failures), { n: failures })}
            </AppText>
            <View style={[styles.actions, row]}>
              <Button title={t('rec.typeInstead')} variant="ghost" onPress={onTypeInstead} style={styles.flex} />
              <Button
                title={t('rec.recordAgain')}
                onPress={() => {
                  onSignAgain();
                  setAttempt((n) => n + 1);
                }}
                style={styles.flex}
              />
            </View>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = themedStyles(() => ({
  root: { flex: 1, backgroundColor: palette.navy },
  flex: { flex: 1 },
  // A sheet anchored to the bottom edge, as the phone's own sheets are; the paused camera stays
  // visible above it.
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: palette.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingTop: spacing.xl,
    paddingHorizontal: spacing.xl,
    gap: spacing.sm,
  },
  actions: { gap: spacing.md, marginTop: spacing.md },
}));
