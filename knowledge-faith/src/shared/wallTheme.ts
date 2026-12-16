export const WALL_THEME_IDS = ['emerald', 'sage', 'sapphire', 'amber', 'amethyst', 'obsidian'] as const;

export type WallPostTheme = typeof WALL_THEME_IDS[number];
type WallContent = 'verse' | 'hadith' | 'podcast' | 'good_deed';

export function defaultWallTheme(content: WallContent): WallPostTheme {
  switch (content) {
    case 'good_deed': return 'sage';
    case 'podcast': return 'sapphire';
    case 'hadith': return 'amber';
    case 'verse': return 'emerald';
  }
}

export function sanitizeWallTheme(value: unknown, fallback: WallPostTheme = 'emerald'): WallPostTheme {
  return WALL_THEME_IDS.find(theme => theme === value) ?? fallback;
}

export function resolveWallPostTheme(post: { theme?: unknown; type?: unknown; hadithCollection?: unknown }): WallPostTheme {
  const content = post.type === 'podcast' || post.type === 'good_deed'
    ? post.type : post.hadithCollection ? 'hadith' : 'verse';
  return sanitizeWallTheme(post.theme, defaultWallTheme(content));
}
