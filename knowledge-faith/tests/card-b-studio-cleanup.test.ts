import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

describe('Card B studio cleanup (DD-240)', () => {
  const board = read('src/components/research/SevenAgentResearchBoard.tsx');
  const pack = read('src/components/research/UnifiedStudioPack.tsx');
  const stage = read('src/components/research/SevenAgentLiveStudioStage.tsx');
  const server = read('server.ts');
  const registry = read('src/shared/agentRegistry.ts');
  const lineTts = read('src/lib/lineByLineTts.ts');
  const i18n = read('src/lib/i18n.ts');
  const seven = read('src/server/sevenAgentService.ts');

  it('keeps a single Card B Live Acoustic Stage (no duplicate Roundtable player)', () => {
    assert.match(pack, /studio-pack-card-roundtable/);
    assert.match(pack, /RoundtableStage/);
    assert.match(pack, /variant="pack"/);
    assert.equal(pack.includes('SevenAgentLiveStudioStage'), false);
    // Board transcript section must NOT remount the Live Stage or a second Play-all mix control.
    assert.equal(board.includes('SevenAgentLiveStudioStage'), false);
    assert.equal(board.includes('RoundtableStage'), false);
    assert.equal(board.includes('roundtable-play-all-btn'), false);
    assert.match(board, /seven-agent-roundtable-studio/);
    assert.match(board, /Play the discussion in Card B above/);
    // Transcript chapter/turn clicks must not start a second voice-only session.
    assert.equal(board.includes("handlePlayRoundtable(chip.index, 'transcript')"), false);
    assert.equal(board.includes("handlePlayRoundtable(idx, 'transcript')"), false);
    assert.match(i18n, /roundtableStudioLabel: 'Roundtable Transcript'/);
    assert.equal(i18n.includes('Dragon Dawwa Live · Multi-Voice Roundtable Studio'), false);
    assert.equal(i18n.includes('Chris · Daniel · Bill · Sarah'), false);
  });

  it('renders Host + Agents 01–07 named orbs from agentRegistry', () => {
    assert.match(stage, /STUDIO_CAST_ORDER/);
    assert.match(stage, /AGENT_REGISTRY/);
    assert.match(stage, /LIVE ACOUSTIC STUDIO STAGE/);
    assert.match(stage, /seven-agent-orb-\$\{id\}/);
    assert.match(registry, /Brother Feroz \(Host\)/);
    assert.match(registry, /Dr\. Layla al-Kasimi/);
    assert.match(registry, /Dr\. Zainab al-Mubarak/);
    assert.match(registry, /Shaykh Yusuf al-Azhari/);
    assert.equal(stage.includes('Chris · Daniel · Bill · Sarah'), false);
    assert.equal(pack.includes('Chris · Daniel · Bill · Sarah'), false);
  });

  it('aligns Card B studio-mix mastering with Google parallel premix (−19 / −15 / −16 LUFS)', () => {
    assert.match(server, /buildClassicRoundtablePremix/);
    const premix = read('src/server/audio/roundtablePremix.ts');
    assert.match(premix, /bedDb:\s*-19/);
    assert.match(premix, /chimeDb:\s*-15/);
    assert.match(premix, /ROUNDTABLE_TTS_CONCURRENCY/);
    assert.match(pack, /\/api\/research\/seven-agents\/studio-mix/);
    assert.match(pack, /mix\?\.failCode/);
    assert.match(pack, /roundtablePremixRef/);
    assert.match(board, /falling back to voice-only playback/);
    assert.equal(board.includes('Studio mix unavailable — using voice-only playback'), false);
    assert.equal(pack.includes("'Mix unavailable'"), false);
  });

  it('wires Listen-to-This-Agent through registry eleven_v4 voice_ids', () => {
    assert.match(lineTts, /agentRegistryEntryForSpeaker/);
    assert.match(lineTts, /ELEVENLABS_STUDIO_MODEL_ID|eleven_v4/);
    assert.match(lineTts, /voiceId:\s*registryVoice\.elevenLabsVoiceId/);
    assert.match(lineTts, /comparative host/);
    assert.match(board, /listen-agent-\$\{agent\.agentNumber\}-btn/);
    assert.match(board, /const listenThisAgentLabel = 'Listen to This Agent'/);
    assert.match(board, /listenThisAgentLabel.*reportLanguageName/);
    const registrySrc = read('src/shared/agentRegistry.ts');
    assert.match(registrySrc, /personaLocalized/);
    assert.match(registrySrc, /முகவர்\|නියෝජිත/);
  });

  it('expands Agents 01–05 dossiers with Arabic quotes + multi-paragraph analysis parity', () => {
    assert.match(board, /new Set\(\[1, 2, 3, 4, 5, 6, 7\]\)/);
    assert.match(seven, /isnadArabic/);
    assert.match(seven, /fiqhArabic/);
    assert.match(seven, /maqasidArabic/);
    assert.match(seven, /Agents 01–06 detailedAnalysis MUST be multi-paragraph/);
    assert.match(seven, /generated\.isnadArabic/);
    assert.match(seven, /generated\.fiqhArabic/);
    assert.match(seven, /generated\.maqasidArabic/);
    // Fallback quote/ref must stay paired (Codex P2) — quranArabic carries quranRef, not a fixed 41:53.
    assert.match(seven, /quote: generated\.quranArabic, ref: generated\.quranRef/);
    assert.match(seven, /Qur’an 41:53 · Empirical foresight/);
  });
});
