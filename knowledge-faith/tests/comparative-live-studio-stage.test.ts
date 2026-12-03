import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('Comparative Live Studio Stage UI', () => {
  it('ships reactive orbs, atmosphere pill, source drawer, and audio analyser tap', () => {
    const stage = readFileSync(
      path.join(root, 'src/components/research/ComparativeLiveStudioStage.tsx'),
      'utf8',
    );
    const audio = readFileSync(path.join(root, 'src/lib/audio.ts'), 'utf8');
    const board = readFileSync(
      path.join(root, 'src/components/research/SevenAgentResearchBoard.tsx'),
      'utf8',
    );

    assert.match(stage, /studio-voice-orbs/);
    assert.match(stage, /studio-atmosphere-pill/);
    assert.match(stage, /comparative-source-drawer/);
    assert.match(stage, /AnalyserNode|createAnalyser/);
    assert.match(stage, /getSharedAudioElement/);
    assert.match(stage, /ACT I · THE CONCRETE SCENE/);
    assert.match(stage, /opacity: 0\.55|opacity = .*0\.55/);
    assert.match(audio, /export function getSharedAudioElement/);
    assert.match(board, /ComparativeLiveStudioStage/);
    assert.match(board, /comparativeStudioCues/);
  });
});
