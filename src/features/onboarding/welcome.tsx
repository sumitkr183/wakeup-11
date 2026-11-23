import { useState, type ReactNode } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/app-text';
import { ClaySurface, clayStyle } from '@/components/ui/clay-surface';
import { Icon, type IconName } from '@/components/ui/icon';
import { PressableScale } from '@/components/ui/pressable-scale';
import { colors, fonts, radius, spacing } from '@/constants/theme';

type Slide = {
  kicker: string;
  title: string;
  text: string;
  icon: IconName;
  chip: string;
};

const SLIDES: readonly Slide[] = [
  {
    kicker: '1 / 3 · No snooze button',
    title: 'It rings until you move',
    text: 'Dance, sing, shake or squat. Finish the mission and only then does it go quiet.',
    icon: 'dance',
    chip: 'Dance · 20 sec',
  },
  {
    kicker: '2 / 3 · Private by design',
    title: 'Your phone does the checking',
    text: 'The camera sees you dance, the mic hears you sing. Nothing is recorded or uploaded.',
    icon: 'mic',
    chip: 'Sing · 10 sec',
  },
  {
    kicker: '3 / 3 · Better together',
    title: 'Wake up with your team',
    text: 'See who is up, nudge who is not, and keep your streak going together.',
    icon: 'people',
    chip: '3 of 5 up',
  },
];

const bob = {
  '0%': { transform: [{ translateY: 0 }] },
  '50%': { transform: [{ translateY: -8 }] },
  '100%': { transform: [{ translateY: 0 }] },
};

/** A clay blob floating gently up and down. Still when reduce-motion is on. */
function Blob({ style, delay = 0, children }: { style: ViewStyle[]; delay?: number; children?: ReactNode }) {
  const reduceMotion = useReducedMotion();
  return (
    <Animated.View
      style={[
        styles.blob,
        ...style,
        reduceMotion
          ? null
          : {
              animationName: bob,
              animationDuration: '3.2s',
              animationDelay: `${delay}ms`,
              animationIterationCount: 'infinite',
              animationTimingFunction: 'ease-in-out',
            },
      ]}>
      {children}
    </Animated.View>
  );
}

/** Three intro slides before sign-up. */
export function Welcome({ onDone }: { onDone: () => void }) {
  const [index, setIndex] = useState(0);
  const slide = SLIDES[index];
  const isLast = index === SLIDES.length - 1;

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <View style={styles.top}>
        <View style={styles.brand}>
          <ClaySurface variant="peach" elevation="sm" rounded={14} style={styles.logo}>
            <Icon name="alarm" size={22} color={colors.onAccent} />
          </ClaySurface>
          <AppText style={styles.brandText}>Wakeup 11</AppText>
        </View>
        <PressableScale accessibilityRole="button" onPress={onDone} style={styles.skip}>
          <AppText tone="accent" style={styles.skipText}>
            Skip
          </AppText>
        </PressableScale>
      </View>

      <ClaySurface rounded={40} style={styles.hero}>
        <Blob style={[styles.blobLilac, clayStyle('lilac')]}>
          <Icon name={slide.icon} size={32} color={colors.onClay} />
        </Blob>
        <Blob style={[styles.blobMint, clayStyle('mint')]} delay={1100}>
          <Icon name="check" size={30} color={colors.onClay} />
        </Blob>
        <Blob style={[styles.blobYellow, clayStyle('yellow', 'sm')]} delay={1100} />
        <Blob style={[styles.blobPink, clayStyle('pink', 'sm')]} />

        <ClaySurface variant="peach" rounded={75} style={styles.disc}>
          <AppText style={styles.discTime}>5:45</AppText>
          <AppText variant="caption" tone="onAccent" style={styles.discChip}>
            {slide.chip}
          </AppText>
        </ClaySurface>
      </ClaySurface>

      <View style={styles.copy} accessibilityLiveRegion="polite">
        <AppText variant="overline" tone="muted">
          {slide.kicker}
        </AppText>
        <AppText variant="largeTitle" accessibilityRole="header" style={styles.title}>
          {slide.title}
        </AppText>
        <AppText tone="muted" style={styles.text}>
          {slide.text}
        </AppText>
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
              hitSlop={16}
              onPress={() => setIndex(dotIndex)}
              style={[styles.pageDot, dotIndex === index && styles.pageDotActive]}
            />
          ))}
        </View>
        <PressableScale
          accessibilityRole="button"
          onPress={() => (isLast ? onDone() : setIndex(index + 1))}
          style={[styles.next, clayStyle('peach')]}>
          <AppText tone="onAccent" style={styles.nextText}>
            {isLast ? 'Get started' : 'Next'}
          </AppText>
        </PressableScale>
      </View>
    </SafeAreaView>
  );
}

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
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md - 2,
  },
  logo: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandText: {
    fontFamily: fonts.display,
    fontSize: 20,
  },
  skip: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
  },
  skipText: {
    fontFamily: fonts.bold,
  },
  hero: {
    height: 320,
    alignItems: 'center',
    justifyContent: 'center',
  },
  blob: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  blobLilac: {
    top: 34,
    left: 34,
    width: 68,
    height: 68,
    borderRadius: 24,
  },
  blobMint: {
    bottom: 38,
    right: 30,
    width: 64,
    height: 64,
    borderRadius: 32,
  },
  blobYellow: {
    top: 46,
    right: 44,
    width: 40,
    height: 40,
    borderRadius: 20,
  },
  blobPink: {
    bottom: 52,
    left: 56,
    width: 28,
    height: 28,
    borderRadius: 14,
  },
  disc: {
    width: 150,
    height: 150,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xxs,
  },
  discTime: {
    fontFamily: fonts.display,
    fontSize: 38,
    lineHeight: 42,
    color: colors.onAccent,
  },
  discChip: {
    fontFamily: fonts.bold,
  },
  copy: {
    gap: spacing.md - 2,
    minHeight: 150,
  },
  title: {
    fontSize: 34,
    lineHeight: 37,
  },
  text: {
    fontSize: 17,
    lineHeight: 25,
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
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#CFC6EE',
  },
  pageDotActive: {
    width: 32,
    backgroundColor: '#E8913F',
  },
  next: {
    height: 64,
    justifyContent: 'center',
    paddingHorizontal: spacing.xxl,
    borderRadius: radius.pill,
  },
  nextText: {
    fontFamily: fonts.display,
    fontSize: 20,
  },
});
