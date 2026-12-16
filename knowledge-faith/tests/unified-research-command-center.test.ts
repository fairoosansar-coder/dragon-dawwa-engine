import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { openUnifiedResearchDeskHref } from '../src/lib/researchDesk.ts';
import { openedResearchDesk, parseHash, resolveHashPath } from '../src/lib/route.ts';
import {
  agentReportBody,
  bayanNarrationText,
  type SpecialistAgentFinding,
} from '../src/shared/sevenAgentTypes.ts';
import { researchStudioHref } from '../src/views/hadithEncyclopediaCopy.ts';

const root = fileURLToPath(new URL('..', import.meta.url));

describe('unified Research Command Center routes', () => {
  it('aliases #/research and #/hadith/dossiers into the single Command Center archive', () => {
    assert.equal(resolveHashPath('#/research'), 'hub/research');
    assert.equal(resolveHashPath('research'), 'hub/research');
    assert.equal(resolveHashPath('#/hadith/dossiers'), 'hub/saved');
    assert.equal(resolveHashPath('hadith/dossiers'), 'hub/saved');
  });

  it('keeps legacy #/hadith/research bookmarks opening the hadith research desk', () => {
    const parsed = parseHash('#/hadith/research?lang=ta&q=test');
    assert.equal(parsed.path, 'hadith');
    assert.deepEqual(parsed.segments, ['research']);
    assert.deepEqual(openedResearchDesk(parsed.path, parsed.segments), {
      entry: 'hadith',
      desk: 'hadith',
    });
  });

  it('App mounts ResearchDesk for every opened research desk including hadith', () => {
    const app = readFileSync(`${root}/src/App.tsx`, 'utf8');
    assert.match(app, /opened \? \(/);
    assert.doesNotMatch(app, /opened && location\.path !== 'hadith'/);
  });

  it('ResearchDesk renders one Command Center for all desks (including hadith)', () => {
    const desk = readFileSync(`${root}/src/views/ResearchDesk.tsx`, 'utf8');
    assert.match(desk, /data-testid="unified-research-command-center"/);
    assert.match(desk, /comparativeAvailable=\{comparativeEnabled\}/);
    assert.doesNotMatch(desk, /desk === 'hadith' \? \(/);
    // DossierWorkbench may mount only for restored device-saved Hadith reports — never as the sole desk.
    assert.match(desk, /restoredWorkbench &&/);
    assert.match(desk, /data-testid="restored-hadith-workbench"/);
  });

  it('keeps a single optional Isnad drawer inside the query console', () => {
    const capture = readFileSync(`${root}/src/views/ResearchCapture.tsx`, 'utf8');
    assert.match(capture, /data-testid="optional-isnad-drawer"/);
    assert.match(capture, /Add specific narrator chain \/ Isnad \(Optional\)/);
    const desk = readFileSync(`${root}/src/views/ResearchDesk.tsx`, 'utf8');
    assert.doesNotMatch(desk, /data-testid="optional-isnad-drawer"/);
  });
});

describe('per-agent full report + Bayan narration helpers', () => {
  it('prefers detailedAnalysis for Listen / report body', () => {
    const agent: Pick<SpecialistAgentFinding, 'summary' | 'detailedAnalysis' | 'keyPoints' | 'executiveHeadline'> = {
      summary: 'Short summary.',
      detailedAnalysis: 'Paragraph one.\n\nParagraph two with classical context.',
      keyPoints: ['Evidence A'],
      executiveHeadline: 'Headline',
    };
    assert.equal(agentReportBody(agent), 'Paragraph one.\n\nParagraph two with classical context.');
  });

  it('flattens Islamic Bayan sections for Agent 07 audio', () => {
    const text = bayanNarrationText({
      verdictHeadline: 'Core Verdict',
      executiveSummary: 'Fallback summary only.',
      islamicBayan: {
        openingInvocation: 'Bismillah — a seeker asks with a sincere heart.',
        quranicPropheticAnchor: 'The opened ayah and authenticated hadith settle the matter.',
        fiqhHikmah: 'The four schools converge on the practical ruling.',
        modernForesightNaseehah: 'Walk with this guidance today; leave what harms the soul.',
      },
    });
    assert.match(text, /Bismillah/);
    assert.match(text, /authenticated hadith/);
    assert.match(text, /four schools/);
    assert.match(text, /Walk with this guidance/);
    assert.doesNotMatch(text, /Fallback summary only/);
  });

  it('falls back to executive summary when Bayan sections are incomplete', () => {
    const text = bayanNarrationText({
      verdictHeadline: 'Core Verdict',
      executiveSummary:
        'A full Islamic Bayan discourse weaving Qur’an, Hadith, fiqh, and foresight for the seeker.',
      islamicBayan: {
        openingInvocation: 'Bismillah — short opener only.',
        quranicPropheticAnchor: '',
        fiqhHikmah: '',
        modernForesightNaseehah: '',
      },
    });
    assert.match(text, /full Islamic Bayan discourse/);
    assert.doesNotMatch(text, /short opener only/);
  });

  it('board wires Listen-to-This-Agent and Listen-to-Full-Bayan controls', () => {
    const board = readFileSync(`${root}/src/components/research/SevenAgentResearchBoard.tsx`, 'utf8');
    assert.match(board, /listen-agent-\$\{agent\.agentNumber\}-btn/);
    assert.match(board, /Listen to This Agent/);
    assert.match(board, /data-testid="listen-full-bayan-btn"/);
    assert.match(board, /Full Bayan \(Card A master\)/);
    assert.match(board, /data-testid="listen-full-bayan-btn"[\s\S]*?onClick=\{playFullBayan\}/);
    assert.match(board, /onFullBayan=\{playFullBayan\}/);
    assert.match(board, /const playFullBayan = \(\) => \{\s*if \(requestStudioPlayback\('bayan'\)\)/);
    const folio = readFileSync(`${root}/src/components/research/AgentVoiceFolio.tsx`, 'utf8');
    assert.match(folio, /data-testid="agent-folio-full-bayan" onClick=\{onFullBayan\}/);
    assert.match(board, /agentReportBody\(agent\)/);
    assert.match(board, /bayanNarrationText\(dossier\)/);
    assert.match(board, /data-islamic-bayan="true"/);
  });

  it('live synthesis schema requires Bayan + detailed analysis fields', () => {
    const service = readFileSync(`${root}/src/server/sevenAgentService.ts`, 'utf8');
    assert.match(service, /quranAnalysis/);
    assert.match(service, /bayanOpening/);
    assert.match(service, /bayanNaseehah/);
    assert.match(service, /Islamic Bayan Master Synthesis/);
    assert.match(service, /const islamicBayan = islamicBayanFromGenerated\(generated\)/);
    assert.match(service, /executiveSummary,\s*islamicBayan,\s*agents,/);
    assert.match(service, /AGENT07_TAMIL_SPOKEN_BAYAN_STYLE/);
    assert.match(service, /Human Hook & Spiritual Awakening/);
    assert.match(service, /Primary Revelation Anchor/);
    assert.match(service, /Deep Logical & Maqasid Unpacking/);
    assert.match(service, /Practical Transformation & Closing Du/);
    // Empty-string analysis must fall through to summary (not keep "").
    assert.match(service, /String\(raw\.quranAnalysis \?\? ''\)\.trim\(\) \|\| String\(raw\.quransummary/);
  });

  it('Bugbot hardening: isnad survives reopen, Bayan respects findings filter, comparative stays gated', () => {
    const desk = readFileSync(`${root}/src/views/ResearchDesk.tsx`, 'utf8');
    assert.match(desk, /withInlineIsnad/);
    assert.match(desk, /\[Isnad: \$\{notes\}\]/);
    assert.match(desk, /runComparative/);
    assert.match(desk, /next === 'comparative' && !comparativeEnabled/);
    assert.match(desk, /dossierWorkbench\.openSaved\(record\)/);
    assert.match(desk, /data-testid="restored-hadith-workbench"/);
    assert.match(desk, /window\.location\.search/);
    // Legacy ?preset= seeds real SAMPLE_HADITHS matn once — never a placeholder, never after clear.
    assert.match(desk, /SAMPLE_HADITHS\.find/);
    assert.match(desk, /pageQuerySeededRef/);
    assert.doesNotMatch(desk, /Sample Hadith preset:/);
    // Restored workbench must leave when new research / archive dossier opens.
    assert.match(desk, /function dismissRestoredWorkbench/);
    assert.match(desk, /dismissRestoredWorkbench\(\)/);
    assert.match(desk, /dossierWorkbench\.clear\(\)/);
    // clear() must abort in-flight workbench runs so late success cannot rewrite page query.
    const dossierCtx = readFileSync(`${root}/src/engine/DossierContext.tsx`, 'utf8');
    assert.match(dossierCtx, /const clear = useCallback\(\(\) => \{[\s\S]*?inFlight\.current\?\.abort\(\)/);
    assert.match(dossierCtx, /const clear = useCallback\(\(\) => \{[\s\S]*?tokenRef\.current \+= 1/);
    const board = readFileSync(`${root}/src/components/research/SevenAgentResearchBoard.tsx`, 'utf8');
    assert.match(board, /visibleAgents\.find\(agent => agent\.agentId === 'executive_synthesis'\) \?\? null/);
    assert.doesNotMatch(board, /dossier\.agents\.find\(agent => agent\.agentId === 'executive_synthesis'\)/);
    const panel = readFileSync(`${root}/src/components/research/ComparativeResearchPanel.tsx`, 'utf8');
    assert.match(panel, /disabled=\{!comparativeAvailable\}/);
  });

  it('seeds the canonical Unified Research Desk from Hub CTA and scripture Ask links', () => {
    assert.equal(openUnifiedResearchDeskHref(), '#/hub/research');
    assert.equal(
      openUnifiedResearchDeskHref('Can a man wear gold?', 'ta'),
      '#/hub/research?lang=ta&q=Can+a+man+wear+gold%3F',
    );
    assert.match(researchStudioHref('Actions are by intentions'), /^#\/hub\/research\?q=/);
    const hub = readFileSync(`${root}/src/views/KnowledgeHub.tsx`, 'utf8');
    assert.match(hub, /data-testid="hub-open-unified-research-desk"/);
    assert.doesNotMatch(hub, /DomainResearchForm/);
    assert.doesNotMatch(hub, /AskPanel|id="ask-input"/);
    const quran = readFileSync(`${root}/src/views/QuranReader.tsx`, 'utf8');
    assert.match(quran, /href="#\/hub\/research"/);
    const frame = readFileSync(`${root}/src/components/shell/Frame.tsx`, 'utf8');
    assert.match(frame, /t\.unifiedResearchDesk/);
    assert.match(frame, /Boolean\(onResearchDesk\)/);
    // Mobile: Platform Audit lives in the research-desk dock beside Saved Archive
    // (header chips stay sm+ so the account pill remains reachable).
    assert.match(frame, /data-testid="platform-audit-btn"/);
    assert.match(frame, /data-testid="platform-audit-dock-btn"/);
    assert.match(frame, /data-testid="research-desk-dock-saved-archive"/);
    assert.match(frame, /justify-start[\s\S]{0,80}overflow-x-auto/);
  });

  it('keeps isnad inline so question splitting cannot fork Research Again', () => {
    // Mirror ResearchDesk helper: no newlines between question and isnad.
    const withInlineIsnad = (question: string, isnad: string) => {
      const asked = question.trim();
      const notes = isnad.trim();
      if (!asked) return notes;
      if (!notes) return asked;
      if (asked.toLowerCase().includes(notes.toLowerCase())) return asked;
      return `${asked} [Isnad: ${notes}]`;
    };
    const combined = withInlineIsnad('Actions are by intentions', 'Yahya → Malik → …');
    assert.equal(combined.includes('\n'), false);
    assert.match(combined, /\[Isnad:/);
  });
});
