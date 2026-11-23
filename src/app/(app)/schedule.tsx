import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { ClaySurface, clayStyle } from '@/components/ui/clay-surface';
import { Icon } from '@/components/ui/icon';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Screen } from '@/components/ui/screen';
import { TextField } from '@/components/ui/text-field';
import { colors, fonts, peachInsetShadow, radius, spacing } from '@/constants/theme';
import { MissionPicker } from '@/features/missions/mission-picker';
import { missionSummary } from '@/features/missions/missions';
import { useScheduleWakeup } from '@/features/wakeups/api';
import { useNow } from '@/hooks/use-now';
import type { MissionLevel, WakeMission } from '@/lib/database.types';
import { getErrorMessage } from '@/lib/errors';
import { addDays, formatCountdown, formatDayAndTime, formatTime, splitTime, startOfDay } from '@/lib/format';

const DEFAULT_HOUR = 6;
const MESSAGE_MAX_LENGTH = 140;
const MIN_LEAD_MS = 60_000;

/** Monday first, as in the design. `weekday` is JavaScript's getDay() (0 = Sunday). */
const WEEK = [
  { short: 'M', name: 'Monday', weekday: 1 },
  { short: 'T', name: 'Tuesday', weekday: 2 },
  { short: 'W', name: 'Wednesday', weekday: 3 },
  { short: 'T', name: 'Thursday', weekday: 4 },
  { short: 'F', name: 'Friday', weekday: 5 },
  { short: 'S', name: 'Saturday', weekday: 6 },
  { short: 'S', name: 'Sunday', weekday: 0 },
] as const;

function defaultTime(): Date {
  const date = new Date();
  date.setHours(DEFAULT_HOUR, 0, 0, 0);
  return date;
}

/** The next time `time` falls on `weekday`, at least a minute from now (so within 1–7 days). */
function nextOccurrence(weekday: number, time: Date, now: Date): Date {
  const today = startOfDay(now);
  for (let offset = 0; offset <= 7; offset++) {
    const day = addDays(today, offset);
    if (day.getDay() !== weekday) continue;
    const ringAt = new Date(day.getFullYear(), day.getMonth(), day.getDate(), time.getHours(), time.getMinutes());
    if (ringAt.getTime() >= now.getTime() + MIN_LEAD_MS) return ringAt;
  }
  // Only reached for today's weekday when the time has passed: next week.
  const day = addDays(today, 7);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), time.getHours(), time.getMinutes());
}

export default function ScheduleScreen() {
  const now = useNow();
  const schedule = useScheduleWakeup();

  const [time, setTime] = useState(defaultTime);
  // Tomorrow by default: the usual case is setting tonight for the morning.
  const [days, setDays] = useState<number[]>(() => [addDays(new Date(), 1).getDay()]);
  const [message, setMessage] = useState('');
  const [mission, setMission] = useState<{ mission: WakeMission; level: MissionLevel }>({
    mission: 'dance',
    level: 'normal',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ringTimes = days
    .map((weekday) => nextOccurrence(weekday, time, now))
    .sort((a, b) => a.getTime() - b.getTime());
  const { time: clock, period } = splitTime(time);
  const isPm = time.getHours() >= 12;

  const toggleDay = (weekday: number) =>
    setDays((current) =>
      current.includes(weekday) ? current.filter((day) => day !== weekday) : [...current, weekday],
    );

  const setPeriod = (pm: boolean) => {
    if (pm === isPm) return;
    const next = new Date(time);
    next.setHours((time.getHours() + 12) % 24);
    setTime(next);
  };

  const openAndroidTimePicker = () =>
    DateTimePickerAndroid.open({
      value: time,
      mode: 'time',
      is24Hour: false,
      onValueChange: (_event, date) => setTime(date),
    });

  // One wake-up per picked day. The server rejects duplicates, so a retry
  // after a partial failure reports which day already exists.
  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      for (const ringAt of ringTimes) {
        await schedule.mutateAsync({
          ringAt,
          message: message.trim(),
          mission: mission.mission,
          missionLevel: mission.level,
        });
      }
      router.back();
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const missionText = missionSummary(mission.mission, mission.level);
  const summary =
    ringTimes.length === 0
      ? 'Pick at least one day.'
      : ringTimes.length === 1
        ? `Rings ${formatDayAndTime(ringTimes[0], now)} · ${formatCountdown(ringTimes[0], now)}`
        : `${ringTimes.length} alarms at ${formatTime(time)}: ${ringTimes
            .map((date) => date.toLocaleDateString(undefined, { weekday: 'short' }))
            .join(', ')}`;

  return (
    <Screen
      footer={
        <>
          <View style={styles.summary}>
            <Icon name="alarm" size={14} color={colors.textMuted} />
            <AppText variant="caption" tone={ringTimes.length === 0 ? 'danger' : 'muted'} style={styles.summaryText}>
              {summary}
              {missionText && ringTimes.length > 0 ? ` · ${missionText}` : ''}
            </AppText>
          </View>
          {error ? (
            <AppText variant="caption" tone="danger" style={styles.center}>
              {error}
            </AppText>
          ) : null}
          <Button
            title={ringTimes.length > 1 ? `Save ${ringTimes.length} alarms` : 'Save alarm'}
            loading={saving}
            disabled={ringTimes.length === 0}
            onPress={() => void submit()}
          />
        </>
      }>
      <View style={styles.header}>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="Cancel"
          onPress={() => router.back()}
          style={[styles.back, clayStyle('card', 'sm')]}>
          <Icon name="chevronLeft" size={20} color={colors.text} />
        </PressableScale>
        <AppText variant="title" accessibilityRole="header">
          New alarm
        </AppText>
      </View>

      <ClaySurface
        variant={Platform.OS === 'ios' ? 'card' : 'peach'}
        rounded={radius.xl}
        style={styles.timeRow}>
        {Platform.OS === 'ios' ? (
          <DateTimePicker
            value={time}
            mode="time"
            display="spinner"
            themeVariant="light"
            textColor={colors.text}
            minuteInterval={5}
            onValueChange={(_event, date) => setTime(date)}
          />
        ) : (
          <>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={`Time, ${formatTime(time)}`}
              accessibilityHint="Opens the time picker"
              onPress={openAndroidTimePicker}>
              <AppText tone="onAccent" style={styles.bigTime}>
                {clock}
              </AppText>
            </PressableScale>
            {period ? (
              <View style={styles.periods}>
                {[false, true].map((pm) => {
                  const selected = pm === isPm;
                  return (
                    <PressableScale
                      key={pm ? 'pm' : 'am'}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      onPress={() => setPeriod(pm)}
                      style={[styles.period, selected && clayStyle('card', 'sm')]}>
                      <AppText variant="label" tone="onAccent">
                        {pm ? 'PM' : 'AM'}
                      </AppText>
                    </PressableScale>
                  );
                })}
              </View>
            ) : null}
          </>
        )}
      </ClaySurface>

      <View style={styles.days}>
        {WEEK.map((day) => {
          const selected = days.includes(day.weekday);
          return (
            <PressableScale
              key={day.name}
              accessibilityRole="checkbox"
              accessibilityLabel={day.name}
              accessibilityState={{ checked: selected }}
              onPress={() => toggleDay(day.weekday)}
              style={[styles.day, clayStyle(selected ? 'peach' : 'card', 'sm')]}>
              <AppText variant="label" tone={selected ? 'onAccent' : 'muted'} style={styles.dayText}>
                {day.short}
              </AppText>
            </PressableScale>
          );
        })}
      </View>

      <View style={styles.section}>
        <AppText variant="overline" tone="muted" style={styles.overline}>
          Wake-up mission
        </AppText>
        <MissionPicker mission={mission.mission} level={mission.level} onChange={setMission} />
      </View>

      <TextField
        label="Message on the alarm screen"
        icon="message"
        value={message}
        onChangeText={setMessage}
        placeholder="e.g. Ground at 6:30. Bring your kit."
        maxLength={MESSAGE_MAX_LENGTH}
        hint={`${message.length}/${MESSAGE_MAX_LENGTH}`}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: {
    textAlign: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  back: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  bigTime: {
    fontFamily: fonts.display,
    fontSize: 72,
    lineHeight: 80,
    fontVariant: ['tabular-nums'],
  },
  periods: {
    gap: spacing.xs,
    padding: spacing.xs,
    borderRadius: radius.chip,
    backgroundColor: colors.accentSoft,
    boxShadow: peachInsetShadow,
  },
  period: {
    minWidth: 56,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: 16,
  },
  days: {
    flexDirection: 'row',
    gap: spacing.xs + spacing.xxs,
  },
  day: {
    flex: 1,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.chip,
  },
  dayText: {
    fontSize: 16,
  },
  section: {
    gap: spacing.md,
  },
  overline: {
    fontSize: 12,
    paddingHorizontal: spacing.xs + spacing.xxs,
  },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  summaryText: {
    flexShrink: 1,
  },
});
