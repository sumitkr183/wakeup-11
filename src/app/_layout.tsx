import { Fredoka_600SemiBold, Fredoka_700Bold } from '@expo-google-fonts/fredoka';
import {
  Nunito_500Medium,
  Nunito_700Bold,
  Nunito_800ExtraBold,
} from '@expo-google-fonts/nunito';
import { QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';

import { ErrorView } from '@/components/ui/status-view';
import { colors } from '@/constants/theme';
import { configureNotificationHandler } from '@/features/alarm/notifications';
import { SessionProvider, useSession } from '@/features/auth/session-provider';
import { AnimatedSplash } from '@/features/launch/animated-splash';
import { queryClient } from '@/lib/query-client';

void SplashScreen.preventAutoHideAsync();
configureNotificationHandler();

const navigationTheme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    primary: colors.accent,
    background: colors.background,
    card: colors.background,
    text: colors.text,
    border: colors.border,
  },
};

export default function RootLayout() {
  return (
    <QueryClientProvider client={queryClient}>
      <SessionProvider>
        <ThemeProvider value={navigationTheme}>
          <StatusBar style="dark" />
          <RootNavigator />
        </ThemeProvider>
      </SessionProvider>
    </QueryClientProvider>
  );
}

function RootNavigator() {
  const { session, profile, isLoading, profileError, retryProfile } = useSession();
  // A font that fails to load falls back to the system font instead of blocking the app.
  const [fontsLoaded, fontError] = useFonts({
    Fredoka_600SemiBold,
    Fredoka_700Bold,
    Nunito_500Medium,
    Nunito_700Bold,
    Nunito_800ExtraBold,
  });
  const fontsReady = fontsLoaded || fontError !== null;
  // Onboarding signs in mid-submit; keep it mounted while the new profile loads.
  const [hasLoaded, setHasLoaded] = useState(false);
  if (!isLoading && fontsReady && !hasLoaded) setHasLoaded(true);

  // Until then the native splash stays up; <AnimatedSplash> hides it once its first frame matches.
  if (!hasLoaded) return null;
  if (session && profileError && !profile) {
    return (
      <>
        <ErrorView error={profileError} onRetry={retryProfile} />
        <AnimatedSplash ready />
      </>
    );
  }

  const isSignedIn = session !== null;
  const hasTeam = profile !== null;

  return (
    <>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
        <Stack.Protected guard={!hasTeam}>
          <Stack.Screen name="onboarding" />
        </Stack.Protected>
        <Stack.Protected guard={isSignedIn && hasTeam}>
          <Stack.Screen name="(app)" />
        </Stack.Protected>
      </Stack>
      {/* On top of the Stack (inside the router: it reads the pathname). Skips itself on /ring. */}
      <AnimatedSplash ready={hasLoaded} />
    </>
  );
}
