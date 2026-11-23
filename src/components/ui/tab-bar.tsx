import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';

import { colors, layout, MIN_TOUCH_TARGET, radius, spacing } from '@/constants/theme';

import { AppText } from './app-text';
import { ClaySurface, clayStyle } from './clay-surface';
import { PressableScale } from './pressable-scale';

const TRANSITION = LinearTransition.springify().damping(20).stiffness(220);

/**
 * Floating clay pill tab bar. The selected tab grows into a peach pill with its
 * label; the others show only their icon. Labels stay available to screen readers.
 */
export function TabBar({ state, descriptors, navigation, insets }: BottomTabBarProps) {
  return (
    <View
      pointerEvents="box-none"
      style={[styles.wrapper, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}>
      <ClaySurface rounded={radius.pill} style={styles.bar} accessibilityRole="tablist">
        {state.routes.map((route, index) => {
          const { options } = descriptors[route.key];
          const focused = state.index === index;
          const label = typeof options.title === 'string' ? options.title : route.name;
          const color = focused ? colors.onAccent : colors.textMuted;

          const onPress = () => {
            const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (!focused && !event.defaultPrevented) {
              navigation.navigate(route.name, route.params);
            }
          };

          const onLongPress = () => {
            navigation.emit({ type: 'tabLongPress', target: route.key });
          };

          return (
            <Animated.View
              key={route.key}
              layout={TRANSITION}
              style={[styles.itemSlot, focused && styles.itemSlotFocused]}>
              <PressableScale
                accessibilityRole="tab"
                accessibilityState={{ selected: focused }}
                accessibilityLabel={options.tabBarAccessibilityLabel ?? label}
                testID={options.tabBarButtonTestID}
                onPress={onPress}
                onLongPress={onLongPress}
                pressedScale={0.92}
                style={[styles.item, focused && [styles.itemFocused, clayStyle('peach', 'sm')]]}>
                {options.tabBarIcon?.({ focused, color, size: 22 })}
                {focused ? (
                  <Animated.View entering={FadeIn.duration(180)}>
                    <AppText variant="label" numberOfLines={1} style={{ color }}>
                      {label}
                    </AppText>
                  </Animated.View>
                ) : null}
              </PressableScale>
            </Animated.View>
          );
        })}
      </ClaySurface>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    backgroundColor: colors.background,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.sm,
    alignItems: 'center',
  },
  bar: {
    flexDirection: 'row',
    width: '100%',
    maxWidth: layout.maxContentWidth / 1.4,
    padding: spacing.sm,
    gap: spacing.xs,
  },
  itemSlot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemSlotFocused: {
    flex: 1.8,
  },
  item: {
    minHeight: MIN_TOUCH_TARGET + spacing.xs,
    minWidth: MIN_TOUCH_TARGET + spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radius.pill,
  },
  itemFocused: {
    alignSelf: 'stretch',
    paddingHorizontal: spacing.lg,
  },
});
