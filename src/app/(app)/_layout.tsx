import { Stack } from 'expo-router';

import { colors, fonts } from '@/constants/theme';
import { useAlarmEngine } from '@/features/alarm/use-alarm-engine';
import { useProfile } from '@/features/auth/session-provider';

export default function AppLayout() {
  const profile = useProfile();
  useAlarmEngine(profile.team_id);

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.text,
        headerShadowVisible: false,
        headerBackButtonDisplayMode: 'minimal',
        headerTitleStyle: { fontFamily: fonts.bold, fontSize: 17 },
        contentStyle: { backgroundColor: colors.background },
      }}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      {/* Draws its own header: back button and the "2 of 2" setup progress. */}
      <Stack.Screen name="permissions" options={{ headerShown: false }} />
      <Stack.Screen name="photo-spot" options={{ title: 'Photo spot' }} />
      <Stack.Screen
        name="ring/[id]"
        options={{
          headerShown: false,
          presentation: 'fullScreenModal',
          animation: 'fade',
          gestureEnabled: false,
        }}
      />
      {/* Every teammate can see who is awake; the screen hides admin-only actions. */}
      <Stack.Screen name="wakeups/[id]" options={{ title: 'Live status' }} />
      <Stack.Protected guard={profile.role === 'admin'}>
        {/* Draws its own "Cancel · New alarm" header. */}
        <Stack.Screen name="schedule" options={{ headerShown: false, presentation: 'modal' }} />
      </Stack.Protected>
    </Stack>
  );
}
