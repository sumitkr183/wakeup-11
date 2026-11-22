import { useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { ProgressBar } from '@/components/ui/progress-bar';
import { PressableScale } from '@/components/ui/pressable-scale';
import { PulseDot } from '@/components/ui/pulse-dot';
import { TextField } from '@/components/ui/text-field';
import { colors, fonts, radius, spacing } from '@/constants/theme';
import type { AwakeMethod } from '@/lib/database.types';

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
      <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.header}>
            <AppText variant="title" accessibilityRole="header" style={styles.flex}>
              {title}
            </AppText>
            <View style={[styles.pill, ringing ? styles.pillRinging : null]}>
              {ringing ? (
                <PulseDot color={colors.danger} />
              ) : (
                <Icon name="bellOff" size={14} color={colors.textMuted} />
              )}
              <AppText
                variant="caption"
                style={[styles.pillText, { color: ringing ? colors.danger : colors.textMuted }]}>
                {ringing ? 'Alarm still ringing' : 'Paused'}
              </AppText>
            </View>
          </View>

          <View style={styles.live}>{children}</View>

          <View style={styles.progress}>
            <View style={styles.progressHeader}>
              <AppText variant="label" tone="muted">
                Mission progress
              </AppText>
              <AppText variant="title" style={styles.tabular}>
                {progressLabel}
              </AppText>
            </View>
            <ProgressBar value={progressValue} total={progressTotal} color={colors.accent} height={14} />
            <AppText variant="heading" tone={statusTone} accessibilityLiveRegion="polite" style={styles.status}>
              {status}
            </AppText>
            {ringing ? (
              <AppText variant="caption" tone="subtle">
                The alarm went quiet while you were moving. It rings again whenever you stop.
              </AppText>
            ) : null}
          </View>

          {completing || completionError ? (
            <View style={styles.panel}>
              {completionError ? (
                <>
                  <AppText tone="danger">{completionError}</AppText>
                  <Button title="Try again" icon="refresh" onPress={onRetryCompletion} />
                  <Button title="Stop alarm without checking in" variant="ghost" onPress={onStopWithoutCheckIn} />
                </>
              ) : (
                <AppText tone="muted">Mission complete. Checking you in…</AppText>
              )}
            </View>
          ) : panel === 'swap' ? (
            <View style={styles.panel}>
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
                    style={styles.swapChip}>
                    <Icon name={MISSIONS[option].icon} size={22} color={colors.accent} />
                    <AppText variant="label">{MISSIONS[option].label}</AppText>
                  </PressableScale>
                ))}
              </View>
              <Button title="Cancel" variant="ghost" onPress={() => setPanel('none')} />
            </View>
          ) : panel === 'backup' ? (
            <View style={styles.panel}>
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
            </View>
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
    backgroundColor: colors.ringBackground,
  },
  content: {
    flexGrow: 1,
    padding: spacing.xl,
    gap: spacing.lg,
  },
  flex: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + spacing.xxs,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceRaised,
  },
  pillRinging: {
    backgroundColor: colors.dangerSoft,
  },
  pillText: {
    fontFamily: fonts.bold,
  },
  live: {
    flexGrow: 1,
    minHeight: 280,
  },
  progress: {
    gap: spacing.sm,
  },
  progressHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
  status: {
    minHeight: 24,
  },
  panel: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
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
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surfaceRaised,
  },
  footerLinks: {
    gap: spacing.xs,
  },
});
