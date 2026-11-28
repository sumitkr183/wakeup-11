import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { useState } from 'react';
import { Platform, StyleSheet, Switch, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ClaySurface, clayStyle } from '@/components/ui/clay-surface';
import { Icon, type IconName } from '@/components/ui/icon';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Screen } from '@/components/ui/screen';
import { Section } from '@/components/ui/section';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { InlineError, InlineLoading } from '@/components/ui/status-view';
import { TextField } from '@/components/ui/text-field';
import { clay, colors, fonts, MIN_TOUCH_TARGET, radius, spacing } from '@/constants/theme';
import { useProfile } from '@/features/auth/session-provider';
import { useCreateMatch, type CaptainChoice } from '@/features/cricket/api';
import { ChipGrid, GridCell, GuestEditor, PersonChip, ScreenTitle } from '@/features/cricket/components';
import { firstName } from '@/features/cricket/match-helpers';
import { replaceMatchStep } from '@/features/cricket/navigation';
import { useTeamMembers } from '@/features/team/api';
import { useNow } from '@/hooks/use-now';
import { getErrorMessage } from '@/lib/errors';
import { formatDay, formatTime } from '@/lib/format';

/** Overs presets; any other count is set with the stepper and leaves no preset selected. */
const PRESETS: { value: string; label: string }[] = [
  { value: '6', label: 'T6' },
  { value: '10', label: 'T10' },
  { value: '20', label: 'T20' },
];
const MIN_OVERS = 1;
const MAX_OVERS = 50;

type Slot = 'A' | 'B';

const SLOT_LABEL: Record<Slot, string> = { A: 'Captain 1', B: 'Captain 2' };

/** Rough length: about 4.5 minutes an over for both sides, plus a 15-minute break. */
function durationText(overs: number): string {
  const minutes = Math.round(overs * 2 * 4.5 + 15);
  return minutes >= 60 ? `about ${Math.floor(minutes / 60)} h ${minutes % 60} m` : `about ${minutes} min`;
}

export default function CreateMatchScreen() {
  const profile = useProfile();
  const members = useTeamMembers(profile.team_id);
  const create = useCreateMatch();
  const headerHeight = useHeaderHeight();
  const now = useNow();

  const [name, setName] = useState('');
  // Until the admin picks a date or time, the start follows the clock.
  const [pickedStart, setStartsAt] = useState<Date | null>(null);
  const startsAt = pickedStart ?? now;
  const [overs, setOvers] = useState(10);
  const [lastManStands, setLastManStands] = useState(true);
  const [captains, setCaptains] = useState<Record<Slot, string | null>>({ A: null, B: null });
  const [slot, setSlot] = useState<Slot>('A');
  const [iosPicker, setIosPicker] = useState<'date' | 'time' | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Local ids only; the server gives each guest a real id when the match is created.
  const [guests, setGuests] = useState<{ id: string; name: string }[]>([]);
  const [guestError, setGuestError] = useState<string | null>(null);

  const team = members.data ?? [];
  // Teammates and guests, in one list: anyone can be a captain.
  const people = [
    ...team.map((m) => ({ id: m.id, name: m.display_name, isGuest: false })),
    ...guests.map((g) => ({ id: g.id, name: g.name, isGuest: true })),
  ];
  const nameOf = (id: string | null) => people.find((p) => p.id === id)?.name ?? null;
  const trimmed = name.trim();
  const missingCaptains = (captains.A ? 0 : 1) + (captains.B ? 0 : 1);
  const blocker =
    members.isSuccess && team.length + guests.length < 4
      ? `Add ${4 - team.length - guests.length} more player${4 - team.length - guests.length === 1 ? '' : 's'} (4 needed)`
      : trimmed.length < 2
        ? 'Give the match a name'
        : missingCaptains > 0
          ? `Choose ${missingCaptains} more captain${missingCaptains === 1 ? '' : 's'}`
          : startsAt.getTime() < now.getTime() - 60 * 60_000
            ? 'Pick a start time that isn’t in the past'
            : null;

  const pickCaptain = (id: string) => {
    const next = { ...captains, [slot]: id };
    setCaptains(next);
    // Move on to the other slot if it is still empty.
    const other: Slot = slot === 'A' ? 'B' : 'A';
    if (!next[other]) setSlot(other);
  };

  /** Tapping a chosen captain frees their slot; tapping an empty slot makes it the one to fill. */
  const pressSlot = (key: Slot) => {
    if (captains[key]) setCaptains({ ...captains, [key]: null });
    setSlot(key);
  };

  const addGuest = (guestName: string) => {
    const key = guestName.toLowerCase();
    const taken = [...team.map((m) => m.display_name), ...guests.map((g) => g.name)].some(
      (existing) => existing.trim().toLowerCase() === key,
    );
    if (taken) {
      setGuestError(`${guestName} is already playing. Add a surname or initial to tell them apart.`);
      return false;
    }
    if (guests.length >= 30) {
      setGuestError('A match can have up to 30 guests.');
      return false;
    }
    setGuestError(null);
    setGuests([...guests, { id: `guest:${Date.now()}-${guests.length}`, name: guestName }]);
    return true;
  };

  const removeGuest = (id: string) => {
    setGuestError(null);
    setGuests(guests.filter((guest) => guest.id !== id));
    // A removed guest can't stay captain.
    if (captains.A === id || captains.B === id) {
      const key: Slot = captains.A === id ? 'A' : 'B';
      setCaptains({ ...captains, [key]: null });
      setSlot(key);
    }
  };

  /** Teammates go by id; guests by their place in the list, since they get ids on the server. */
  const captainChoice = (id: string): CaptainChoice => {
    const guestIndex = guests.findIndex((guest) => guest.id === id);
    return guestIndex >= 0 ? { guestIndex } : { memberId: id };
  };

  const openPicker = (mode: 'date' | 'time') => {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: startsAt,
        mode,
        is24Hour: false,
        minimumDate: mode === 'date' ? now : undefined,
        onValueChange: (_event, date) => setStartsAt(date),
      });
    } else {
      setIosPicker((open) => (open === mode ? null : mode));
    }
  };

  const submit = async () => {
    if (blocker || !captains.A || !captains.B) return;
    setError(null);
    try {
      const id = await create.create({
        name: trimmed,
        startsAt,
        overs,
        lastManStands,
        captainA: captainChoice(captains.A),
        captainB: captainChoice(captains.B),
        guestNames: guests.map((guest) => guest.name),
      });
      replaceMatchStep(id, 'pick-toss');
    } catch (caught) {
      setError(getErrorMessage(caught));
    }
  };

  // Captains already appear in their slots, so the grid lists only everyone else.
  const bench = people.filter((person) => person.id !== captains.A && person.id !== captains.B);
  const guestCaptain = [captains.A, captains.B].some((id) => id !== null && id.startsWith('guest:'));

  return (
    <Screen
      edges={['bottom']}
      keyboardOffset={headerHeight}
      footer={
        <>
          {error ? (
            <AppText variant="caption" tone="danger" style={styles.center}>
              {error}
            </AppText>
          ) : null}
          <Button
            title={blocker ?? 'Next: toss for first pick'}
            icon={blocker ? undefined : 'arrowRight'}
            disabled={blocker !== null}
            loading={create.isPending}
            onPress={() => void submit()}
          />
        </>
      }>
      <ScreenTitle title="New match" subtitle="Step 1 of 3 · details and captains" />

      <Section title="Details">
        <Card style={styles.card}>
          <TextField
            label="Match name"
            labelTone="default"
            value={name}
            onChangeText={setName}
            placeholder="Sunday Showdown"
            maxLength={60}
            autoCapitalize="words"
            returnKeyType="done"
          />
          <View style={styles.row}>
            <PickerButton
              icon="calendar"
              label="Date"
              value={formatDay(startsAt)}
              active={iosPicker === 'date'}
              onPress={() => openPicker('date')}
            />
            <PickerButton
              icon="clock"
              label="Start time"
              value={formatTime(startsAt)}
              active={iosPicker === 'time'}
              onPress={() => openPicker('time')}
            />
          </View>
          {Platform.OS === 'ios' && iosPicker ? (
            <ClaySurface variant="inset" rounded={radius.lg}>
              <DateTimePicker
                value={startsAt}
                mode={iosPicker}
                display="spinner"
                themeVariant="light"
                textColor={colors.text}
                minuteInterval={5}
                minimumDate={iosPicker === 'date' ? now : undefined}
                onValueChange={(_event, date) => setStartsAt(date)}
              />
            </ClaySurface>
          ) : null}
        </Card>
      </Section>

      <Section title="Format">
        <Card style={styles.card}>
          <SegmentedControl options={PRESETS} value={String(overs)} onChange={(value) => setOvers(Number(value))} />
          <View style={styles.row}>
            <View style={styles.flex}>
              <AppText variant="label">Overs per side</AppText>
              <AppText variant="caption" tone="muted">
                {overs * 6} balls · {durationText(overs)}
              </AppText>
            </View>
            <StepButton
              label="−"
              accessibilityLabel="Fewer overs"
              disabled={overs <= MIN_OVERS}
              onPress={() => setOvers(Math.max(MIN_OVERS, overs - 1))}
            />
            <AppText style={styles.oversValue} accessibilityLiveRegion="polite" accessibilityLabel={`${overs} overs`}>
              {overs}
            </AppText>
            <StepButton
              label="+"
              accessibilityLabel="More overs"
              disabled={overs >= MAX_OVERS}
              onPress={() => setOvers(Math.min(MAX_OVERS, overs + 1))}
            />
          </View>

          <View style={styles.divider} />

          <View style={styles.row}>
            <View style={styles.flex}>
              <AppText variant="label">Last man stands</AppText>
              <AppText variant="caption" tone="muted">
                The last batter can bat on alone.
              </AppText>
            </View>
            <Switch
              value={lastManStands}
              onValueChange={setLastManStands}
              trackColor={{ true: clay.mint, false: colors.surfacePressed }}
              thumbColor={clay.card}
              accessibilityLabel="Last man stands"
            />
          </View>
        </Card>
      </Section>

      <Section title="Guest players" count={guests.length > 0 ? guests.length : undefined}>
        <Card style={styles.card}>
          <AppText variant="caption" tone="muted">
            Friends who aren’t on the app can play this match. They join the draft with everyone else.
          </AppText>
          <GuestEditor
            guests={guests}
            onAdd={addGuest}
            onRemove={removeGuest}
          />
          {guestError ? (
            <AppText variant="caption" tone="danger">
              {guestError}
            </AppText>
          ) : null}
        </Card>
      </Section>

      <Section title="Captains">
        <Card style={styles.card}>
          <View style={styles.row}>
            <CaptainSlot
              label={SLOT_LABEL.A}
              name={nameOf(captains.A)}
              clayColor="peach"
              active={slot === 'A' && !captains.A}
              onPress={() => pressSlot('A')}
            />
            <AppText variant="label" tone="muted">
              vs
            </AppText>
            <CaptainSlot
              label={SLOT_LABEL.B}
              name={nameOf(captains.B)}
              clayColor="sky"
              active={slot === 'B' && !captains.B}
              onPress={() => pressSlot('B')}
            />
          </View>

          <AppText variant="caption" tone="muted" style={styles.center} accessibilityLiveRegion="polite">
            {missingCaptains === 0
              ? 'Next they toss a coin, then take turns picking the rest. Tap a captain to change.'
              : `Choose ${SLOT_LABEL[slot]} from the players below.`}
          </AppText>
          {guestCaptain ? (
            <AppText variant="caption" tone="accent" style={styles.center}>
              A guest captain isn’t on the app, so you’ll make their picks and toss calls.
            </AppText>
          ) : null}

          {missingCaptains === 0 ? null : members.isPending ? (
            <InlineLoading />
          ) : members.isError ? (
            <InlineError error={members.error} onRetry={() => void members.refetch()} />
          ) : (
            <ChipGrid>
              {bench.map((person) => (
                <GridCell key={person.id}>
                  <PersonChip
                    name={person.name}
                    detail={person.isGuest ? 'Guest' : undefined}
                    onPress={() => pickCaptain(person.id)}
                    accessibilityLabel={`Make ${person.name} ${SLOT_LABEL[slot]}`}
                  />
                </GridCell>
              ))}
            </ChipGrid>
          )}
        </Card>
      </Section>
    </Screen>
  );
}

function CaptainSlot({
  label,
  name,
  clayColor,
  active,
  onPress,
}: {
  label: string;
  name: string | null;
  clayColor: 'peach' | 'sky';
  active: boolean;
  onPress: () => void;
}) {
  const onColor = name && clayColor === 'peach' ? styles.onPeach : null;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={name ? `${label}: ${name}. Tap to change` : `${label}: not chosen`}
      onPress={onPress}
      style={[styles.slot, name ? clayStyle(clayColor, 'sm') : clayStyle('inset'), active && styles.activeSlot]}>
      {name ? (
        <View style={styles.slotClear}>
          <Icon name="cancel" size={18} color={clayColor === 'peach' ? colors.onAccent : colors.onClay} />
        </View>
      ) : null}
      <Avatar name={name ?? '?'} size={44} />
      <AppText variant="caption" tone={name ? 'default' : 'muted'} style={[styles.slotLabel, onColor]}>
        {label.toUpperCase()}
      </AppText>
      <AppText variant="label" numberOfLines={1} tone={name ? 'default' : 'muted'} style={onColor}>
        {name ? firstName(name) : active ? 'Pick below' : 'Tap to choose'}
      </AppText>
    </PressableScale>
  );
}

function PickerButton({
  icon,
  label,
  value,
  active,
  onPress,
}: {
  icon: IconName;
  label: string;
  value: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityState={{ expanded: active }}
      accessibilityLabel={`${label}, ${value}. Change`}
      onPress={onPress}
      style={[styles.picker, clayStyle('inset'), active && styles.pickerActive]}>
      <Icon name={icon} size={18} color={colors.accent} />
      <View style={styles.flex}>
        <AppText variant="caption" tone="muted">
          {label}
        </AppText>
        <AppText variant="label" numberOfLines={1}>
          {value}
        </AppText>
      </View>
    </PressableScale>
  );
}

function StepButton({
  label,
  accessibilityLabel,
  disabled,
  onPress,
}: {
  label: string;
  accessibilityLabel: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.stepButton, clayStyle('card', 'sm'), disabled && styles.disabled]}>
      <AppText style={styles.stepText}>{label}</AppText>
    </PressableScale>
  );
}

const STEP_SIZE = MIN_TOUCH_TARGET - spacing.xs;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  onPeach: { color: colors.onAccent },
  disabled: { opacity: 0.4 },
  card: { gap: spacing.lg },
  row: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  divider: { height: 1, backgroundColor: colors.border },
  picker: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: MIN_TOUCH_TARGET + spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  pickerActive: { borderColor: colors.accentBorder },
  stepButton: {
    width: STEP_SIZE,
    height: STEP_SIZE,
    borderRadius: STEP_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepText: { fontFamily: fonts.display, fontSize: 22, color: colors.text },
  oversValue: { fontFamily: fonts.display, fontSize: 26, minWidth: 34, textAlign: 'center', color: colors.text },
  slot: {
    flex: 1,
    alignItems: 'center',
    gap: spacing.xxs,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  activeSlot: { borderColor: colors.accentBorder, borderStyle: 'dashed' },
  slotLabel: { fontFamily: fonts.bold, letterSpacing: 1, marginTop: spacing.xs },
  slotClear: { position: 'absolute', top: spacing.xs + spacing.xxs, right: spacing.xs + spacing.xxs, opacity: 0.7 },
});
