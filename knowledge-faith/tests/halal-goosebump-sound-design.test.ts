import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  activeHalalCueMarker,
  buildHalalCueMarkers,
} from '../src/shared/research/halalCueMarkers.ts';
import {
  agentStingerId,
  buildClimaxPadVolumeExpression,
  buildReverenceVolumeExpression,
  dbToLinear,
  ensureHalalStem,
  enforceHalalGoosebumpPrompt,
  HALAL_STEM_SPECS,
  isArabicBayanSegmentId,
  mergeReverenceWindows,
  proceduralHalalStemWavBase64,
  publicHalalStemPath,
  HALAL_DRONE_D2_HZ,
  HALAL_DUFF_BPM_SLOW,
} from '../src/server/audio/halalSoundDesign.ts';
import { mixComparativeEpisode } from '../src/server/audio/comparativeEpisodeMix.ts';
import { pcmToWav } from '../src/server/wav.ts';
import { buildGuaranteedSevenAgentStudioCues } from '../src/shared/research/sevenAgentStudioCues.ts';
import { stampRoundtableChapters } from '../src/shared/sevenAgentTypes.ts';

function toneWavBase64(durationSec = 0.6, hz = 220): string {
  const sampleRate = 44100;
  const samples = Math.floor(sampleRate * durationSec);
  const pcm = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) {
    const t = i / sampleRate;
    const env = Math.min(1, t / 0.04) * Math.min(1, (durationSec - t) / 0.06);
    pcm.writeInt16LE(((Math.sin(2 * Math.PI * hz * t) * 0.28 * env) * 32767) | 0, i * 2);
  }
  return pcmToWav(pcm, sampleRate).toString('base64');
}

describe('halal goosebump sound design', () => {
  it('catalog covers Bayan, Roundtable, and Agents 01–07 stems', () => {
    const ids = HALAL_STEM_SPECS.map(s => s.id);
    assert.ok(ids.includes('bayan_intro_swell'));
    assert.ok(ids.includes('bayan_vocal_pad_loop'));
    assert.ok(ids.includes('bayan_climax_choir_swell'));
    assert.ok(ids.includes('podcast_hook_pulse'));
    assert.ok(ids.includes('podcast_transition_whoosh'));
    assert.ok(ids.includes('arabic_revelation_aura'));
    for (const seat of ['01', '02', '03', '04', '05', '06', '07'] as const) {
      assert.equal(agentStingerId(seat), `agent_${seat}_stinger`);
      assert.ok(ids.includes(`agent_${seat}_stinger`));
    }
    const pad = HALAL_STEM_SPECS.find(s => s.id === 'bayan_vocal_pad_loop');
    assert.equal(pad?.durationSeconds, 16);
    assert.equal(pad?.seamlessLoop, true);
  });

  it('enforces instrument-free prompts', () => {
    const user = 'soft violin and synth pad with flute melody under speech';
    const cleaned = enforceHalalGoosebumpPrompt(user);
    // Strip the shared guardrail prefix so we only assert on the caller prompt residue.
    const residue = cleaned
      .replace(/^Strictly halal[\s\S]*?Low, soft, sparse, contemplative, under speech\.\s*/i, '')
      .trim();
    assert.equal(/\bviolin\b/i.test(residue), false);
    assert.equal(/\bflute\b/i.test(residue), false);
    assert.equal(/\bsynth\b/i.test(residue), false);
    assert.equal(/\bpiano\b/i.test(residue), false);
    assert.match(cleaned, /halal|vocal|duff/i);
  });

  it('exposes public/audio/stems seed path and louder D2/A2 procedural floor', () => {
    assert.equal(HALAL_DRONE_D2_HZ > 70, true);
    assert.equal(HALAL_DUFF_BPM_SLOW, 58);
    const pad = HALAL_STEM_SPECS.find(s => s.id === 'bayan_vocal_pad_loop')!;
    const wav = Buffer.from(proceduralHalalStemWavBase64(pad), 'base64');
    let peak = 0;
    for (let i = 44; i < wav.length; i += 2) {
      peak = Math.max(peak, Math.abs(wav.readInt16LE(i)));
    }
    assert.ok(peak > 4000, `procedural bed peak ${peak} should be audible`);
    const pub = publicHalalStemPath('bayan_vocal_pad_loop');
    assert.ok(pub, 'public/audio/stems bayan_vocal_pad_loop.wav should exist');
  });

  it('seamless loop stems skip baked edge fades', () => {
    const loopSpec = HALAL_STEM_SPECS.find(s => s.id === 'bayan_vocal_pad_loop')!;
    assert.equal(loopSpec.seamlessLoop, true);
    const wav = Buffer.from(proceduralHalalStemWavBase64(loopSpec), 'base64');
    // Phase-closed loops start/end near zero by design; assert mid energy instead of edge fades.
    const mid = wav.readInt16LE(44 + Math.floor((wav.length - 44) / 4) * 2);
    const quarter = wav.readInt16LE(44 + Math.floor((wav.length - 44) / 8) * 2);
    assert.ok(Math.abs(mid) > 20 || Math.abs(quarter) > 20);
  });

  it('builds procedural stems with RIFF headers and distinct seeds', () => {
    const a = Buffer.from(
      proceduralHalalStemWavBase64({
        id: 'agent_01_stinger',
        durationSeconds: 1.2,
        kind: 'sfx',
        proceduralSeed: 0xa601,
      }),
      'base64',
    );
    const b = Buffer.from(
      proceduralHalalStemWavBase64({
        id: 'agent_07_stinger',
        durationSeconds: 1.2,
        kind: 'sfx',
        proceduralSeed: 0xa607,
      }),
      'base64',
    );
    assert.equal(a.toString('ascii', 0, 4), 'RIFF');
    assert.equal(b.toString('ascii', 0, 4), 'RIFF');
    assert.notEqual(a.equals(b), true);
  });

  it('preferProcedural never poisons the shared named-stem cache', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'halal-stem-ephemeral-'));
    const prev = process.env.DD_PERSIST_DIR;
    const prevKey = process.env.ELEVENLABS_API_KEY;
    const prevAlias = process.env.LEVENLABS_API_KEY;
    process.env.DD_PERSIST_DIR = dir;
    delete process.env.ELEVENLABS_API_KEY;
    delete process.env.LEVENLABS_API_KEY;
    try {
      const ephemeral = await ensureHalalStem('agent_03_stinger', {
        forceRefresh: true,
        preferProcedural: true,
      });
      assert.equal(ephemeral.engine, 'procedural-fallback');
      assert.equal(ephemeral.absolutePath, null);
      assert.equal(ephemeral.cached, false);
      // Mixer path can still populate the shared cache afterward.
      const mixed = await ensureHalalStem('agent_03_stinger', { forceRefresh: true });
      assert.ok(mixed.absolutePath);
      assert.ok(existsSync(mixed.absolutePath!));
      const reused = await ensureHalalStem('agent_03_stinger', { preferProcedural: true });
      assert.equal(reused.cached, true);
      assert.equal(reused.engine, 'disk-cache');
    } finally {
      if (prev === undefined) delete process.env.DD_PERSIST_DIR;
      else process.env.DD_PERSIST_DIR = prev;
      if (prevKey === undefined) delete process.env.ELEVENLABS_API_KEY;
      else process.env.ELEVENLABS_API_KEY = prevKey;
      if (prevAlias === undefined) delete process.env.LEVENLABS_API_KEY;
      else process.env.LEVENLABS_API_KEY = prevAlias;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('caches stems on disk under DD_PERSIST_DIR (procedural when unpaid)', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'dd-halal-stems-'));
    const prev = process.env.DD_PERSIST_DIR;
    process.env.DD_PERSIST_DIR = dir;
    // Force procedural path for CI determinism — never invent keys.
    const prevKey = process.env.ELEVENLABS_API_KEY;
    const prevAlias = process.env.LEVENLABS_API_KEY;
    delete process.env.ELEVENLABS_API_KEY;
    delete process.env.LEVENLABS_API_KEY;
    try {
      const first = await ensureHalalStem('podcast_transition_whoosh', { forceRefresh: true });
      assert.ok(first.audioBase64.length > 64);
      assert.ok(first.engine === 'procedural-fallback' || first.engine === 'disk-cache');
      const second = await ensureHalalStem('podcast_transition_whoosh');
      assert.equal(second.cached, true);
      assert.equal(second.engine, 'disk-cache');
      if (second.absolutePath) assert.ok(existsSync(second.absolutePath));
    } finally {
      if (prev === undefined) delete process.env.DD_PERSIST_DIR;
      else process.env.DD_PERSIST_DIR = prev;
      if (prevKey === undefined) delete process.env.ELEVENLABS_API_KEY;
      else process.env.ELEVENLABS_API_KEY = prevKey;
      if (prevAlias === undefined) delete process.env.LEVENLABS_API_KEY;
      else process.env.LEVENLABS_API_KEY = prevAlias;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('builds reverence / climax volume expressions and cue markers', () => {
    const rev = buildReverenceVolumeExpression(
      [{ startSec: 5, endSec: 8 }],
      -19,
      -48,
      0.4,
      0.5,
    );
    assert.match(rev, /between\(t/);
    assert.ok(dbToLinear(-48) < dbToLinear(-19));
    const climax = buildClimaxPadVolumeExpression(100, 0, 4.5, 2.5, 0.15);
    assert.ok(climax.climaxStartSec > 84 && climax.climaxStartSec < 86);
    const markers = buildHalalCueMarkers({
      totalDurationSec: 100,
      hookDurationSec: 8,
      arabicWindows: [{ startSec: 5, endSec: 8 }],
      duaOffsetSec: 90,
    });
    assert.deepEqual(
      markers.map(m => m.id),
      ['hook', 'arabic_recitation', 'climax', 'dua'],
    );
    assert.equal(activeHalalCueMarker(markers, 6), 'arabic_recitation');
    assert.equal(activeHalalCueMarker(markers, 92), 'dua');
    assert.ok(isArabicBayanSegmentId('bayan:anchor:narrator:ar0'));
  });

  it('keeps the Bayan orb gold only inside the recitation window when a climax overlaps it', () => {
    const cues = buildHalalCueMarkers({ totalDurationSec: 100, arabicWindows: [{ startSec: 87, endSec: 92 }] });
    assert.equal(activeHalalCueMarker(cues, 89), 'climax');
    assert.equal(activeHalalCueMarker(cues, 87, 'arabic_recitation'), 'arabic_recitation');
    assert.equal(activeHalalCueMarker(cues, 92, 'arabic_recitation'), 'climax');
  });

  it('merges overlapping reverence windows and lets reverence win over hook duck', () => {
    const merged = mergeReverenceWindows([
      { startSec: 10, endSec: 12 },
      { startSec: 12.28, endSec: 15 },
    ]);
    assert.equal(merged.length, 1);
    assert.equal(merged[0]!.startSec, 10);
    assert.equal(merged[0]!.endSec, 15);

    const hookDuck = dbToLinear(-22).toFixed(6);
    const bedLin = dbToLinear(-19).toFixed(6);
    const outsideHook = `if(lt(t\\,8)\\,${hookDuck}\\,${bedLin})`;
    const expr = buildReverenceVolumeExpression(
      [{ startSec: 3, endSec: 6 }],
      -19,
      -48,
      0.4,
      0.5,
      outsideHook,
    );
    // Outside expression nests under reverence — hook must not wrap the whole chain.
    assert.match(expr, /between\(t/);
    assert.match(expr, new RegExp(dbToLinear(-48).toFixed(6).replace('.', '\\.')));
    assert.ok(expr.startsWith('if(between'));
    assert.ok(!expr.startsWith('if(lt(t'));
  });

  it('does not map comparative cue: ids onto roundtable goosebump stems', () => {
    const src = readFileSync(
      path.join(
        path.dirname(fileURLToPath(import.meta.url)),
        '../src/server/audio/comparativeEpisodeMix.ts',
      ),
      'utf8',
    );
    assert.match(src, /if \(id\.startsWith\('cue:'\)\) return null/);
    assert.match(src, /seven:music:closing-hum/);
    assert.match(src, /outsideHook/);
    assert.match(src, /atrim=0:/);
  });

  it('roundtable cues prefer hook pulse + whoosh + revelation aura', () => {
    const turns = stampRoundtableChapters([
      { speaker: 'Brother Feroz (Host)', role: 'Host', voiceProfile: 'tariq', text: 'Hook.' },
      { speaker: 'Dr. Tariq al-Mansoor', role: 'Hadith', voiceProfile: 'tariq', text: 'Evidence.' },
      { speaker: 'Shaykh Farhan al-Rashed', role: 'Fiqh', voiceProfile: 'yusuf', text: 'Fiqh.' },
      { speaker: 'Dr. Zainab al-Mubarak', role: 'Science', voiceProfile: 'noor', text: 'Science.' },
      { speaker: 'Brother Feroz (Host)', role: 'Host', voiceProfile: 'tariq', text: 'Du’a.' },
    ]);
    const cues = buildGuaranteedSevenAgentStudioCues(turns);
    assert.ok(cues.some(c => c.id.includes('podcast_hook_pulse')));
    assert.ok(cues.some(c => c.id.includes('podcast_transition_whoosh')));
    assert.ok(cues.some(c => c.id.includes('arabic_revelation_aura')));
  });

  it('mixComparativeEpisode returns cueMarkers and honors arabic kind', async () => {
    const mix = await mixComparativeEpisode({
      clips: [
        {
          lineId: 'rt:0',
          speaker: 'Host',
          audioBase64: toneWavBase64(0.5, 180),
          mimeType: 'audio/wav',
          kind: 'vernacular',
        },
        {
          lineId: 'rt:1',
          speaker: 'Tariq',
          audioBase64: toneWavBase64(0.7, 200),
          mimeType: 'audio/wav',
          kind: 'arabic',
        },
        {
          lineId: 'rt:2',
          speaker: 'Yusuf',
          audioBase64: toneWavBase64(0.6, 160),
          mimeType: 'audio/wav',
          kind: 'vernacular',
        },
      ],
      cues: [
        {
          id: 'seven:sfx:podcast_hook_pulse',
          type: 'sfx',
          prompt: 'hook',
          durationSeconds: 1.2,
          beforeLineId: 'rt:0',
          actId: 'opening_scene',
        },
        {
          id: 'seven:music:opening-hum',
          type: 'music',
          prompt: 'bed',
          durationSeconds: 4,
          beforeLineId: 'rt:0',
          actId: 'opening_scene',
        },
      ],
      bedDb: -19,
      chimeDb: -15,
      gapMs: 120,
    });
    assert.equal(mix.ok, true);
    assert.ok(Array.isArray(mix.cueMarkers));
    assert.ok(mix.cueMarkers.some(m => m.id === 'hook'));
    assert.ok(mix.cueMarkers.some(m => m.id === 'arabic_recitation'));
    assert.ok(mix.cueMarkers.some(m => m.id === 'climax'));
    assert.equal(mix.speechTimings.some(t => t.kind === 'arabic'), true);
    assert.ok(mix.audioBase64 && mix.audioBase64.length > 64);
    // Smoke: write artifact for manual listen when desired.
    const out = path.join(tmpdir(), `halal-rt-smoke-${Date.now()}.mp3`);
    try {
      if (mix.mimeType.includes('mpeg') || mix.mimeType.includes('mp3')) {
        const { writeFileSync } = await import('node:fs');
        writeFileSync(out, Buffer.from(mix.audioBase64, 'base64'));
        assert.ok(readFileSync(out).length > 64);
      }
    } finally {
      try {
        rmSync(out, { force: true });
      } catch {
        /* ignore */
      }
    }
  });
});
