import assert from 'node:assert/strict';
import test from 'node:test';
import { decayBayanVoice, measureBayanVoice, type BayanVoiceMotion } from '../src/components/roundtable/bayanVoiceMotion.ts';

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

test('Bayan motion eases down across brief analyser realignment instead of blanking to silence', () => {
  const frequencies = new Uint8Array(128).fill(180);
  const spoken = measureBayanVoice(tone(40), frequencies, 187.5, still, 32);
  const bridged = decayBayanVoice(spoken, 32);
  assert.ok(bridged.level > 0 && bridged.level < spoken.level);
  assert.ok(bridged.low > 0 && bridged.low < spoken.low);
  assert.ok(bridged.mid > 0 && bridged.mid < spoken.mid);
  assert.ok(bridged.high > 0 && bridged.high < spoken.high);
  assert.ok(bridged.attack > 0 && bridged.attack < spoken.attack);
  let frame = bridged;
  for (let i = 0; i < 25; i++) frame = decayBayanVoice(frame, 32);
  assert.deepEqual(frame, still);
});
