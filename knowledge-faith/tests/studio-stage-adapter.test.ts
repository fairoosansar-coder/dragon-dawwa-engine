import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  resolveCastKey,
  roundtableTurnsToScriptLines,
  studioOrbState,
} from '../src/components/research/studioStageAdapter.ts';

describe('studioStageAdapter (Card A/B → RoundtableOrb)', () => {
  it('maps registry speaker labels onto CastKeys (incl. Host aliases)', () => {
    assert.equal(resolveCastKey('Brother Feroz (Host)'), 'Host');
    assert.equal(resolveCastKey('Dr. Layla al-Kasimi'), 'Dr. Layla al-Kasimi');
    assert.equal(resolveCastKey('Dr. Layla al-Qasimi'), 'Dr. Layla al-Kasimi');
    assert.equal(resolveCastKey('Shaykh Yusuf al-Azhari'), 'Shaykh Yusuf al-Azhari');
    assert.equal(resolveCastKey('Shaykh Farhan al-Rashed'), 'Shaykh Farhan al-Rashed');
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
});
