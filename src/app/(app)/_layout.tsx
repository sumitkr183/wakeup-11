import { Stack } from 'expo-router';

import { AppHeader } from '@/components/ui/app-header';
import { colors } from '@/constants/theme';
import { useAlarmEngine } from '@/features/alarm/use-alarm-engine';
import { useProfile } from '@/features/auth/session-provider';

export default function AppLayout() {
  const profile = useProfile();
  useAlarmEngine(profile.team_id);

  return (
    <Stack
      screenOptions={{
        // Our own header, so the clay back button looks the same as on onboarding, schedule…
        header: (props) => <AppHeader {...props} />,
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
      {/* Cricket: each screen draws its own title, so the header only carries the back button. */}
      <Stack.Screen name="cricket/[id]/pick-toss" options={{ title: '' }} />
      <Stack.Screen name="cricket/[id]/draft" options={{ title: '' }} />
      <Stack.Screen name="cricket/[id]/teams" options={{ title: '' }} />
      <Stack.Screen name="cricket/[id]/umpires" options={{ title: '' }} />
      <Stack.Screen name="cricket/[id]/toss" options={{ title: '' }} />
      <Stack.Screen name="cricket/[id]/score" options={{ title: '' }} />
      <Stack.Protected guard={profile.role === 'admin'}>
        {/* Draws its own "Cancel · New alarm" header. */}
        <Stack.Screen name="schedule" options={{ headerShown: false, presentation: 'modal' }} />
        <Stack.Screen name="cricket/new" options={{ title: '' }} />
      </Stack.Protected>
    </Stack>
  );
}
