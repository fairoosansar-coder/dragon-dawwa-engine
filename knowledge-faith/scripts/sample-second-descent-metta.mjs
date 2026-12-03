/**
 * Live (non-fixture) Second Descent sample — Mettā vs Raḥmah.
 * Writes a review report under /opt/cursor/artifacts and the project store docs.
 */
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

process.env.DD_COMPARATIVE_RESEARCH = '1';
process.env.COMPARATIVE_LIVE_SYNTHESIS = '1';
// Ensure we are NOT in node:test so Role 6 can use live Gemini.
delete process.env.NODE_TEST_CONTEXT;

const { runComparativeResearch } = await import(
  pathToFileURL(path.resolve('src/server/research/comparative/orchestrator.ts')).href
);
const { defaultResearchPorts } = await import(
  pathToFileURL(path.resolve('src/server/research/ports.ts')).href
);
const { comparativeStudioVoiceForSpeaker, assertDistinctComparativeVoiceIds } = await import(
  pathToFileURL(path.resolve('src/server/audio/comparativeStudioVoices.ts')).href
);
const { generateStudioSound, enforceHalalVocalDuffPrompt } = await import(
  pathToFileURL(path.resolve('src/server/audio/elevenlabsSound.ts')).href
);

const question =
  'Mettā vs. Raḥmah — Compare Buddhist loving-kindness in the Karaniya Metta Sutta (Snp 1.8) with Islamic mercy (raḥmah) in Qur’an 21:107–108 and authenticated Hadith';

const ports = defaultResearchPorts();
const started = Date.now();
const result = await runComparativeResearch({
  question,
  language: 'en',
  traditions: ['islam', 'buddhism'],
  fixtureMode: false,
  ports,
  ownerScope: 'second-descent-review-sample',
});

const voiceIds = assertDistinctComparativeVoiceIds();
const cast = (result.episode.spokenLines || []).map(line => {
  const voice = comparativeStudioVoiceForSpeaker(line.speaker, 'en');
  return {
    lineId: line.id,
    speaker: line.speaker,
    actId: line.actId ?? null,
    role: voice?.role ?? null,
    elevenLabsVoiceId: voice?.elevenLabsVoiceId ?? null,
    geminiVoice: voice?.geminiVoice ?? null,
  };
});

const uniqueVoiceIds = [...new Set(cast.map(c => c.elevenLabsVoiceId).filter(Boolean))];

// Probe SFX + halal music generation (cached).
const openingSfxCue = (result.episode.studioCues || []).find(c => c.type === 'sfx');
const openingMusicCue = (result.episode.studioCues || []).find(c => c.type === 'music');
const sfx = openingSfxCue
  ? await generateStudioSound({
      kind: 'sfx',
      prompt: openingSfxCue.prompt,
      durationSeconds: Math.min(4, openingSfxCue.durationSeconds || 3),
    })
  : null;
const music = openingMusicCue
  ? await generateStudioSound({
      kind: 'music',
      prompt: enforceHalalVocalDuffPrompt(openingMusicCue.prompt),
      durationSeconds: Math.min(5, openingMusicCue.durationSeconds || 4),
    })
  : null;

const report = {
  generatedAt: new Date().toISOString(),
  elapsedMs: Date.now() - started,
  question,
  runId: result.runId,
  language: result.language,
  fixtureMode: false,
  synthesisOrigin: result.episode.synthesisOrigin,
  asyncStage: result.meta.asyncStage,
  personalPlaybackUnlocked: result.personalPlaybackUnlocked,
  scriptCheck: result.meta.scriptCheck,
  audioStatus: result.meta.audioStatus,
  evidenceCount: result.evidence.length,
  evidence: result.evidence.map(e => ({
    id: e.id,
    tradition: e.tradition,
    work: e.work,
    locator: e.locator,
    canonicalUrl: e.canonicalUrl,
    narrationReuseAllowed: e.rights.narrationReuseAllowed,
  })),
  spokenLineCount: result.episode.spokenLines.length,
  spokenLines: result.episode.spokenLines.map(l => ({
    id: l.id,
    speaker: l.speaker,
    actId: l.actId ?? null,
    evidenceIds: l.evidenceIds ?? [],
    text: l.text,
  })),
  studioCues: result.episode.studioCues ?? [],
  scriptText: result.episode.scriptText,
  dossierExecutive: result.episode.dossier.executiveVerdict,
  islamicSynthesis: result.episode.dossier.islamicSynthesis,
  voiceCast: cast,
  distinctElevenLabsVoiceIds: uniqueVoiceIds,
  castVoiceIdsConfigured: voiceIds,
  consecutiveSharedVoice: cast.some(
    (c, i) => i > 0 && c.elevenLabsVoiceId === cast[i - 1].elevenLabsVoiceId && c.role !== cast[i - 1].role,
  ),
  sfxProbe: sfx
    ? { engine: sfx.engine, cached: sfx.cached, mimeType: sfx.mimeType, bytesApprox: Math.floor((sfx.audioBase64.length * 3) / 4) }
    : null,
  musicProbe: music
    ? {
        engine: music.engine,
        cached: music.cached,
        mimeType: music.mimeType,
        bytesApprox: Math.floor((music.audioBase64.length * 3) / 4),
        promptGuard: enforceHalalVocalDuffPrompt(openingMusicCue?.prompt || ''),
      }
    : null,
  limitations: result.limitations,
};

const outDir = '/opt/cursor/artifacts';
if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });
const outPath = path.join(outDir, 'second-descent-metta-rahmah-sample.json');
writeFileSync(outPath, JSON.stringify(report, null, 2));
console.log(JSON.stringify({
  outPath,
  runId: report.runId,
  unlocked: report.personalPlaybackUnlocked,
  outcome: report.scriptCheck?.outcome,
  synthesisOrigin: report.synthesisOrigin,
  spokenLineCount: report.spokenLineCount,
  cueCount: report.studioCues.length,
  distinctVoices: report.distinctElevenLabsVoiceIds.length,
  sfxEngine: report.sfxProbe?.engine,
  musicEngine: report.musicProbe?.engine,
  elapsedMs: report.elapsedMs,
}, null, 2));
