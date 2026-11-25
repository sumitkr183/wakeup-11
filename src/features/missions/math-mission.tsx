import { useEffect, useRef, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { clayShadow, colors, fonts, insetShadow, radius, spacing } from '@/constants/theme';
import type { MissionLevel } from '@/lib/database.types';

import { makeProblem, MAX_EXTRA_SUMS, parseAnswer, type MathProblem } from './math-problems';
import { MissionShell, type MissionShellProps, type StatusTone } from './mission-shell';

type Props = MissionShellProps & {
  target: number;
  level: MissionLevel;
  onProgress: (fraction: number) => void;
};

type Feedback = { text: string; tone: StatusTone };

export function MathMission({ target: baseTarget, level, onProgress, ...shell }: Props) {
  const [problem, setProblem] = useState<MathProblem>(() => makeProblem(level));
  const [answer, setAnswer] = useState('');
  const [solved, setSolved] = useState(0);
  const [target, setTarget] = useState(baseTarget);
  const [feedback, setFeedback] = useState<Feedback>({ text: 'Type the answer', tone: 'muted' });
  const input = useRef<TextInput>(null);
  const done = solved >= target;
  const { onComplete } = shell;

  useEffect(() => {
    onProgress(solved / target);
  }, [onProgress, solved, target]);

  useEffect(() => {
    if (done) onComplete('math');
  }, [done, onComplete]);

  const submit = () => {
    const value = parseAnswer(answer);
    if (value === null || done) return;
    if (value === problem.answer) {
      setSolved((count) => count + 1);
      setFeedback({ text: 'Correct!', tone: 'success' });
    } else {
      // Wrong answers add a sum, so guessing doesn't pay.
      setTarget((count) => Math.min(count + 1, baseTarget + MAX_EXTRA_SUMS));
      setFeedback({ text: `Not quite: it was ${problem.answer}. One more added.`, tone: 'danger' });
    }
    setProblem(makeProblem(level));
    setAnswer('');
    input.current?.focus();
  };

  return (
    <MissionShell
      {...shell}
      progressValue={solved}
      progressTotal={target}
      progressLabel={`${solved} / ${target}`}
      status={done ? 'Done! Brain is on.' : feedback.text}
      statusTone={done ? 'success' : feedback.tone}>
      <View style={styles.stage}>
        <AppText variant="overline" tone="muted">
          Solve this
        </AppText>
        <AppText
          style={styles.problem}
          numberOfLines={1}
          adjustsFontSizeToFit
          accessibilityLabel={`What is ${problem.text}?`}>
          {problem.text}
        </AppText>
        <TextInput
          ref={input}
          value={answer}
          onChangeText={(text) => setAnswer(text.replace(/[^0-9-]/g, ''))}
          onSubmitEditing={submit}
          keyboardType="number-pad"
          returnKeyType="done"
          placeholder="?"
          placeholderTextColor={colors.textSubtle}
          autoFocus
          maxLength={5}
          accessibilityLabel="Your answer"
          editable={!done}
          style={styles.input}
        />
        <Button title="Check" icon="check" disabled={parseAnswer(answer) === null || done} onPress={submit} />
      </View>
    </MissionShell>
  );
}

const styles = StyleSheet.create({
  stage: {
    flex: 1,
    alignItems: 'stretch',
    justifyContent: 'center',
    gap: spacing.lg,
    padding: spacing.xl,
    borderRadius: 40,
    backgroundColor: colors.surface,
    boxShadow: clayShadow('card'),
  },
  problem: {
    fontFamily: fonts.display,
    fontSize: 56,
    lineHeight: 64,
    color: colors.accent,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  input: {
    // minHeight, not height: with large system text the 36 pt answer plus
    // Android's default input padding doesn't fit in 72 and gets cut off.
    minHeight: 72,
    paddingVertical: spacing.sm,
    borderRadius: radius.input,
    backgroundColor: colors.surfaceRaised,
    boxShadow: insetShadow,
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 36,
    textAlign: 'center',
  },
});
