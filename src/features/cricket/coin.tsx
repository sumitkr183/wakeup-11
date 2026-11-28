import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { AppText } from '@/components/ui/app-text';
import { fonts } from '@/constants/theme';

export type CoinFace = 'heads' | 'tails';

const SIZE = 168;
const GOLD = '#F2CC6B';
const GOLD_DARK = '#C9962E';
const GOLD_INNER = '#F8DC8C';
const INK = '#6B4A0E';

/**
 * A ₹10 coin. Heads is the emblem side ("भारत"), tails the ₹10 side. It only
 * animates: the result always comes from the server.
 */
export function Coin({ face, flipping }: { face: CoinFace | null; flipping: boolean }) {
  const reduceMotion = useReducedMotion();
  const spin = useSharedValue(0);

  useEffect(() => {
    if (flipping && !reduceMotion) {
      spin.set(0);
      spin.set(withRepeat(withTiming(1, { duration: 420, easing: Easing.linear }), -1, false));
    } else {
      cancelAnimation(spin);
      spin.set(withTiming(0, { duration: 200 }));
    }
  }, [flipping, reduceMotion, spin]);

  const animated = useAnimatedStyle(() => ({
    transform: [{ perspective: 600 }, { rotateX: `${spin.get() * 360}deg` }, { translateY: -Math.sin(spin.get() * Math.PI) * 18 }],
  }));

  const label = flipping ? '10 rupee coin in the air' : face ? `10 rupee coin landed ${face}` : '10 rupee coin';
  const shown: CoinFace = face ?? 'tails';

  return (
    <View style={styles.wrap} accessible accessibilityRole="image" accessibilityLabel={label}>
      <Animated.View style={[styles.coin, animated]}>
        <View style={styles.inner}>
          {shown === 'tails' ? (
            <>
              <AppText style={styles.rupee}>₹</AppText>
              <AppText style={styles.ten}>10</AppText>
            </>
          ) : (
            <>
              <AppText style={styles.emblem}>सत्यमेव जयते</AppText>
              <AppText style={styles.bharat}>भारत</AppText>
              <AppText style={styles.india}>INDIA</AppText>
            </>
          )}
        </View>
      </Animated.View>
    </View>
  );
}

/** Keeps the coin spinning at least this long, so a fast answer still feels like a flip. */
export const MIN_FLIP_MS = 1200;

/**
 * Runs `toss` (the server flips) while the coin spins for at least MIN_FLIP_MS.
 * Returns what landed, or null on error (shown by the caller).
 */
export function useCoinFlip<T extends { landed: CoinFace }>(toss: () => Promise<T>) {
  const [flipping, setFlipping] = useState(false);
  const [landed, setLanded] = useState<CoinFace | null>(null);
  const [error, setError] = useState<unknown>(null);

  const flip = async (): Promise<T | null> => {
    setFlipping(true);
    setError(null);
    try {
      const [result] = await Promise.all([toss(), new Promise((resolve) => setTimeout(resolve, MIN_FLIP_MS))]);
      setLanded(result.landed);
      return result;
    } catch (caught) {
      setError(caught);
      return null;
    } finally {
      setFlipping(false);
    }
  };

  return { flipping, landed, error, flip };
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', justifyContent: 'center', height: SIZE + 36 },
  coin: {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    backgroundColor: GOLD,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: `8px 12px 24px rgba(160,110,20,0.35), inset -8px -8px 16px rgba(150,100,20,0.35), inset 8px 8px 16px rgba(255,248,220,0.9)`,
  },
  inner: {
    width: SIZE - 30,
    height: SIZE - 30,
    borderRadius: (SIZE - 30) / 2,
    borderWidth: 2,
    borderColor: GOLD_DARK,
    backgroundColor: GOLD_INNER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rupee: { fontFamily: fonts.display, fontSize: 40, lineHeight: 46, color: INK },
  ten: { fontFamily: fonts.display, fontSize: 52, lineHeight: 56, color: INK },
  emblem: { fontSize: 11, color: INK, fontWeight: '700' },
  bharat: { fontSize: 34, lineHeight: 50, color: INK, fontWeight: '700' },
  india: { fontFamily: fonts.bold, fontSize: 14, letterSpacing: 3, color: INK },
});
