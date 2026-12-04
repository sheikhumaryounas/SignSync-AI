import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { palette, spacing, themedStyles } from '../../theme';
import { AppText, Card, StatusPill } from '../../components/ui';
import { useI18n } from '../../i18n';
import { fetchModelInfo, ModelInfo } from '../../services/recognition/signApi';

// Which sign model the recognition server is running right now, and whether it is reachable
// (server/model_info.json). Accuracy is shown once, in the test results the admins keep up to date.
export function DeployedModelCard({ refreshKey }: { refreshKey?: number }) {
  const { t } = useI18n();
  const [info, setInfo] = useState<ModelInfo | null>(null);
  const [offline, setOffline] = useState(false);

  const load = useCallback(() => {
    fetchModelInfo()
      .then((m) => {
        setInfo(m);
        setOffline(false);
      })
      .catch(() => setOffline(true));
  }, []);

  useEffect(load, [load, refreshKey]);

  return (
    <Card style={styles.card}>
      <View style={styles.between}>
        <AppText variant="label">{t('model.title')}</AppText>
        <StatusPill label={offline ? t('model.offline') : info ? t('model.online') : '…'} tone={offline ? 'warning' : 'live'} />
      </View>

      {offline ? (
        <AppText variant="bodySm" color={palette.ink2}>
          {t('model.offlineHint')}
        </AppText>
      ) : info ? (
        <>
          <View style={styles.gapXs}>
            <AppText variant="heading">{info.name}</AppText>
            <AppText variant="caption">{info.trainedOn}</AppText>
          </View>
        </>
      ) : null}
    </Card>
  );
}

const styles = themedStyles(() => ({
  card: { gap: spacing.md },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  gapXs: { gap: 4 },
}));
