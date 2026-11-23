import { colors } from '@/constants/theme';

import { ClaySurface, type ClayVariant } from './clay-surface';
import { Icon, type IconName } from './icon';

type IconCircleProps = {
  name: IconName;
  size?: number;
  color?: string;
  /** Clay colour of the disc. */
  variant?: ClayVariant;
};

/** An icon on a small clay disc, for list rows, tips and empty states. */
export function IconCircle({ name, size = 40, color = colors.onClay, variant = 'peach' }: IconCircleProps) {
  return (
    <ClaySurface
      variant={variant}
      elevation="sm"
      rounded={size / 2}
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={name} size={Math.round(size * 0.5)} color={color} />
    </ClaySurface>
  );
}
