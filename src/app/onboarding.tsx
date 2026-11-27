import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { ClaySurface, clayStyle } from '@/components/ui/clay-surface';
import { Icon } from '@/components/ui/icon';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Screen } from '@/components/ui/screen';
import { TextField } from '@/components/ui/text-field';
import { colors, fonts, spacing } from '@/constants/theme';
import { markSetupNeeded } from '@/features/onboarding/setup-flag';
import { Welcome } from '@/features/onboarding/welcome';
import { useOnboarding } from '@/features/team/api';
import { getErrorMessage } from '@/lib/errors';

type Mode = 'join' | 'create';

// Same rule as private.normalize_phone on the server.
const PHONE_PATTERN = /^\+?[0-9]{7,15}$/;
const normalizePhone = (value: string) => value.replace(/[\s().-]/g, '');

const COPY: Record<Mode, { heading: string; sub: string; cta: string; tab: string }> = {
  join: {
    heading: 'Join your team’s wake-up call',
    sub: 'Every wake-up your admin sets will ring on this phone.',
    cta: 'Join team',
    tab: 'Join a team',
  },
  create: {
    heading: 'Create your team',
    sub: 'You set the wake-ups. Teammates join with your code.',
    cta: 'Create team',
    tab: 'Create a team',
  },
};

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

  const copy = COPY[mode];
  const mutation = mode === 'join' ? joinTeam : createTeam;
  const name = displayName.trim();
  const normalizedPhone = normalizePhone(phone);

  const missing =
    mode === 'join' && inviteCode.trim().length < 6
      ? 'Enter the invite code to continue'
      : mode === 'create' && teamName.trim().length < 2
        ? 'Name your team to continue'
        : !name
          ? 'Enter your name to continue'
          : !PHONE_PATTERN.test(normalizedPhone)
            ? 'Enter your phone number to continue'
            : null;

  const submit = () => {
    if (missing || mutation.isPending) return;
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

  return (
    <Screen
      footer={
        <>
          {mutation.error ? (
            <AppText variant="caption" tone="danger" style={styles.center}>
              {getErrorMessage(mutation.error)}
            </AppText>
          ) : missing ? (
            <AppText variant="caption" tone="muted" style={styles.center}>
              {missing}
            </AppText>
          ) : null}
          <Button title={copy.cta} loading={mutation.isPending} disabled={missing !== null} onPress={submit} />
        </>
      }>
      <View style={styles.content}>
        <View style={styles.progressRow}>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={onBack}
            style={[styles.back, clayStyle('card', 'sm')]}>
            <Icon name="chevronLeft" size={20} color={colors.text} />
          </PressableScale>
          <View style={styles.progress}>
            <ClaySurface variant="peach" elevation="sm" rounded={5} style={styles.progressStep} />
            <ClaySurface variant="inset" rounded={5} style={styles.progressStep} />
          </View>
          <AppText variant="label" tone="muted">
            1 of 2
          </AppText>
        </View>

        <View style={styles.intro}>
          <AppText variant="largeTitle" accessibilityRole="header" style={styles.heading}>
            {copy.heading}
          </AppText>
          <AppText tone="muted" style={styles.sub}>
            {copy.sub}
          </AppText>
        </View>

        <ClaySurface variant="inset" rounded={24} style={styles.toggle} accessibilityRole="tablist">
          {(['join', 'create'] as const).map((option) => {
            const selected = option === mode;
            return (
              <PressableScale
                key={option}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                onPress={() => switchMode(option)}
                style={[styles.toggleOption, selected && clayStyle('peach', 'sm')]}>
                <AppText variant="label" tone={selected ? 'onAccent' : 'default'} style={styles.toggleText}>
                  {COPY[option].tab}
                </AppText>
              </PressableScale>
            );
          })}
        </ClaySurface>

        <ClaySurface rounded={32} style={styles.formCard}>
          {mode === 'join' ? (
            <TextField
              label="Invite code from your admin"
              labelTone="default"
              value={inviteCode}
              onChangeText={(text) => setInviteCode(text.toUpperCase())}
              placeholder="K7M2QX"
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={12}
              returnKeyType="next"
              style={styles.code}
            />
          ) : (
            <TextField
              label="Team name"
              labelTone="default"
              value={teamName}
              onChangeText={setTeamName}
              placeholder="e.g. Morning Cricket XI"
              hint="You’ll be the admin and get an invite code to share."
              maxLength={60}
              returnKeyType="next"
            />
          )}

          <TextField
            label="Your name"
            labelTone="default"
            value={displayName}
            onChangeText={setDisplayName}
            placeholder="How teammates will see you"
            autoComplete="name"
            textContentType="name"
            maxLength={40}
            returnKeyType="next"
          />

          <TextField
            label="Phone number"
            labelTone="default"
            value={phone}
            onChangeText={setPhone}
            placeholder="+91 98765 43210"
            hint="Your team can see this."
            keyboardType="phone-pad"
            autoComplete="tel"
            textContentType="telephoneNumber"
            maxLength={20}
            returnKeyType="done"
            onSubmitEditing={submit}
          />
        </ClaySurface>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: spacing.lg,
  },
  center: {
    textAlign: 'center',
  },
  progressRow: {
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
  progress: {
    flex: 1,
    flexDirection: 'row',
    gap: spacing.sm,
  },
  progressStep: {
    flex: 1,
    height: 10,
  },
  intro: {
    gap: spacing.sm + spacing.xxs,
    paddingTop: spacing.xs,
  },
  heading: {
    lineHeight: 35,
  },
  sub: {
    fontSize: 16,
    lineHeight: 22,
  },
  toggle: {
    flexDirection: 'row',
    gap: spacing.xs + 2,
    padding: spacing.xs + 2,
  },
  toggleOption: {
    flex: 1,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
  },
  toggleText: {
    fontSize: 15,
  },
  formCard: {
    gap: spacing.md + 2,
    padding: spacing.lg + spacing.xs,
  },
  code: {
    letterSpacing: 4,
    fontFamily: fonts.displaySemiBold,
    fontSize: 22,
  },
});
