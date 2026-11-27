import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Avatar } from '@/components/ui/avatar';
import { ClaySurface, clayStyle } from '@/components/ui/clay-surface';
import { Icon } from '@/components/ui/icon';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Screen } from '@/components/ui/screen';
import { InlineError, InlineLoading } from '@/components/ui/status-view';
import { TextField } from '@/components/ui/text-field';
import { clay, clayShadow, colors, fonts, insetShadow, radius, spacing } from '@/constants/theme';
import { useProfile } from '@/features/auth/session-provider';
import { MISSION_TINTS } from '@/features/missions/mission-tints';
import {
  ACTIVE_MISSIONS,
  MISSION_LEVELS,
  MISSIONS,
  missionSummary,
  type ActiveMission,
} from '@/features/missions/missions';
import { useTeamMembers } from '@/features/team/api';
import { useScheduleWakeup } from '@/features/wakeups/api';
import { useNow } from '@/hooks/use-now';
import type { MissionLevel } from '@/lib/database.types';
import { getErrorMessage } from '@/lib/errors';
import { addDays, formatTime, splitTime, startOfDay } from '@/lib/format';

const DEFAULT_HOUR = 6;
const MESSAGE_MAX_LENGTH = 140;
const MIN_LEAD_MS = 60_000;
/** Days offered, starting today. Four fit on screen; the rest scroll. */
const DAY_COUNT = 14;
const VISIBLE_DAYS = 4;
const DAY_GAP = 6;

/** Unselected chips and mission tiles: a small white clay. */
const CARD_CHIP = clayStyle('card', 'sm');
/** Selected chips: a small peach clay. */
const PEACH_CHIP = clayStyle('peach', 'sm');
/** Unselected person chip: pressed in. */
const INSET_CHIP = {
  backgroundColor: colors.surfaceRaised,
  boxShadow: 'inset 3px 3px 6px rgba(110,92,180,0.18), inset -3px -3px 6px rgba(255,255,255,0.9)',
};

function defaultTime(): Date {
  const date = new Date();
  date.setHours(DEFAULT_HOUR, 0, 0, 0);
  return date;
}

function ringTimeOn(day: Date, time: Date): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), time.getHours(), time.getMinutes());
}

function peopleText(count: number): string {
  return `${count} ${count === 1 ? 'person' : 'people'}`;
}

export default function ScheduleScreen() {
  const profile = useProfile();
  const members = useTeamMembers(profile.team_id);
  const schedule = useScheduleWakeup();
  const now = useNow();

  const [time, setTime] = useState(defaultTime);
  // Tomorrow by default: the usual case is setting tonight for the morning.
  const [dayOffset, setDayOffset] = useState(1);
  const [everyone, setEveryone] = useState(true);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [mission, setMission] = useState<ActiveMission>('dance');
  const [level, setLevel] = useState<MissionLevel>('normal');
  const [message, setMessage] = useState('');
  const [showIosPicker, setShowIosPicker] = useState(false);
  const [daysWidth, setDaysWidth] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const today = startOfDay(now);
  const days = Array.from({ length: DAY_COUNT }, (_, offset) => addDays(today, offset));
  const ringAt = ringTimeOn(days[dayOffset], time);
  const isTooSoon = ringAt.getTime() < now.getTime() + MIN_LEAD_MS;

  const team = members.data ?? [];
  // Drop anyone who left the team while this screen was open.
  const pickedIds = team.filter((member) => picked.has(member.id)).map((member) => member.id);
  const count = everyone ? team.length : pickedIds.length;

  const { time: clock, period } = splitTime(time);
  const info = MISSIONS[mission];
  const missionText = missionSummary(mission, level);
  const dayLabel = days[dayOffset].toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  const summary = `${dayLabel} · ${formatTime(time)} · ${missionText}`;

  const blocker = members.isPending
    ? 'Loading your team…'
    : count === 0
      ? 'Pick at least one person'
      : isTooSoon
        ? 'Pick a later time'
        : null;

  const chipWidth = daysWidth > 0 ? (daysWidth - DAY_GAP * (VISIBLE_DAYS - 1)) / VISIBLE_DAYS : 0;

  const openTimePicker = () => {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: time,
        mode: 'time',
        is24Hour: false,
        onValueChange: (_event, date) => setTime(date),
      });
    } else {
      setShowIosPicker((shown) => !shown);
    }
  };

  const togglePerson = (id: string) => {
    // Tapping someone while "Whole team" is on starts from everyone picked.
    const next = new Set(everyone ? team.map((member) => member.id) : pickedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
    setEveryone(false);
  };

  const pickPeople = () => {
    if (!everyone) return;
    // Start from everyone, so "Pick people" means "everyone except…" by default.
    setPicked(new Set(team.map((member) => member.id)));
    setEveryone(false);
  };

  const submit = async () => {
    if (blocker) return;
    setSaving(true);
    setError(null);
    try {
      await schedule.mutateAsync({
        ringAt,
        message: message.trim(),
        mission,
        missionLevel: level,
        userIds: everyone ? null : pickedIds,
      });
      router.back();
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const ctaDisabled = blocker !== null || saving;

  return (
    <Screen
      footer={
        <>
          {error ? (
            <AppText variant="caption" tone="danger" style={styles.center}>
              {error}
            </AppText>
          ) : null}
          <PressableScale
            accessibilityRole="button"
            accessibilityState={{ disabled: ctaDisabled, busy: saving }}
            accessibilityLabel={blocker ?? `Set alarm for ${peopleText(count)}. ${summary}`}
            disabled={ctaDisabled}
            onPress={() => void submit()}
            style={[styles.cta, blocker !== null && styles.ctaDisabled]}>
            {saving ? (
              <ActivityIndicator color={colors.onAccent} />
            ) : (
              <>
                <AppText style={styles.ctaTitle}>{blocker ?? `Set alarm for ${peopleText(count)}`}</AppText>
                <AppText style={styles.ctaSummary} numberOfLines={1}>
                  {summary}
                </AppText>
              </>
            )}
          </PressableScale>
        </>
      }>
      <View style={styles.content}>
        <View style={styles.header}>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Back to admin home"
            onPress={() => router.back()}
            style={[styles.back, CARD_CHIP]}>
            <Icon name="chevronLeft" size={20} color={colors.text} />
          </PressableScale>
          <AppText variant="title" accessibilityRole="header">
            Schedule a wake-up
          </AppText>
        </View>

        <View style={styles.whenRow}>
          <View style={styles.flex} onLayout={(event) => setDaysWidth(event.nativeEvent.layout.width)}>
            {chipWidth > 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                snapToInterval={chipWidth + DAY_GAP}
                decelerationRate="fast"
                contentContainerStyle={styles.days}
                style={styles.daysScroll}>
                {days.map((day, offset) => {
                  const selected = offset === dayOffset;
                  return (
                    <PressableScale
                      key={day.toISOString()}
                      accessibilityRole="radio"
                      accessibilityState={{ selected }}
                      accessibilityLabel={day.toLocaleDateString(undefined, {
                        weekday: 'long',
                        day: 'numeric',
                        month: 'long',
                      })}
                      onPress={() => setDayOffset(offset)}
                      style={[styles.day, { width: chipWidth }, selected ? PEACH_CHIP : CARD_CHIP]}>
                      <AppText style={[styles.dow, selected && styles.onPeach]}>
                        {day.toLocaleDateString(undefined, { weekday: 'short' }).toUpperCase()}
                      </AppText>
                      <AppText style={[styles.date, selected && styles.onPeach]}>{day.getDate()}</AppText>
                    </PressableScale>
                  );
                })}
              </ScrollView>
            ) : (
              <View style={styles.daysPlaceholder} />
            )}
          </View>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={`Time, ${formatTime(time)}`}
            accessibilityHint="Changes the time"
            onPress={openTimePicker}
            style={styles.timePill}>
            <AppText style={styles.timeText}>{clock}</AppText>
            {period ? <AppText style={styles.periodText}>{period}</AppText> : null}
          </PressableScale>
        </View>

        {Platform.OS === 'ios' && showIosPicker ? (
          <ClaySurface rounded={radius.lg} style={styles.iosPicker}>
            <DateTimePicker
              value={time}
              mode="time"
              display="spinner"
              themeVariant="light"
              textColor={colors.text}
              minuteInterval={5}
              onValueChange={(_event, date) => setTime(date)}
            />
          </ClaySurface>
        ) : null}

        <ClaySurface style={styles.whoCard}>
          <View style={styles.whoTop}>
            <AppText style={styles.overline}>WHO RINGS</AppText>
            <AppText style={styles.whoCount}>{members.isPending ? '' : peopleText(count)}</AppText>
          </View>
          <View style={styles.segments}>
            {[
              {
                label: 'Whole team',
                selected: everyone,
                onPress: () => setEveryone(true),
              },
              {
                label: 'Pick people',
                selected: !everyone,
                onPress: pickPeople,
              },
            ].map((option) => (
              <PressableScale
                key={option.label}
                accessibilityRole="radio"
                accessibilityState={{ selected: option.selected }}
                onPress={option.onPress}
                style={[styles.segment, option.selected && PEACH_CHIP]}>
                <AppText style={[styles.segmentText, option.selected && styles.onPeach]}>{option.label}</AppText>
              </PressableScale>
            ))}
          </View>
          {members.isPending ? (
            <InlineLoading />
          ) : members.isError ? (
            <InlineError error={members.error} onRetry={() => void members.refetch()} />
          ) : (
            <View style={styles.people}>
              {team.map((member) => {
                const on = everyone || picked.has(member.id);
                const name = member.id === profile.id ? `${member.display_name} (you)` : member.display_name;
                return (
                  <PressableScale
                    key={member.id}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    accessibilityLabel={name}
                    onPress={() => togglePerson(member.id)}
                    style={[styles.person, on ? PEACH_CHIP : INSET_CHIP]}>
                    <Avatar name={member.display_name} size={30} />
                    <AppText style={[styles.personName, on && styles.onPeach]} numberOfLines={1}>
                      {name}
                    </AppText>
                  </PressableScale>
                );
              })}
            </View>
          )}
        </ClaySurface>

        <AppText style={[styles.overline, styles.sectionLabel]}>MISSION TO STOP THE ALARM</AppText>
        <View style={styles.missions}>
          {ACTIVE_MISSIONS.map((option) => {
            const selected = option === mission;
            return (
              <PressableScale
                key={option}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                accessibilityLabel={`${MISSIONS[option].label} mission`}
                onPress={() => setMission(option)}
                style={[styles.mission, selected ? clayStyle(MISSION_TINTS[option], 'sm') : CARD_CHIP]}>
                <Icon name={MISSIONS[option].icon} size={26} color={colors.onClay} />
                <AppText style={styles.missionLabel}>{MISSIONS[option].label}</AppText>
              </PressableScale>
            );
          })}
        </View>

        <View style={styles.segments}>
          {MISSION_LEVELS.map((option) => {
            const selected = option.value === level;
            return (
              <PressableScale
                key={option.value}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                accessibilityLabel={`${option.label}, ${info.amount(option.value)}`}
                onPress={() => setLevel(option.value)}
                style={[styles.segment, selected && PEACH_CHIP]}>
                <AppText style={[styles.levelText, selected && styles.onPeach]} numberOfLines={1}>
                  {option.label} · {info.amount(option.value)}
                </AppText>
              </PressableScale>
            );
          })}
        </View>
        {mission === 'photo' ? (
          <AppText variant="caption" tone="muted" style={styles.note}>
            Each person saves their own spot first. Anyone without one gets a shake mission.
          </AppText>
        ) : info.needsNative ? (
          <AppText variant="caption" tone="muted" style={styles.note}>
            Needs the Android app. iPhones get a shake mission instead.
          </AppText>
        ) : null}

        <TextField
          label="Message on the alarm screen"
          value={message}
          onChangeText={setMessage}
          placeholder="e.g. Ground at 6:30. Bring your kit."
          maxLength={MESSAGE_MAX_LENGTH}
          hint={message.length > 0 ? `${message.length}/${MESSAGE_MAX_LENGTH}` : undefined}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: spacing.md,
    marginHorizontal: -spacing.xs,
  },
  flex: {
    flex: 1,
  },
  center: {
    textAlign: 'center',
  },
  onPeach: {
    color: colors.onAccent,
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
  whenRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + spacing.xxs,
  },
  daysScroll: {
    // Room for the chips' shadows, which a ScrollView would clip.
    marginVertical: -spacing.md,
    marginHorizontal: -spacing.xs,
  },
  days: {
    gap: DAY_GAP,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xs,
  },
  daysPlaceholder: {
    height: 56,
  },
  day: {
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.chip,
  },
  dow: {
    fontFamily: fonts.bold,
    fontSize: 11,
    color: colors.text,
  },
  date: {
    fontFamily: fonts.bold,
    fontSize: 18,
    lineHeight: 22,
    color: colors.text,
  },
  timePill: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'baseline',
    alignSelf: 'stretch',
    gap: spacing.xs,
    paddingHorizontal: spacing.md + spacing.xxs,
    paddingTop: spacing.md,
    borderRadius: radius.chip,
    backgroundColor: clay.peach,
    boxShadow: clayShadow('peach', 'sm'),
  },
  timeText: {
    fontFamily: fonts.display,
    fontSize: 28,
    lineHeight: 32,
    color: colors.onAccent,
    fontVariant: ['tabular-nums'],
  },
  periodText: {
    fontFamily: fonts.bold,
    fontSize: 13,
    color: colors.onAccent,
  },
  iosPicker: {
    alignItems: 'center',
  },
  whoCard: {
    gap: spacing.sm + spacing.xxs,
    padding: spacing.md + spacing.xxs,
  },
  whoTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  overline: {
    fontFamily: fonts.bold,
    fontSize: 12,
    letterSpacing: 1.3,
    color: colors.textMuted,
  },
  sectionLabel: {
    paddingHorizontal: spacing.xs + spacing.xxs,
    paddingTop: spacing.xxs,
  },
  whoCount: {
    fontFamily: fonts.bold,
    fontSize: 13,
    color: colors.accent,
  },
  segments: {
    flexDirection: 'row',
    gap: DAY_GAP,
    padding: 5,
    borderRadius: radius.chip,
    backgroundColor: colors.surfaceRaised,
    boxShadow: insetShadow,
  },
  segment: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
    borderRadius: 15,
  },
  segmentText: {
    fontFamily: fonts.bold,
    fontSize: 14,
    color: colors.text,
  },
  levelText: {
    fontFamily: fonts.bold,
    fontSize: 13,
    color: colors.text,
  },
  people: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  person: {
    maxWidth: '100%',
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + spacing.xxs,
    paddingLeft: 5,
    paddingRight: spacing.md,
    borderRadius: 20,
  },
  personName: {
    flexShrink: 1,
    fontFamily: fonts.bold,
    fontSize: 13,
    color: colors.text,
  },
  missions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  mission: {
    // Three per row: (100% - 2 gaps) / 3.
    width: '30%',
    flexGrow: 1,
    maxWidth: '32%',
    height: 78,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs + spacing.xxs,
    borderRadius: 24,
  },
  missionLabel: {
    fontFamily: fonts.bold,
    fontSize: 13,
    color: colors.onClay,
  },
  note: {
    paddingHorizontal: spacing.xs + spacing.xxs,
  },
  cta: {
    height: 68,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xxs,
    paddingHorizontal: spacing.xl,
    borderRadius: 34,
    backgroundColor: clay.peach,
    boxShadow: clayShadow('peach'),
  },
  ctaDisabled: {
    opacity: 0.55,
    boxShadow: 'none',
  },
  ctaTitle: {
    fontFamily: fonts.display,
    fontSize: 20,
    color: colors.onAccent,
  },
  ctaSummary: {
    fontFamily: fonts.bold,
    fontSize: 12,
    color: colors.onAccent,
  },
});
