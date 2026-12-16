import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  compactPackSeatCaption,
  packSeatsMatchStudioOrder,
  packSpeakerMeta,
  resolveCastKey,
  roundtableTurnsToScriptLines,
  stripRoleParenthetical,
  studioOrbState,
} from '../src/components/research/studioStageAdapter.ts';
import { PACK_SEATED_CAST } from '../src/components/roundtable/cast.ts';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

describe('studioStageAdapter (Card A/B → RoundtableOrb)', () => {
  it('maps registry speaker labels onto CastKeys (incl. Host aliases)', () => {
    assert.equal(resolveCastKey('Brother Feroz (Host)'), 'Host');
    assert.equal(resolveCastKey('Dr. Layla al-Kasimi'), 'Dr. Layla al-Kasimi');
    assert.equal(resolveCastKey('Dr. Layla al-Qasimi'), 'Dr. Layla al-Kasimi');
    assert.equal(resolveCastKey('Shaykh Yusuf al-Azhari'), 'Shaykh Yusuf al-Azhari');
    assert.equal(resolveCastKey('Shaykh Farhan al-Rashed'), 'Shaykh Farhan al-Rashed');
    assert.equal(resolveCastKey('Dr. Amina al-Kindi'), 'Dr. Amina al-Kindi');
  });

  it('keeps turn index === ScriptLine id for LBL seek', () => {
    const lines = roundtableTurnsToScriptLines([
      { speaker: 'Brother Feroz (Host)', text: 'Welcome', chapter: 'Cold Open' },
      { speaker: 'Dr. Layla al-Kasimi', text: 'Evidence', chapter: 'Scriptural' },
      { speaker: 'Shaykh Farhan al-Rashed', text: 'Fiqh', chapter: 'Climax' },
    ] as any);
    assert.equal(lines.length, 3);
    assert.equal(lines[0].id, 0);
    assert.equal(lines[0].speaker, 'Host');
    assert.equal(lines[1].id, 1);
    assert.equal(lines[1].speaker, 'Dr. Layla al-Kasimi');
    assert.equal(lines[2].speaker, 'Shaykh Farhan al-Rashed');
  });

  it('derives orb states for preparing / speaking / paused / idle', () => {
    assert.equal(studioOrbState({ playing: false, loading: true, active: true }), 'preparing');
    assert.equal(studioOrbState({ playing: true, loading: false, active: true }), 'speaking');
    assert.equal(studioOrbState({ playing: false, loading: false, active: true }), 'paused');
    assert.equal(studioOrbState({ playing: false, loading: false, active: false }), 'idle');
  });

  it('seats all 8 STUDIO_CAST_ORDER participants for pack (incl. Farhan + Amina)', () => {
    assert.equal(PACK_SEATED_CAST.length, 8);
    assert.ok(packSeatsMatchStudioOrder());
    assert.ok(PACK_SEATED_CAST.includes('Shaykh Farhan al-Rashed'));
    assert.ok(PACK_SEATED_CAST.includes('Dr. Amina al-Kindi'));
    const stage = read('src/components/roundtable/RoundtableStage.tsx');
    const pack = read('src/components/research/UnifiedStudioPack.tsx');
    assert.match(stage, /PACK_SEATED_CAST/);
    // Pack seats use PackPrecisionOrbStage + packSpeakerMeta (registry); dossier StageCanvas stays dossier.
    assert.match(stage, /PackPrecisionOrbStage/);
    assert.match(stage, /packSpeakerMeta\(key, lang\)/);
    assert.match(stage, /seatMetaMode="dossier"/);
    assert.match(stage, /data-theme="night"/);
    assert.match(pack, /const STUDIO_UI_LANG = 'en'/);
    assert.match(pack, /<RoundtableStage[^>]*lang=\{STUDIO_UI_LANG\}/);
    assert.match(pack, /bayan-solo-orb-stage[\s\S]{0,480}data-theme="night"/);
  });

  it('uses AGENT_REGISTRY disciplines + ElevenLabs labels for pack speaker panel', () => {
    const layla = packSpeakerMeta('Dr. Layla al-Kasimi', 'en');
    assert.match(layla.role, /Qur'?an & Tafsir/i);
    assert.equal(layla.role.includes('Isnad'), false);
    assert.equal(layla.voiceLabel.includes('Kore'), false);
    assert.equal(layla.voiceLabel, 'Dr. Layla al-Kasimi');
    // Seat caption is scholar name — never agent numbers 01–07.
    assert.match(layla.short, /Layla/i);
    assert.equal(/^\d{2}$/.test(layla.short), false);
    assert.equal(layla.short.includes('01'), false);

    const zainab = packSpeakerMeta('Dr. Zainab al-Mubarak', 'en');
    assert.match(zainab.role, /Modern Science|Science/i);
    assert.equal(zainab.role.includes('Shawahid'), false);
    assert.match(zainab.short, /Zainab/i);

    const farhan = packSpeakerMeta('Shaykh Farhan al-Rashed', 'en');
    assert.ok(farhan.role.length > 0);
    assert.equal(farhan.name.includes('Farhan'), true);
    assert.match(farhan.short, /Farhan/i);

    const laylaTa = packSpeakerMeta('Dr. Layla al-Kasimi', 'ta');
    assert.match(laylaTa.role, /குர்ஆன்|தஃப்ஸீர்/);
    assert.ok(laylaTa.short.length > 0);

    const idle = packSpeakerMeta(null, 'en');
    assert.equal(idle.voiceLabel, '');
    assert.equal(idle.role, 'Waiting');
  });

  it('only claims speaking aria-label while orbState is speaking', () => {
    const stage = read('src/components/roundtable/RoundtableStage.tsx');
    assert.match(
      stage,
      /orbState === 'speaking' && speakerDisplayName[\s\S]{0,80}is speaking/,
    );
    assert.match(stage, /orbState === 'preparing'/);
    assert.match(stage, /Preparing broadcast|Preparing \$\{/);
    assert.match(stage, /Roundtable idle/);
    assert.match(stage, /Broadcast paused/);
  });

  it('compacts pack seat captions and strips Host parentheticals in EN/TA/SI', () => {
    assert.equal(stripRoleParenthetical('Brother Feroz (Host)'), 'Brother Feroz');
    assert.equal(
      stripRoleParenthetical('சகோதரர் ஃபெரோஸ் (தொகுப்பாளர்)'),
      'சகோதரர் ஃபெரோஸ்',
    );
    assert.equal(
      stripRoleParenthetical('සහෝදර ෆෙරෝස් (සත්කාරක)'),
      'සහෝදර ෆෙරෝස්',
    );
    assert.equal(compactPackSeatCaption('Host', 'en'), 'Br. Feroz');
    assert.equal(compactPackSeatCaption('Dr. Layla al-Kasimi', 'en'), 'Dr. Layla');
    const hostTa = compactPackSeatCaption('Host', 'ta');
    assert.equal(hostTa.includes('தொகுப்பாளர்'), false);
    assert.equal(hostTa.includes('('), false);
    const hostSi = compactPackSeatCaption('Host', 'si');
    assert.equal(hostSi.includes('සත්කාරක'), false);
    assert.equal(hostSi.includes('('), false);
    const stage = read('src/components/roundtable/RoundtableStage.tsx');
    // Pack seats: break-words 2-line captions (no ugly ellipsis). Dossier may still truncate.
    assert.match(stage, /break-words/);
    assert.match(stage, /max-w-\[92px\]/);
    // Active seat halo must not be clipped by the seat button.
    assert.match(stage, /overflow-visible/);
    assert.equal(
      /className="group flex w-full max-w-full flex-col items-center overflow-hidden"/.test(stage),
      false,
    );
  });
});
