import React, { useEffect, useRef, useState } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { palette, spacing, themedStyles } from '../../theme';
import { AppText, Button, Notice } from '../ui';
import { useI18n } from '../../i18n';
import { codeFromQr } from '../../services/api';

interface Props {
  visible: boolean;
  onClose: () => void;
  /** The six-digit code read from the other phone's QR. Called once per opening. */
  onCode: (code: string) => void;
}

// Full-screen camera that reads a SignSync room's QR code. Other QR codes are ignored.
export function QrScannerModal({ visible, onClose, onCode }: Props) {
  const { t } = useI18n();
  const [permission, requestPermission] = useCameraPermissions();
  const [wrong, setWrong] = useState(false);
  const done = useRef(false);

  useEffect(() => {
    if (!visible) return;
    done.current = false;
    setWrong(false);
  }, [visible]);

  const read = ({ data }: { data: string }) => {
    if (done.current) return;
    const code = codeFromQr(data);
    if (!code) {
      setWrong(true);
      return;
    }
    done.current = true;
    onCode(code);
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.root}>
        <AppText variant="title">{t('room.scan')}</AppText>
        <AppText variant="bodySm" color={palette.ink2}>
          {t('room.scanHint')}
        </AppText>

        <View style={styles.frame}>
          {visible && permission?.granted ? (
            <CameraView
              style={StyleSheet.absoluteFill}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={read}
            />
          ) : (
            <View style={styles.permission}>
              <AppText variant="body" align="center">
                {t('room.scanPermission')}
              </AppText>
              <Button title={t('room.scanAllow')} variant="teal" onPress={requestPermission} />
            </View>
          )}
        </View>

        {wrong ? <Notice tone="warning" message={t('room.scanWrong')} /> : null}
        <Button title={t('common.cancel')} variant="ghost" onPress={onClose} />
      </SafeAreaView>
    </Modal>
  );
}

const styles = themedStyles(() => ({
  root: { flex: 1, backgroundColor: palette.canvas, padding: spacing.lg, gap: spacing.md },
  frame: { flex: 1, overflow: 'hidden', borderRadius: 16, backgroundColor: palette.surface },
  permission: { flex: 1, justifyContent: 'center', padding: spacing.xl, gap: spacing.lg },
}));
