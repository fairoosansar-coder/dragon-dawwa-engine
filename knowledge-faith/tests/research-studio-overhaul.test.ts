import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import {
  formatAgentConfidenceLabel,
  formatConfidencePercent,
  hikmahProofPillars,
  normalizeConfidencePercent,
  pillarsOfProofHeading,
  type SpecialistAgentFinding,
} from '../src/shared/sevenAgentTypes.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('research studio overhaul helpers', () => {
  it('normalizes fraction confidence scores to percent points once', () => {
    assert.equal(normalizeConfidencePercent(0.98), 98);
    assert.equal(normalizeConfidencePercent(0.985), 98.5);
    assert.equal(normalizeConfidencePercent(0.01), 1);
    assert.equal(normalizeConfidencePercent(98.5), 98.5);
    assert.equal(normalizeConfidencePercent(null), null);
    // formatConfidencePercent formats percent-points only — never re-scales ≤1 into 100.
    assert.equal(formatConfidencePercent(1), '1.0%');
    assert.equal(formatConfidencePercent(98), '98.0%');
    assert.equal(formatConfidencePercent(normalizeConfidencePercent(0.01)), '1.0%');
    assert.equal(formatConfidencePercent(normalizeConfidencePercent(0.98)), '98.0%');
    assert.equal(formatAgentConfidenceLabel('0.98'), '98.0%');
    assert.equal(formatAgentConfidenceLabel('0.5%'), '0.5%');
    assert.equal(formatAgentConfidenceLabel('1%'), '1.0%');
    assert.equal(formatAgentConfidenceLabel('98.5%'), '98.5%');
    assert.equal(formatAgentConfidenceLabel('—'), '—');
  });

  it('localizes Pillars of Proof and Asbab al-Nuzul headers', () => {
    assert.match(pillarsOfProofHeading('en'), /Pillars of Proof/);
    assert.match(pillarsOfProofHeading('ta'), /ஆதாரத் தூண்கள்/);
    assert.match(pillarsOfProofHeading('si'), /සාක්ෂි කුළුණු/);

    const agents = [
      {
        agentNumber: 1,
        agentId: 'quran_tafsir',
        title: 'Agent 01',
        personaName: 'Layla',
        roleBadge: 'Qur’an',
        verdictBadge: 'OK',
        confidenceScore: '98%',
        summary: 'Scriptural body',
        keyPoints: [],
        citations: [],
      },
      {
        agentNumber: 3,
        agentId: 'isnad_rijal',
        title: 'Agent 03',
        personaName: 'Imran',
        roleBadge: 'Isnad',
        verdictBadge: 'OK',
        confidenceScore: '98%',
        summary: 'Historical body',
        keyPoints: [],
        citations: [],
      },
    ] as SpecialistAgentFinding[];

    const en = hikmahProofPillars(agents, 'en');
    assert.equal(en.find(p => p.id === 'historical')?.title, 'Asbab al-Nuzul / Historical Context');
    assert.equal(en.some(p => /ASBB|Asbāb/.test(p.title)), false);

    const ta = hikmahProofPillars(agents, 'ta');
    assert.match(ta.find(p => p.id === 'historical')?.title ?? '', /அஸ்பாப்/);
  });

  it('wires Saved Research Archive, benchmark badges, and Run 7-Agent CTA', () => {
    const desk = readFileSync(path.join(root, 'src/views/ResearchDesk.tsx'), 'utf8');
    const recent = readFileSync(
      path.join(root, 'src/components/research/RecentSevenAgentDossiers.tsx'),
      'utf8',
    );
    const capture = readFileSync(path.join(root, 'src/views/ResearchCapture.tsx'), 'utf8');
    const fuzzy = readFileSync(path.join(root, 'src/engine/utils/fuzzyNormalizer.ts'), 'utf8');
    const dossierWorkbench = readFileSync(path.join(root, 'src/engine/DossierWorkbench.tsx'), 'utf8');
    const board = readFileSync(
      path.join(root, 'src/components/research/SevenAgentResearchBoard.tsx'),
      'utf8',
    );
    const service = readFileSync(path.join(root, 'src/server/sevenAgentService.ts'), 'utf8');
    const agentConfig = readFileSync(path.join(root, 'src/server/research/agentConfig.ts'), 'utf8');

    assert.match(recent, /Saved Research Archive/);
    assert.match(recent, /saved-research-archive-toggle/);
    assert.match(recent, /readSavedResearch/);
    assert.match(recent, /onOpenLocalSaved/);
    assert.match(recent, /saved-research-library/);
    // Full desk history (up to 20) must remain reachable — no hard slice(0, 12).
    assert.equal(recent.includes('jobHistory.slice(0, 12)'), false);
    assert.equal(recent.includes('.slice(0, 12)'), false);
    assert.match(desk, /jobHistory=/);
    assert.match(desk, /onOpenLocalSaved/);
    assert.match(desk, /openSaved/);
    assert.equal(desk.includes('t.previousResearch'), false);
    assert.equal(dossierWorkbench.includes('RecentSevenAgentDossiers'), false);
    assert.match(service, /Never invent a default confidence/);
    assert.match(capture, /Run 7-Agent Research/);
    assert.match(capture, /query-language-bar/);
    assert.match(capture, /data-testid=\{active \? 'content-language-chip'/);
    assert.equal(capture.includes('title="Content language used for research"'), false);
    assert.match(fuzzy, /badgeLabel: "Abu Dawud 2421"/);
    assert.match(fuzzy, /badgeLabel: "Bukhari 1 · Muslim 1907"/);
    assert.match(fuzzy, /badgeLabel: "Fabricated · Mawḍūʿ"/);
    assert.equal(fuzzy.includes('score: "54.5%"'), false);
    assert.equal(fuzzy.includes('score: "11.2%"'), false);
    assert.match(board, /Core Verdict/);
    assert.match(board, /formatDossierEvidenceLabel/);
    assert.match(service, /normalizeConfidencePercent/);
    assert.match(agentConfig, /Asbab al-Nuzul \/ Historical Context/);
    assert.match(agentConfig, /never invent a confidence percentage/i);

    const roundtable = board.indexOf('data-testid="seven-agent-roundtable-studio"');
    const science = board.indexOf('data-testid="modern-science-foresight-card"');
    const matrix = board.indexOf('data-testid="seven-agent-cards-grid"');
    assert.ok(roundtable > 0 && science > roundtable && matrix > science);
  });
});
