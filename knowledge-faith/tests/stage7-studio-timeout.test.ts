import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  STAGE7_GEMINI_MODEL,
  STAGE7_LLM_TIMEOUT_MS,
  STAGE7_MAX_OUTPUT_TOKENS,
} from '../src/shared/research/sevenAgentAsync.ts';
import { scholarlyMatrixReady, stage7StudioScriptsSettled } from '../src/shared/sevenAgentTypes.ts';
import { shouldSkipPaidStudioMix } from '../src/shared/research/dossierLanguage.ts';
import { toArchiveSummary } from '../src/shared/research/archiveSession.ts';
import { fallbackBayanFromDossierText } from '../src/server/sevenAgentService.ts';
import { classifyStage7Failure } from '../src/server/research/stage7Studio.ts';
import type { ArchiveSession } from '../src/shared/research/archiveSession.ts';
import type { SevenAgentResearchDossier, SpecialistAgentFinding } from '../src/shared/sevenAgentTypes.ts';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

function specialist(n: number, summary: string): SpecialistAgentFinding {
  return {
    agentNumber: n,
    agentId:
      n === 1
        ? 'quran_tafsir'
        : n === 2
          ? 'hadith_sunnah'
          : n === 3
            ? 'isnad_rijal'
            : n === 4
              ? 'fiqh_consensus'
              : n === 5
                ? 'linguistic_maqasid'
                : n === 6
                  ? 'modern_science'
                  : 'executive_synthesis',
    title: `Agent ${n}`,
    personaName: `Persona ${n}`,
    roleBadge: 'specialist',
    verdictBadge: 'Clear',
    confidenceScore: '98.0%',
    summary,
    detailedAnalysis: `${summary} in detail.`,
    keyPoints: [`Point ${n}`],
    citations: [],
  };
}

describe('Stage 7 hang-at-96% surgical fixes', () => {
  const service = read('src/server/sevenAgentService.ts');
  const jobs = read('src/server/research/sevenAgentJobs.ts');
  const studio = read('src/server/research/stage7Studio.ts');
  const gemini = read('src/server/gemini.ts');
  const desk = read('src/views/ResearchDesk.tsx');
  const audit = read('src/components/research/PlatformAuditPanel.tsx');
  const pack = read('src/components/research/UnifiedStudioPack.tsx');

  it('uses gemini-2.5-flash JSON @ 8192 tokens with a 22s AbortSignal.timeout', () => {
    assert.equal(STAGE7_GEMINI_MODEL, 'gemini-2.5-flash');
    assert.equal(STAGE7_LLM_TIMEOUT_MS, 22_000);
    assert.equal(STAGE7_MAX_OUTPUT_TOKENS, 8192);
    assert.match(gemini, /responseMimeType: 'application\/json'/);
    assert.match(studio, /AbortSignal\.timeout\(STAGE7_LLM_TIMEOUT_MS\)/);
    assert.match(studio, /Promise\.race/);
    assert.match(studio, /maxOutputTokens: STAGE7_MAX_OUTPUT_TOKENS/);
    assert.match(studio, /\[STAGE7_GEMINI_MODEL\]/);
    assert.match(gemini, /maxOutputTokens/);
  });

  it('runs Card A Bayan and Card B Roundtable concurrently via Promise.allSettled', () => {
    assert.match(service, /Promise\.allSettled\(\[bayanPromise, roundtablePromise\]\)/);
    assert.match(service, /runStage7StudioScripts/);
    assert.match(service, /onDossier/);
    assert.match(jobs, /onDossier: partial/);
    assert.match(jobs, /Unlock the 7-Agent matrix/);
    assert.match(jobs, /seven-agent-async-stage7-fallback/);
    assert.match(jobs, /finishReady/);
  });

  it('unlocks the Research Desk when Agents 01–06 scholarly matrix is ready', () => {
    assert.match(desk, /scholarlyMatrixReady/);
    assert.match(desk, /sevenAgentAsyncBusy && !scholarlyReady/);
    const agents = Array.from({ length: 7 }, (_, i) => specialist(i + 1, `Finding ${i + 1}`));
    assert.equal(scholarlyMatrixReady({ agents, status: 'live_synthesis' }), true);
    assert.equal(
      scholarlyMatrixReady({ agents: agents.slice(0, 5), status: 'live_synthesis' }),
      false,
    );
    assert.equal(scholarlyMatrixReady({ agents, status: 'sources_only' }), false);
  });

  it('does not treat a pre–Stage-7 unlock snapshot as a finished disk cache', () => {
    assert.match(service, /stage7StudioScriptsSettled/);
    assert.match(service, /Never treat a pre–Stage-7 unlock snapshot/);
    assert.match(service, /Job poll \/ UI unlock only/);
    assert.match(jobs, /stage7Complete: true/);
    assert.match(pack, /stage7StudioScriptsSettled/);
    assert.equal(stage7StudioScriptsSettled({}), true);
    assert.equal(stage7StudioScriptsSettled({ pipelineTiming: null }), true);
    assert.equal(
      stage7StudioScriptsSettled({
        pipelineTiming: {
          totalMs: 12_000,
          stage1Ms: 12_000,
          stage7Ms: 0,
          stage7Complete: false,
        },
      }),
      false,
    );
    assert.equal(
      stage7StudioScriptsSettled({
        pipelineTiming: {
          totalMs: 18_400,
          stage1Ms: 12_100,
          stage7Ms: 6_300,
          stage7Complete: true,
        },
      }),
      true,
    );
  });

  it('does not stamp English prose as ta/si after a localization timeout', () => {
    assert.match(service, /AbortSignal\.timeout\(STAGE7_LLM_TIMEOUT_MS\)/);
    assert.match(service, /session lang unchanged for desk/);
    assert.match(service, /!dossierNeedsLocalization\(liveAudio, lang\)/);
    assert.match(jobs, /!shouldSkipPaidStudioMix\(dossier, input\.lang\)/);
    assert.match(desk, /dossier\.lang !== researchLang/);
    assert.match(pack, /UNTRANSLATED_BOARD/);
    assert.match(pack, /shouldSkipPaidStudioMix\(dossier, lang\)/);
    const native = read('src/server/nativeRoundtable.ts');
    assert.match(native, /composeNativeRoundtableTurns\(\s*turns[\s\S]*signal\?: AbortSignal/);
    const latin =
      'Gold rings are prohibited for men according to classical scholarship and prophetic reports that remain decisive for seekers today. Empirical foresight also notes dermal chemistry pathways.';
    const englishBody: SevenAgentResearchDossier = {
      id: '7agent-mix-guard',
      question: 'gold',
      lang: 'si',
      verdictHeadline: latin.slice(0, 80),
      verdictClassification: 'SCHOLARLY SYNTHESIS',
      confidenceScore: 98,
      status: 'live_synthesis',
      reportOrigin: 'live_synthesis',
      executiveSummary: latin,
      agents: Array.from({ length: 7 }, (_, i) => specialist(i + 1, latin)),
      scienceForesight: {
        headline: latin.slice(0, 40),
        badge: 'b',
        summary: latin,
        empiricalPillars: [],
        methodologicalNote: latin,
      },
      islamicBayan: {
        openingInvocation: latin,
        quranicPropheticAnchor: latin,
        fiqhHikmah: latin,
        modernForesightNaseehah: latin,
      },
      roundtableTurns: [{ speaker: 'Host', role: 'host', voiceProfile: 'tariq', text: latin }],
      roundtableScriptText: latin,
      createdAt: new Date().toISOString(),
    };
    assert.equal(shouldSkipPaidStudioMix(englishBody, 'si'), true);
    assert.equal(shouldSkipPaidStudioMix(englishBody, 'ta'), true);
    assert.equal(shouldSkipPaidStudioMix(englishBody, 'en'), false);
    assert.equal(shouldSkipPaidStudioMix({ ...englishBody, lang: 'en' }, 'en'), false);
  });

  it('synthesizes a clean Bayan fallback from Agents 01–07 dossier text', () => {
    const generated = {
      verdictHeadline: 'Verdict',
      verdictClassification: 'Fard',
      confidenceScore: 98,
      evidenceStatus: 'partial' as const,
      executiveSummary: 'The executive verdict is spoken as naseehah when Bayan fields are empty.',
      quransummary: 'q',
      quranPoints: [],
      quranAnalysis: 'q',
      hadithSummary: 'h',
      hadithPoints: [],
      hadithAnalysis: 'h',
      isnadSummary: 'i',
      isnadPoints: [],
      isnadAnalysis: 'i',
      fiqhSummary: 'f',
      fiqhPoints: [],
      fiqhAnalysis: 'f',
      maqasidSummary: 'm',
      maqasidPoints: [],
      maqasidAnalysis: 'm',
      scienceHeadline: 's',
      scienceSummary: 's',
      sciencePoints: [],
      scienceAnalysis: 's',
      sciencePillars: [],
      executivePoints: ['Act with ihsan.'],
      bayanOpening: '',
      bayanAnchor: '',
      bayanHikmah: '',
      bayanNaseehah: '',
    };
    const agents = Array.from({ length: 7 }, (_, i) =>
      specialist(i + 1, `Scholarly finding number ${i + 1} with enough words.`),
    );
    const fallback = fallbackBayanFromDossierText(generated, agents);
    assert.ok(fallback.bayanOpening.length >= 24);
    assert.ok(fallback.bayanAnchor.length >= 24);
    assert.ok(fallback.bayanHikmah.length >= 24);
    assert.ok(fallback.bayanNaseehah.length >= 24);
    assert.match(fallback.bayanOpening, /executive verdict/i);
    assert.match(fallback.bayanHikmah, /Scholarly finding number 4/);
  });

  it('classifies Stage-7 timeout vs malformed JSON', () => {
    assert.equal(classifyStage7Failure(Object.assign(new Error('aborted'), { name: 'AbortError' })), 'timeout');
    assert.equal(classifyStage7Failure(Object.assign(new Error('Gemini JSON parse error'), { status: 502 })), 'json_parse');
    assert.equal(classifyStage7Failure(new Error('quota')), 'provider_error');
  });

  it('surfaces Stage-1 vs Stage-7 duration and fallback reason on Platform Audit', () => {
    assert.match(audit, /pipelineTimingLine/);
    assert.match(audit, /platform-audit-timing-/);
    const dossier: SevenAgentResearchDossier = {
      id: '7agent-audit',
      question: 'Sinhala query',
      lang: 'si',
      verdictHeadline: 'v',
      verdictClassification: 'Fard',
      confidenceScore: 98,
      executiveSummary: 'e',
      islamicBayan: {
        openingInvocation: 'o'.repeat(30),
        quranicPropheticAnchor: 'a'.repeat(30),
        fiqhHikmah: 'h'.repeat(30),
        modernForesightNaseehah: 'n'.repeat(30),
      },
      agents: Array.from({ length: 7 }, (_, i) => specialist(i + 1, `Finding ${i + 1}`)),
      scienceForesight: {
        headline: 's',
        badge: 'b',
        summary: 's',
        empiricalPillars: [],
        methodologicalNote: 'm',
      },
      roundtableTurns: [{ speaker: 'Host', role: 'host', voiceProfile: 'tariq', text: 'Hello' }],
      roundtableScriptText: 'Host: Hello',
      createdAt: new Date().toISOString(),
      status: 'live_synthesis',
      reportOrigin: 'live_synthesis',
      pipelineTiming: {
        totalMs: 18_400,
        stage1Ms: 12_100,
        stage7Ms: 6_300,
        fallbackReason: 'Card A Bayan timeout',
        bayanSource: 'fallback',
        roundtableSource: 'llm',
        stage7Complete: true,
      },
    };
    const summary = toArchiveSummary({
      id: 'arc_1',
      question: dossier.question,
      language: 'si',
      researchScope: 'islamic',
      userId: 'u1',
      userEmail: 'ferozansarlk@gmail.com',
      createdAt: dossier.createdAt,
      updatedAt: dossier.createdAt,
      status: 'partial',
      dossier,
    } as ArchiveSession);
    assert.equal(summary.pipelineTiming?.totalMs, 18_400);
    assert.equal(summary.pipelineTiming?.stage1Ms, 12_100);
    assert.equal(summary.pipelineTiming?.stage7Ms, 6_300);
    assert.equal(summary.pipelineTiming?.fallbackReason, 'Card A Bayan timeout');
  });
});
