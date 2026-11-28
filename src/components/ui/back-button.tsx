import { router } from 'expo-router';
import { StyleSheet } from 'react-native';

import { colors, MIN_TOUCH_TARGET } from '@/constants/theme';

import { clayStyle } from './clay-surface';
import { Icon } from './icon';
import { PressableScale } from './pressable-scale';

type BackButtonProps = {
  /** Defaults to going back, or home when there's nothing to go back to. */
  onPress?: () => void;
  accessibilityLabel?: string;
};

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

/**
 * The app's only back button: a small clay card with a chevron. Stack screens
 * get it through `AppHeader`; screens with their own header place it directly.
 */
export function BackButton({ onPress = goBack, accessibilityLabel = 'Back' }: BackButtonProps) {
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={[styles.back, clayStyle('card', 'sm')]}>
      <Icon name="chevronLeft" size={20} color={colors.text} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  back: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
  },
});
