import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pcmToWav } from '../src/server/wav.ts';
import { bayanNarrationEnvelope } from '../src/server/audio/bayanNarrationEnvelope.ts';

test('isolated narration records quiet speech, true silence, stronger speech and the last partial window', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'bayan-envelope-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'speech.wav');
  const frames = 320; // 40 ms at 8 kHz.
  const pcm = Buffer.alloc((frames * 3 + 10) * 2 * 2);
  for (let i = 0; i < pcm.length / 4; i++) {
    const value = i < frames ? 1024 : i < frames * 2 ? 0 : 16384;
    pcm.writeInt16LE(value, i * 4);
    pcm.writeInt16LE(-value, i * 4 + 2);
  }
  const wav = pcmToWav(pcm, 8000);
  wav.writeUInt16LE(2, 22);
  wav.writeUInt32LE(32000, 28);
  wav.writeUInt16LE(4, 32);
  await writeFile(file, wav);
  const envelope = await bayanNarrationEnvelope(file);
  assert.deepEqual([...Buffer.from(envelope!, 'base64')], [8, 0, 128, 128]);

  await writeFile(file, wav.subarray(0, 50));
  assert.equal(await bayanNarrationEnvelope(file), undefined);
});
