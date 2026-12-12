import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  PACK_ORB_DISC_ACTIVE,
  PACK_ORB_DISC_DEFAULT,
  PACK_ORBIT_RADIUS_PCT,
  PACK_ORBIT_START_DEG,
  PACK_ORBIT_STEP_DEG,
  packOrbitAngleDeg,
} from '../src/components/roundtable/cast.ts';
import {
  containsArabicScript,
  containsSinhalaScript,
  containsTamilScript,
  splitArabicSpans,
  vernacularLang,
} from '../src/components/roundtable/scriptDisplay.ts';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

describe('StudioAcousticVisualizer + precision 8-orb geometry', () => {
  const viz = read('src/components/roundtable/StudioAcousticVisualizer.tsx');
  const stage = read('src/components/roundtable/RoundtableStage.tsx');
  const pack = read('src/components/research/UnifiedStudioPack.tsx');
  const tele = read('src/components/roundtable/LiveSyncedTeleprompter.tsx');

  it('exports mandala + ribbon modes with real analyser + organic fallback', () => {
    assert.match(viz, /mode: StudioAcousticMode/);
    assert.match(viz, /'mandala' \| 'ribbon'/);
    assert.match(viz, /BANDS = 64/);
    assert.match(viz, /getByteFrequencyData/);
    assert.match(viz, /organic/);
    assert.match(viz, /cubicBezier/);
    assert.match(viz, /data-bezier/);
    assert.match(viz, /Rub el Hizb|drawSquare/);
    assert.match(viz, /gold dust|Gold dust/i);
    assert.match(viz, /breathing horizon|Calm breathing/i);
    assert.match(viz, /getStudioLblAnalyser/);
    assert.match(viz, /peekStudioLblAnalyser/);
  });

  it('wires Card A Bayan + Card B Podcast to the shared visualizer', () => {
    assert.match(pack, /bayan-astrolabe-mandala/);
    assert.match(pack, /mode="mandala"/);
    assert.match(stage, /pack-astrolabe-mandala/);
    assert.match(stage, /PackPrecisionOrbStage/);
    assert.match(tele, /mode="ribbon"/);
  });

  it('locks Host at −90° with exact 45° increments and 39% orbit', () => {
    assert.equal(PACK_ORBIT_START_DEG, -90);
    assert.equal(PACK_ORBIT_STEP_DEG, 45);
    assert.equal(PACK_ORBIT_RADIUS_PCT, 39);
    assert.equal(PACK_ORB_DISC_DEFAULT, 44);
    assert.equal(PACK_ORB_DISC_ACTIVE, 52);
    assert.equal(packOrbitAngleDeg(0), -90);
    assert.equal(packOrbitAngleDeg(1), -45);
    assert.equal(packOrbitAngleDeg(2), 0);
    assert.equal(packOrbitAngleDeg(7), 225);
    for (let i = 0; i < 8; i++) {
      assert.equal(packOrbitAngleDeg(i), -90 + i * 45);
    }
    // Disc center (not disc+caption block) must sit on the orbit ray.
    assert.match(stage, /translate\(-50%, -\$\{disc \/ 2\}px\)/);
    assert.equal(stage.includes("transform: 'translate(-50%, -50%)'"), false);
  });

  it('honors prefers-reduced-motion with calm static frames', () => {
    assert.match(viz, /prefers-reduced-motion/);
    assert.match(viz, /motionActive/);
    assert.match(viz, /if \(!prefersReduce\)/);
    // Active+reduce must not keep driving organic phase / analyser motion.
    assert.match(viz, /sampleLevels\(bins, analyser, motionActive/);
  });

  it('keeps Arabic RTL and vernacular LTR in separate teleprompter blocks', () => {
    assert.equal(containsArabicScript('بِسْمِ اللَّهِ'), true);
    assert.equal(containsTamilScript('அஸ்ஸலாமு'), true);
    assert.equal(containsSinhalaScript('අස්සලාමු'), true);
    assert.equal(vernacularLang('Hello world'), 'en');
    assert.equal(vernacularLang('வணக்கம்'), 'ta');
    assert.equal(vernacularLang('ආයුබෝවන්'), 'si');
    const spans = splitArabicSpans('Open with بِسْمِ اللَّهِ then Tamil அஸ்ஸலாம்');
    assert.ok(spans.some(s => s.arabic));
    assert.ok(spans.some(s => !s.arabic));
    assert.match(tele, /dir="rtl"/);
    assert.match(tele, /dir="ltr"/);
    assert.match(tele, /vernacularLang/);
    assert.match(tele, /arabic-verse/);
    assert.match(tele, /ltr-block/);
  });
});
