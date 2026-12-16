import type { CSSProperties } from 'react';
import { WALL_THEME_IDS, type WallPostTheme } from '../shared/wallTheme.ts';

interface Palette {
  label: string;
  canvasStops: [string, string, string];
  inkHex: string;
  mutedHex: string;
  accentHex: string;
  onAccentHex: string;
  borderHex: string;
  swatchHex: string;
}

export interface WallThemeSpec extends Palette {
  id: WallPostTheme;
  cssGradient: string;
}

const palettes: Record<WallPostTheme, Palette> = {
  emerald: {
    label: 'Emerald', canvasStops: ['#103B33', '#194C40', '#133D36'],
    inkHex: '#FCFAED', mutedHex: '#CEE1D6', accentHex: '#F1D69A', onAccentHex: '#24372B',
    borderHex: '#719080', swatchHex: '#215244',
  },
  sage: {
    label: 'Sage', canvasStops: ['#EFF5EA', '#E2EFDF', '#D4E5D3'],
    inkHex: '#203E31', mutedHex: '#405B4B', accentHex: '#2F6049', onAccentHex: '#FFFFFF',
    borderHex: '#A0B9A1', swatchHex: '#AAC7A9',
  },
  sapphire: {
    label: 'Sapphire', canvasStops: ['#EEF5F9', '#E1EDF5', '#D0E2F0'],
    inkHex: '#1C384C', mutedHex: '#405D72', accentHex: '#265977', onAccentHex: '#FFFFFF',
    borderHex: '#9BB5C8', swatchHex: '#A3C3DC',
  },
  amber: {
    label: 'Amber', canvasStops: ['#FBF4E3', '#F4E8D1', '#EDDDC0'],
    inkHex: '#483522', mutedHex: '#69543A', accentHex: '#795222', onAccentHex: '#FFFFFF',
    borderHex: '#C7AE85', swatchHex: '#D9B679',
  },
  amethyst: {
    label: 'Amethyst', canvasStops: ['#F6F1F7', '#EDE3F1', '#E3D9EB'],
    inkHex: '#44364F', mutedHex: '#605269', accentHex: '#694D77', onAccentHex: '#FFFFFF',
    borderHex: '#BAA7C3', swatchHex: '#BCA5C9',
  },
  obsidian: {
    label: 'Obsidian', canvasStops: ['#23303C', '#303F4D', '#24323E'],
    inkHex: '#F6F5F0', mutedHex: '#CFD9E1', accentHex: '#E5D1A6', onAccentHex: '#24303C',
    borderHex: '#7A8A91', swatchHex: '#374655',
  },
};

export const WALL_THEME_LIST: WallThemeSpec[] = WALL_THEME_IDS.map(id => {
  const palette = palettes[id];
  return { ...palette, id, cssGradient: `linear-gradient(135deg, ${palette.canvasStops.join(', ')})` };
});

export const WALL_THEMES = Object.fromEntries(WALL_THEME_LIST.map(spec => [spec.id, spec])) as Record<WallPostTheme, WallThemeSpec>;

export function wallThemeStyle(id: WallPostTheme): CSSProperties & Record<`--wall-${string}`, string> {
  const palette = WALL_THEMES[id];
  return {
    '--wall-gradient': palette.cssGradient,
    '--wall-surface': palette.canvasStops[0],
    '--wall-ink': palette.inkHex,
    '--wall-muted': palette.mutedHex,
    '--wall-accent': palette.accentHex,
    '--wall-on-accent': palette.onAccentHex,
    '--wall-border': palette.borderHex,
  };
}
