import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBayanNarrationSampler } from '../src/shared/research/bayanNarrationTiming.ts';

test('new mastered visuals sample only recorded voice RMS, including quiet words and a pause inside a clip', () => {
  const read = createBayanNarrationSampler([{
    offsetSec: 3, durationSec: .20, voiceRms40ms: Buffer.from([3, 20, 0, 0, 46]).toString('base64'),
  }]);
  assert.equal(read(2.95), 0);
  assert.equal(read(3), 3 / 255);
  assert.equal(read(3.04), 20 / 255);
  assert.equal(read(3.08), 0);
  assert.equal(read(3.15), 0);
  assert.equal(read(3.17), 46 / 255);
  assert.equal(read(3.20), 0);
  assert.equal(read(3.05), 20 / 255); // Seek backwards.
});

test('legacy mastered visuals can follow the analyser only in a known speech window', () => {
  const read = createBayanNarrationSampler([
    { offsetSec: 5, durationSec: 1 }, { offsetSec: 3, durationSec: 1 },
    { offsetSec: NaN, durationSec: 1 }, { offsetSec: 1, durationSec: -2 },
  ]);
  assert.equal(read(.5), 0); // Intro pad
  assert.equal(read(3), null);
  assert.equal(read(4), 0); // Chime and breath
  assert.equal(read(5.1), null);
  assert.equal(read(8), 0); // Outro pad
  assert.equal(read(NaN), 0);
  assert.equal(createBayanNarrationSampler([])(1), 0);
});

test('incomplete or corrupt new narration metadata stays still when a reliable sample is unavailable', () => {
  const read = createBayanNarrationSampler([
    { offsetSec: 0, durationSec: 2, voiceRms40ms: '!' },
    { offsetSec: 2, durationSec: 5, voiceRms40ms: 'QA==' },
  ]);
  assert.equal(read(0), 0);
  assert.equal(read(2), 64 / 255);
  assert.equal(read(3), 0);
});
