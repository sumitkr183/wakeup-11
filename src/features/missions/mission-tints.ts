import type { ClayColor } from '@/constants/theme';

import type { ActiveMission } from './missions';

/** The clay colour each mission wears in the picker and on its mission screen. */
export const MISSION_TINTS: Record<ActiveMission, ClayColor> = {
  dance: 'lilac',
  sing: 'sky',
  shake: 'pink',
  squats: 'mint',
  math: 'yellow',
  photo: 'peach',
};
