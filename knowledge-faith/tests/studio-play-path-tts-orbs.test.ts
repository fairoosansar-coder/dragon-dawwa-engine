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

  it('plays Card A Bayan via mastered mix with LBL fallback (same cast voices)', () => {
    assert.match(pack, /startBayanLineByLine/);
    assert.match(pack, /prepBayanElevenV3Speech/);
    assert.match(pack, /Shaykh Yusuf al-Azhari/);
    assert.match(pack, /studio-pack:\$\{dossier\.id/);
    assert.match(pack, /claimLblOwnership/);
    assert.match(pack, /startMasterFromPayload/); // Live + Download share master
    assert.match(pack, /keepMixFetch/);
    assert.match(pack, /seekMasterToSource/);
    assert.match(pack, /loadEpisodeMaster/);
    assert.match(pack, /episodeMasterScriptDigest/);
    assert.match(pack, /lblSourceIndexRef/); // live handoff index, not stale render snap
    assert.match(pack, /masterPlayGenRef/); // deferred seek must not clobber newer audio
    assert.match(pack, /isCurrentMaster/);
    assert.match(pack, /loadedmetadata/); // seek after metadata
    assert.match(pack, /scriptDigest === bayanScriptDigest/); // warm cache digest guard
    assert.match(pack, /bayanScriptDigestRef\.current/); // async completion uses live digest
    assert.match(pack, /activeCardRef\.current !== card/); // chapter seek card guard
    assert.match(pack, /offset == null/); // miss → fall through to LBL
    assert.match(pack, /fetchBayanMix/);
    assert.match(pack, /fetchBayanMix/);
    assert.match(pack, /cancelPendingMixPlayback/);
    assert.match(pack, /stopOwnedLblIfNeeded/);
    assert.match(pack, /Opening|Welcome|Climax|Close|திறப்பு|நூல் ஆதாரம்|உச்சம்|முடிவு/);
    // Synth fixed at 1.0 — visible rate is playbackRate only (no compound).
    assert.match(pack, /speed:\s*1/);
    assert.equal(pack.includes('Brother Feroz (Host)'), true); // podcast host badge only
    assert.match(bayanAudio, /parseBayanSingleVoiceScript/);
    assert.match(bayanAudio, /role: 'narrator'/);
    assert.match(bayanAudio, /prepBayanElevenV3Speech/);
  });

  it('plays Card B podcast via mastered mix with LBL fallback', () => {
    assert.match(pack, /startRoundtableLineByLine/);
    assert.match(pack, /startMasterFromPayload/);
    assert.match(pack, /fetchRoundtableMix/); // Live + Download share master
    assert.doesNotMatch(pack, /softRequestRoundtableMix/);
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
    assert.match(pack, /StudioAcousticVisualizer/);
    assert.match(pack, /data-orb-design="roundtable-v2"/);
    assert.equal(pack.includes('soloCastId="07"'), false);
    assert.equal(pack.includes('SevenAgentLiveStudioStage'), false);
    assert.equal(pack.includes('Dual-voice Bayan'), false);
    assert.match(board, /listen-full-bayan-btn/);
    assert.match(board, /requestStudioPlayback\('bayan'\)/);
    assert.match(board, /listen-agent-\$\{agent\.agentNumber\}-btn/);
  });

  it('routes Roundtable/Bayan CTAs through expand-then-play with intent=play', () => {
    assert.match(desk, /requestStudioPlayback\('podcast'\)/);
    assert.equal(desk.includes('roundtable-play-all-btn'), false);
    assert.match(board, /requestStudioPlayback\('podcast'\)/);
    assert.match(board, /requestStudioPlayback\('bayan'\)/);
    assert.match(pack, /setRoundtableExpanded\(true\)/);
    assert.match(pack, /setBayanExpanded\(true\)/);
    assert.match(pack, /intent: 'play'/);
    assert.match(pack, /studio-play-request/);
    for (const mode of ['bayan', 'podcast', 'agents']) {
      assert.ok(pack.includes(`onClick={() => selectMode('${mode}')}`));
    }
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

  it('renders precision pack stage on Card B and Astrolabe mandala on Bayan', () => {
    const rtStage = read('src/components/roundtable/RoundtableStage.tsx');
    const viz = read('src/components/roundtable/StudioAcousticVisualizer.tsx');
    assert.match(pack, /RoundtableStage/);
    assert.match(pack, /variant="pack"/);
    assert.match(pack, /roundtableTurnsToScriptLines|studioOrbState/);
    assert.match(pack, /bayan-solo-orb-stage/);
    assert.match(pack, /StudioAcousticVisualizer/);
    assert.match(pack, /bayan-astrolabe-mandala/);
    assert.match(rtStage, /variant\?: 'full' \| 'pack'/);
    assert.match(rtStage, /data-testid=\{pack \? 'roundtable-orb-stage'/);
    assert.match(rtStage, /PackPrecisionOrbStage/);
    assert.match(viz, /mode === 'mandala'/);
    assert.match(viz, /BANDS = 64/);
    // Legacy glass multi-orb stage remains for comparative / archival paths only.
    assert.match(stage, /STUDIO_CAST_ORDER/);
    assert.match(stage, /seven-agent-orb-grid/);
    assert.match(stage, /soloCastId/);
  });
});
