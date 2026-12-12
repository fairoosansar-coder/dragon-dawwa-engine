import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  agentTimelineCardIconKind,
  asymptoticProgressPercent,
  formatElapsedClock,
  resolveActiveStageIndex,
} from '../src/components/research/SevenAgentCountdownCard.tsx';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const countdown = readFileSync(
  path.join(root, 'src/components/research/SevenAgentCountdownCard.tsx'),
  'utf8',
);
const desk = readFileSync(path.join(root, 'src/views/ResearchDesk.tsx'), 'utf8');

describe('seven-agent real-time progress timeline', () => {
  it('formats elapsed time as MM:SS', () => {
    assert.equal(formatElapsedClock(0), '00:00');
    assert.equal(formatElapsedClock(9), '00:09');
    assert.equal(formatElapsedClock(65), '01:05');
    assert.equal(formatElapsedClock(125), '02:05');
  });

  it('uses an asymptotic percent that never freezes at 96% while still climbing toward 98%', () => {
    const early = asymptoticProgressPercent(5);
    const mid = asymptoticProgressPercent(45);
    const late = asymptoticProgressPercent(180);
    const later = asymptoticProgressPercent(400);
    assert.ok(early < mid);
    assert.ok(mid < late);
    assert.ok(late <= 98);
    assert.ok(later <= 98);
    assert.ok(later >= late);
    // Long runs must keep moving past the old hard 96% clamp.
    assert.ok(late > 96 || later > 96);
  });

  it('removes the remaining-seconds clamp that froze the UI at 1s / 96%', () => {
    assert.equal(countdown.includes('prev > 1 ? prev - 1 : 1'), false);
    assert.equal(/Math\.min\(\s*96\s*,/.test(countdown), false);
    assert.match(countdown, /asymptoticProgressPercent/);
    assert.match(countdown, /countdown-elapsed-clock/);
    assert.match(countdown, /data-progress-mode="elapsed-asymptotic"/);
    assert.match(countdown, /AGENT_PHASES/);
    assert.match(countdown, /agent-progress-bar/);
    assert.match(countdown, /Checking Al-Mukhtasar & Ibn Kathir/);
    assert.match(countdown, /Verifying Kutub al-Sittah chains/);
    assert.match(countdown, /Mapping 4-Madhhab consensus/);
    assert.match(countdown, /Agent 07 Composing Spoken Bayan/);
    assert.match(countdown, /complete \? 100/);
  });

  it('exposes a mid-search Cancel control next to the live timeline chrome', () => {
    assert.match(countdown, /research-countdown-cancel/);
    assert.match(countdown, /onCancel/);
    assert.match(countdown, /CANCEL_LABEL/);
    assert.match(countdown, /ரத்து செய்/);
    assert.match(countdown, /අවලංගු කරන්න/);
  });

  it('wires live backend / job stage telemetry into the Research Desk countdown', () => {
    assert.match(desk, /backendStep=\{/);
    assert.match(desk, /comparativeResult\?\.asyncStage/);
    assert.match(desk, /job\.progress\?\.step/);
    assert.match(desk, /composing/);
  });

  it('shows a checkmark on green-complete / holding cards, spinner only while active', () => {
    assert.equal(agentTimelineCardIconKind('completed'), 'check');
    assert.equal(agentTimelineCardIconKind('holding'), 'check');
    assert.equal(agentTimelineCardIconKind('active'), 'spinner');
    assert.equal(agentTimelineCardIconKind('pending'), 'role');
    assert.match(countdown, /agentTimelineCardIconKind/);
    assert.match(countdown, /agent-timeline-complete-check/);
    assert.match(countdown, /if \(raw >= 100\) return 100/);
    // Holding must not keep the searching-circle spinner once the card is green-complete.
    assert.equal(countdown.includes('isCurrent || isHolding ? (\n                        <AudioLoadingSpinner'), false);
    assert.match(
      countdown,
      /iconKind === 'check' \?[\s\S]*?agent-timeline-complete-check[\s\S]*?iconKind === 'spinner' \?[\s\S]*?AudioLoadingSpinner/,
    );
  });

  it('keeps Stage 7 when every phase is completed but the job is still running', () => {
    const allCompleted = Array.from({ length: 7 }, () => ({ status: 'completed' as const }));
    assert.equal(resolveActiveStageIndex(allCompleted, false), 6);
    assert.equal(resolveActiveStageIndex(allCompleted, true), 6);

    const midRun = [
      { status: 'completed' as const },
      { status: 'completed' as const },
      { status: 'holding' as const },
      { status: 'active' as const },
      { status: 'pending' as const },
      { status: 'pending' as const },
      { status: 'pending' as const },
    ];
    assert.equal(resolveActiveStageIndex(midRun, false), 3);
    assert.match(countdown, /resolveActiveStageIndex/);
  });
});
