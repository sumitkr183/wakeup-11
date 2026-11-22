import type { ComponentType } from 'react';
import type { ViewProps } from 'react-native';
import { NativeModule, requireNativeView, requireOptionalNativeModule } from 'expo';

/** One ML Kit pose landmark, normalised to 0..1 of the upright (unmirrored) camera image. */
export type PoseLandmark = {
  /** ML Kit landmark type, e.g. 11 = left shoulder, 15 = left wrist. */
  type: number;
  x: number;
  y: number;
  /** Likelihood (0..1) that this point is inside the frame. */
  p: number;
};

export type PoseEvent = {
  landmarks: PoseLandmark[];
  /** Upright image size, to map landmarks onto the preview. */
  width: number;
  height: number;
  /** Milliseconds, monotonic. */
  timestamp: number;
};

export type PitchFrame =
  | { hz: number; clarity: number; rms: number; error?: undefined }
  | { error: 'mic_unavailable'; hz?: undefined; clarity?: undefined; rms?: undefined };

type WakeupMissionsEvents = {
  onPitch(frame: PitchFrame): void;
};

declare class WakeupMissionsModule extends NativeModule<WakeupMissionsEvents> {
  /** Starts listening to the microphone. Request RECORD_AUDIO first. */
  startPitch(): void;
  stopPitch(): void;
}

export type PoseCameraViewProps = ViewProps & {
  /** Pause the camera without unmounting the view. Defaults to true. */
  active?: boolean;
  onPose?: (event: { nativeEvent: PoseEvent }) => void;
  onCameraError?: (event: { nativeEvent: { message: string } }) => void;
};

/**
 * Native mission sensors (modules/wakeup-missions). `null` on iOS, web and
 * Expo Go: the dance and sing missions then fall back to the shake mission.
 */
const WakeupMissions = requireOptionalNativeModule<WakeupMissionsModule>('WakeupMissions');

export default WakeupMissions;

/** Front camera with pose detection. `null` wherever the native module is missing. */
export const PoseCameraView: ComponentType<PoseCameraViewProps> | null = WakeupMissions
  ? requireNativeView<PoseCameraViewProps>('WakeupMissions')
  : null;

export type SpotFrameEvent = {
  /** 16 x 16 = 256 brightness values (0..1), row by row, of the upright frame. */
  grid: number[];
  timestamp: number;
};

export type SpotCameraViewProps = ViewProps & {
  /** Pause the camera without unmounting the view. Defaults to true. */
  active?: boolean;
  onFrame?: (event: { nativeEvent: SpotFrameEvent }) => void;
  onCameraError?: (event: { nativeEvent: { message: string } }) => void;
};

/** True when the installed native build registers this view (older builds don't have every view). */
function hasNativeView(viewName: string): boolean {
  const expo = (globalThis as { expo?: { getViewConfig?: (moduleName: string, viewName?: string) => unknown } })
    .expo;
  return Boolean(expo?.getViewConfig?.('WakeupMissions', viewName));
}

/**
 * Back camera for the photo mission. `null` wherever the native module is
 * missing, or in a build made before this view was added.
 */
export const SpotCameraView: ComponentType<SpotCameraViewProps> | null =
  WakeupMissions && hasNativeView('SpotCameraView')
    ? requireNativeView<SpotCameraViewProps>('WakeupMissions', 'SpotCameraView')
    : null;
