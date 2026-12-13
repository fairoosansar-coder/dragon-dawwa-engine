import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

/** Mirrors UnifiedStudioPack.isBayanLblSessionId — Card A ids only. */
function isBayanLblSessionId(id: string | null | undefined): boolean {
  return Boolean(id && /(?:^|:)bayan(?::[^:]+)?$/.test(id));
}

describe('Bayan episode switch from Unified Research list (DD-292)', () => {
  const pack = read('src/components/research/UnifiedStudioPack.tsx');
  const board = read('src/components/research/SevenAgentResearchBoard.tsx');
  const desk = read('src/views/ResearchDesk.tsx');
  const recent = read('src/components/research/RecentSevenAgentDossiers.tsx');
  const hadith = read('src/views/HadithView.tsx');

  it('scopes leftover stop to Card A mix and Bayan LBL, not Roundtable', () => {
    assert.equal(isBayanLblSessionId('studio-pack:job-1:bayan'), true);
    assert.equal(isBayanLblSessionId('studio-pack:job-1:bayan:abc123'), true);
    assert.equal(isBayanLblSessionId('studio-pack:job-1:roundtable-lbl'), false);
    assert.equal(isBayanLblSessionId('7agent:job-1:islamic-bayan'), false);
    assert.equal(isBayanLblSessionId('7agent:job-1:roundtable'), false);

    assert.match(pack, /export function isBayanLblSessionId/);
    assert.match(pack, /export function stopLeftoverBayanPlayback/);
    assert.match(pack, /let liveBayanMixEl/);
    assert.match(pack, /isBayanLblSessionId\(liveId\)/);
    assert.match(pack, /const resetBayanTransport = \(\) => \{/);
    assert.match(pack, /\[dossier\.id, lang, dossier\.question, bayanScriptDigest\]/);
    assert.equal(pack.includes("liveSessionId?.startsWith('studio-pack:')"), false);
    assert.equal(pack.includes("liveSessionId?.startsWith('7agent:')"), false);
    assert.equal(/\bstopAudio\(\)/.test(pack), false);
  });

  it('keeps Roundtable session ids stable and isolates Bayan LBL with script digest', () => {
    assert.match(
      pack,
      /packSessionPrefix = `studio-pack:\$\{dossier\.id \|\| 'episode'\}:`/,
    );
    assert.match(
      pack,
      /bayanSessionId = `\$\{packSessionPrefix\}bayan:\$\{bayanScriptDigest\}`/,
    );
    assert.match(
      pack,
      /roundtableLblSessionId = `\$\{packSessionPrefix\}roundtable-lbl`/,
    );
    assert.equal(
      pack.includes('${bayanScriptDigest}:${roundtableScriptDigest}:'),
      false,
    );
  });

  it('refuses leftover Bayan MP3 hydrate unless digest or script matches', () => {
    assert.match(pack, /Boolean\(incomingDigest\) && incomingDigest === bayanScriptDigestRef\.current/);
    assert.match(pack, /payloadScript === liveScript/);
    assert.match(pack, /audioOnlyLegacy/);
    assert.match(pack, /digestMatches \|\| scriptMatches \|\| audioOnlyLegacy/);
    assert.match(pack, /Stamp the live digest so/);
    assert.match(pack, /const digest = bayanScriptDigestRef\.current;/);
    // Podcast hydrate stays permissive — Roundtable already switches.
    assert.equal(pack.includes('incomingDigest === roundtableScriptDigestRef.current'), false);
  });

  it('remounts Card A on question identity and never hydrates a stale payload ref', () => {
    assert.match(
      board,
      /key=\{`\$\{dossier\.id \|\| 'dossier'\}:\$\{lang\}:\$\{\(dossier\.question \|\| ''\)\.trim\(\)\}`\}/,
    );
    assert.match(board, /initialBayanPayload=\{initialBayanPayload\}/);
    assert.match(board, /initialPodcastPayload=\{initialPodcastPayload\}/);
    assert.equal(board.includes('bayanPayloadRef.current || initialBayanPayload'), false);
  });

  it('list click stops leftover Bayan only and does not claim the shared player', () => {
    assert.match(desk, /stopLeftoverBayanPlayback/);
    assert.equal(desk.includes("from '../lib/audio.ts'"), false);
    assert.equal(desk.includes("from '../lib/lineByLineTts.ts'"), false);
    assert.equal(desk.includes('claimPlayback()'), false);
    assert.equal(desk.includes('sharedLineTts.stop()'), false);
    assert.match(desk, /setHydratedArchive\(null\)/);
    assert.match(desk, /archiveHydrateGen/);
    assert.match(desk, /selected\.id === archiveIdParam/);
    assert.match(desk, /if \(!hydratedArchive\) setArchiveHydrateGen/);
    assert.match(desk, /archiveMatchesActiveBoard/);
    assert.match(desk, /researchQuestionsAlign\(hydratedArchive\.question, sevenAgentDossier\.question\)/);
    assert.match(desk, /Clicked `q` wins over reused report\/archive ids/);
    assert.match(desk, /Lookup can rewrite the dossier/);
    assert.equal(desk.includes('return dossier.id === reportIdParam'), false);
    assert.match(desk, /new URLSearchParams\(\)/);
    assert.match(desk, /next\.set\('archiveId', selected\.id\)/);
    assert.match(
      desk,
      /key=\{`islamic:\$\{sevenAgentDossier\.id\}:\$\{researchLang\}:\$\{\(sevenAgentDossier\.question \|\| ''\)\.trim\(\)\}:\$\{archiveIdParam \|\| reportIdParam \|\| ''\}`\}/,
    );
    assert.match(desk, /archiveMatchesActiveBoard \? hydratedArchive\?\.bayanPayload/);
    assert.match(desk, /initialPodcastPayload=\{hydratedArchive\?\.podcastPayload \?\? null\}/);
    assert.equal(/Admin Cockpit/.test(desk), false);
  });

  it('lets a tap on the research-list card open that session', () => {
    assert.match(recent, /onSelectDossier\(item\)/);
    assert.match(recent, /closest\('button, a'\)/);
    assert.match(hadith, /archiveId: selected\.id/);
    assert.match(hadith, /reportId: selected\.id/);
  });
});
