import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import { Linking, Platform, StyleSheet, View } from "react-native";

import { AppText } from "@/components/ui/app-text";
import { Button } from "@/components/ui/button";
import { ClaySurface, clayStyle } from "@/components/ui/clay-surface";
import { Icon, type IconName } from "@/components/ui/icon";
import { PressableScale } from "@/components/ui/pressable-scale";
import { Screen } from "@/components/ui/screen";
import {
  clay,
  colors,
  fonts,
  radius,
  spacing,
  type ClayColor,
} from "@/constants/theme";
import { requestAlarmPermission } from "@/features/alarm/notifications";
import { syncAlarms } from "@/features/alarm/scheduler";
import {
  alarmPermissionQueryKey,
  useAlarmPermission,
  useNativeAlarmAccess,
} from "@/features/alarm/use-alarm-permission";
import { registerDeviceForPush } from "@/features/devices/device-registration";
import { TestAlarmButton } from "@/features/home/shared";
import {
  useSensorPermission,
  type SensorPermission,
} from "@/features/missions/permissions";
import { hasPhotoSpot } from "@/features/missions/photo-spot";
import { logSyncError } from "@/features/wakeups/api";

import WakeupAlarm from "../../../modules/wakeup-alarm";
import { SpotCameraView } from "../../../modules/wakeup-missions";

type ItemState = "on" | "off" | "blocked";

type Item = {
  key: string;
  name: string;
  why: string;
  icon: IconName;
  state: ItemState;
  onAllow: () => void;
};

/** Clay tile colour behind each switch's icon. */
const TINTS: Partial<Record<string, ClayColor>> = {
  notifications: "lilac",
  exact: "peach",
  fullScreen: "sky",
  battery: "yellow",
  camera: "pink",
  microphone: "mint",
  spot: "lilac",
};

function sensorState(status: SensorPermission | undefined): ItemState {
  if (status === "granted") return "on";
  return status === "blocked" ? "blocked" : "off";
}

function closeSetup() {
  if (router.canGoBack()) router.back();
  else router.replace("/");
}

/**
 * "Make sure it actually rings": every switch the alarm needs, then the ones
 * missions need. Step 2 of 2 right after sign-up (`?setup=1`), and reachable
 * later from the banner on Alarms.
 */
export default function PermissionsScreen() {
  const { setup } = useLocalSearchParams<{ setup?: string }>();
  const isSetup = setup === "1";
  const queryClient = useQueryClient();
  const { data: permission } = useAlarmPermission();
  const { data: nativeAccess } = useNativeAlarmAccess();
  const camera = useSensorPermission("camera");
  const microphone = useSensorPermission("microphone");
  const [spotSaved, setSpotSaved] = useState(hasPhotoSpot);

  // Coming back from the photo spot screen or from Settings.
  useFocusEffect(
    useCallback(() => {
      setSpotSaved(hasPhotoSpot());
    }, []),
  );

  const request = useMutation({
    mutationFn: requestAlarmPermission,
    onSuccess: (result) => {
      queryClient.setQueryData(alarmPermissionQueryKey, result);
      if (result !== "granted") return;
      syncAlarms().catch(logSyncError);
      registerDeviceForPush().catch((error: unknown) =>
        console.warn("[push] Registration failed", error),
      );
    },
  });

  const notificationsState: ItemState =
    permission === "granted"
      ? "on"
      : permission === "denied"
        ? "blocked"
        : "off";

  const alarmItems: Item[] = [
    {
      key: "notifications",
      name: "Notifications",
      why: "Backup ping and re-rings",
      icon: "bell",
      state: notificationsState,
      onAllow: () => request.mutate(),
    },
  ];
  // Alarms use setAlarmClock, which stock Android never delays. This only helps
  // on phones whose maker adds its own battery saver (Samsung, Xiaomi, etc.).
  const optionalItems: Item[] = [];
  if (nativeAccess) {
    optionalItems.push({
      key: "battery",
      name: "No battery limits",
      why: "Helps on Samsung, Xiaomi and similar phones",
      icon: "battery",
      state: nativeAccess.noBatteryLimits ? "on" : "off",
      onAllow: () => WakeupAlarm?.openBatteryOptimizationSettings(),
    });
    alarmItems.push(
      {
        key: "exact",
        name: "Exact alarms",
        why: "Rings on time, even on silent",
        icon: "alarm",
        state: nativeAccess.exactAlarms ? "on" : "off",
        onAllow: () => WakeupAlarm?.openExactAlarmSettings(),
      },
      {
        key: "fullScreen",
        name: "Full-screen alarm",
        why: "Shows over the lock screen",
        icon: "lock",
        state: nativeAccess.fullScreen ? "on" : "off",
        onAllow: () => WakeupAlarm?.openFullScreenIntentSettings(),
      },
    );
  }

  const sensorsSupported =
    camera.status !== undefined && camera.status !== "unsupported";
  const missionItems: Item[] = [];
  if (sensorsSupported) {
    missionItems.push(
      {
        key: "camera",
        name: "Camera",
        why: "Dance, squats and photo missions",
        icon: "camera",
        state: sensorState(camera.status),
        onAllow: () => void camera.request(),
      },
      {
        key: "microphone",
        name: "Microphone",
        why: "Sing mission",
        icon: "mic",
        state: sensorState(microphone.status),
        onAllow: () => void microphone.request(),
      },
    );
  }
  if (SpotCameraView) {
    missionItems.push({
      key: "spot",
      name: "Photo spot",
      why: spotSaved ? "Saved on this phone" : "Pick a spot away from your bed",
      icon: "photo",
      state: spotSaved ? "on" : "off",
      onAllow: () => router.push("/photo-spot"),
    });
  }

  const alarmLeft = alarmItems.filter((item) => item.state !== "on").length;
  const allOn =
    alarmLeft === 0 && missionItems.every((item) => item.state === "on");

  // Runtime prompts first, all in a row; then the first Android settings switch
  // still off, since that one leaves the app.
  const allowAll = async () => {
    if (notificationsState === "off")
      await request.mutateAsync().catch(() => undefined);
    if (camera.status === "denied") await camera.request();
    if (microphone.status === "denied") await microphone.request();
    const firstSwitch = alarmItems.find(
      (item) => item.key !== "notifications" && item.state === "off",
    );
    firstSwitch?.onAllow();
  };

  return (
    <Screen
      footer={
        alarmLeft === 0 ? (
          <>
            <TestAlarmButton title="Test my alarm first" />
            <Button title="Finish setup" onPress={closeSetup} />
          </>
        ) : (
          <ClaySurface
            variant="inset"
            rounded={radius.pill}
            style={styles.waiting}
          >
            <AppText variant="label" tone="muted">
              {alarmLeft} alarm {alarmLeft === 1 ? "switch" : "switches"} left
            </AppText>
          </ClaySurface>
        )
      }
    >
      <View style={styles.progressRow}>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={closeSetup}
          style={[styles.back, clayStyle("card", "sm")]}
        >
          <Icon name="chevronLeft" size={20} color={colors.text} />
        </PressableScale>
        {isSetup ? (
          <>
            <View style={styles.progress}>
              <ClaySurface
                variant="peach"
                elevation="sm"
                rounded={5}
                style={styles.progressStep}
              />
              <ClaySurface
                variant="peach"
                elevation="sm"
                rounded={5}
                style={styles.progressStep}
              />
            </View>
            <AppText variant="label" tone="muted">
              2 of 2
            </AppText>
          </>
        ) : null}
      </View>

      <View style={styles.intro}>
        <AppText
          variant="largeTitle"
          accessibilityRole="header"
          style={styles.title}
        >
          Make sure it actually rings
        </AppText>
        <AppText tone="muted" style={styles.subtitle}>
          {Platform.OS === "android"
            ? "So alarms ring on silent and missions work on the lock screen."
            : "Allow notifications so wake-ups ring. In Settings › Notifications › Wakeup 11, also turn on Time Sensitive so alarms break through Focus."}
        </AppText>
      </View>

      <PressableScale
        accessibilityRole="button"
        disabled={allOn}
        onPress={() => void allowAll()}
        style={[styles.allowAll, clayStyle("yellow")]}
      >
        <AppText variant="label" style={styles.allowAllText}>
          {allOn ? "All allowed. You are set!" : "Allow all in one go"}
        </AppText>
      </PressableScale>

      <Group label="Needed for the alarm" items={alarmItems} />
      {missionItems.length > 0 ? (
        <Group label="For missions" items={missionItems} />
      ) : null}
      {optionalItems.length > 0 ? (
        <Group label="Optional · if alarms ring late" items={optionalItems} />
      ) : null}
    </Screen>
  );
}

function Group({ label, items }: { label: string; items: Item[] }) {
  return (
    <View style={styles.group}>
      <AppText variant="overline" tone="muted" style={styles.groupLabel}>
        {label}
      </AppText>
      <ClaySurface rounded={28} style={styles.groupCard}>
        {items.map((item) => (
          <View key={item.key} style={styles.item}>
            <View
              style={[
                styles.tile,
                { backgroundColor: clay[TINTS[item.key] ?? "lilac"] },
              ]}
            >
              <Icon name={item.icon} size={20} color={colors.onClay} />
            </View>
            <View style={styles.itemText}>
              <AppText variant="label" style={styles.itemName}>
                {item.name}
              </AppText>
              <AppText variant="caption" tone="muted" style={styles.itemWhy}>
                {item.why}
              </AppText>
            </View>
            <ItemAction item={item} />
          </View>
        ))}
      </ClaySurface>
    </View>
  );
}

function ItemAction({ item }: { item: Item }) {
  if (item.state === "on") {
    return (
      <View
        style={[styles.pill, styles.pillOn]}
        accessible
        accessibilityLabel={`${item.name} allowed`}
      >
        <AppText variant="caption" style={styles.pillText}>
          Allowed
        </AppText>
      </View>
    );
  }
  const blocked = item.state === "blocked";
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={
        blocked ? `Open Settings to allow ${item.name}` : `Allow ${item.name}`
      }
      onPress={blocked ? () => void Linking.openSettings() : item.onAllow}
      style={[styles.pill, clayStyle("peach", "sm")]}
    >
      <AppText variant="caption" tone="onAccent" style={styles.pillText}>
        {blocked ? "Settings" : "Allow"}
      </AppText>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  progressRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  back: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 18,
  },
  progress: {
    flex: 1,
    flexDirection: "row",
    gap: spacing.sm,
  },
  progressStep: {
    flex: 1,
    height: 10,
  },
  intro: {
    gap: spacing.sm,
    paddingTop: spacing.xxs,
  },
  title: {
    fontSize: 30,
    lineHeight: 33,
  },
  subtitle: {
    fontSize: 15,
    lineHeight: 21,
  },
  allowAll: {
    height: 52,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.pill,
  },
  allowAllText: {
    fontSize: 16,
    color: colors.onClay,
  },
  group: {
    gap: spacing.sm,
  },
  groupLabel: {
    paddingHorizontal: spacing.xs + spacing.xxs,
    fontSize: 12,
  },
  groupCard: {
    gap: spacing.xs,
    padding: spacing.sm,
  },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.xs + spacing.xxs,
  },
  tile: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 16,
    boxShadow:
      "4px 5px 10px rgba(110,92,180,0.18), inset -3px -3px 6px rgba(0,0,0,0.08), inset 3px 3px 6px rgba(255,255,255,0.8)",
  },
  itemText: {
    flex: 1,
    gap: 1,
  },
  itemName: {
    fontSize: 15,
  },
  itemWhy: {
    fontSize: 13,
    lineHeight: 17,
  },
  pill: {
    minWidth: 80,
    height: 40,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
    paddingHorizontal: spacing.md + 2,
    borderRadius: 20,
  },
  pillOn: {
    backgroundColor: clay.mint,
    boxShadow:
      "inset 4px 4px 8px rgba(52,150,110,0.25), inset -4px -4px 8px rgba(255,255,255,0.7)",
  },
  pillText: {
    fontFamily: fonts.bold,
    fontSize: 14,
    color: colors.onClay,
  },
  waiting: {
    height: 64,
    alignItems: "center",
    justifyContent: "center",
  },
});
