import { router } from 'expo-router';
import { useEffect } from 'react';

import { useProfile } from '@/features/auth/session-provider';
import { AdminHome } from '@/features/home/admin-home';
import { MemberHome } from '@/features/home/member-home';
import { consumeSetupNeeded } from '@/features/onboarding/setup-flag';

export default function HomeScreen() {
  const profile = useProfile();

  // Right after sign-up: step 2 of 2, "Make sure it actually rings".
  useEffect(() => {
    if (consumeSetupNeeded()) router.push({ pathname: '/permissions', params: { setup: '1' } });
  }, []);

  return profile.role === 'admin' ? <AdminHome profile={profile} /> : <MemberHome profile={profile} />;
}
