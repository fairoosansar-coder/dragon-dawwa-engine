import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

describe('Studio play path + line-by-line TTS + 8 orbs (DD-247)', () => {
  const pack = read('src/components/research/UnifiedStudioPack.tsx');
  const stage = read('src/components/research/SevenAgentLiveStudioStage.tsx');
  const board = read('src/components/research/SevenAgentResearchBoard.tsx');
  const desk = read('src/views/ResearchDesk.tsx');

  it('plays Card A Bayan line-by-line (does not block Play on full bayan-mix)', () => {
    assert.match(pack, /startBayanLineByLine/);
    assert.match(pack, /bayanSpeakerForRole/);
    assert.match(pack, /useLineByLineTts/);
    assert.match(pack, /studio-pack:\$\{dossier\.id/);
    assert.match(pack, /TTS_FIRST_LINE_TIMEOUT_MS/);
    // Play path must call LBL — full mix is soft-prefetch / download only.
    assert.match(pack, /softPrefetchBayanMix/);
    assert.match(pack, /Brother Feroz \(Host\)/);
    assert.match(pack, /Shaykh Yusuf al-Azhari/);
    const bayanPlayIdx = pack.indexOf("card === 'bayan' && !opts?.chapterSeek");
    const startLblIdx = pack.indexOf('startBayanLineByLine()');
    assert.ok(bayanPlayIdx >= 0 && startLblIdx > bayanPlayIdx);
  });

  it('starts Card B podcast immediately (warm premix or cold line-by-line)', () => {
    assert.match(pack, /startRoundtableLineByLine/);
    assert.match(pack, /softRequestRoundtableMix/);
    assert.match(pack, /roundtable-studio-play-btn/);
    assert.match(pack, /play-path-podcast-btn/);
  });

  it('exposes three clear play paths: agents / podcast / Bayan', () => {
    assert.match(pack, /studio-play-path-strip/);
    assert.match(pack, /play-path-agents-btn/);
    assert.match(pack, /play-path-podcast-btn/);
    assert.match(pack, /play-path-bayan-btn/);
    assert.match(pack, /bayan-studio-play-btn/);
    assert.match(board, /listen-full-bayan-btn/);
    assert.match(board, /play-path-bayan-btn/);
    assert.match(board, /listen-agent-\$\{agent\.agentNumber\}-btn/);
  });

  it('routes Roundtable/Bayan CTAs through expand-then-play path buttons', () => {
    assert.match(desk, /play-path-podcast-btn/);
    assert.equal(desk.includes('roundtable-play-all-btn'), false);
    assert.match(board, /play-path-podcast-btn/);
    assert.match(board, /play-path-bayan-btn/);
    // Path handlers expand cards before requestMix (controls may be unmounted when minimized).
    assert.match(pack, /setRoundtableExpanded\(true\)/);
    assert.match(pack, /setBayanExpanded\(true\)/);
    assert.match(pack, /focusAndPlayPodcast|play-path-podcast-btn/);
  });

  it('applies speed to active LBL sessions and stops live TTS on cleanup', () => {
    const lineTts = read('src/lib/lineByLineTts.ts');
    assert.match(lineTts, /setSpeed\(speed: HadithPlaybackSpeed\)/);
    assert.match(lineTts, /setAudioPlaybackRate/);
    assert.match(lineTts, /resolvedUrls\.delete|prefetchPromises\.delete/);
    assert.match(pack, /lineTts\.setSpeed/);
    assert.match(pack, /sharedLineTts\.getSnapshot\(\)/);
    assert.match(pack, /packSessionPrefixRef/);
    assert.match(pack, /ownedLblSessionRef/);
    assert.match(pack, /sharedLineTts\.stop\(\)/);
    // Speaking pulse only while audio plays; castFocused keeps listening orbs.
    assert.match(pack, /const stagePlaying = roundtableIsPlaying/);
    assert.match(pack, /board-expand-detail-btn/);
  });

  it('renders all 8 glassy orbs in a phone-visible 4×2 grid', () => {
    assert.match(stage, /STUDIO_CAST_ORDER/);
    assert.match(stage, /grid-cols-4/);
    assert.match(stage, /lg:grid-cols-8/);
    assert.match(stage, /seven-agent-orb-grid/);
    assert.match(stage, /data-cast-count=\{seats\.length\}/);
    assert.match(stage, /castFocused/);
    assert.match(stage, /data-orb-state/);
    assert.match(stage, /backdrop-blur/);
    assert.match(stage, /eight living voices|8 living voices|8 உயிருள்ள/i);
  });
});
