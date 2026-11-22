import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/app-text';
import { Icon, type IconName } from '@/components/ui/icon';
import { PressableScale } from '@/components/ui/pressable-scale';
import { colors, fonts, radius, spacing } from '@/constants/theme';

type Slide = {
  kicker: string;
  title: string;
  text: string;
  icon: IconName;
  chip: string;
  bar: number;
  barText: string;
};

const SLIDES: readonly Slide[] = [
  {
    kicker: '1 / 3 · No snooze button',
    title: 'It rings until you move',
    text: 'Dance, sing, shake or squat. Finish the mission and only then does it go quiet.',
    icon: 'dance',
    chip: 'Dance · 20 sec',
    bar: 0.35,
    barText: 'Keep moving · 7 of 20 sec',
  },
  {
    kicker: '2 / 3 · Private by design',
    title: 'Your phone does the checking',
    text: 'The camera sees you dance, the mic hears you sing. Nothing is recorded or uploaded.',
    icon: 'mic',
    chip: 'Sing · 10 sec',
    bar: 0.7,
    barText: 'Steady note · 7 of 10 sec',
  },
  {
    kicker: '3 / 3 · Better together',
    title: 'Wake up with your team',
    text: 'See who is up, nudge who is not, and keep your streak going together.',
    icon: 'people',
    chip: '3 of 5 up',
    bar: 0.6,
    barText: 'First one up gets bragging rights',
  },
];

const pulse = {
  from: { transform: [{ scale: 0.9 }], opacity: 0.6 },
  to: { transform: [{ scale: 1.5 }], opacity: 0 },
};

/** Three intro slides before sign-up. */
export function Welcome({ onDone }: { onDone: () => void }) {
  const [index, setIndex] = useState(0);
  const reduceMotion = useReducedMotion();
  const slide = SLIDES[index];
  const isLast = index === SLIDES.length - 1;

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <View style={styles.top}>
        <View style={styles.brand}>
          <View style={styles.logo}>
            <Icon name="alarm" size={16} color={colors.onAccent} />
          </View>
          <AppText variant="label" tone="accent" style={styles.brandText}>
            WAKEUP 11
          </AppText>
        </View>
        <PressableScale accessibilityRole="button" onPress={onDone} style={styles.skip}>
          <AppText tone="accent" style={styles.medium}>
            Skip
          </AppText>
        </PressableScale>
      </View>

      <View style={styles.hero}>
        <View style={styles.ringWrap}>
          {reduceMotion ? null : (
            <Animated.View
              style={[
                styles.ring,
                {
                  animationName: pulse,
                  animationDuration: '1.8s',
                  animationIterationCount: 'infinite',
                  animationTimingFunction: 'ease-out',
                },
              ]}
            />
          )}
          <View style={styles.ringCore}>
            <Icon name={slide.icon} size={52} color={colors.onAccent} />
          </View>
        </View>
        <View style={styles.chip}>
          <AppText style={styles.chipTime}>5:45 AM</AppText>
          <View style={styles.dot} />
          <AppText variant="label" tone="accent">
            {slide.chip}
          </AppText>
        </View>
        <View style={styles.barWrap}>
          <View style={styles.barTrack}>
            <View style={[styles.barFill, { width: `${slide.bar * 100}%` }]} />
          </View>
          <AppText variant="caption" tone="muted" style={styles.center}>
            {slide.barText}
          </AppText>
        </View>
      </View>

      <View style={styles.copy} accessibilityLiveRegion="polite">
        <AppText variant="overline" tone="muted">
          {slide.kicker}
        </AppText>
        <AppText variant="largeTitle" accessibilityRole="header">
          {slide.title}
        </AppText>
        <AppText tone="muted">{slide.text}</AppText>
      </View>

      <View style={styles.flex} />

      <View style={styles.bottom}>
        <View style={styles.dots}>
          {SLIDES.map((item, dotIndex) => (
            <PressableScale
              key={item.title}
              accessibilityRole="button"
              accessibilityLabel={`Show slide ${dotIndex + 1}`}
              accessibilityState={{ selected: dotIndex === index }}
              hitSlop={12}
              onPress={() => setIndex(dotIndex)}
              style={[styles.pageDot, dotIndex === index && styles.pageDotActive]}
            />
          ))}
        </View>
        <PressableScale
          accessibilityRole="button"
          onPress={() => (isLast ? onDone() : setIndex(index + 1))}
          style={styles.next}>
          <AppText variant="heading" tone="onAccent" style={styles.nextText}>
            {isLast ? 'Get started' : 'Next'}
          </AppText>
          {isLast ? null : <Icon name="arrowRight" size={20} color={colors.onAccent} />}
        </PressableScale>
      </View>
    </SafeAreaView>
  );
}

const RING = 132;

const styles = StyleSheet.create({
  root: {
    flex: 1,
    gap: spacing.xl - 2,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xxl,
    backgroundColor: colors.background,
  },
  flex: {
    flex: 1,
  },
  center: {
    textAlign: 'center',
  },
  medium: {
    fontFamily: fonts.medium,
  },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  logo: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9,
    backgroundColor: colors.accent,
  },
  brandText: {
    fontSize: 15,
    letterSpacing: 1.2,
  },
  skip: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
  },
  hero: {
    height: 330,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.lg + 2,
    overflow: 'hidden',
    borderRadius: 32,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.panel,
  },
  ringWrap: {
    width: RING,
    height: RING,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ring: {
    position: 'absolute',
    width: RING,
    height: RING,
    borderRadius: RING / 2,
    borderWidth: 2,
    borderColor: colors.accent,
  },
  ringCore: {
    width: 108,
    height: 108,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 54,
    backgroundColor: colors.accent,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md - 2,
    paddingVertical: spacing.md - 2,
    paddingHorizontal: spacing.md + 2,
    borderRadius: radius.lg - 4,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  chipTime: {
    fontFamily: fonts.display,
    fontSize: 18,
    color: colors.text,
  },
  dot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#4A5573',
  },
  barWrap: {
    width: 220,
    gap: spacing.xs + 2,
  },
  barTrack: {
    height: 8,
    overflow: 'hidden',
    borderRadius: 4,
    backgroundColor: colors.surfaceRaised,
  },
  barFill: {
    height: '100%',
    borderRadius: 4,
    backgroundColor: colors.accent,
  },
  copy: {
    gap: spacing.md - 2,
    minHeight: 150,
  },
  bottom: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
  },
  dots: {
    flex: 1,
    flexDirection: 'row',
    gap: spacing.sm,
  },
  pageDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.borderStrong,
  },
  pageDotActive: {
    width: 28,
    backgroundColor: colors.accent,
  },
  next: {
    height: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.xxl,
    borderRadius: 30,
    backgroundColor: colors.accent,
  },
  nextText: {
    fontSize: 18,
  },
});
