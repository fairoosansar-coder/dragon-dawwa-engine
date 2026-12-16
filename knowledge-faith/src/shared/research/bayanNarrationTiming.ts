export const BAYAN_RMS_FRAME_MS = 40;

export interface BayanNarrationTiming {
  offsetSec: number;
  durationSec: number;
  /** One base64-encoded unsigned RMS byte per 40 ms of unmixed narration. */
  voiceRms40ms?: string;
}

/**
 * A zero is a known gap (or unavailable timing), while null permits the legacy
 * analyser only inside a recorded speech clip. Clips are in master media time,
 * so seeking or changing speed does not shift the narration signal.
 */
export function createBayanNarrationSampler(timings: readonly BayanNarrationTiming[]) {
  const clips = timings
    .filter(t => t && Number.isFinite(t.offsetSec) && t.offsetSec >= 0
      && Number.isFinite(t.durationSec) && t.durationSec > 0)
    .map(t => {
      let frames: string | undefined;
      if (t.voiceRms40ms != null) {
        try {
          frames = atob(t.voiceRms40ms);
        } catch {
          frames = '';
        }
      }
      return { start: t.offsetSec, end: t.offsetSec + t.durationSec, frames };
    })
    .sort((a, b) => a.start - b.start);

  return (timeSec: number): number | null => {
    if (!Number.isFinite(timeSec)) return 0;
    // Upper bound makes backwards/forwards seeks as cheap as sequential reads.
    let lo = 0;
    let hi = clips.length;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (clips[mid]!.start <= timeSec) lo = mid + 1;
      else hi = mid;
    }
    const clip = clips[lo - 1];
    if (!clip || timeSec >= clip.end) return 0;
    if (clip.frames === undefined) return null;
    const index = Math.floor((timeSec - clip.start) * 1000 / BAYAN_RMS_FRAME_MS + 1e-8);
    return index < clip.frames.length ? clip.frames.charCodeAt(index) / 255 : 0;
  };
}
