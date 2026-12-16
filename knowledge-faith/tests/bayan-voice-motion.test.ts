import assert from 'node:assert/strict';
import test from 'node:test';
import { decayDuringMirrorSeek, measureBayanVoice, measureNarrationRms, type BayanVoiceMotion } from '../src/components/roundtable/bayanVoiceMotion.ts';

const still: BayanVoiceMotion = { level: 0, low: 0, mid: 0, high: 0, attack: 0 };
const bins = new Uint8Array(128);
function tone(amplitude: number) {
  return Uint8Array.from({ length: 256 }, (_, i) =>
    Math.round(128 + amplitude * Math.sin(i * Math.PI / 16)));
}

test('Bayan motion responds to the amplitude of the same phrase, then settles during a gap', () => {
  const quiet = measureBayanVoice(tone(6), bins, 187.5, still, 32);
  const loud = measureBayanVoice(tone(44), bins, 187.5, still, 32);
  assert.ok(quiet.level > 0);
  assert.ok(loud.level > 3 * quiet.level);
  assert.ok(loud.attack > quiet.attack);
  let frame = loud;
  for (let i = 0; i < 25; i++) frame = measureBayanVoice(tone(0), bins, 187.5, frame, 32);
  assert.deepEqual(frame, still);
});

test('Bayan motion separates vocal bands and ignores stale spectrum in digital silence', () => {
  const frequencies = new Uint8Array(128);
  frequencies.fill(255, 13, 40);
  const accented = measureBayanVoice(tone(32), frequencies, 187.5, still, 32);
  assert.ok(accented.high > 0);
  assert.equal(accented.low, 0);
  assert.equal(accented.mid, 0);
  assert.deepEqual(measureBayanVoice(tone(0), frequencies, 187.5, still, 32), still);
});

test('a brief same-stream decoder seek decays the measured envelope within a fixed 160 ms window', () => {
  const measured: BayanVoiceMotion = { level: .8, low: .5, mid: .7, high: .25, attack: .4 };
  const early = decayDuringMirrorSeek(measured, 30);
  const middle = decayDuringMirrorSeek(measured, 80);
  const late = decayDuringMirrorSeek(measured, 145);
  for (const key of ['level', 'low', 'mid', 'high', 'attack'] as const) {
    assert.ok(measured[key] > early[key] && early[key] > middle[key] && middle[key] > late[key] && late[key] > 0);
  }
  assert.ok(early.level > .85 * measured.level);
  assert.deepEqual(decayDuringMirrorSeek(measured, 160), still);
  assert.deepEqual(decayDuringMirrorSeek(measured, 9000), still);
  assert.deepEqual(decayDuringMirrorSeek(still, 16), still);
});

test('narration-only RMS responds to speech and clears immediately in a known music-only interval', () => {
  const quiet = measureNarrationRms(.025, still, 40);
  const loud = measureNarrationRms(.22, still, 40);
  assert.ok(loud.level > quiet.level && quiet.level > 0);
  assert.ok(loud.attack > quiet.attack);
  assert.deepEqual(measureNarrationRms(0, loud, 16), still);
  assert.deepEqual(measureNarrationRms(NaN, loud, 16), still);
});
