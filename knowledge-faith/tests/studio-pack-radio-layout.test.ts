import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

describe('Studio Pack radio layout (DD-245)', () => {
  const pack = read('src/components/research/UnifiedStudioPack.tsx');
  const board = read('src/components/research/SevenAgentResearchBoard.tsx');
  const mix = read('src/server/audio/comparativeEpisodeMix.ts');
  const premix = read('src/server/audio/roundtablePremix.ts');

  it('places Card B (orbs + Roundtable) before Card A Bayan', () => {
    const rt = pack.indexOf('data-testid="studio-pack-card-roundtable"');
    const bayan = pack.indexOf('data-testid="studio-pack-card-bayan"');
    assert.ok(rt >= 0 && bayan >= 0);
    assert.ok(rt < bayan, 'Roundtable Card B must render above Bayan Card A');
    assert.match(pack, /RoundtableStage/);
    assert.match(pack, /variant="pack"/);
    assert.equal(pack.includes('SevenAgentLiveStudioStage'), false);
    // Stage lives inside Card B body (under header, with controls beneath orbs).
    const stage = pack.indexOf('<RoundtableStage');
    const rtBody = pack.indexOf('studio-pack-roundtable-body');
    const rtPlay = pack.indexOf('roundtable-studio-play-btn');
    assert.ok(stage > rtBody && stage < rtPlay);
  });

  it('lets users independently minimize Roundtable and Bayan', () => {
    assert.match(pack, /roundtable-minimize-btn/);
    assert.match(pack, /bayan-minimize-btn/);
    assert.match(pack, /roundtableExpanded/);
    assert.match(pack, /bayanExpanded/);
    assert.match(pack, /setRoundtableExpanded/);
    assert.match(pack, /setBayanExpanded/);
    assert.match(pack, /aria-expanded=\{roundtableExpanded\}/);
    assert.match(pack, /aria-expanded=\{bayanExpanded\}/);
  });

  it('keeps Agent 07 Bayan hero after Roundtable transcript on the board', () => {
    const rt = board.indexOf('data-testid="seven-agent-roundtable-studio"');
    const bayan = board.indexOf('data-islamic-bayan="true"');
    const science = board.indexOf('data-testid="modern-science-foresight-card"');
    assert.ok(rt >= 0 && bayan >= 0 && science >= 0);
    assert.ok(rt < bayan, 'Roundtable transcript before Bayan hero');
    assert.ok(bayan < science, 'Bayan hero before science foresight');
  });

  it('loops only seven:music:opening-hum full-episode (not comparative beds)', () => {
    assert.match(mix, /stream_loop/);
    assert.match(mix, /isFullEpisodeBed/);
    assert.match(mix, /seven:music:opening-hum/);
    assert.match(mix, /fullBedExtendedSec/);
    assert.match(mix, /cue-bed-full-/);
    // Comparative cue:music:opening-hum must not match the Roundtable-only predicate.
    assert.match(
      mix,
      /cue\.type === 'music' && cue\.id\.includes\('seven:music:opening-hum'\)/,
    );
    assert.match(premix, /bedDb:\s*-19/);
    assert.match(premix, /chimeDb:\s*-15/);
    assert.match(premix, /rt-premix-v20-batch4-prosody-silence/);
    // Closing handoff: Card B seven:music:closing-hum only (not comparative cue:).
    assert.match(mix, /seven:music:closing-hum/);
    assert.match(mix, /closingHumDelaySec/);
    assert.match(mix, /speechDuration - Math\.min\(cueDur, 4\)/);
    // Comparative closing-hum must still use beforeLineId, not the Card B tail branch.
    assert.match(
      mix,
      /cue\.id\.includes\('seven:music:closing-hum'\)/,
    );
  });
});
