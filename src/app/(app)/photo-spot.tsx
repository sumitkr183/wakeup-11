import { router } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { Screen } from '@/components/ui/screen';
import { TextField } from '@/components/ui/text-field';
import { clayShadow, colors, spacing } from '@/constants/theme';
import { SensorGate } from '@/features/missions/sensor-gate';
import {
  clearPhotoSpot,
  getPhotoSpot,
  savePhotoSpot,
  spotQuality,
  type PhotoSpot,
  type SpotQuality,
} from '@/features/missions/photo-spot';
import { SpotPreview } from '@/features/missions/spot-preview';

import { SpotCameraView, type SpotFrameEvent } from '../../../modules/wakeup-missions';

const QUALITY_TEXT: Record<SpotQuality, string> = {
  ok: 'Looks good. Save it when it’s framed the way you want.',
  tooDark: 'Too dark. Turn the light on.',
  tooPlain: 'Too plain. Include something with detail, like a tap or a shelf.',
};

/** Saves the spot the photo mission matches against. Only a blurry 16 × 16 grid is kept, on this phone. */
export default function PhotoSpotScreen() {
  const [saved, setSaved] = useState<PhotoSpot | null>(getPhotoSpot);
  const [retaking, setRetaking] = useState(saved === null);
  const [label, setLabel] = useState(saved?.label ?? 'Bathroom sink');
  const [quality, setQuality] = useState<SpotQuality | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const latest = useRef<number[] | null>(null);
  const headerHeight = useHeaderHeight();

  if (!SpotCameraView) {
    return (
      <Screen edges={['bottom']}>
        <AppText variant="title">Photo missions need the Android app</AppText>
        <AppText tone="muted">
          The photo mission uses the camera module in the Android build. On this phone, photo missions turn into a
          shake mission.
        </AppText>
      </Screen>
    );
  }

  const handleFrame = ({ nativeEvent }: { nativeEvent: SpotFrameEvent }) => {
    latest.current = nativeEvent.grid;
    const next = spotQuality(nativeEvent.grid);
    setQuality((previous) => (previous === next ? previous : next));
  };

  const save = () => {
    if (!latest.current || quality !== 'ok') return;
    const spot = savePhotoSpot(latest.current, label);
    setSaved(spot);
    setRetaking(false);
    router.back();
  };

  const remove = () => {
    clearPhotoSpot();
    setSaved(null);
    setRetaking(true);
  };

  if (saved && !retaking) {
    return (
      <Screen
        edges={['bottom']}
        footer={
          <>
            <Button title="Retake spot" icon="camera" onPress={() => setRetaking(true)} />
            <Button title="Remove spot" variant="ghost" onPress={remove} />
          </>
        }>
        <AppText variant="title">{saved.label}</AppText>
        <AppText tone="muted">
          When a photo mission rings, walk here and point the camera at it the same way. This blurry outline is all
          the phone keeps.
        </AppText>
        <View style={styles.previewWrap}>
          <SpotPreview grid={saved.grid} size={192} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen
      edges={['bottom']}
      keyboardOffset={headerHeight}
      footer={
        <Button
          title="Save this spot"
          icon="check"
          disabled={quality !== 'ok' || cameraError !== null}
          onPress={save}
        />
      }>
      <AppText tone="muted">
        Pick a spot away from your bed, like the bathroom sink. When a photo mission rings, you’ll have to walk there
        and point the camera at it. No photo is saved.
      </AppText>

      <SensorGate kind="camera">
        <View style={styles.camera}>
          <SpotCameraView
            style={StyleSheet.absoluteFill}
            onFrame={handleFrame}
            onCameraError={({ nativeEvent }) => setCameraError(nativeEvent.message)}
          />
        </View>
      </SensorGate>

      <AppText variant="label" tone={cameraError || (quality && quality !== 'ok') ? 'danger' : 'muted'}>
        {cameraError ? "The camera isn't working. Try again later." : quality ? QUALITY_TEXT[quality] : 'Starting camera…'}
      </AppText>

      <TextField label="Name this spot" icon="photo" value={label} onChangeText={setLabel} maxLength={30} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  camera: {
    height: 360,
    borderRadius: 40,
    overflow: 'hidden',
    borderWidth: 8,
    borderColor: colors.surface,
    backgroundColor: colors.panel,
    boxShadow: clayShadow('card'),
  },
  previewWrap: {
    alignItems: 'center',
    paddingVertical: spacing.lg,
  },
});
