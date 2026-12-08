import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Platform, StyleSheet, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { CameraType, CameraView, useCameraPermissions } from 'expo-camera';
import { palette, radius, spacing, useDirection, themedStyles, weight } from '../../theme';
import { AppText, Button, IconButton, Notice } from '../ui';
import { StringKey, useI18n } from '../../i18n';
import { useAuth } from '../../context/AuthContext';
import { useFeedback } from '../../context/FeedbackContext';
import {
  recognizeSignVideo,
  ServerStatus,
  signApiLastFailure,
  signApiUrl,
  SignApiError,
  SignResult,
  signServerStatus,
} from '../../services/recognition/signApi';

const COUNTDOWN_SECONDS = 3;
// Single ASL signs take one to two seconds; the server trims the frames without hands.
const RECORD_SECONDS = 3;

type Phase = 'idle' | 'countdown' | 'recording' | 'processing';

interface SignRecorderProps {
  /** Runs before Settings opens, e.g. to close the sheet the recorder sits in. */
  onOpenSettings?: () => void;
  onResult: (result: SignResult) => void;
  /** Pauses the camera (e.g. while a dialog is open). */
  paused?: boolean;
  height?: number;
  /**
   * Starts the countdown by itself once the camera and the server are ready, for a camera the
   * user opened by tapping Record. Once per mount: remount (a new key) to record again.
   */
  autoStart?: boolean;
  /**
   * Full-screen layout: the camera fills its parent edge to edge and every control floats over
   * it. insets keeps the controls clear of the status bar and the home indicator; topRight adds
   * a control (e.g. Close) next to the camera switch.
   */
  fill?: boolean;
  insets?: { top: number; bottom: number };
  topRight?: React.ReactNode;
  /** Full screen only: more controls floating under Record, e.g. a conversation's Send. */
  footer?: React.ReactNode;
}

export function signErrorKey(e: unknown): StringKey {
  const code = e instanceof SignApiError ? e.code : 'unknown';
  return `signApi.${code}` as StringKey;
}

// Records one sign with the camera and sends it to the recognition server.
export function SignRecorder({
  onResult,
  paused = false,
  height = 300,
  onOpenSettings,
  autoStart = false,
  fill = false,
  insets = { top: 0, bottom: 0 },
  topRight,
  footer,
}: SignRecorderProps) {
  const navigation = useNavigation<any>();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const { haptic } = useFeedback();
  const { t } = useI18n();
  const { row } = useDirection();
  const [permission, requestPermission] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  // Set by Cancel: stopping the camera still hands back the partial clip, which must not be sent.
  const cancelled = useRef(false);
  const [focused, setFocused] = useState(true);
  const [ready, setReady] = useState(false);
  const [facing, setFacing] = useState<CameraType>('front');
  const [phase, setPhase] = useState<Phase>('idle');
  const [count, setCount] = useState(COUNTDOWN_SECONDS);
  const [error, setError] = useState<StringKey>();
  // After the first recording the button says "Record again".
  const [recordedOnce, setRecordedOnce] = useState(false);
  const [server, setServer] = useState<ServerStatus | null>(null);
  const offline = server === 'unreachable' || server === 'server_down';
  const starting = server === 'starting';
  // Re-runs the background check below even when the status comes back unchanged.
  const [checks, setChecks] = useState(0);

  const clearTimers = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };

  // Release the camera when the screen is left; another screen may need it.
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => {
        setFocused(false);
        setReady(false);
        clearTimers();
        camera.current?.stopRecording();
        setPhase('idle');
      };
    }, [])
  );

  // Users open Settings from the root stack; for admins it is a tab inside AdminMain.
  const openSettings = () => {
    onOpenSettings?.();
    if (user?.role === 'admin') navigation.navigate('AdminMain', { screen: 'Preferences' });
    else navigation.navigate('Preferences');
  };

  const checkServer = useCallback(() => {
    setServer(null);
    signServerStatus().then(setServer);
  }, []);

  // Checked on every visit, so a server address changed in Settings applies on return.
  useFocusEffect(checkServer);

  // While the server is starting or unreachable, keep checking quietly so the screen connects by
  // itself as soon as the server is up (no need to tap Check again).
  useEffect(() => {
    if (!focused || !server || server === 'online') return;
    let cancelled = false;
    const timer = setTimeout(
      () =>
        signServerStatus().then((s) => {
          if (cancelled) return;
          setServer(s);
          setChecks((n) => n + 1);
        }),
      server === 'starting' ? 2000 : 5000
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [focused, server, checks]);

  // The camera unmounts while paused; it reports ready again when it comes back.
  useEffect(() => {
    if (paused) setReady(false);
  }, [paused]);

  const record = async () => {
    if (!camera.current) return;
    setPhase('recording');
    cancelled.current = false;
    // A light tap when recording starts and another when it stops: the signer is watching their
    // hands, not the countdown (SRS 3.1.6 haptic feedback).
    haptic('tap');
    try {
      const video = await camera.current.recordAsync({ maxDuration: RECORD_SECONDS });
      if (cancelled.current) return;
      haptic('tap');
      setRecordedOnce(true);
      if (!video?.uri) throw new SignApiError('bad_video', 'Nothing was recorded.');
      setPhase('processing');
      const result = await recognizeSignVideo(video.uri);
      setServer('online');
      onResult(result);
    } catch (e) {
      // Some devices throw when a recording is stopped early; after Cancel that is not an error.
      if (cancelled.current) return;
      if (e instanceof SignApiError && e.code === 'server_down') setServer('server_down');
      else if (e instanceof SignApiError && e.code === 'server_starting') setServer('starting');
      else if (e instanceof SignApiError && (e.code === 'unreachable' || e.code === 'timeout')) setServer('unreachable');
      setError(signErrorKey(e));
      haptic('error');
    } finally {
      setPhase('idle');
    }
  };

  const start = () => {
    setError(undefined);
    setPhase('countdown');
    setCount(COUNTDOWN_SECONDS);
    for (let i = 1; i <= COUNTDOWN_SECONDS; i++) {
      timers.current.push(
        setTimeout(() => {
          if (i === COUNTDOWN_SECONDS) record();
          else setCount(COUNTDOWN_SECONDS - i);
        }, i * 1000)
      );
    }
  };

  // The user already tapped Record to open this camera: start as soon as recording can work.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!autoStart || autoStarted.current || paused) return;
    if (ready && phase === 'idle' && server === 'online') {
      autoStarted.current = true;
      start();
    }
  });

  const cancel = () => {
    clearTimers();
    if (phase === 'recording') {
      cancelled.current = true;
      camera.current?.stopRecording();
    }
    setPhase('idle');
  };

  if (Platform.OS === 'web') {
    return <Notice tone="warning" message={t('signApi.webUnsupported')} />;
  }

  if (!permission) {
    return (
      <View style={[styles.frame, styles.center, { height }]}>
        <ActivityIndicator color={palette.white} />
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <View style={[styles.frame, styles.center, styles.permission, { height }]}>
        <AppText style={styles.overlayTitle} align="center">
          {t('signApi.permissionTitle')}
        </AppText>
        <AppText style={styles.overlayText} align="center">
          {t('signApi.permissionBody')}
        </AppText>
        <Button
          title={permission.canAskAgain ? t('signApi.allowCamera') : t('signApi.openSettings')}
          variant="teal"
          fullWidth={false}
          onPress={permission.canAskAgain ? requestPermission : () => Linking.openSettings()}
        />
      </View>
    );
  }

  const busy = phase !== 'idle';
  const status =
    phase === 'countdown'
      ? t('signApi.getReady')
      : phase === 'recording'
        ? t('signApi.recording')
        : phase === 'processing'
          ? t('signApi.processing')
          : t('signApi.live');

  const framingHint =
    phase === 'idle' ? (
      <View style={fill ? styles.hintInline : styles.hint} pointerEvents="none">
        <AppText style={styles.hintText} align="center">
          {t('signApi.framing')}
        </AppText>
      </View>
    ) : null;

  return (
    <View style={fill ? styles.fillWrap : styles.wrap}>
      <View style={fill ? styles.fillFrame : [styles.frame, { height }]}>
        {focused && !paused ? (
          <CameraView
            ref={camera}
            style={StyleSheet.absoluteFill}
            facing={facing}
            mode="video"
            mute
            videoQuality="480p"
            onCameraReady={() => setReady(true)}
          />
        ) : null}

        <View style={[styles.top, row, fill ? { paddingTop: insets.top + spacing.sm } : null]}>
          <View style={[styles.tag, phase === 'recording' ? styles.tagRecording : null]}>
            <AppText style={styles.tagText}>{status}</AppText>
          </View>
          <View style={[styles.topActions, row]}>
            <IconButton
              icon="camera-reverse-outline"
              tone="glass"
              accessibilityLabel={t('signApi.flip')}
              onPress={busy ? undefined : () => setFacing((f) => (f === 'front' ? 'back' : 'front'))}
            />
            {topRight}
          </View>
        </View>

        {phase === 'countdown' ? (
          <View style={[StyleSheet.absoluteFill, styles.center]} pointerEvents="none">
            <AppText style={styles.count} accessibilityLiveRegion="assertive">
              {count}
            </AppText>
          </View>
        ) : null}

        {phase === 'processing' ? (
          <View style={[StyleSheet.absoluteFill, styles.center, styles.dim]}>
            <ActivityIndicator color={palette.white} size="large" />
          </View>
        ) : null}

        {fill ? null : framingHint}
      </View>

      {/* In full screen everything below floats over the bottom of the camera. */}
      <View style={fill ? [styles.overlay, { paddingBottom: insets.bottom + spacing.md }] : styles.wrap}>
      {fill ? framingHint : null}
      {/* Users get a plain message; the technical details and the server address are for admins,
          who run the server (the address setting is in admin Settings). */}
      {starting ? <Notice tone="info" message={t(isAdmin ? 'signApi.server_starting' : 'signApi.userStarting')} /> : null}
      {offline && !isAdmin ? (
        <View style={styles.gap}>
          <Notice tone="warning" message={t('signApi.userOffline')} />
          <Button title={t('signApi.checkAgain')} variant="ghost" onPress={checkServer} />
        </View>
      ) : null}
      {offline && isAdmin ? (
        <View style={styles.gap}>
          <Notice
            tone="warning"
            message={
              server === 'server_down'
                ? t('signApi.server_down')
                : signApiUrl()
                  ? t('signApi.offlineAt', { url: signApiUrl()! })
                  : t('signApi.noAddress')
            }
          />
          {signApiLastFailure() ? (
            <AppText variant="caption" selectable color={fill ? palette.white : undefined}>
              {t('signApi.detail', { detail: signApiLastFailure()! })}
            </AppText>
          ) : null}
          <View style={[styles.actions, row]}>
            <Button title={t('server.title')} variant="ghost" onPress={openSettings} style={styles.flex} />
            <Button title={t('signApi.checkAgain')} variant="ghost" onPress={checkServer} style={styles.flex} />
          </View>
        </View>
      ) : null}
      {error && !offline && !starting ? <Notice tone="error" message={t(error)} /> : null}
      {/* Record stays off until the camera is ready; say so instead of a silent grey button. */}
      {!ready && !offline && !starting && !paused && phase === 'idle' ? (
        <AppText variant="caption" align="center" color={fill ? palette.white : undefined}>
          {t('signApi.cameraStarting')}
        </AppText>
      ) : null}

      {phase === 'countdown' || phase === 'recording' ? (
        <Button title={t('common.cancel')} variant="ghost" onPress={cancel} />
      ) : (
        <Button
          title={recordedOnce ? t('rec.recordAgain') : t('signApi.record')}
          variant="teal"
          loading={phase === 'processing'}
          disabled={!ready || offline || starting}
          onPress={start}
        />
      )}
      {fill ? footer : null}
      </View>
    </View>
  );
}

const styles = themedStyles(() => ({
  wrap: { gap: spacing.md },
  fillWrap: { flex: 1, backgroundColor: palette.navy },
  fillFrame: { flex: 1, overflow: 'hidden', backgroundColor: palette.navy },
  overlay: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: spacing.lg, gap: spacing.sm },
  hintInline: { alignSelf: 'stretch', backgroundColor: palette.glass, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  topActions: { alignItems: 'center', gap: spacing.sm },
  gap: { gap: spacing.sm },
  actions: { gap: spacing.sm },
  flex: { flex: 1 },
  frame: { borderRadius: radius.lg, overflow: 'hidden', backgroundColor: palette.navy },
  center: { alignItems: 'center', justifyContent: 'center' },
  permission: { gap: spacing.md, padding: spacing.xl },
  overlayTitle: { ...weight.semibold, fontSize: 16, lineHeight: 22, color: palette.white },
  overlayText: { ...weight.regular, fontSize: 13.5, lineHeight: 20, color: palette.white, opacity: 0.85 },
  top: { alignItems: 'center', justifyContent: 'space-between', padding: spacing.md },
  tag: { backgroundColor: palette.glass, borderRadius: radius.pill, paddingHorizontal: spacing.md, paddingVertical: 4 },
  tagRecording: { backgroundColor: palette.error },
  tagText: { ...weight.medium, fontSize: 12.5, lineHeight: 18, color: palette.white },
  count: { ...weight.semibold, fontSize: 72, lineHeight: 84, color: palette.white },
  dim: { backgroundColor: 'rgba(0,0,0,0.35)' },
  hint: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    bottom: spacing.md,
    backgroundColor: palette.glass,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  hintText: { ...weight.medium, fontSize: 12.5, lineHeight: 18, color: palette.white },
}));
