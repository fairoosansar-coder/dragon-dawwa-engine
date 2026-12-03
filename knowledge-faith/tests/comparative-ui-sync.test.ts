import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  COMPARATIVE_ROLE_STAGES,
  comparativeRoleApplicable,
  suggestTraditionsFromQuestion,
} from '../src/shared/research/comparative.ts';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const desk = readFileSync(path.join(root, 'src/views/ResearchDesk.tsx'), 'utf8');
const countdown = readFileSync(
  path.join(root, 'src/components/research/SevenAgentCountdownCard.tsx'),
  'utf8',
);
const board = readFileSync(
  path.join(root, 'src/components/research/SevenAgentResearchBoard.tsx'),
  'utf8',
);
const capture = readFileSync(path.join(root, 'src/views/ResearchCapture.tsx'), 'utf8');
const panel = readFileSync(
  path.join(root, 'src/components/research/ComparativeResearchPanel.tsx'),
  'utf8',
);

describe('comparative UI sync — top Run bar + 7-role countdown', () => {
  it('routes the main Run CTA to comparative jobs while Comparative is active', () => {
    assert.match(desk, /researchMode === 'comparative' && comparativeEnabled/);
    assert.match(desk, /submitComparative/);
    assert.match(desk, /\/api\/research\/comparative\/jobs/);
    assert.match(desk, /switch-to-comparative-pill/);
    assert.match(desk, /suggestComparativeMode/);
    // Comparative Run must not kick Islamic seven-agents or lock chips / wipe prior result.
    assert.match(desk, /researchMode === 'comparative'\s*\?\s*null/);
    // Stale Islamic ?job= polls must also stay off in Comparative mode.
    assert.match(
      desk,
      /researchMode === 'comparative' \? null : jobId \? `\/api\/research\/jobs\/\$\{jobId\}` : null/,
    );
    assert.match(desk, /Keep the prior comparativeResult until a successful response replaces it/);
    assert.match(desk, /comparativeQuestion=\{comparativeResult\.question\}/);
    assert.match(desk, /comparativePendingQuestion/);
    assert.match(desk, /applySuggestedTraditions\(traditions, 'sync'\)/);
    assert.match(desk, /async: true/);
    assert.match(desk, /\/api\/research\/comparative\/jobs\/\$\{encodeURIComponent\(runId\)\}/);
    assert.match(desk, /mode: 'auto' \| 'user' \| 'sync'/);
    assert.equal(/applySuggestedTraditions\(body\.traditions as FaithTradition\[\], true\)/.test(desk), false);
    // Opening an archived Islamic dossier restores Islamic mode so the board is not hidden.
    assert.match(desk, /Archived Islamic dossiers must leave Comparative chrome/);
    assert.match(desk, /clearComparativeChrome/);
    assert.match(desk, /invalidateComparativeSubmit/);
    assert.match(desk, /comparativeSubmitGenerationRef/);
    assert.match(desk, /Generation token: dossier select/);
    assert.match(desk, /signal: controller\.signal/);
    assert.match(desk, /if \(generation !== comparativeSubmitGenerationRef\.current\) return/);
    // Real Comparative→Islamic leave clears researchInFlight; no-op Islamic re-click must not.
    assert.match(
      desk,
      /researchMode === 'comparative' && next !== 'comparative'\) \{\s*invalidateComparativeSubmit\(\);\s*setResearchInFlight\(false\);/,
    );
    // invalidateComparativeSubmit itself must not clear the shared Islamic sticky lock.
    const invalidateBlock = desk.match(
      /function invalidateComparativeSubmit\(\) \{[\s\S]*?\n  \}/,
    )?.[0] ?? '';
    assert.match(invalidateBlock, /setComparativeBusy\(false\)/);
    assert.equal(invalidateBlock.includes('setResearchInFlight'), false);
    assert.match(desk, /onSelectDossier=\{selected => \{[\s\S]*?clearComparativeChrome\(\)/);
    assert.match(capture, /data-research-mode=\{researchMode\}/);
    assert.match(capture, /t\.runComparativeResearch/);
    assert.match(capture, /Run 7-Agent Research/);
    assert.equal(panel.includes('run-comparative'), false);
  });

  it('auto-selects traditions from multi-faith questions in Comparative mode', () => {
    assert.match(desk, /suggestTraditionsFromQuestion\(question\)/);
    assert.match(desk, /researchMode !== 'comparative' \|\| traditionsTouched\) return/);
    const suggested = suggestTraditionsFromQuestion(
      'Compare Micah 6:8 in the Bible with Qur’an 21:107 on mercy',
    );
    assert.deepEqual(suggested, ['islam', 'christianity']);
    assert.deepEqual(
      suggestTraditionsFromQuestion('What does the Dhammapada say about kindness versus the Qur’an?'),
      ['islam', 'buddhism'],
    );
    assert.deepEqual(
      suggestTraditionsFromQuestion('தம்மபதம் மற்றும் குர்ஆன் என்ன சொல்கின்றன?'),
      ['islam', 'buddhism'],
    );
    assert.deepEqual(
      suggestTraditionsFromQuestion('ධම්මපද සහ කුර්ආන් කුමක් කියයිද?'),
      ['islam', 'buddhism'],
    );
    assert.deepEqual(
      suggestTraditionsFromQuestion('How do the Gita and Vedas speak of duty compared with Islam?'),
      ['islam', 'hinduism'],
    );
  });

  it('renders comparative roles 01–07 with Not needed badges for deselected traditions', () => {
    assert.equal(COMPARATIVE_ROLE_STAGES.length, 7);
    assert.equal(COMPARATIVE_ROLE_STAGES[0]?.id, 'planner');
    assert.equal(COMPARATIVE_ROLE_STAGES[6]?.id, 'independent_verifier');
    assert.equal(comparativeRoleApplicable('christian_researcher', ['islam']), false);
    assert.equal(comparativeRoleApplicable('islamic_researcher', ['islam']), true);
    assert.match(countdown, /COMPARATIVE_ROLE_STAGES/);
    assert.match(countdown, /countdown-not-needed/);
    assert.match(countdown, /data-research-mode=\{researchMode\}/);
    assert.match(countdown, /applicableIndexes/);
    assert.match(countdown, /comparativeProgressSlot/);
    assert.match(desk, /New comparative runs follow the language chip/);
    assert.match(desk, /lang,\n\s*traditions,\n\s*async: true,/);
    assert.equal(COMPARATIVE_ROLE_STAGES[0]?.label.en, '01 · Planner & Scope Auditor');
    assert.equal(
      COMPARATIVE_ROLE_STAGES[1]?.label.en,
      '02 · Islamic Researcher (Qur’an, Hadith, Tafsir & Usul)',
    );
    assert.equal(
      COMPARATIVE_ROLE_STAGES[2]?.label.en,
      '03 · Christian Researcher (Bible & Denominational Doctrine)',
    );
    assert.equal(
      COMPARATIVE_ROLE_STAGES[3]?.label.en,
      '04 · Hindu Researcher (Primary Texts & Commentaries)',
    );
    assert.equal(
      COMPARATIVE_ROLE_STAGES[4]?.label.en,
      '05 · Buddhist Researcher (Pāli Canon & Theravāda Scholarship)',
    );
    assert.equal(COMPARATIVE_ROLE_STAGES[5]?.label.en, '06 · Comparative Editor & Podcast Writer');
    assert.equal(COMPARATIVE_ROLE_STAGES[6]?.label.en, '07 · Independent Automated Verifier');
    assert.equal(COMPARATIVE_ROLE_STAGES[0]?.label.ta, '01 · திட்டமிடுபவர் & நோக்கத் தணிக்கையாளர்');
    assert.equal(COMPARATIVE_ROLE_STAGES[0]?.label.si, '01 · සැලසුම්කරු සහ විෂයපථ පරීක්ෂක');
    assert.match(board, /ComparativeSevenRoleBoard/);
    assert.match(board, /comparative-role-matrix/);
    assert.match(board, /board-not-needed/);
    assert.match(board, /IslamicSevenAgentResearchBoard/);
    assert.match(board, /visibleRoundtableTurns/);
    assert.match(board, /Boolean\(turn\.text\?\.trim\(\)\)/);
    assert.equal(board.includes('normalizeConfidencePercent(dossier.confidenceScore)'), false);
    assert.match(panel, /COMPARATIVE_ROLE_STAGES/);
    assert.match(panel, /t\.rolesCompletedLabel/);
    assert.match(panel, /r\.applicable && r\.status === 'completed'/);
    // Active mode pills: deep pine #073C30 + gold leaf #F9E7B9 (never mint + white).
    assert.match(panel, /backgroundColor: '#073C30'/);
    assert.match(panel, /color: '#F9E7B9'/);
    assert.match(panel, /bg-\[#073C30\]/);
    assert.match(panel, /text-\[#F9E7B9\]/);
    assert.match(panel, /data-mode-chrome/);
    assert.match(panel, /border-gold\/40 bg-sand text-ink/);
  });
});

describe('desk hygiene — empty turns + saved history dedupe', () => {
  const archive = readFileSync(
    path.join(root, 'src/components/research/RecentSevenAgentDossiers.tsx'),
    'utf8',
  );
  const podcast = readFileSync(
    path.join(root, 'src/engine/components/PodcastScriptPlayer.tsx'),
    'utf8',
  );

  it('skips blank roundtable/podcast speaker headers without shifting audio indices', () => {
    assert.match(board, /visibleRoundtableTurns/);
    assert.match(board, /filter\(\(\{ turn \}\) => Boolean\(turn\.text\?\.trim\(\)\)\)/);
    assert.match(podcast, /Hide empty speaker-label turns/);
    assert.match(podcast, /if \(!item\.text\.trim\(\)\)/);
    assert.match(podcast, /Keep empty speaker-label turns in the array/);
  });

  it('dedupes Saved Research prior-desk links against dossier questions', () => {
    assert.match(archive, /uniqueJobHistory/);
    assert.match(archive, /normalizeResearchQuestion/);
    assert.match(archive, /t\.priorDeskResearch/);
    assert.match(archive, /isSourcesOnlyOrUnavailable/);
    // Archive formats already-normalized percent points — do not re-normalize.
    assert.equal(archive.includes('normalizeConfidencePercent(item.confidenceScore)'), false);
    assert.equal(archive.includes('formatAgentConfidenceLabel(item.confidenceScore)'), false);
    assert.match(archive, /formatConfidencePercent\(item\.confidenceScore\)/);
    assert.equal(archive.includes('Hadith desk · device-saved reports'), false);
    assert.match(archive, /Device-saved workbench reports/);
    assert.match(archive, /uniqueLocalSaved/);
  });

  it('wires comparative studio player without duplicating the panel transcript', () => {
    const stage = readFileSync(
      path.join(root, 'src/components/research/ComparativeLiveStudioStage.tsx'),
      'utf8',
    );
    assert.match(board, /comparative-executive-dossier/);
    assert.match(board, /comparative-studio-roundtable/);
    assert.match(board, /ComparativeLiveStudioStage/);
    assert.match(board, /comparativeStudioCues/);
    assert.match(board, /comparativeHadithVoiceProfileForSpeaker/);
    assert.match(stage, /play-studio-roundtable/);
    assert.match(stage, /Play Studio Roundtable/);
    assert.match(stage, /comparative-live-studio-stage/);
    assert.match(stage, /studio-orb-stage/);
    assert.match(stage, /studio-atmosphere-pill/);
    assert.match(stage, /comparative-interactive-transcript/);
    // Raw concat must stay hidden — never a visible second transcript under the cards.
    assert.match(board, /data-testid="comparative-board-script"/);
    assert.match(board, /className="hidden"/);
    assert.equal(/className="sr-only"[\s\S]{0,40}\{scriptText\}/.test(board), false);
    assert.match(board, /startIndex: startTurnIdx/);
    assert.match(board, /currentSourceIndex/);
    assert.equal(board.includes('lines: lines.slice(startIdx)'), false);
    assert.equal(panel.includes('data-testid="comparative-script"'), false);
    assert.match(panel, /Transcript \+ dossier render once on the 7-role board/);
    assert.match(desk, /maxPolls = 600/);
  });

  it('locks active Research Mode pills to deep pine + gold leaf in CSS', () => {
    const css = readFileSync(path.join(root, 'src/index.css'), 'utf8');
    assert.match(css, /#073C30 !important/);
    assert.match(css, /#F9E7B9 !important/);
    assert.match(css, /data-mode-chrome='active'/);
    assert.match(css, /never mint \+ white/);
  });
});
