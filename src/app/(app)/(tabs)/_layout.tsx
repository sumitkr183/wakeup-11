import { Tabs } from 'expo-router/js-tabs';
import type { ColorValue } from 'react-native';

import { Icon, type IconName } from '@/components/ui/icon';
import { TabBar } from '@/components/ui/tab-bar';
import { colors } from '@/constants/theme';

function tabIcon(name: IconName) {
  return function TabIcon({ color, size }: { color: ColorValue; size: number }) {
    return <Icon name={name} size={size} color={color} />;
  };
}

export default function TabsLayout() {
  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: colors.background },
      }}>
      <Tabs.Screen name="index" options={{ title: 'Alarms', tabBarIcon: tabIcon('alarm') }} />
      <Tabs.Screen name="friends" options={{ title: 'Friends', tabBarIcon: tabIcon('people') }} />
      <Tabs.Screen name="cricket" options={{ title: 'Cricket', tabBarIcon: tabIcon('cricket') }} />
    </Tabs>
  );
}
