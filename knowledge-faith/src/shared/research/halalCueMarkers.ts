/**
 * Shared goosebump cue-marker helpers (safe for client + server).
 */

import type { StudioCueMarker, StudioCueMarkerKind } from './comparative.ts';

export type { StudioCueMarker, StudioCueMarkerKind };

export interface ReverenceWindow {
  startSec: number;
  endSec: number;
}

/** Build standard cue markers for a mastered episode timeline. */
export function buildHalalCueMarkers(input: {
  totalDurationSec: number;
  hookDurationSec?: number;
  arabicWindows?: readonly ReverenceWindow[];
  duaOffsetSec?: number | null;
  duaDurationSec?: number;
}): StudioCueMarker[] {
  const total = Math.max(0.1, input.totalDurationSec);
  const markers: StudioCueMarker[] = [
    {
      id: 'hook',
      offsetSec: 0,
      durationSec: Math.min(input.hookDurationSec ?? 3, total),
      label: 'Opening hook',
    },
  ];
  for (const w of input.arabicWindows ?? []) {
    if (w.endSec <= w.startSec) continue;
    markers.push({
      id: 'arabic_recitation',
      offsetSec: w.startSec,
      durationSec: Math.max(0.2, w.endSec - w.startSec),
      label: 'Arabic recitation (reverence)',
    });
  }
  const climaxStart = total * 0.85;
  markers.push({
    id: 'climax',
    offsetSec: climaxStart,
    durationSec: Math.max(0.5, total - climaxStart),
    label: 'Climax swell',
  });
  if (typeof input.duaOffsetSec === 'number' && input.duaOffsetSec >= 0) {
    markers.push({
      id: 'dua',
      offsetSec: input.duaOffsetSec,
      durationSec: Math.max(0.5, input.duaDurationSec ?? Math.min(8, total - input.duaOffsetSec)),
      label: 'Closing duʿā',
    });
  }
  return markers;
}

/** Prefer the specified cue in an overlap, otherwise use the latest matching marker. */
export function activeHalalCueMarker(
  markers: readonly StudioCueMarker[],
  currentTimeSec: number,
  preferred?: StudioCueMarkerKind,
): StudioCueMarkerKind | null {
  let active: StudioCueMarkerKind | null = null;
  for (const m of markers) {
    if (currentTimeSec >= m.offsetSec && currentTimeSec < m.offsetSec + m.durationSec) {
      if (m.id === preferred) return m.id;
      active = m.id;
    }
  }
  return active;
}
