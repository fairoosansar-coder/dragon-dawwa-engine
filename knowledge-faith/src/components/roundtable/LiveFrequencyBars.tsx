import type { StudioCueMarkerKind } from '../../shared/research/comparative.ts';
import { StudioAcousticVisualizer } from './StudioAcousticVisualizer.tsx';

/**
 * @deprecated Prefer StudioAcousticVisualizer mode="ribbon".
 * Kept as a thin wrapper so older imports / tests still resolve the silk ribbon.
 */
export function LiveFrequencyBars({
  active,
  barCount: _barCount = 32,
  gold = false,
  cuePulse = null,
  className = '',
  testId = 'live-frequency-bars',
}: {
  active: boolean;
  barCount?: number;
  /** Gold resonance for ar-XA / Arabic scripture segments. */
  gold?: boolean;
  /** Goosebump cue pulse for Harmonic Silk Ribbon. */
  cuePulse?: StudioCueMarkerKind | null;
  className?: string;
  testId?: string;
}) {
  return (
    <StudioAcousticVisualizer
      mode="ribbon"
      active={active}
      gold={gold}
      cuePulse={cuePulse}
      className={className}
      testId={testId}
    />
  );
}
