import { StyleSheet, View } from 'react-native';

import { clay, clayInnerShadow, radius, type ClayColor } from '@/constants/theme';

import { ClaySurface } from './clay-surface';

type ProgressBarProps = {
  value: number;
  total: number;
  /** Clay colour of the filled part. */
  variant?: ClayColor;
  height?: number;
};

/** A clay fill inside a pressed-in track. */
export function ProgressBar({ value, total, variant = 'mint', height = 12 }: ProgressBarProps) {
  const fraction = total > 0 ? Math.min(Math.max(value / total, 0), 1) : 0;

  return (
    <ClaySurface variant="inset" rounded={radius.pill} style={[styles.track, { height }]}>
      {fraction > 0 ? (
        <View
          style={[
            styles.fill,
            // Inner shading only: an outer shadow would spill past the track.
            { width: `${fraction * 100}%`, backgroundColor: clay[variant], boxShadow: clayInnerShadow(variant) },
          ]}
        />
      ) : null}
    </ClaySurface>
  );
}

const styles = StyleSheet.create({
  track: {
    overflow: 'hidden',
    padding: 2,
  },
  fill: {
    height: '100%',
    borderRadius: radius.pill,
  },
});
