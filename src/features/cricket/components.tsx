import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Avatar } from '@/components/ui/avatar';
import { ClaySurface, clayStyle } from '@/components/ui/clay-surface';
import { Icon } from '@/components/ui/icon';
import { PressableScale } from '@/components/ui/pressable-scale';
import { TextField } from '@/components/ui/text-field';
import { clay, colors, fonts, insetShadow, MIN_TOUCH_TARGET, radius, spacing, type ClayColor } from '@/constants/theme';
import type { CricketPlayerSide } from '@/lib/database.types';

import type { BallMark } from './scoring-engine';

/** Team A is peach, team B sky, the common player white (as in the design). */
export const SIDE_CLAY: Record<CricketPlayerSide, ClayColor> = { A: 'peach', B: 'sky', C: 'card' };

const BALL_COLORS: Record<BallMark['tone'], { bg: string; fg: string }> = {
  dot: { bg: clay.card, fg: colors.text },
  run: { bg: clay.card, fg: colors.text },
  boundary: { bg: clay.peach, fg: colors.onAccent },
  wicket: { bg: '#C2304F', fg: '#FFFFFF' },
  extra: { bg: clay.lilac, fg: colors.text },
};

/** The balls of the current over, e.g. 1 · 4 · W · Wd. */
export function OverBalls({ balls }: { balls: readonly BallMark[] }) {
  if (balls.length === 0) {
    return (
      <View style={[styles.ball, { backgroundColor: clay.card }]}>
        <AppText style={styles.ballText}>•</AppText>
      </View>
    );
  }
  return (
    <View style={styles.balls} accessibilityLabel={`This over: ${balls.map((b) => b.label).join(', ')}`}>
      {balls.map((ball, index) => {
        const { bg, fg } = BALL_COLORS[ball.tone];
        return (
          <View key={index} style={[styles.ball, { backgroundColor: bg }]}>
            <AppText style={[styles.ballText, { color: fg }]}>{ball.label}</AppText>
          </View>
        );
      })}
    </View>
  );
}

type PersonChipProps = {
  name: string;
  /** Under the name, e.g. "Captain" or "back 12*". */
  detail?: string;
  selected?: boolean;
  selectedClay?: ClayColor;
  disabled?: boolean;
  onPress?: () => void;
  accessibilityLabel?: string;
  /** Shown at the end of the chip, e.g. a "+" when the chip adds the person. */
  trailing?: ReactNode;
};

/** A teammate as a tappable chip: avatar, name and an optional detail line. */
export function PersonChip({
  name,
  detail,
  selected = false,
  selectedClay = 'peach',
  disabled,
  onPress,
  accessibilityLabel,
  trailing,
}: PersonChipProps) {
  const content = (
    <>
      <Avatar name={name} size={34} />
      <View style={styles.flex}>
        <AppText variant="label" numberOfLines={1} style={selected && selectedClay === 'peach' ? styles.onPeach : null}>
          {name}
        </AppText>
        {detail ? (
          <AppText variant="caption" tone="muted" numberOfLines={1}>
            {detail}
          </AppText>
        ) : null}
      </View>
      {selected ? <Icon name="check" size={18} color={colors.onClay} /> : trailing}
    </>
  );
  if (!onPress) {
    return <ClaySurface variant={selected ? selectedClay : 'card'} elevation="sm" rounded={radius.md} style={styles.chip}>{content}</ClaySurface>;
  }
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      onPress={onPress}
      style={[styles.chip, { borderRadius: radius.md }, clayStyle(selected ? selectedClay : 'card', 'sm'), disabled && styles.disabled]}>
      {content}
    </PressableScale>
  );
}

/** Two-column grid for person chips. */
export function ChipGrid({ children }: { children: ReactNode }) {
  return <View style={styles.grid}>{children}</View>;
}

export function GridCell({ children }: { children: ReactNode }) {
  return <View style={styles.cell}>{children}</View>;
}

/** "Team Rohan vs Team Arjun" with the two captains' avatars. */
export function VersusHeader({
  left,
  right,
  leftDetail,
  rightDetail,
  highlight,
}: {
  left: string;
  right: string;
  leftDetail?: string;
  rightDetail?: string;
  /** Which side to raise, e.g. the toss winner. */
  highlight?: 'A' | 'B' | null;
}) {
  return (
    <View style={styles.versus}>
      <VersusSide name={left} detail={leftDetail} clayColor={highlight === 'A' ? 'mint' : 'peach'} />
      <AppText variant="label" tone="muted">
        vs
      </AppText>
      <VersusSide name={right} detail={rightDetail} clayColor={highlight === 'B' ? 'mint' : 'sky'} />
    </View>
  );
}

function VersusSide({ name, detail, clayColor }: { name: string; detail?: string; clayColor: ClayColor }) {
  return (
    <ClaySurface variant={clayColor} rounded={radius.lg} style={styles.versusSide}>
      <Avatar name={name.replace(/^(Team|Capt\.)\s+/, '')} size={44} />
      <AppText variant="label" numberOfLines={1} style={clayColor === 'peach' ? styles.onPeach : null}>
        {name}
      </AppText>
      {detail ? (
        <AppText variant="caption" numberOfLines={1} style={clayColor === 'peach' ? styles.onPeach : styles.onClay}>
          {detail}
        </AppText>
      ) : null}
    </ClaySurface>
  );
}

/** Title + subtitle at the top of a cricket screen (the native header shows the back button). */
export function ScreenTitle({ title, subtitle, badge }: { title: string; subtitle?: string; badge?: string }) {
  return (
    <View style={styles.titleBlock}>
      <View style={styles.titleRow}>
        <AppText variant="title" accessibilityRole="header" style={styles.flex}>
          {title}
        </AppText>
        {badge ? (
          <ClaySurface variant="lilac" elevation="sm" rounded={radius.pill} style={styles.badge}>
            <AppText variant="caption" style={styles.badgeText}>
              {badge}
            </AppText>
          </ClaySurface>
        ) : null}
      </View>
      {subtitle ? (
        <AppText variant="label" tone="muted">
          {subtitle}
        </AppText>
      ) : null}
    </View>
  );
}

type GuestEditorProps = {
  guests: readonly { id: string; name: string }[];
  /** Resolve true when the guest was added, so the field clears. */
  onAdd: (name: string) => boolean | Promise<boolean>;
  onRemove: (id: string) => void;
  /** Guests already on a team show without the remove button. */
  canRemove?: (id: string) => boolean;
  busy?: boolean;
};

/** Name field + list of guests: people playing this match who aren't on the app. */
export function GuestEditor({ guests, onAdd, onRemove, canRemove = () => true, busy = false }: GuestEditorProps) {
  const [draft, setDraft] = useState('');
  const name = draft.trim().replace(/\s+/g, ' ');
  const valid = name.length >= 1 && name.length <= 40;

  const add = async () => {
    if (!valid || busy) return;
    if (await onAdd(name)) setDraft('');
  };

  return (
    <View style={styles.guestEditor}>
      <View style={styles.guestInputRow}>
        <View style={styles.flex}>
          <TextField
            label="Guest name"
            labelTone="default"
            value={draft}
            onChangeText={setDraft}
            placeholder="e.g. Ravi"
            maxLength={40}
            autoCapitalize="words"
            returnKeyType="done"
            submitBehavior="submit"
            onSubmitEditing={() => void add()}
          />
        </View>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={valid ? `Add ${name}` : 'Add guest'}
          accessibilityState={{ disabled: !valid || busy }}
          disabled={!valid || busy}
          onPress={() => void add()}
          style={[styles.guestAdd, clayStyle(valid ? 'peach' : 'inset', 'sm')]}>
          <Icon name="plus" size={22} color={valid ? colors.onAccent : colors.textMuted} />
        </PressableScale>
      </View>
      {guests.length > 0 ? (
        <View style={styles.guestList}>
          {guests.map((guest) => {
            const removable = canRemove(guest.id);
            return (
              <View key={guest.id} style={[styles.guestChip, clayStyle('yellow', 'sm')]}>
                <Avatar name={guest.name} size={26} />
                <AppText variant="label" numberOfLines={1} style={[styles.onClay, styles.guestName]}>
                  {guest.name}
                </AppText>
                {removable ? (
                  <PressableScale
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${guest.name}`}
                    disabled={busy}
                    hitSlop={8}
                    onPress={() => onRemove(guest.id)}
                    style={styles.guestRemove}>
                    <Icon name="cancel" size={18} color={colors.onClay} />
                  </PressableScale>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

/** A quiet line of help text in a pressed-in well. */
export function Note({ children, icon = 'message' }: { children: ReactNode; icon?: 'message' | 'lock' | 'clock' | 'warning' }) {
  return (
    <View style={styles.note}>
      <Icon name={icon} size={16} color={colors.textMuted} />
      <AppText variant="caption" tone="muted" style={styles.flex}>
        {children}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  balls: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs + spacing.xxs },
  ball: {
    minWidth: 28,
    height: 28,
    paddingHorizontal: spacing.xs,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ballText: { fontFamily: fonts.bold, fontSize: 11, color: colors.text },
  chip: {
    minHeight: MIN_TOUCH_TARGET + spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.sm + spacing.xs,
    paddingVertical: spacing.sm,
  },
  disabled: { opacity: 0.55 },
  onPeach: { color: colors.onAccent },
  onClay: { color: colors.onClay },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -spacing.xs - 1 },
  cell: { width: '50%', padding: spacing.xs + 1 },
  versus: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  versusSide: { flex: 1, alignItems: 'center', gap: spacing.xs, padding: spacing.md },
  titleBlock: { gap: spacing.xs },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  badge: { paddingHorizontal: spacing.sm + spacing.xs, paddingVertical: spacing.xs },
  badgeText: { fontFamily: fonts.bold, color: colors.onClay, letterSpacing: 1 },
  guestEditor: { gap: spacing.md },
  guestInputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  guestAdd: {
    width: MIN_TOUCH_TARGET + spacing.xs,
    height: MIN_TOUCH_TARGET + spacing.xs,
    borderRadius: radius.input,
    alignItems: 'center',
    justifyContent: 'center',
  },
  guestList: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  guestChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + spacing.xxs,
    maxWidth: '100%',
    paddingLeft: spacing.xs + spacing.xxs,
    paddingRight: spacing.sm,
    paddingVertical: spacing.xs + spacing.xxs,
    borderRadius: radius.pill,
  },
  guestName: { flexShrink: 1 },
  guestRemove: { marginLeft: spacing.xxs, opacity: 0.75 },
  note: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'flex-start',
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceRaised,
    boxShadow: insetShadow,
  },
});
