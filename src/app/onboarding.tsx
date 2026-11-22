import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Screen } from '@/components/ui/screen';
import { TextField } from '@/components/ui/text-field';
import { colors, fonts, radius, spacing } from '@/constants/theme';
import { markSetupNeeded } from '@/features/onboarding/setup-flag';
import { Welcome } from '@/features/onboarding/welcome';
import { useOnboarding } from '@/features/team/api';
import { getErrorMessage } from '@/lib/errors';

type Mode = 'join' | 'create';

// Same rule as private.normalize_phone on the server.
const PHONE_PATTERN = /^\+?[0-9]{7,15}$/;
const normalizePhone = (value: string) => value.replace(/[\s().-]/g, '');

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return parts
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
}

export default function OnboardingScreen() {
  const [step, setStep] = useState<'welcome' | 'signUp'>('welcome');
  if (step === 'welcome') return <Welcome onDone={() => setStep('signUp')} />;
  return <SignUp onBack={() => setStep('welcome')} />;
}

/** Step 1 of 2. Step 2 (alarm permissions) opens once they land in the app. */
function SignUp({ onBack }: { onBack: () => void }) {
  const { createTeam, joinTeam } = useOnboarding();

  const [mode, setMode] = useState<Mode>('join');
  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [teamName, setTeamName] = useState('');

  const mutation = mode === 'join' ? joinTeam : createTeam;
  const name = displayName.trim();
  const normalizedPhone = normalizePhone(phone);
  const canSubmit =
    name.length > 0 &&
    PHONE_PATTERN.test(normalizedPhone) &&
    (mode === 'join' ? inviteCode.trim().length >= 6 : teamName.trim().length >= 2);

  const submit = () => {
    if (!canSubmit) return;
    // Set before the request: on success the session guard swaps this screen out at once.
    markSetupNeeded();
    if (mode === 'join') {
      joinTeam.mutate({ inviteCode, displayName: name, phone: normalizedPhone });
    } else {
      createTeam.mutate({ teamName: teamName.trim(), displayName: name, phone: normalizedPhone });
    }
  };

  const switchMode = (next: Mode) => {
    joinTeam.reset();
    createTeam.reset();
    setMode(next);
  };

  const missing = !name
    ? 'Enter your name to continue'
    : !PHONE_PATTERN.test(normalizedPhone)
      ? 'Enter your phone number to continue'
      : mode === 'join'
        ? 'Enter the invite code to continue'
        : 'Name your group to continue';

  return (
    <Screen
      footer={
        canSubmit ? (
          <Button
            title={mode === 'join' ? 'Join & continue' : 'Create & continue'}
            loading={mutation.isPending}
            onPress={submit}
          />
        ) : (
          <View style={styles.waiting}>
            <AppText variant="label" tone="muted">
              {missing}
            </AppText>
          </View>
        )
      }>
      <View style={styles.progressRow}>
        <PressableScale accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={styles.back}>
          <Icon name="chevronLeft" size={20} color={colors.text} />
        </PressableScale>
        <View style={styles.progress}>
          <View style={[styles.progressStep, styles.progressDone]} />
          <View style={styles.progressStep} />
        </View>
        <AppText variant="label" tone="muted">
          1 of 2
        </AppText>
      </View>

      <View style={styles.hello}>
        <View style={styles.avatar}>
          <AppText style={styles.avatarText}>{initials(displayName)}</AppText>
        </View>
        <View style={styles.flex}>
          <AppText variant="largeTitle" accessibilityRole="header" numberOfLines={1}>
            {name ? `Hi, ${name.split(/\s+/)[0]}` : 'Hi there'}
          </AppText>
          <AppText variant="caption" tone="muted">
            This is how your team will see you.
          </AppText>
        </View>
      </View>

      <TextField
        label="Your name"
        icon="person"
        value={displayName}
        onChangeText={setDisplayName}
        placeholder="e.g. Aman"
        autoComplete="name"
        textContentType="name"
        maxLength={40}
      />

      <TextField
        label="Phone number"
        icon="phone"
        value={phone}
        onChangeText={setPhone}
        placeholder="e.g. +91 98765 43210"
        hint="Your team can see it, so the admin can call if you sleep through."
        keyboardType="phone-pad"
        autoComplete="tel"
        textContentType="telephoneNumber"
        maxLength={20}
      />

      <View style={styles.groupCard}>
        <View style={styles.toggle} accessibilityRole="tablist">
          {(['join', 'create'] as const).map((option) => {
            const selected = option === mode;
            return (
              <PressableScale
                key={option}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                onPress={() => switchMode(option)}
                style={[styles.toggleOption, selected && styles.toggleSelected]}>
                <AppText variant="label" tone={selected ? 'onAccent' : 'default'} style={styles.toggleText}>
                  {option === 'join' ? 'Join a group' : 'Start a group'}
                </AppText>
              </PressableScale>
            );
          })}
        </View>

        {mode === 'join' ? (
          <TextField
            label="Invite code"
            icon="key"
            value={inviteCode}
            onChangeText={(text) => setInviteCode(text.toUpperCase())}
            placeholder="e.g. K7M2QX"
            hint="Ask your admin for it."
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={12}
            returnKeyType="done"
            onSubmitEditing={submit}
            style={styles.code}
            error={mutation.error ? getErrorMessage(mutation.error) : null}
          />
        ) : (
          <TextField
            label="Group name"
            icon="people"
            value={teamName}
            onChangeText={setTeamName}
            placeholder="e.g. Hostel Gang"
            hint="You’ll be the admin and get an invite code to share."
            maxLength={60}
            returnKeyType="done"
            onSubmitEditing={submit}
            error={mutation.error ? getErrorMessage(mutation.error) : null}
          />
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  back: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
    backgroundColor: colors.surface,
  },
  progress: {
    flex: 1,
    flexDirection: 'row',
    gap: spacing.xs + 2,
  },
  progressStep: {
    flex: 1,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.borderStrong,
  },
  progressDone: {
    backgroundColor: colors.accent,
  },
  hello: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md + 2,
  },
  avatar: {
    width: 60,
    height: 60,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 30,
    backgroundColor: '#3A4A2B',
  },
  avatarText: {
    fontFamily: fonts.display,
    fontSize: 22,
    color: colors.text,
  },
  groupCard: {
    gap: spacing.md,
    padding: spacing.md + 2,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.panel,
  },
  toggle: {
    flexDirection: 'row',
    gap: spacing.xs + 2,
    padding: spacing.xs,
    borderRadius: radius.md,
    backgroundColor: colors.background,
  },
  toggleOption: {
    flex: 1,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 11,
  },
  toggleSelected: {
    backgroundColor: colors.accent,
  },
  toggleText: {
    fontSize: 15,
  },
  code: {
    letterSpacing: 3,
    fontFamily: fonts.bold,
  },
  waiting: {
    height: 60,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 30,
    backgroundColor: colors.surfaceRaised,
  },
});
