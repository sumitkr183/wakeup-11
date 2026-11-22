import { StyleSheet, View } from 'react-native';

import { colors, radius } from '@/constants/theme';

import { GRID_SIZE } from './photo-spot';

/**
 * The saved spot drawn as a blurry 16 × 16 mosaic: enough to recognise the
 * framing, and all the phone keeps of it.
 */
export function SpotPreview({ grid, size }: { grid: readonly number[]; size: number }) {
  const cell = size / GRID_SIZE;
  return (
    <View
      style={[styles.grid, { width: size, height: size }]}
      accessibilityRole="image"
      accessibilityLabel="Your saved spot, as a blurry outline">
      {grid.map((value, index) => {
        const shade = Math.round(Math.max(0, Math.min(1, value)) * 255);
        return (
          <View
            key={index}
            style={{ width: cell, height: cell, backgroundColor: `rgb(${shade}, ${shade}, ${shade})` }}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    overflow: 'hidden',
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
});
