import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import type { ColorValue } from 'react-native';

import { colors } from '@/constants/theme';

type SymbolName = Extract<SymbolViewProps['name'], object>;

/**
 * Semantic icon names, so screens never deal with per-platform symbol names.
 * iOS uses SF Symbols; Android and web use Material Symbols.
 */
const ICONS = {
  alarm: { ios: 'alarm.fill', android: 'alarm', web: 'alarm' },
  bell: { ios: 'bell.fill', android: 'notifications', web: 'notifications' },
  bellOff: { ios: 'bell.slash.fill', android: 'notifications_off', web: 'notifications_off' },
  battery: { ios: 'battery.100', android: 'battery_full', web: 'battery_full' },
  bolt: { ios: 'bolt.fill', android: 'bolt', web: 'bolt' },
  calendar: { ios: 'calendar', android: 'calendar_today', web: 'calendar_today' },
  cancel: { ios: 'xmark.circle.fill', android: 'cancel', web: 'cancel' },
  check: { ios: 'checkmark.circle.fill', android: 'check_circle', web: 'check_circle' },
  chevronRight: { ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' },
  clock: { ios: 'clock.fill', android: 'schedule', web: 'schedule' },
  cloudOff: { ios: 'icloud.slash', android: 'cloud_off', web: 'cloud_off' },
  hourglass: { ios: 'hourglass', android: 'hourglass_top', web: 'hourglass_top' },
  dance: { ios: 'figure.dance', android: 'directions_run', web: 'directions_run' },
  mic: { ios: 'music.mic', android: 'mic', web: 'mic' },
  shake: { ios: 'iphone.radiowaves.left.and.right', android: 'vibration', web: 'vibration' },
  camera: { ios: 'camera.fill', android: 'photo_camera', web: 'photo_camera' },
  keyboard: { ios: 'keyboard', android: 'keyboard', web: 'keyboard' },
  swap: { ios: 'arrow.triangle.2.circlepath', android: 'swap_horiz', web: 'swap_horiz' },
  key: { ios: 'key.fill', android: 'key', web: 'key' },
  leave: { ios: 'rectangle.portrait.and.arrow.right', android: 'logout', web: 'logout' },
  message: { ios: 'text.bubble.fill', android: 'chat', web: 'chat' },
  moon: { ios: 'moon.zzz.fill', android: 'bedtime', web: 'bedtime' },
  people: { ios: 'person.2.fill', android: 'group', web: 'group' },
  person: { ios: 'person.fill', android: 'person', web: 'person' },
  phone: { ios: 'phone.fill', android: 'call', web: 'call' },
  play: { ios: 'play.circle.fill', android: 'play_circle', web: 'play_circle' },
  plus: { ios: 'plus', android: 'add', web: 'add' },
  refresh: { ios: 'arrow.clockwise', android: 'refresh', web: 'refresh' },
  settings: { ios: 'gearshape.fill', android: 'settings', web: 'settings' },
  share: { ios: 'square.and.arrow.up', android: 'share', web: 'share' },
  shield: { ios: 'checkmark.shield.fill', android: 'verified_user', web: 'verified_user' },
  sunrise: { ios: 'sunrise.fill', android: 'wb_twilight', web: 'wb_twilight' },
  volume: { ios: 'speaker.wave.3.fill', android: 'volume_up', web: 'volume_up' },
  warning: { ios: 'exclamationmark.triangle.fill', android: 'warning', web: 'warning' },
  squats: { ios: 'figure.strengthtraining.functional', android: 'fitness_center', web: 'fitness_center' },
  math: { ios: 'function', android: 'calculate', web: 'calculate' },
  photo: { ios: 'camera.viewfinder', android: 'center_focus_strong', web: 'center_focus_strong' },
  flame: { ios: 'flame.fill', android: 'local_fire_department', web: 'local_fire_department' },
  wave: { ios: 'hand.wave.fill', android: 'waving_hand', web: 'waving_hand' },
  arrowRight: { ios: 'arrow.right', android: 'arrow_forward', web: 'arrow_forward' },
  chevronLeft: { ios: 'chevron.left', android: 'chevron_left', web: 'chevron_left' },
  paste: { ios: 'doc.on.clipboard', android: 'content_paste', web: 'content_paste' },
  lock: { ios: 'lock.fill', android: 'lock', web: 'lock' },
  trophy: { ios: 'trophy.fill', android: 'emoji_events', web: 'emoji_events' },
  cricket: { ios: 'figure.cricket', android: 'sports_cricket', web: 'sports_cricket' },
  undo: { ios: 'arrow.uturn.backward', android: 'undo', web: 'undo' },
} satisfies Record<string, SymbolName>;

export type IconName = keyof typeof ICONS;

type IconProps = {
  name: IconName;
  size?: number;
  color?: ColorValue;
};

/** Decorative icon; pair it with text or an accessibility label on the parent. */
export function Icon({ name, size = 20, color = colors.text }: IconProps) {
  return (
    <SymbolView
      name={ICONS[name]}
      size={size}
      tintColor={color}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  );
}
