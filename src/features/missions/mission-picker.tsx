import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { ClaySurface, clayStyle } from '@/components/ui/clay-surface';
import { Icon } from '@/components/ui/icon';
import { PressableScale } from '@/components/ui/pressable-scale';
import { colors, radius, spacing } from '@/constants/theme';
import type { MissionLevel, WakeMission } from '@/lib/database.types';

import { MISSION_TINTS } from './mission-tints';
import { ACTIVE_MISSIONS, MISSION_LEVELS, MISSIONS } from './missions';

type Props = {
  mission: WakeMission;
  level: MissionLevel;
  onChange: (value: { mission: WakeMission; level: MissionLevel }) => void;
};

/** Admin's choice of what everyone must do to stop the alarm: a 3 × 2 grid, then the level. */
export function MissionPicker({ mission, level, onChange }: Props) {
  const info = mission === 'none' ? null : MISSIONS[mission];
  const note =
    mission === 'photo'
      ? 'Each teammate saves their own spot first. Anyone without one gets a shake mission.'
      : info?.needsNative
        ? 'Needs the Android app. iPhones get a shake mission instead.'
        : null;

  return (
    <View style={styles.container}>
      <View style={styles.grid}>
        {ACTIVE_MISSIONS.map((option) => {
          const selected = option === mission;
          return (
            <PressableScale
              key={option}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={`${MISSIONS[option].label} mission`}
              onPress={() => onChange({ mission: option, level })}
              style={[styles.option, clayStyle(selected ? MISSION_TINTS[option] : 'card', 'sm')]}>
              <Icon name={MISSIONS[option].icon} size={30} color={colors.onClay} />
              <AppText variant="label">{MISSIONS[option].label}</AppText>
            </PressableScale>
          );
        })}
      </View>

      <ClaySurface rounded={radius.lg} style={styles.detail}>
        {info ? (
          <>
            <View style={styles.detailTop}>
              <AppText variant="heading">{info.label} mission</AppText>
              <AppText variant="label" tone="accent">
                {info.amount(level)}
              </AppText>
            </View>
            <AppText variant="caption" tone="muted">
              {info.description}
            </AppText>
            <ClaySurface variant="inset" rounded={radius.chip} style={styles.levels}>
              {MISSION_LEVELS.map((option) => {
                const selected = option.value === level;
                return (
                  <PressableScale
                    key={option.value}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={`${option.label}, ${info.amount(option.value)}`}
                    onPress={() => onChange({ mission, level: option.value })}
                    style={[styles.level, selected && clayStyle('peach', 'sm')]}>
                    <AppText variant="label" tone={selected ? 'onAccent' : 'default'}>
                      {option.label}
                    </AppText>
                  </PressableScale>
                );
              })}
            </ClaySurface>
            {note ? (
              <AppText variant="caption" tone="muted">
                {note}
              </AppText>
            ) : null}
          </>
        ) : (
          <>
            <AppText variant="heading">No mission</AppText>
            <AppText variant="caption" tone="muted">
              One tap on “I’m awake” stops the alarm. Pick a mission above to make sure they really get up.
            </AppText>
          </>
        )}
      </ClaySurface>

      {info ? (
        <PressableScale
          accessibilityRole="button"
          onPress={() => onChange({ mission: 'none', level })}
          style={styles.plain}>
          <AppText variant="label" tone="accent">
            Use a plain “I’m awake” button instead
          </AppText>
        </PressableScale>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.md,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md - spacing.xxs,
  },
  option: {
    flexGrow: 1,
    flexBasis: '30%',
    height: 88,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs + spacing.xxs,
    borderRadius: 24,
  },
  detail: {
    gap: spacing.md,
    padding: spacing.lg,
  },
  detailTop: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  levels: {
    flexDirection: 'row',
    gap: spacing.xs + spacing.xxs,
    padding: spacing.xs + 1,
  },
  level: {
    flex: 1,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 15,
  },
  plain: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
