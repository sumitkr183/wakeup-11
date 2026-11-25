import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  BackHandler,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, { useReducedMotion, ZoomIn } from "react-native-reanimated";

import { AppText } from "@/components/ui/app-text";
import { Appear } from "@/components/ui/appear";
import { Button } from "@/components/ui/button";
import { ClaySurface, clayStyle } from "@/components/ui/clay-surface";
import { Icon, type IconName } from "@/components/ui/icon";
import { IconCircle } from "@/components/ui/icon-circle";
import { PressableScale } from "@/components/ui/pressable-scale";
import { Screen } from "@/components/ui/screen";
import { colors, fonts, radius, spacing } from "@/constants/theme";
import { queuedCheckInIds } from "@/features/alarm/check-in-outbox";
import { DEFAULT_ALARM_BODY, TEST_WAKEUP_ID } from "@/features/alarm/constants";
import { silenceWakeup } from "@/features/alarm/scheduler";
import { useAlarmSound } from "@/features/alarm/use-alarm-sound";
import { useProfile } from "@/features/auth/session-provider";
import { MissionRunner } from "@/features/missions/mission-runner";
import {
  ACTIVE_MISSIONS,
  BACKUP_PHRASE,
  isMissionAvailable,
  MISSIONS,
  missionTarget,
  playableMission,
  unavailableReason,
  type ActiveMission,
} from "@/features/missions/missions";
import {
  useMarkAwake,
  usePendingWakeups,
  useWakeup,
  useWakeupStatus,
} from "@/features/wakeups/api";
import { WakeDone } from "@/features/wakeups/wake-done";
import { useNow } from "@/hooks/use-now";
import type {
  AwakeMethod,
  MissionLevel,
  WakeMission,
} from "@/lib/database.types";
import { getErrorMessage } from "@/lib/errors";
import { formatLongDate, splitTime } from "@/lib/format";

import WakeupAlarm from "../../../../modules/wakeup-alarm";

/** The big button on the ring screen. */
const START_LABEL: Record<ActiveMission, string> = {
  dance: "Start dancing",
  sing: "Start singing",
  shake: "Start shaking",
  squats: "Start squats",
  math: "Start solving",
  photo: "Find my spot",
};

/** "Swap to singing" */
const SWAP_LABEL: Record<ActiveMission, string> = {
  dance: "dancing",
  sing: "singing",
  shake: "shaking",
  squats: "squats",
  math: "math",
  photo: "the photo mission",
};

/** The usual fallback when someone can't do the set mission. */
const PREFERRED_SWAP: Record<ActiveMission, ActiveMission> = {
  dance: "sing",
  sing: "shake",
  shake: "math",
  squats: "shake",
  math: "shake",
  photo: "math",
};

function closeRingScreen() {
  if (router.canGoBack()) {
    router.back();
  } else {
    router.replace("/");
  }
}

export default function RingScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isTest = id === TEST_WAKEUP_ID;
  const profile = useProfile();

  const wakeup = useWakeup(id, { enabled: !isTest });
  // Offline fallback: the mission is also in the cached list of pending wake-ups.
  const pending = usePendingWakeups();
  const markAwake = useMarkAwake();
  const [testDone, setTestDone] = useState(false);
  const [testMission, setTestMission] = useState<WakeMission>(() =>
    playableMission("dance"),
  );
  const [inMission, setInMission] = useState(false);
  const [swappedTo, setSwappedTo] = useState<ActiveMission | null>(null);
  const [startWithBackup, setStartWithBackup] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [missionIdle, setMissionIdle] = useState(false);
  const [method, setMethod] = useState<AwakeMethod | null>(null);
  const now = useNow(1_000);
  // 92 on most phones; smaller on narrow ones so the time stays on one line.
  const { width: windowWidth } = useWindowDimensions();
  const clockSize = Math.round(Math.min(92, windowWidth * 0.23));

  const cached = pending.data?.find((item) => item.id === id);
  const mission: WakeMission = isTest
    ? testMission
    : (wakeup.data?.mission ?? cached?.mission ?? "none");
  const level: MissionLevel = isTest
    ? "easy"
    : (wakeup.data?.mission_level ?? cached?.mission_level ?? "normal");
  const isMissionKnown =
    isTest ||
    wakeup.data !== undefined ||
    cached !== undefined ||
    wakeup.isError;
  const ringAtText = wakeup.data?.ring_at ?? cached?.ring_at;

  const isCancelled =
    Boolean(wakeup.data?.cancelled_at) ||
    (wakeup.isSuccess && wakeup.data === null);
  // Already checked in on this phone (offline) before this screen opened.
  const [checkedInEarlier] = useState(
    () => !isTest && queuedCheckInIds().has(id),
  );
  const awakeAt = markAwake.data?.awakeAt ?? null;
  const isDone = isTest
    ? testDone
    : awakeAt !== null || isCancelled || checkedInEarlier;
  const isOfflineCheckIn =
    markAwake.data?.synced === false || (checkedInEarlier && !markAwake.data);

  // During a mission the alarm goes quiet, and rings again whenever the mission stalls.
  useAlarmSound(!isDone && (!inMission || missionIdle), id);

  // Stay over the lock screen until the wake-up is done, even while a mission
  // pauses the sound. If this followed the sound, the lock screen would cover
  // and uncover the app each time the mission paused or the alarm rang again.
  useEffect(() => {
    if (isDone || !WakeupAlarm) return;
    const native = WakeupAlarm;
    native.setRingScreenOpen?.(true);
    return () => native.setRingScreenOpen?.(false);
  }, [isDone]);

  // The phone's scheduled re-rings (every 5 min) would also start the native
  // alarm mid-mission; keep it quiet while the member is making progress.
  useEffect(() => {
    if (isDone || !inMission || missionIdle || !WakeupAlarm) return;
    const native = WakeupAlarm;
    const timer = setInterval(() => {
      if (native.getRingingWakeupId()) native.stopRinging();
    }, 1_000);
    return () => clearInterval(timer);
  }, [inMission, isDone, missionIdle]);

  // Block the Android back button while ringing: the way out is the mission.
  useEffect(() => {
    if (isDone) return;
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => true,
    );
    return () => subscription.remove();
  }, [isDone]);

  useEffect(() => {
    if (isCancelled || checkedInEarlier) void silenceWakeup(id);
  }, [checkedInEarlier, id, isCancelled]);

  const { mutate: sendCheckIn } = markAwake;
  const finish = useCallback(
    (how: AwakeMethod) => {
      setMethod(how);
      if (isTest) {
        setTestDone(true);
        void silenceWakeup(TEST_WAKEUP_ID);
        return;
      }
      sendCheckIn({ wakeupId: id, method: how });
    },
    [id, isTest, sendCheckIn],
  );

  const stopWithoutCheckIn = () => {
    void silenceWakeup(id);
    closeRingScreen();
  };

  const firstName = profile.display_name.split(/\s+/)[0];

  if (isDone) {
    if (isCancelled && !isTest) {
      return (
        <Screen
          backgroundColor={colors.ringBackground}
          footer={<Button title="Done" onPress={closeRingScreen} />}
        >
          <View style={styles.center}>
            <Animated.View entering={ZoomIn.springify().damping(14)}>
              <IconCircle name="moon" size={96} variant="lilac" />
            </Animated.View>
            <Appear index={1} style={styles.doneText}>
              <AppText variant="largeTitle" style={styles.centerText}>
                Wake-up cancelled
              </AppText>
              <AppText tone="muted" style={styles.centerText}>
                Your admin cancelled this wake-up. You can go back to sleep.
              </AppText>
            </Appear>
          </View>
        </Screen>
      );
    }
    return (
      <WakeDone
        wakeupId={id}
        isTest={isTest}
        firstName={firstName}
        userId={profile.id}
        ringAt={ringAtText ? new Date(ringAtText) : null}
        awakeAt={awakeAt}
        pendingSync={isOfflineCheckIn}
        method={method}
        level={level}
        onDone={closeRingScreen}
      />
    );
  }

  const playable =
    mission === "none" ? null : (swappedTo ?? playableMission(mission));

  if (inMission && playable) {
    return (
      <MissionRunner
        mission={playable}
        level={level}
        startWithBackup={startWithBackup}
        completing={markAwake.isPending}
        completionError={
          markAwake.error ? getErrorMessage(markAwake.error) : null
        }
        onRetryCompletion={() => {
          if (method) sendCheckIn({ wakeupId: id, method });
        }}
        onStopWithoutCheckIn={stopWithoutCheckIn}
        onIdleChange={setMissionIdle}
        onComplete={finish}
      />
    );
  }

  const swapOption = playable ? pickSwap(playable) : null;
  const message = isTest ? "Test alarm" : wakeup.data?.message || "";
  const reason =
    mission !== "none" && !swappedTo ? unavailableReason(mission) : null;
  const { time, period } = splitTime(now);

  const start = (withBackup: boolean) => {
    setStartWithBackup(withBackup);
    setInMission(true);
  };

  return (
    <Screen
      backgroundColor={colors.ringBackground}
      footer={
        <>
          {markAwake.error ? (
            <AppText tone="danger" style={styles.centerText}>
              {getErrorMessage(markAwake.error)}
            </AppText>
          ) : null}
          {playable ? (
            <>
              <PressableScale
                accessibilityRole="button"
                onPress={() => start(false)}
                style={[styles.startButton, clayStyle("peach")]}
              >
                <AppText style={styles.startText}>
                  {START_LABEL[playable]}
                </AppText>
                <Icon name="arrowRight" size={22} color={colors.onAccent} />
              </PressableScale>
              {swapOption ? (
                <Button
                  title={`Swap to ${SWAP_LABEL[swapOption]}`}
                  variant="secondary"
                  onPress={() => setSwappedTo(swapOption)}
                />
              ) : null}
              <Button
                title="Can't move right now?"
                variant="ghost"
                accessibilityState={{ expanded: showHelp }}
                onPress={() => setShowHelp((value) => !value)}
              />
              {showHelp ? (
                <ClaySurface variant="yellow" rounded={radius.lg} style={styles.help}>
                  <AppText variant="caption" style={styles.helpText}>
                    Unwell or injured? Type the backup phrase “{BACKUP_PHRASE}”
                    to stop it.{" "}
                    {isTest ? "" : "Your team will see you used the backup."}
                  </AppText>
                  <Button
                    title="Type the backup phrase"
                    variant="secondary"
                    onPress={() => start(true)}
                  />
                </ClaySurface>
              ) : null}
            </>
          ) : (
            <Button
              title="I'm awake"
              icon="sunrise"
              size="large"
              loading={markAwake.isPending || !isMissionKnown}
              onPress={() => finish("button")}
            />
          )}
          {markAwake.isError ? (
            // Offline escape hatch: stop the noise even if the check-in can't reach the server.
            <Button
              title="Stop alarm without checking in"
              variant="ghost"
              onPress={stopWithoutCheckIn}
            />
          ) : null}
          {isTest ? (
            <AppText variant="caption" tone="muted" style={styles.centerText}>
              This is only a test. Nobody is notified.
            </AppText>
          ) : null}
        </>
      }
    >
      <View style={styles.center}>
        <ClaySurface
          variant="pink"
          elevation="sm"
          rounded={radius.pill}
          style={styles.greetingChip}
        >
          <AppText variant="overline" style={styles.greeting}>
            Good morning, {firstName}
          </AppText>
        </ClaySurface>
        <View style={styles.timeRow}>
          <AppText
            accessibilityRole="header"
            style={[styles.time, { fontSize: clockSize, lineHeight: clockSize * 1.09 }]}
          >
            {time}
          </AppText>
          {period ? <AppText style={styles.period}>{period}</AppText> : null}
        </View>
        <AppText tone="muted" style={styles.date}>
          {formatLongDate(now)}
        </AppText>

        <RingingIcon icon={playable ? MISSIONS[playable].icon : "alarm"} />

        <ClaySurface rounded={32} style={styles.missionCard}>
          {message ? (
            <AppText variant="label" tone="muted" style={styles.centerText}>
              {message}
            </AppText>
          ) : null}
          <AppText style={styles.missionTitle}>
            {playable
              ? MISSIONS[playable].instruction(missionTarget(playable, level))
              : message
                ? "Time to get up"
                : DEFAULT_ALARM_BODY}
          </AppText>
          {playable ? (
            <AppText variant="caption" tone="muted" style={styles.centerText}>
              {MISSIONS[playable].tips.join("  ·  ")}
            </AppText>
          ) : null}
          {WakeupAlarm ? (
            <View style={styles.louder}>
              <Icon name="volume" size={18} color={colors.textMuted} />
              <ClaySurface
                variant="inset"
                rounded={radius.pill}
                style={styles.louderTrack}
              >
                <View style={styles.louderFill} />
              </ClaySurface>
              <AppText variant="caption" tone="muted" style={styles.louderText}>
                Louder every 30 s
              </AppText>
            </View>
          ) : null}
        </ClaySurface>

        {reason ? (
          <AppText variant="caption" tone="muted" style={styles.centerText}>
            {reason}
          </AppText>
        ) : null}

        {isTest ? null : <TeamLine wakeupId={id} userId={profile.id} />}
        {isTest ? (
          <TestMissionPicker
            value={testMission}
            onChange={(next) => {
              setTestMission(next);
              setSwappedTo(null);
            }}
          />
        ) : null}
      </View>
    </Screen>
  );
}

function pickSwap(current: ActiveMission): ActiveMission | null {
  const preferred = PREFERRED_SWAP[current];
  if (preferred !== current && isMissionAvailable(preferred)) return preferred;
  return (
    ACTIVE_MISSIONS.find(
      (option) => option !== current && isMissionAvailable(option),
    ) ?? null
  );
}

/** "Rohan is already up · 3 still asleep" */
function TeamLine({ wakeupId, userId }: { wakeupId: string; userId: string }) {
  const status = useWakeupStatus(wakeupId);
  if (!status.data) return null;
  const others = status.data.filter((member) => member.user_id !== userId);
  if (others.length === 0) return null;

  const up = others.filter((member) => member.awake_at !== null);
  const asleep = others.length - up.length;
  const first = [...up].sort((a, b) =>
    (a.awake_at ?? "").localeCompare(b.awake_at ?? ""),
  )[0];
  const text =
    up.length === 0
      ? `Nobody is up yet · ${asleep} still asleep`
      : `${first.display_name}${up.length > 1 ? ` and ${up.length - 1} more` : ""} ${
          up.length > 1 ? "are" : "is"
        } already up · ${asleep} still asleep`;

  return (
    <View style={styles.teamLine}>
      <View
        style={[
          styles.dot,
          {
            backgroundColor: up.length > 0 ? colors.success : colors.textSubtle,
          },
        ]}
      />
      <AppText variant="caption" tone="muted" style={styles.flexShrink}>
        {text}
      </AppText>
    </View>
  );
}

/** On the test alarm, lets people try each mission. */
function TestMissionPicker({
  value,
  onChange,
}: {
  value: WakeMission;
  onChange: (value: WakeMission) => void;
}) {
  const options: WakeMission[] = [
    "none",
    ...ACTIVE_MISSIONS.filter(isMissionAvailable),
  ];
  return (
    <View style={styles.testPicker}>
      <AppText variant="overline" tone="muted" style={styles.overline}>
        Try a mission
      </AppText>
      <View style={styles.testRow}>
        {options.map((option) => {
          const selected = option === value;
          return (
            <PressableScale
              key={option}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => onChange(option)}
              style={[
                styles.testChip,
                clayStyle(selected ? "peach" : "card", "sm"),
              ]}
            >
              <AppText variant="label" tone={selected ? "onAccent" : "muted"}>
                {option === "none" ? "Button" : MISSIONS[option].label}
              </AppText>
            </PressableScale>
          );
        })}
      </View>
    </View>
  );
}

const RING_SIZE = 190;
const CORE_SIZE = 132;
const SONAR_DELAYS = ["0s", "0.8s"] as const;
const sonar = {
  from: { transform: [{ scale: 0.8 }], opacity: 0.7 },
  to: { transform: [{ scale: 1.45 }], opacity: 0 },
};
const wobble = {
  "0%": { transform: [{ rotate: "-6deg" }, { scale: 1 }] },
  "50%": { transform: [{ rotate: "6deg" }, { scale: 1.04 }] },
  "100%": { transform: [{ rotate: "-6deg" }, { scale: 1 }] },
};

/** The mission icon with rings pulsing out while it rings. */
function RingingIcon({ icon }: { icon: IconName }) {
  const reduceMotion = useReducedMotion();

  return (
    <View style={styles.ringWrap}>
      {reduceMotion
        ? null
        : SONAR_DELAYS.map((delay) => (
            <Animated.View
              key={delay}
              style={[
                styles.sonar,
                {
                  animationName: sonar,
                  animationDuration: "1.6s",
                  animationDelay: delay,
                  animationIterationCount: "infinite",
                  animationTimingFunction: "ease-out",
                },
              ]}
            />
          ))}
      <Animated.View
        style={[
          styles.ringIcon,
          clayStyle("peach"),
          reduceMotion
            ? null
            : {
                animationName: wobble,
                animationDuration: "0.5s",
                animationIterationCount: "infinite",
                animationTimingFunction: "ease-in-out",
              },
        ]}
      >
        <Icon name={icon} size={56} color={colors.onAccent} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.lg,
  },
  centerText: {
    textAlign: "center",
  },
  flexShrink: {
    flexShrink: 1,
  },
  doneText: {
    alignItems: "center",
    gap: spacing.sm,
  },
  greetingChip: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  greeting: {
    color: colors.onClay,
  },
  date: {
    fontFamily: fonts.medium,
    fontSize: 17,
  },
  overline: {
    paddingHorizontal: spacing.xs + spacing.xxs,
  },
  timeRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: spacing.sm,
  },
  time: {
    fontFamily: fonts.display,
    fontSize: 92,
    lineHeight: 100,
    color: colors.text,
    fontVariant: ["tabular-nums"],
  },
  period: {
    fontFamily: fonts.displaySemiBold,
    fontSize: 26,
    color: colors.textMuted,
  },
  missionCard: {
    alignSelf: "stretch",
    gap: spacing.md - 2,
    padding: spacing.lg + 2,
  },
  missionTitle: {
    fontFamily: fonts.display,
    fontSize: 24,
    lineHeight: 29,
    color: colors.text,
    textAlign: "center",
  },
  louder: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md - 2,
    paddingTop: spacing.xs,
  },
  louderTrack: {
    flex: 1,
    height: 12,
    padding: 2,
    overflow: "hidden",
  },
  louderFill: {
    width: "70%",
    height: "100%",
    borderRadius: radius.pill,
    backgroundColor: colors.peach,
  },
  louderText: {
    fontSize: 12,
  },
  teamLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  startButton: {
    height: 72,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.md - 2,
    borderRadius: 36,
  },
  startText: {
    fontFamily: fonts.display,
    fontSize: 22,
    color: colors.onAccent,
  },
  help: {
    gap: spacing.md,
    padding: spacing.lg,
  },
  helpText: {
    color: colors.onClay,
  },
  testPicker: {
    alignSelf: "stretch",
    gap: spacing.sm,
  },
  testRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  testChip: {
    flexGrow: 1,
    flexBasis: "22%",
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.chip,
  },
  ringWrap: {
    width: RING_SIZE,
    height: RING_SIZE,
    alignItems: "center",
    justifyContent: "center",
  },
  sonar: {
    position: "absolute",
    width: RING_SIZE,
    height: RING_SIZE,
    borderRadius: RING_SIZE / 2,
    borderWidth: 3,
    borderColor: "#F29AB2",
  },
  ringIcon: {
    width: CORE_SIZE,
    height: CORE_SIZE,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: CORE_SIZE / 2,
  },
});
