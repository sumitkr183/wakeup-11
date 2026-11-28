import { usePathname } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View, useWindowDimensions } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { fonts } from '@/constants/theme';

// Must match the native splash (app.json → expo-splash-screen) so the hand-off is invisible.
const SPLASH_BACKGROUND = '#EEE9FB';
const IMAGE = 240; // = expo-splash-screen imageWidth
const RAISE = -140; // where the clock ends up, relative to screen centre
const HERO_SCALE = 1.3;
const FIELD_H = 250;

const INK = '#2D2A4A';
const MUTED = '#615D80';
const RED = '#E8505B';

/**
 * Animated launch (~2.6 s, cold start only). Design: "Splash" artboard on the clay canvas.
 *  1. Starts identical to the native splash (clock + bat on lavender).
 *  2. Clock rises onto a rising clay sun; clouds drift in; a cricket field slides up from the bottom.
 *  3. Stumps pop up, a ball is bowled down the pitch and bowls them: bails fly, the alarm clock rings.
 *  4. "Wakeup 11" + tagline pop in, cricket-ball loading dots bounce, then it fades into the app.
 *
 * Never delays an alarm: skipped when the app opens on /ring. Reduce-motion → short fade only.
 * Usage in RootNavigator: render <AnimatedSplash ready={hasLoaded} /> after <Stack>, and remove the
 * old SplashScreen.hideAsync() effect (this component hides the native splash).
 */
export function AnimatedSplash({ ready }: { ready: boolean }) {
  // An alarm reaches /ring/[id] either as the launch URL or via router.push right after the app
  // mounts (use-alarm-engine). Either way the overlay must get out of the way at once, so this is
  // checked on every render, not only when the animation starts.
  const onRing = usePathname().startsWith('/ring');
  const onRingRef = useRef(onRing);
  useEffect(() => {
    onRingRef.current = onRing;
  }, [onRing]);
  const { width, height } = useWindowDimensions();
  const [visible, setVisible] = useState(true);
  if (onRing && visible) setVisible(false);

  // Animated values are created once; useState (not useRef) so the React Compiler can read them in render.
  const [v] = useState(() => ({
    rise: new Animated.Value(0),
    scene: new Animated.Value(0),
    stumps: new Animated.Value(0),
    ball: new Animated.Value(0),
    hit: new Animated.Value(0),
    shake: new Animated.Value(0),
    word: new Animated.Value(0),
    tag: new Animated.Value(0),
    bob: new Animated.Value(0),
    fade: new Animated.Value(1),
  }));

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    let bobLoop: Animated.CompositeAnimation | undefined;
    const t = (value: Animated.Value, duration: number, easing = Easing.out(Easing.cubic), toValue = 1) =>
      Animated.timing(value, { toValue, duration, easing, useNativeDriver: true });

    void (async () => {
      await SplashScreen.hideAsync();
      if (cancelled) return;
      if (onRingRef.current) {
        setVisible(false);
        return;
      }

      const reduceMotion = await AccessibilityInfo.isReduceMotionEnabled();
      if (cancelled) return;
      if (reduceMotion) {
        for (const key of ['rise', 'scene', 'stumps', 'word', 'tag'] as const) v[key].setValue(1);
        Animated.timing(v.fade, { toValue: 0, duration: 250, delay: 600, useNativeDriver: true }).start(() =>
          setVisible(false),
        );
        return;
      }

      bobLoop = Animated.loop(t(v.bob, 900, Easing.inOut(Easing.sin)));
      bobLoop.start();
      Animated.sequence([
        Animated.delay(150),
        Animated.parallel([
          Animated.spring(v.rise, { toValue: 1, useNativeDriver: true, speed: 9, bounciness: 7 }),
          t(v.scene, 650),
        ]),
        Animated.spring(v.stumps, { toValue: 1, useNativeDriver: true, speed: 18, bounciness: 14 }),
        t(v.ball, 520, Easing.linear),
        Animated.parallel([
          t(v.hit, 520),
          Animated.sequence([
            t(v.shake, 70, Easing.linear, 1),
            t(v.shake, 90, Easing.linear, -1),
            t(v.shake, 80, Easing.linear, 0.6),
            t(v.shake, 70, Easing.linear, 0),
          ]),
          Animated.stagger(140, [
            Animated.spring(v.word, { toValue: 1, useNativeDriver: true, speed: 12, bounciness: 9 }),
            t(v.tag, 300),
          ]),
        ]),
        Animated.delay(550),
        t(v.fade, 300, Easing.inOut(Easing.quad), 0),
      ]).start(() => {
        bobLoop?.stop();
        setVisible(false);
      });
    })();

    return () => {
      cancelled = true;
      bobLoop?.stop();
    };
  }, [ready, v]);

  if (!visible) return null;

  const cx = width / 2;
  const heroCenterY = height / 2 + RAISE;
  const fieldTop = height - FIELD_H;
  const pitchTop = width * 0.1; // far end of the pitch
  const pitchFlare = width * 0.11; // how much wider it gets towards the bottom, each side

  const slideUp = (from: number) => ({
    transform: [{ translateY: v.scene.interpolate({ inputRange: [0, 1], outputRange: [from, 0] }) }],
  });
  const fadeUp = (value: Animated.Value, from: number) => ({
    opacity: value,
    transform: [{ translateY: value.interpolate({ inputRange: [0, 1], outputRange: [from, 0] }) }],
  });

  // Ball: bowled from bottom-right, bounces once on the pitch, hits the stumps, then drops away.
  const ballStyle = {
    opacity: Animated.add(
      v.ball.interpolate({ inputRange: [0, 0.02, 1], outputRange: [0, 1, 1] }),
      v.hit.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 0, -1] }),
    ),
    transform: [
      {
        translateX: Animated.add(
          v.ball.interpolate({ inputRange: [0, 0.6, 0.75, 1], outputRange: [118, 28, 16, 0] }),
          v.hit.interpolate({ inputRange: [0, 1], outputRange: [0, -40] }),
        ),
      },
      {
        translateY: Animated.add(
          v.ball.interpolate({ inputRange: [0, 0.6, 0.75, 1], outputRange: [190, 62, 40, 0] }),
          v.hit.interpolate({ inputRange: [0, 1], outputRange: [0, 40] }),
        ),
      },
      { scale: v.ball.interpolate({ inputRange: [0, 0.6, 1], outputRange: [2.1, 1.45, 1] }) },
    ],
  };
  const bail = (dir: -1 | 1) => ({
    opacity: v.stumps,
    transform: [
      { translateX: v.hit.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, dir * 26, dir * 36] }) },
      { translateY: v.hit.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, -34, 12] }) },
      { rotate: v.hit.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${dir * 290}deg`] }) },
    ],
  });
  const bob = (delay: number) => ({
    transform: [
      {
        translateY: v.bob.interpolate({
          inputRange: [0, delay, delay + 0.5, 1],
          outputRange: [0, 0, -7, 0],
          extrapolate: 'clamp',
        }),
      },
    ],
  });

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, styles.root, { opacity: v.fade }]}
      // Swallow taps so they can't land on the hidden screen underneath during the ~2.6 s.
      pointerEvents="auto"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      {/* sun */}
      <Animated.View style={[styles.sun, { left: cx - 110, top: heroCenterY - 110, opacity: v.scene }, slideUp(240)]}>
        <View style={styles.sunHaloOuter} />
        <View style={styles.sunHalo} />
        <View style={styles.sunCore} />
      </Animated.View>

      {/* clouds */}
      <Animated.View style={[styles.cloud, { left: 22, top: 92, width: 96, opacity: v.scene }]}>
        <View style={[styles.puff, { left: 20, top: -16, width: 42, height: 42 }]} />
      </Animated.View>
      <Animated.View style={[styles.cloud, { right: 26, top: 152, width: 74, height: 28, opacity: v.scene }]}>
        <View style={[styles.puff, { left: 30, top: -12, width: 32, height: 32 }]} />
      </Animated.View>

      {/* field */}
      <Animated.View style={[styles.field, { height: FIELD_H }, slideUp(FIELD_H + 50)]}>
        <View style={[styles.hill, { left: cx - 365, width: 730 }]} />
        <View style={[styles.hill2, { left: cx - 315, width: 630 }]} />
        <View style={[styles.hill3, { left: cx - 255, width: 510 }]} />
        {/* pitch: a trapezoid made with the border trick */}
        <View
          style={{
            position: 'absolute',
            top: 40,
            left: cx - pitchTop / 2 - pitchFlare,
            width: pitchTop + pitchFlare * 2,
            height: 0,
            borderBottomWidth: FIELD_H - 40,
            borderBottomColor: '#F0D8AA',
            borderLeftWidth: pitchFlare,
            borderRightWidth: pitchFlare,
            borderLeftColor: 'transparent',
            borderRightColor: 'transparent',
          }}
        />
        <View style={[styles.crease, { left: cx - 32, top: 58, width: 64 }]} />
        <View style={[styles.crease, { left: cx - 70, top: 214, width: 140 }]} />

        {/* stumps, bails and ball */}
        <View style={{ position: 'absolute', left: cx - 16, top: 14, width: 32, height: 46 }}>
          {[2, 13, 24].map((left) => (
            <Animated.View
              key={left}
              style={[styles.stump, { left, transform: [{ scaleY: v.stumps }], transformOrigin: 'bottom' }]}
            />
          ))}
          <Animated.View style={[styles.bail, { left: 3 }, bail(-1)]} />
          <Animated.View style={[styles.bail, { left: 16 }, bail(1)]} />
          <Animated.View style={[styles.ballWrap, ballStyle]}>
            <CricketBall size={12} />
          </Animated.View>
        </View>

        {/* loading dots = cricket balls */}
        <Animated.View style={[styles.dots, { opacity: v.tag }]}>
          {[0, 0.15, 0.3].map((d) => (
            <Animated.View key={d} style={bob(d)}>
              <CricketBall size={14} />
            </Animated.View>
          ))}
        </Animated.View>
      </Animated.View>

      {/* hero: same image as the native splash, starting exactly where Android drew it */}
      <View style={styles.center}>
        <Animated.Image
          source={require('@/assets/images/splash-icon.png')}
          style={{
            width: IMAGE,
            height: IMAGE,
            transform: [
              { translateY: v.rise.interpolate({ inputRange: [0, 1], outputRange: [0, RAISE] }) },
              { scale: v.rise.interpolate({ inputRange: [0, 1], outputRange: [1, HERO_SCALE] }) },
              { rotate: v.shake.interpolate({ inputRange: [-1, 1], outputRange: ['-7deg', '7deg'] }) },
            ],
          }}
        />
      </View>

      {/* wordmark */}
      <View style={[styles.words, { top: Math.min(height / 2 + 36, fieldTop - 110) }]}>
        <Animated.View style={[styles.wordRow, fadeUp(v.word, 22)]}>
          <AppText style={styles.wordmark}>Wakeup</AppText>
          <View style={styles.pill}>
            <AppText style={[styles.wordmark, { color: '#3A2410' }]}>11</AppText>
          </View>
        </Animated.View>
        <Animated.View style={fadeUp(v.tag, 14)}>
          <AppText style={styles.tagline}>Wake up together. Then play.</AppText>
        </Animated.View>
      </View>
    </Animated.View>
  );
}

function CricketBall({ size }: { size: number }) {
  return (
    <View style={[styles.ball, { width: size, height: size, borderRadius: size / 2 }]}>
      <View
        style={{
          position: 'absolute',
          left: -size * 0.55,
          top: -size * 0.2,
          width: size * 1.1,
          height: size * 1.4,
          borderRadius: size,
          borderWidth: Math.max(1, size * 0.1),
          borderStyle: 'dashed',
          borderColor: '#FFF1DE',
          transform: [{ rotate: '-35deg' }],
        }}
      />
    </View>
  );
}

const clay = (dark: string) =>
  `4px 6px 12px rgba(${dark},0.28), inset -4px -4px 8px rgba(${dark},0.28), inset 4px 4px 8px rgba(255,255,255,0.85)`;

const styles = StyleSheet.create({
  root: { backgroundColor: SPLASH_BACKGROUND, zIndex: 1000 },
  center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  sun: { position: 'absolute', width: 220, height: 220 },
  sunHaloOuter: {
    position: 'absolute',
    left: -58,
    top: -58,
    width: 336,
    height: 336,
    borderRadius: 168,
    backgroundColor: 'rgba(255,227,154,0.14)',
  },
  sunHalo: {
    position: 'absolute',
    left: -26,
    top: -26,
    width: 272,
    height: 272,
    borderRadius: 136,
    backgroundColor: 'rgba(255,227,154,0.28)',
  },
  sunCore: {
    width: 220,
    height: 220,
    borderRadius: 110,
    backgroundColor: '#FFE39A',
    boxShadow: 'inset -10px -14px 26px rgba(214,150,40,0.30), inset 10px 10px 22px rgba(255,255,255,0.8)',
  },
  cloud: {
    position: 'absolute',
    height: 34,
    borderRadius: 17,
    backgroundColor: '#FBFAFF',
    boxShadow: clay('110,92,180'),
  },
  puff: { position: 'absolute', borderRadius: 999, backgroundColor: '#FBFAFF' },
  field: { position: 'absolute', left: 0, right: 0, bottom: 0, overflow: 'hidden' },
  hill: {
    position: 'absolute',
    top: 0,
    height: 420,
    borderRadius: 999,
    backgroundColor: '#A8E6CB',
    boxShadow: 'inset 0 18px 30px rgba(255,255,255,0.7)',
  },
  hill2: { position: 'absolute', top: 70, height: 360, borderRadius: 999, backgroundColor: '#B8ECD5', opacity: 0.7 },
  hill3: { position: 'absolute', top: 130, height: 300, borderRadius: 999, backgroundColor: '#A0E2C4', opacity: 0.8 },
  crease: { position: 'absolute', height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.85)' },
  stump: {
    position: 'absolute',
    bottom: 0,
    width: 6,
    height: 40,
    borderRadius: 3,
    backgroundColor: '#F5D9A4',
    boxShadow: 'inset -2px 0 3px rgba(190,135,60,0.45), inset 2px 0 3px rgba(255,248,230,0.95)',
  },
  bail: { position: 'absolute', top: 3, width: 13, height: 4, borderRadius: 2, backgroundColor: '#FFE39A' },
  ballWrap: { position: 'absolute', left: 10, top: 20 },
  ball: { overflow: 'hidden', backgroundColor: RED, boxShadow: clay('150,30,50') },
  dots: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 30,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 12,
  },
  words: { position: 'absolute', left: 0, right: 0, alignItems: 'center', gap: 10 },
  wordRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  wordmark: { fontFamily: fonts.display, fontSize: 46, color: INK, letterSpacing: -0.5 },
  pill: {
    paddingHorizontal: 14,
    height: 56,
    justifyContent: 'center',
    borderRadius: 20,
    backgroundColor: '#FFB26B',
    boxShadow: clay('214,110,40'),
  },
  tagline: { fontFamily: fonts.bold, fontSize: 17, color: MUTED },
});
