# Wakeup 11 · Cricket-flavoured app icon, splash + animated launch screen

The brand now carries both halves of the app: the clay alarm clock (wake-ups) plus a willow bat and a red
cricket ball (Cricket mode). The launch animation is a sunrise over a gully cricket ground: the ball bowls the stumps and the alarm rings.

Files in `assets/images/` (all 1024×1024):
- `icon.png`: full icon, opaque lavender background
- `android-icon-foreground.png`: adaptive icon foreground (transparent; kept inside Android's safe zone)
- `android-icon-background.png`: unchanged lavender with clay blobs
- `android-icon-monochrome.png`: white silhouette (clock + bat + ball) for Android 13+ themed icons
- `splash-icon.png`: system splash image (transparent): clock + bat only, kept clean so it stays crisp at splash size


Two layers that look like one smooth start-up:

1. **System splash** (shown by Android while the app loads): the clay alarm clock with
   a cricket bat leaning on it, on lavender `#EEE9FB`. On Android 12+ the system crops the splash icon to a circle,
   so everything is kept inside that circle. No text there; it would get cut off.
2. **Animated launch** (`src/features/launch/animated-splash.tsx`): starts from exactly the same picture,
   then the clock rises onto a clay sun, clouds drift in and a cricket field slides up. Stumps pop up, a ball
   is bowled down the pitch and knocks the bails off, the alarm clock rings, and "Wakeup **11**" with
   "Wake up together. Then play." pops in. Cricket-ball loading dots bounce, then it fades into the app.
   About 2.6 seconds, once per cold start.

Design reference: the "Splash" artboard on the Wakeup 11 · Claymorphism + Cricket canvas.

## Tasks for Claude Code
1. Replace all five images in `assets/images/` with the ones in this folder (same file names). Check that
   `app.json` points `icon`, `android.adaptiveIcon.foregroundImage/backgroundImage/monochromeImage` and the
   splash plugin `image` at these names.
2. `app.json` → `expo-splash-screen` plugin: `"backgroundColor": "#EEE9FB"`, `"imageWidth": 240`,
   `"resizeMode": "contain"`. If there's a `dark` splash variant, use the same values, since the brand is light.
3. Copy `src/features/launch/animated-splash.tsx` into the project.
4. In `src/app/_layout.tsx`:
   - keep `void SplashScreen.preventAutoHideAsync();` at module level;
   - **remove** the effect in `RootNavigator` that calls `SplashScreen.hideAsync()` (the new component hides
     the native splash itself, at the moment its first frame matches);
   - render `<AnimatedSplash ready={hasLoaded} />` **after** the `<Stack>` (wrap both in a fragment), so it
     sits on top. It must be inside the router (it uses `usePathname`).
   - If the session is still loading the root currently returns `null`. That's fine: the native splash stays
     up until `ready` turns true.
5. **Alarm safety (important):** when an alarm opens the app straight onto `/ring/[id]`, the animation must
   not delay it. The component skips itself when the path starts with `/ring`. Check this path matches the
   real ring route, and test: lock the phone, fire a test alarm, and the ring screen must appear immediately.
6. Respect "Remove animations" (Android accessibility). The component already checks reduce-motion and does
   a short fade only.
7. If the app has loaded the Fredoka font (clay restyle), set `fontFamily` on the wordmark to it.
8. Make a new build. Icon and splash changes only show up in a new APK, not with `npx expo start`. Bump the version
   (see the in-app update handoff) so friends can install it over the old one.
