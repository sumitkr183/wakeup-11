import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Linking, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { IconCircle } from '@/components/ui/icon-circle';
import { colors, radius, spacing } from '@/constants/theme';

import { useSensorPermission, type SensorKind } from './permissions';

const COPY = {
  camera: {
    icon: 'camera',
    title: 'Allow the camera',
    body: 'The camera checks your mission on this phone. Nothing is recorded.',
  },
  microphone: {
    icon: 'mic',
    title: 'Allow the microphone',
    body: 'The mic listens for a sung note. Nothing is recorded.',
  },
} as const;

/** Renders `children` once the camera / mic permission is granted, otherwise asks for it. */
export function SensorGate({ kind, children }: { kind: SensorKind; children: ReactNode }) {
  const { status, request } = useSensorPermission(kind);
  const [asking, setAsking] = useState(false);

  if (status === 'granted') return children;

  if (status === undefined) {
    return (
      <View style={styles.box}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  const copy = COPY[kind];
  return (
    <View style={styles.box}>
      <IconCircle name={copy.icon} size={64} />
      <AppText variant="heading">{copy.title}</AppText>
      <AppText tone="muted" style={styles.center}>
        {status === 'blocked'
          ? `${copy.body} It's blocked, so turn it on in Settings, or swap to another mission below.`
          : copy.body}
      </AppText>
      {status === 'blocked' ? (
        <Button title="Open Settings" icon="settings" onPress={() => void Linking.openSettings()} />
      ) : (
        <Button
          title="Allow"
          icon={copy.icon}
          loading={asking}
          onPress={() => {
            setAsking(true);
            void request().finally(() => setAsking(false));
          }}
        />
      )}
      <AppText variant="caption" tone="subtle" style={styles.center}>
        No prompt? Unlock your phone first, or swap missions.
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    padding: spacing.xl,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  center: {
    textAlign: 'center',
  },
});
