import type { SFSymbol } from 'expo-symbols';

import type { CategoryKey } from './categories';

export const CATEGORY_STYLE: Record<CategoryKey, { symbol: SFSymbol; tint: string }> = {
  duplicates: { symbol: 'square.on.square', tint: '#5856D6' },
  live: { symbol: 'livephoto', tint: '#AF52DE' },
  videos: { symbol: 'video.fill', tint: '#FF9500' },
  screenshots: { symbol: 'camera.viewfinder', tint: '#32ADE6' },
  bursts: { symbol: 'square.stack.3d.down.right.fill', tint: '#FF2D55' },
  biggest: { symbol: 'externaldrive.fill', tint: '#8E8E93' },
};
