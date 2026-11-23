# Wakeup 11

One person schedules a wake-up and every teammate's phone rings. The app tracks who checked in, so the admin only needs to call the few people still asleep.

Built with Expo SDK 57 (Expo Router) and Supabase.

## How the alarm works

1. The admin schedules a wake-up (`schedule_wakeup` RPC). Every team member, the admin included, gets the alarm.
2. Every phone syncs (a silent push wakes it even when the app is killed) and **arms local alarms every 5 minutes from T to T+115** (`src/features/alarm/scheduler.ts`, `RE_RING_INTERVAL_MINUTES` / `RING_WINDOW_MINUTES`). They're on the phone, so they ring offline, in airplane mode and with the app closed. The phone then reports "alarm set" to the server.
   - **Android** uses a native alarm (`modules/wakeup-alarm`): `AlarmManager.setAlarmClock` starts a foreground service that loops `alarm.wav` on the alarm stream, vibrates, and opens the ring screen full-screen. Each ring lasts 3 minutes; if it's missed, the next one starts at the following 5-minute mark, until the mission is done. Alarms are restored after a reboot. Notification permission isn't required for it to ring.
   - **iOS** (and Expo Go) uses scheduled notifications, which play the sound once per ring. iOS keeps only 64 pending notifications, so the soonest 60 are armed and each sync tops them up.
3. At ring time, the member does the mission (`mark_awake`), which cancels the remaining re-rings. **Offline check-ins work**: the check-in is saved on the phone (`src/features/alarm/check-in-outbox.ts`), the alarm stops, and it's sent with the real wake time when the network is back. Until then, sync and backup pushes won't ring that wake-up again.
4. A `pg_cron` job (`private.dispatch_due_rings`, every minute) sends backup pushes through the Expo Push API until T+120:
   - every 5 minutes from T, to phones that never confirmed an alarm;
   - every 15 minutes from T+15, to anyone else still asleep (safety net if the phone dropped its alarms).
5. **Live status** (admin and teammates; also the Friends tab) updates through Supabase Realtime: "Ringing now", "Missed 2× · next ring 6:10", or "Awake · 6:04 · danced". After 10 minutes it flags who needs a phone call (call buttons are admin-only).

| | Android | iOS |
|---|---|---|
| Rings on silent | Yes, and keeps ringing with the app closed. Plays on the ALARM stream, raising it to at least 70% while ringing. | Only while the app is open. Notification sounds follow the ringer switch. |
| Breaks through Do Not Disturb / Focus | Yes (`bypassDnd`) | Yes, with Time Sensitive notifications enabled |
| Exact timing | `setAlarmClock` with `USE_EXACT_ALARM` | Yes |

> **iOS limitation:** with the ringer switch on silent, an iPhone alarm notification vibrates but makes no sound. Fixing this needs Apple's AlarmKit (iOS 26+) through a native module. It plugs into `src/features/alarm/scheduler.ts` without changing any screens.

## Wake-up missions

The admin sets each alarm for the whole team: the time, one or more weekdays (one wake-up is scheduled on the next date of each), and a mission: **Dance**, **Sing**, **Shake**, **Squats**, **Math**, **Photo**, or a plain **I'm awake** button. Easy, Normal or Hard sets the size:

| Mission | Easy | Normal | Hard | How it's checked (all on the phone, nothing uploaded) |
|---|---|---|---|---|
| Dance | 10 s | 20 s | 45 s | Front camera + ML Kit pose detection. Seconds count only while the whole body is in frame and both arms **and** legs move. Halfway through, both hands must go above the head. The accelerometer pauses it if the phone itself is being waved around. |
| Sing | 5 s | 10 s | 20 s | Microphone + YIN pitch detection. Counts a loud, clear note that stays within a semitone for at least 0.5 s. Talking, noise and quiet humming don't count. |
| Shake | 20× | 40× | 80× | Accelerometer peaks. |
| Squats | 5 | 10 | 20 | Front camera + pose detection. The knee angle (hip–knee–ankle) must drop below 125° / 110° / 100°, then go back above 155°. |
| Math | 3 easy | 3 medium | 5 hard | Typed sums. A wrong answer adds one more (up to 5 extra). |
| Photo | close | good | exact match | Each member saves a "spot" once (e.g. the bathroom sink). Only a blurry 16 × 16 brightness grid is kept, on the phone. At ring time the back camera's live grid must match it for 1.5 s. |

- While the member is doing the mission, the alarm goes quiet. If they stop making progress for 10 seconds (15 at the start), or leave the app, it rings again. Math waits 30 seconds; Photo gives 60 seconds to walk to the spot, then 45.
- On Android the alarm starts at 70% volume or more, then gets louder every 30 seconds up to max. The person's own volume is restored afterwards.
- Members can **swap** to another mission, or type the backup phrase "I am awake and getting up" if they're unwell. Everyone sees how each person woke up: danced, sang, did squats, solved math, found their spot, or used the backup phrase.
- Dance, Sing, Squats and Photo need the Android native module (`modules/wakeup-missions`). On iOS and in Expo Go they fall back to Shake. Photo also falls back to Shake for anyone who hasn't saved a spot.
- `mark_awake` refuses a plain button check-in for a mission wake-up, so an old app version can't skip it.
- Tune the thresholds in `src/features/missions/dance-detector.ts`, `squat-detector.ts`, `photo-spot.ts`, `sing-detector.ts` and `shake-detector.ts`. These files are pure TypeScript, so they're easy to test with recorded data.

## Friends and stats

- **Friends** tab ("Who's up"): everyone's status for the latest alarm, the invite code, and **Nudge** for anyone still asleep. A nudge rings their alarm again ("Rohan nudged you"), at most once a minute per person.
- **You're up** screen after a check-in: wake-ups in a row, the mission done, your place in the wake-up order, and who still needs a nudge.
- **Stats** tab: current and best streak, average minutes to get up, alarms made or missed, and how you stopped each one.
- A streak counts wake-ups in a row (`team_streaks`). An alarm that is still ringing doesn't break it; one left unanswered for 30 minutes does.

## Project layout

```
src/app/                Routes (Expo Router)
  _layout.tsx           Providers and auth guards (Stack.Protected)
  onboarding.tsx        Welcome slides, then join with invite code, name and phone, or start a group
  (app)/                Signed-in app (one app; screens depend on role)
    (tabs)/             Tab bar: Alarms (index), Friends, Stats
    permissions.tsx     "Make sure it actually rings": alarm switches and mission permissions
    photo-spot.tsx      Save the spot for the photo mission
    ring/[id].tsx       Full-screen ringing screen, then "You're up"
    schedule.tsx        Admin: new alarm (time, weekdays, mission)
    wakeups/[id].tsx    Live status
src/features/           Feature logic (alarm engine, auth, wakeups, team, friends, onboarding, devices)
src/components/ui/      Shared UI primitives
modules/wakeup-alarm/   Local Expo module: native Android alarm (AlarmManager + foreground service)
modules/wakeup-missions/ Local Expo module: camera pose detection (CameraX + ML Kit) and mic pitch detection (Android)
src/features/missions/  Mission detectors, mission screens and the mission picker
supabase/migrations/    Database schema, RLS, RPCs and cron job
```

## Setup

### 1. Supabase

1. Create a project at [supabase.com](https://supabase.com).
2. Apply the schema. Either:
   - run `npx supabase login`, `npx supabase init`, `npx supabase link --project-ref <ref>`, then `npx supabase db push`; or
   - paste each file in `supabase/migrations/` into the SQL Editor, oldest first, and run it.
3. **Auth › Sign In / Providers**: turn on **Allow anonymous sign-ins** (or run `npx supabase config push`). There is no email step: each phone gets an anonymous account when it joins with an invite code, name and phone number, or creates a team.

> Anonymous accounts live on the phone. Uninstalling the app or clearing its data loses the account, so a member rejoins with the invite code. The admin can't leave or sign out, because there would be no way back in.

### 2. App config

```bash
cp .env.example .env.local   # then fill in the URL and publishable key
npm install
```

### 3. Push notifications and builds (EAS)

Push and alarm sounds need a development build. They don't work in Expo Go.

```bash
npx eas-cli@latest init                # adds the projectId the app needs for push tokens
npx eas-cli@latest build:configure
npx eas-cli@latest build --profile development --platform android
npx eas-cli@latest build --profile development --platform ios
```

- **Android:** upload an FCM V1 service account key with `npx eas-cli@latest credentials`. See [the Expo FCM guide](https://docs.expo.dev/push-notifications/fcm-credentials/).
- **iOS:** EAS creates the APNs key and enables the Time Sensitive Notifications capability during the build.

Then start the dev server with `npx expo start`.

## Checks

```bash
npm run typecheck
npm run lint
npx expo-doctor
```

## Manual test checklist

- [ ] Admin creates a team, and a member joins with the invite code.
- [ ] **Test my alarm** with the phone locked and on silent. Android rings; iPhone banner appears.
- [ ] Schedule a wake-up 3 minutes out. The admin's Live status shows "alarm set" for each phone.
- [ ] The alarm rings. **I'm awake** stops the re-rings and the admin sees the check-in live.
- [ ] Don't check in on one phone: it re-rings at +3/+6/+9 and gets server pushes from +12.
- [ ] Cancel an upcoming wake-up: members get a notification and the local alarm is removed.
- [ ] After sign-up, the permissions screen opens as step 2 of 2. Allow camera and microphone, and save a photo spot.
- [ ] Test alarm: pick each mission in turn. Standing still, talking, wiggling the phone, half squats or a different room must not fill the bar.
- [ ] Mid-mission, stop for 10 seconds: the alarm rings again, then goes quiet when you carry on.
- [ ] Schedule a Dance wake-up: the admin's live status shows "danced" after check-in.
- [ ] Pick Mon, Tue and Wed on **New alarm**: three wake-ups appear.
- [ ] Leave one phone ringing. On another, **Friends › Nudge** rings it again; a second nudge within a minute is refused.
- [ ] After checking in, **You're up** shows the streak and your place; **Stats** updates.
- [ ] Android: let the alarm ring for a minute; it gets louder about every 30 seconds.
