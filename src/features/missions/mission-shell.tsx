import { useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { ClaySurface, clayStyle } from '@/components/ui/clay-surface';
import { Icon } from '@/components/ui/icon';
import { ProgressBar } from '@/components/ui/progress-bar';
import { PressableScale } from '@/components/ui/pressable-scale';
import { PulseDot } from '@/components/ui/pulse-dot';
import { TextField } from '@/components/ui/text-field';
import { colors, fonts, layout, radius, spacing } from '@/constants/theme';
import type { AwakeMethod } from '@/lib/database.types';

import { MISSION_TINTS } from './mission-tints';
import { ACTIVE_MISSIONS, BACKUP_PHRASE, isMissionAvailable, MISSIONS, type ActiveMission } from './missions';

export type StatusTone = 'default' | 'muted' | 'accent' | 'success' | 'danger';

/** What the runner passes to every mission screen. */
export type MissionShellProps = {
  mission: ActiveMission;
  title: string;
  /** The alarm is ringing again because the mission stalled or the app was left. */
  ringing: boolean;
  /** Set while the check-in is being sent, and if it failed. */
  completing: boolean;
  completionError: string | null;
  onRetryCompletion: () => void;
  onStopWithoutCheckIn: () => void;
  onSwap: (mission: ActiveMission) => void;
  onComplete: (method: AwakeMethod) => void;
  /** Open straight on the backup phrase ("Can't move right now?" on the ring screen). */
  startWithBackup?: boolean;
};

type Props = MissionShellProps & {
  children: ReactNode;
  progressValue: number;
  progressTotal: number;
  /** e.g. "12 / 20 sec" */
  progressLabel: string;
  status: string;
  statusTone?: StatusTone;
};

function normalise(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Shared frame for the mission screens: title, live area, progress, and ways out. */
export function MissionShell({
  mission,
  title,
  ringing,
  completing,
  completionError,
  onRetryCompletion,
  onStopWithoutCheckIn,
  onSwap,
  onComplete,
  startWithBackup = false,
  children,
  progressValue,
  progressTotal,
  progressLabel,
  status,
  statusTone = 'default',
}: Props) {
  const [panel, setPanel] = useState<'none' | 'swap' | 'backup'>(startWithBackup ? 'backup' : 'none');
  const [phrase, setPhrase] = useState('');
  const phraseMatches = normalise(phrase) === normalise(BACKUP_PHRASE);
  const others = ACTIVE_MISSIONS.filter((option) => option !== mission && isMissionAvailable(option));

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={styles.root} behavior="padding">
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.header}>
            <AppText variant="title" accessibilityRole="header" style={styles.title}>
              {title}
            </AppText>
            <ClaySurface
              variant={ringing ? 'pink' : 'mint'}
              elevation="sm"
              rounded={radius.pill}
              style={styles.pill}>
              {ringing ? <PulseDot color={colors.danger} /> : <Icon name="bellOff" size={14} color={colors.onClay} />}
              <AppText variant="caption" style={styles.pillText}>
                {ringing ? 'Alarm still ringing' : 'Paused'}
              </AppText>
            </ClaySurface>
          </View>

          <View style={styles.live}>{children}</View>

          <ClaySurface rounded={30} style={styles.progress}>
            <View style={styles.progressHeader}>
              <AppText variant="label" tone="muted" style={styles.shrink}>
                Mission progress
              </AppText>
              <AppText variant="title" style={styles.tabular}>
                {progressLabel}
              </AppText>
            </View>
            <ProgressBar value={progressValue} total={progressTotal} variant="peach" height={22} />
            <AppText variant="heading" tone={statusTone} accessibilityLiveRegion="polite" style={styles.status}>
              {status}
            </AppText>
            {ringing ? (
              <AppText variant="caption" tone="muted">
                The alarm went quiet while you were moving. It rings again whenever you stop.
              </AppText>
            ) : null}
          </ClaySurface>

          {completing || completionError ? (
            <ClaySurface style={styles.panel}>
              {completionError ? (
                <>
                  <AppText tone="danger">{completionError}</AppText>
                  <Button title="Try again" icon="refresh" onPress={onRetryCompletion} />
                  <Button title="Stop alarm without checking in" variant="ghost" onPress={onStopWithoutCheckIn} />
                </>
              ) : (
                <AppText tone="muted">Mission complete. Checking you in…</AppText>
              )}
            </ClaySurface>
          ) : panel === 'swap' ? (
            <ClaySurface style={styles.panel}>
              <AppText variant="label" tone="muted">
                Do a different mission instead
              </AppText>
              <View style={styles.swapRow}>
                {others.map((option) => (
                  <PressableScale
                    key={option}
                    accessibilityRole="button"
                    accessibilityLabel={`Switch to ${MISSIONS[option].label}`}
                    onPress={() => {
                      setPanel('none');
                      onSwap(option);
                    }}
                    style={[styles.swapChip, clayStyle(MISSION_TINTS[option], 'sm')]}>
                    <Icon name={MISSIONS[option].icon} size={22} color={colors.onClay} />
                    <AppText variant="label">{MISSIONS[option].label}</AppText>
                  </PressableScale>
                ))}
              </View>
              <Button title="Cancel" variant="ghost" onPress={() => setPanel('none')} />
            </ClaySurface>
          ) : panel === 'backup' ? (
            <ClaySurface style={styles.panel}>
              <TextField
                label={`Unwell or injured? Type “${BACKUP_PHRASE}”`}
                icon="keyboard"
                value={phrase}
                onChangeText={setPhrase}
                autoCapitalize="none"
                autoCorrect={false}
                hint="Your team will see that you used the backup phrase."
              />
              <Button
                title="Stop the alarm"
                icon="check"
                disabled={!phraseMatches}
                onPress={() => onComplete('backup')}
              />
              <Button title="Cancel" variant="ghost" onPress={() => setPanel('none')} />
            </ClaySurface>
          ) : (
            <View style={styles.footerLinks}>
              {others.length > 0 ? (
                <Button title="Swap mission" icon="swap" variant="secondary" onPress={() => setPanel('swap')} />
              ) : null}
              <Button title="Can't do it?" variant="ghost" onPress={() => setPanel('backup')} />
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    flexGrow: 1,
    width: '100%',
    maxWidth: layout.maxContentWidth,
    alignSelf: 'center',
    padding: spacing.xl,
    gap: spacing.lg,
  },
  // Takes the row next to the status pill, but on narrow phones or with large
  // text the pill wraps below instead of squeezing the title into a sliver.
  title: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 160,
  },
  shrink: {
    flexShrink: 1,
  },
  header: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.md,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md + spacing.xxs,
    paddingVertical: spacing.sm,
  },
  pillText: {
    fontFamily: fonts.bold,
    color: colors.onClay,
  },
  live: {
    flexGrow: 1,
    minHeight: 280,
  },
  progress: {
    gap: spacing.md - 2,
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.lg + 2,
  },
  // "120 / 120 sec" in the big font doesn't fit beside the label on narrow
  // phones; it wraps to its own line instead of running off the card.
  progressHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    columnGap: spacing.sm,
  },
  tabular: {
    fontSize: 28,
    lineHeight: 32,
    fontVariant: ['tabular-nums'],
  },
  status: {
    minHeight: 24,
  },
  panel: {
    gap: spacing.md,
    padding: spacing.lg + spacing.xxs,
  },
  swapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  swapChip: {
    flexGrow: 1,
    flexBasis: '30%',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: 72,
    justifyContent: 'center',
    paddingVertical: spacing.md,
    borderRadius: 24,
  },
  footerLinks: {
    gap: spacing.xs,
  },
});
