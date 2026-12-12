import { StudioAcousticVisualizer } from './StudioAcousticVisualizer.tsx';

/**
 * @deprecated Prefer StudioAcousticVisualizer mode="ribbon".
 * Kept as a thin wrapper so older imports / tests still resolve the silk ribbon.
 */
export function LiveFrequencyBars({
  active,
  barCount: _barCount = 32,
  gold = false,
  className = '',
  testId = 'live-frequency-bars',
}: {
  active: boolean;
  barCount?: number;
  /** Gold resonance for ar-XA / Arabic scripture segments. */
  gold?: boolean;
  className?: string;
  testId?: string;
}) {
  return (
    <StudioAcousticVisualizer
      mode="ribbon"
      active={active}
      gold={gold}
      className={className}
      testId={testId}
    />
  );
}
