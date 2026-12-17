/** Render and cache identity for explicit studio Arabic voice selection. */
export const STUDIO_ARABIC_REVISION = 'studio-arabic-dialogue-v1';
export type StudioArabicMode = 'bayan' | 'podcast' | 'agent';

export function isStudioArabicMode(value: unknown): value is StudioArabicMode {
  return value === 'bayan' || value === 'podcast' || value === 'agent';
}
