import { useProfile } from '@/features/auth/session-provider';
import { CricketHome } from '@/features/cricket/cricket-home';

export default function CricketScreen() {
  const profile = useProfile();
  return <CricketHome profile={profile} />;
}
