import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

describe('Studio mode tabs + single-voice Bayan + podcast ownership (DD-249)', () => {
  const pack = read('src/components/research/UnifiedStudioPack.tsx');
  const stage = read('src/components/research/SevenAgentLiveStudioStage.tsx');
  const board = read('src/components/research/SevenAgentResearchBoard.tsx');
  const desk = read('src/views/ResearchDesk.tsx');
  const audio = read('src/lib/audio.ts');
  const bayanAudio = read('src/shared/research/bayanAudio.ts');

  it('plays Card A Bayan via shared ElevenLabs line-by-line (same as 7-agent Listen)', () => {
    assert.match(pack, /startBayanLineByLine/);
    assert.match(pack, /prepBayanElevenV3Speech/);
    assert.match(pack, /Shaykh Yusuf al-Azhari/);
    assert.match(pack, /studio-pack:\$\{dossier\.id/);
    assert.match(pack, /claimLblOwnership/);
    assert.match(pack, /softPrefetchBayanMix/); // Download master only
    assert.match(pack, /fetchBayanMix/);
    assert.match(pack, /cancelPendingMixPlayback/);
    assert.match(pack, /stopOwnedLblIfNeeded/);
    assert.match(pack, /Cold Open|Welcome|Climax|Takeaway/);
    // Synth fixed at 1.0 — visible rate is playbackRate only (no compound).
    assert.match(pack, /speed:\s*1/);
    assert.equal(pack.includes('Brother Feroz (Host)'), true); // podcast host badge only
    assert.match(bayanAudio, /parseBayanSingleVoiceScript/);
    assert.match(bayanAudio, /role: 'narrator'/);
    assert.match(bayanAudio, /prepBayanElevenV3Speech/);
  });

  it('plays Card B podcast via shared multi-speaker ElevenLabs line-by-line', () => {
    assert.match(pack, /startRoundtableLineByLine/);
    assert.match(pack, /fetchRoundtableMix/); // Download / soft-prefetch master
    assert.match(pack, /softRequestRoundtableMix/);
    assert.match(pack, /roundtable-studio-play-btn/);
    assert.match(pack, /play-path-podcast-btn/);
    assert.match(pack, /audioOwnerRef/);
    assert.match(pack, /intent === 'play'/);
    assert.match(pack, /jumpToSource/);
    assert.match(pack, /stopOwnedLblIfNeeded/);
    // Paused LBL resumes for play-intent (not only toggle).
    assert.match(
      pack,
      /!opts\?\.chapterSeek[\s\S]{0,120}status === 'paused'/,
    );
  });

  it('exposes exclusive mode tabs: Bayan | Podcast | 7 agent voice-over', () => {
    assert.match(pack, /studio-play-path-strip/);
    assert.match(pack, /data-studio-mode=\{studioMode\}/);
    assert.match(pack, /play-path-agents-btn/);
    assert.match(pack, /play-path-podcast-btn/);
    assert.match(pack, /play-path-bayan-btn/);
    assert.match(pack, /studioMode === 'bayan'/);
    assert.match(pack, /studioMode === 'podcast'/);
    assert.match(pack, /studioMode === 'agents'/);
    assert.match(pack, /studio-pack-card-agents/);
    assert.match(pack, /bayan-solo-orb-stage/);
    assert.match(pack, /soloCastId="07"/);
    assert.equal(pack.includes('Dual-voice Bayan'), false);
    assert.match(board, /listen-full-bayan-btn/);
    assert.match(board, /play-path-bayan-btn/);
    assert.match(board, /listen-agent-\$\{agent\.agentNumber\}-btn/);
  });

  it('routes Roundtable/Bayan CTAs through expand-then-play with intent=play', () => {
    assert.match(desk, /play-path-podcast-btn/);
    assert.equal(desk.includes('roundtable-play-all-btn'), false);
    assert.match(board, /play-path-podcast-btn/);
    assert.match(board, /play-path-bayan-btn/);
    assert.match(pack, /setRoundtableExpanded\(true\)/);
    assert.match(pack, /setBayanExpanded\(true\)/);
    assert.match(pack, /intent: 'play'/);
    assert.match(pack, /focusAndPlayPodcast|play-path-podcast-btn/);
  });

  it('keeps line-advance from looking like a user pause (single audio owner)', () => {
    const lineTts = read('src/lib/lineByLineTts.ts');
    assert.match(audio, /ended/);
    assert.match(audio, /setStatus\('loading'\)/);
    assert.match(audio, /Natural end fires/);
    assert.match(audio, /Do NOT timer-settle|must settle explicitly/);
    assert.match(audio, /bindPlaybackOwnershipLost/);
    assert.match(audio, /ownershipLost/);
    assert.match(pack, /bindPlaybackOwnershipLost/);
    assert.match(pack, /sharedLineTts\.stop\(\)/);
    assert.match(pack, /resume:\s*true|resume\?: boolean/);
    assert.match(pack, /pauseDetachedMixIfNeeded/);
    // LBL must not register on externalStop (resumeAudio → stopOthers would false-pause).
    assert.match(pack, /bindExternalStop\(null\)/);
    // SpeechSynthesis fallback: settle shared audio + pause cancels utterance (no onend advance).
    assert.match(
      lineTts,
      /speechSynthesis[\s\S]{0,400}stopCurrent\(\)|stopCurrent\(\)[\s\S]{0,200}speechSynthesis/,
    );
    assert.match(lineTts, /speechFallbackActive/);
    assert.match(lineTts, /clearSpeechFallback\(true\)/);
  });

  it('applies speed to active LBL sessions and stops live TTS on cleanup', () => {
    const lineTts = read('src/lib/lineByLineTts.ts');
    assert.match(lineTts, /setSpeed\(speed: HadithPlaybackSpeed\)/);
    assert.match(lineTts, /setAudioPlaybackRate/);
    assert.match(lineTts, /resolvedUrls\.delete|prefetchPromises\.delete/);
    // Card A/B stretch via playbackRate only (synth stays speed: 1) — no compound setSpeed.
    assert.match(pack, /setAudioPlaybackRate\(toLblSpeed/);
    assert.equal(/lineTts\.setSpeed/.test(pack), false);
    assert.match(pack, /sharedLineTts\.getSnapshot\(\)/);
    assert.match(pack, /packSessionPrefixRef/);
    assert.match(pack, /ownedLblSessionRef/);
    assert.match(pack, /sharedLineTts\.stop\(\)/);
    assert.match(pack, /const stagePlaying = roundtableIsPlaying/);
    assert.match(pack, /board-expand-detail-btn/);
  });

  it('renders 8 cast orbs for podcast and one solo Bayan orb', () => {
    assert.match(stage, /STUDIO_CAST_ORDER/);
    assert.match(stage, /grid-cols-4/);
    assert.match(stage, /lg:grid-cols-8/);
    assert.match(stage, /seven-agent-orb-grid/);
    assert.match(stage, /data-cast-count=\{seats\.length\}/);
    assert.match(stage, /soloCastId/);
    assert.match(stage, /data-solo-orb/);
    assert.match(stage, /1 main Bayan voice|1 முக்கிய பயான்/);
    assert.match(stage, /castFocused/);
    assert.match(stage, /data-orb-state/);
    assert.match(stage, /backdrop-blur/);
    assert.match(stage, /eight living voices|8 living voices|8 உயிருள்ள/i);
  });
});
