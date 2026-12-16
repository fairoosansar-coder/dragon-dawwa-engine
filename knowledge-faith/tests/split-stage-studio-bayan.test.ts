import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  AGENT07_ORATOR_BAYAN_CRAFT,
  dossierLanguageInstruction,
} from '../src/server/research/agentConfig.ts';
import { CREATIVE_WRITER_TEMPERATURE } from '../src/server/synthesisModels.ts';
import {
  containsArabicScript,
  splitArabicSpans,
} from '../src/components/roundtable/scriptDisplay.ts';

import { resolveSpeechStartChunkIndex } from '../src/lib/lineByLineTts.ts';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

describe('Split-stage studio + Master Bayan Screenwriter', () => {
  const pack = read('src/components/research/UnifiedStudioPack.tsx');
  const stage = read('src/components/roundtable/RoundtableStage.tsx');
  const tele = read('src/components/roundtable/LiveSyncedTeleprompter.tsx');
  const bars = read('src/components/roundtable/LiveFrequencyBars.tsx');
  const visualizer = read('src/components/roundtable/StudioAcousticVisualizer.tsx');
  const orb = read('src/components/roundtable/RoundtableOrb.tsx');
  const css = read('src/index.css');
  const models = read('src/server/synthesisModels.ts');
  const service = read('src/server/sevenAgentService.ts');

  it('Card B pack uses lg 5/7 side-by-side orbs + live teleprompter', () => {
    assert.match(stage, /lg:grid-cols-12/);
    assert.match(stage, /lg:col-span-5/);
    assert.match(stage, /lg:col-span-7/);
    assert.match(stage, /roundtable-pack-split/);
    assert.match(stage, /roundtable-pack-orbs/);
    assert.match(stage, /roundtable-pack-teleprompter/);
    assert.match(stage, /LiveSyncedTeleprompter/);
    assert.match(stage, /data-pack-split=\{pack \? 'side-by-side'/);
    assert.match(pack, /chapterPills=\{chapterPills\}/);
    assert.match(pack, /onSeekIndex/);
    assert.match(pack, /const STUDIO_UI_LANG = 'en'/);
    for (const name of ['Opening', 'Welcome', 'Scriptural', 'Climax', 'Close']) {
      assert.ok(pack.includes(`'${name}'`));
    }
  });

  it('Card A Bayan uses reactive emblem left + Bayan teleprompter right', () => {
    assert.match(pack, /bayan-pack-split/);
    assert.match(pack, /bayan-reactive-emblem/);
    assert.match(pack, /bayan-pack-teleprompter/);
    assert.match(pack, /mode="bayan"/);
    assert.match(pack, /gold=\{bayanArabicLive && bayanIsPlaying\}/);
    assert.match(pack, /bayan-astrolabe-mandala/);
    assert.match(pack, /StudioAcousticVisualizer/);
    assert.match(visualizer, /mode === 'mandala'/);
    assert.match(orb, /goldResonance/);
    assert.match(orb, /orb--gold-resonance/);
    assert.match(css, /orb--gold-resonance/);
  });

  it('honors Bayan timeline/chapter seek index (not always start at 0)', () => {
    assert.match(pack, /requestMix\('bayan', index, \{ chapterSeek: true \}/);
    assert.match(pack, /requestMix\('bayan', target, \{ chapterSeek: true \}/);
    // chapterSeek path must jumpToSource / startBayanLineByLine(seekIdx) — never hardcode 0-only.
    assert.match(pack, /bayanLblStartForSegment\(\s*bayanLblSegStartRef\.current,\s*seekIdx,/);
    assert.match(pack, /jumpToSource\(lblStart\)/);
    // The first paragraph expands into three rows. An empty second paragraph
    // and the following third paragraph both start playback at row three.
    assert.equal(resolveSpeechStartChunkIndex([0, -1, 3], 1, 5), 3);
    assert.equal(resolveSpeechStartChunkIndex([0, -1, 3], 2, 5), 3);
    assert.match(pack, /startBayanLineByLine\(seekIdx\)/);
    assert.match(pack, /startBayanLineByLine\(Math\.max\(0, seekTurnIndex\)/);
    assert.equal(pack.includes('startBayanLineByLine(0);'), false);
  });

  it('teleprompter includes silk ribbon EQ, timeline, chapter pills, Arabic gold styling', () => {
    assert.match(tele, /StudioAcousticVisualizer/);
    assert.match(tele, /mode="ribbon"/);
    assert.match(tele, /grid-cols-12/);
    assert.match(tele, /podcast-live-teleprompter|bayan-live-teleprompter/);
    assert.match(tele, /PhraseEmphasis/);
    assert.match(tele, /dir="rtl"/);
    assert.match(tele, /dir="ltr"/);
    assert.match(tele, /splitArabicSpans/);
    assert.match(visualizer, /getStudioLblAnalyser|peekStudioLblAnalyser/);
    assert.match(visualizer, /studio-lbl-mirror/);
    assert.match(visualizer, /BANDS = 64/);
    assert.match(visualizer, /cubic-bezier/);
    assert.match(bars, /StudioAcousticVisualizer/);
    assert.equal(/\baudioBus\./.test(visualizer) || /from ['"].*audioBus/.test(visualizer), false);
    const analyser = read('src/components/roundtable/studioLblAnalyser.ts');
    assert.match(analyser, /getSharedAudioElement/);
    assert.match(analyser, /createMediaElementSource/);
    assert.match(analyser, /Never attaches MediaElementSource/i);
    assert.match(analyser, /consumers/);
    assert.match(analyser, /el\.muted = false/);
    assert.match(analyser, /el\.volume = 1/);
    assert.match(analyser, /mute\.gain\.value = 0/);
    assert.match(analyser, /playbackRate/);
    assert.match(tele, /Math\.ceil\(\(i \* safeCount\) \/ segments\)/);
    assert.match(tele, /Math\.floor\(\(speechIndex \* segments\) \/ safeCount\)/);
  });

  it('Card B pack uses precision 8-orb radial (−90° start, 45° steps, 39% orbit)', () => {
    assert.match(stage, /PackPrecisionOrbStage/);
    assert.match(stage, /PACK_ORBIT_RADIUS_PCT/);
    assert.match(stage, /PACK_ORB_DISC_DEFAULT/);
    assert.match(stage, /PACK_ORB_DISC_ACTIVE/);
    assert.match(stage, /max-w-\[92px\].*text-\[11px\].*leading-tight.*break-words/s);
    assert.match(stage, /aspect-square w-full max-w-\[400px\]/);
    assert.match(stage, /pack-astrolabe-mandala/);
    assert.match(stage, /translate\(-50%, -\$\{disc \/ 2\}px\)/);
    const cast = read('src/components/roundtable/cast.ts');
    assert.match(cast, /PACK_ORBIT_START_DEG = -90/);
    assert.match(cast, /PACK_ORBIT_STEP_DEG = 45/);
    assert.match(cast, /PACK_ORBIT_RADIUS_PCT = 39/);
    assert.match(cast, /PACK_ORB_DISC_DEFAULT = 44/);
    assert.match(cast, /PACK_ORB_DISC_ACTIVE = 52/);
  });

  it('Bayan teleprompter tracks active LBL speech chunk (not whole movement)', () => {
    assert.match(pack, /currentLineText/);
    assert.match(pack, /bayanSpeechIndex|bayanChunkText/);
    assert.match(pack, /containsArabicScript\(bayanChunkText/);
    // Line X of Y + scrubber use LBL chunk indices while the session is live.
    assert.match(pack, /bayanLblActive && bayanSpeechIndex >= 0/);
    assert.match(pack, /bayanSpeechLines\.length/);
    assert.match(pack, /jumpToLine\(/);
    // Scrub + resume restore use seg.role (same as chapter seek) — not a hard narrator stamp.
    assert.match(pack, /bayanSpeakerBadge\(seg\.role, STUDIO_UI_LANG\)/);
    assert.match(pack, /lineSourceIndices/);
    assert.equal(
      /setSpeakerLabel\(bayanSpeakerBadge\('narrator', STUDIO_UI_LANG\)\)/.test(pack),
      false,
    );
  });

  it('Master Bayan Screenwriter craft is native 4-movement 700–1000 words @ 0.72', () => {
    assert.equal(CREATIVE_WRITER_TEMPERATURE, 0.72);
    assert.match(models, /CREATIVE_WRITER_TEMPERATURE = 0\.72/);
    assert.match(models, /gemini-2\.5-pro/);
    assert.match(models, /claude-sonnet-4-6/);
    assert.match(AGENT07_ORATOR_BAYAN_CRAFT, /MASTER BAYAN SCREENWRITER/);
    assert.match(AGENT07_ORATOR_BAYAN_CRAFT, /700–1000|700-1000/);
    assert.match(AGENT07_ORATOR_BAYAN_CRAFT, /Human Hook & Spiritual Awakening/);
    assert.match(AGENT07_ORATOR_BAYAN_CRAFT, /Primary Revelation Anchor/);
    assert.match(AGENT07_ORATOR_BAYAN_CRAFT, /1 Step Ahead of Modern Science/);
    assert.match(AGENT07_ORATOR_BAYAN_CRAFT, /Practical Transformation & Closing Du/);
    assert.match(AGENT07_ORATOR_BAYAN_CRAFT, /translationese|NATIVELY/i);
    for (const lang of ['en', 'ta', 'si'] as const) {
      const instr = dossierLanguageInstruction(lang);
      assert.match(instr, /MASTER BAYAN SCREENWRITER|Human Hook|NATIVELY|natively/i);
    }
    assert.match(service, /seven-agent-v16/);
    assert.match(service, /Master Bayan Screenwriter/);
    assert.match(service, /700–1000 words/);
    assert.equal(service.includes('Agent 07 Spoken Bayan 800–1200 words'), false);
    assert.match(service, /rewriteBayanWithCreativeWriter/);
    assert.match(service, /bayanCreativeWriterSchema/);
    assert.match(service, /stage7GenerateJson/);
    const stage7 = read('src/server/research/stage7Studio.ts');
    assert.match(stage7, /STAGE7_GEMINI_MODEL/);
    assert.match(stage7, /maxOutputTokens: STAGE7_MAX_OUTPUT_TOKENS/);
    assert.match(stage7, /temperature: CREATIVE_WRITER_TEMPERATURE/);
  });

  it('Arabic script helpers detect ar-XA spans for gold resonance', () => {
    assert.equal(containsArabicScript('Peace be upon you'), false);
    assert.equal(containsArabicScript('بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ'), true);
    const spans = splitArabicSpans('Open with بِسْمِ اللَّهِ then continue in English.');
    assert.ok(spans.some(s => s.arabic));
    assert.ok(spans.some(s => !s.arabic));
  });
});
