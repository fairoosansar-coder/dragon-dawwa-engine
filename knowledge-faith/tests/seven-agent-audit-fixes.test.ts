import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  isScienceClaimDiagnostic,
  linkClaimToRetrievedPassages,
  linkClaimsToRetrievedPassages,
  passageMatchesRef,
  passagesReferencedInText,
} from '../src/server/research/claimPassageLink.ts';
import {
  getSevenAgentDossierById,
  hydrateRetrievedPassagesFromResearchJobs,
  runSevenAgentResearch,
  toggleServerSavedDossier,
} from '../src/server/sevenAgentService.ts';
import {
  clearSharedResearchJobs,
  rememberCompletedSharedJob,
} from '../src/server/research/jobs.ts';
import type { ClaimEvidence, EvidencePassage, ResearchJobResponse } from '../src/shared/contracts/v1.ts';
import { isAjwaPoisonQuestion } from '../src/server/modernWorldNativeRoundtables.ts';
import {
  isSourcesOnlyOrUnavailable,
  isSynthesisUnavailablePlaceholder,
  reportOriginLabel,
  specialistHasFindings,
  stampRoundtableChapters,
  visibleSpecialistAgents,
  type RoundtableTurn,
  type SevenAgentResearchDossier,
  type SpecialistAgentFinding,
} from '../src/shared/sevenAgentTypes.ts';
import { RECONCILIATION_BASE_PROMPT } from '../src/server/research/agentConfig.ts';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const deskSource = readFileSync(path.join(root, 'src/views/ResearchDesk.tsx'), 'utf8');
const boardSource = readFileSync(
  path.join(root, 'src/components/research/SevenAgentResearchBoard.tsx'),
  'utf8',
);
const frameSource = readFileSync(path.join(root, 'src/engine/ResearchFrame.tsx'), 'utf8');
const serverSource = readFileSync(path.join(root, 'server.ts'), 'utf8');
const serviceSource = readFileSync(path.join(root, 'src/server/sevenAgentService.ts'), 'utf8');

function passage(
  id: string,
  locator: string,
  text: string,
  opts: { contentType?: EvidencePassage['source']['contentType']; provider?: string } = {},
): EvidencePassage {
  const contentType = opts.contentType ?? 'quran';
  const provider = opts.provider ?? 'QuranEnc';
  return {
    contractVersion: '1.0.0',
    id,
    source: {
      contractVersion: '1.0.0',
      id: id.replace(/^Q/, '').replace('-', ':'),
      provider,
      language: 'en',
      edition: 'en',
      version: null,
      title: locator,
      credits: [],
      canonicalUrl: `https://example.test/${id}`,
      contentType,
      rights: {
        source: 'test',
        conditions: 'test',
        generatedWork: false,
        checkedOn: '2026-01-01',
      },
      retrievedAt: '2026-01-01T00:00:00.000Z',
      contentHash: null,
    },
    text,
    originalLanguage: 'en',
    arabic: null,
    locator,
    context: null,
    readerRoute: `#/quran/read?ref=${id}`,
    role: contentType === 'hadith' ? 'source_text' : 'translation',
    publishedGrade: null,
  };
}

function jobResponse(
  id: string,
  question: string,
  language: 'en' | 'ta' | 'si',
  passages: EvidencePassage[],
): ResearchJobResponse {
  return {
    contractVersion: '1.0.0',
    job: {
      contractVersion: '1.0.0',
      id,
      question,
      language,
      status: 'done',
      startedAt: '2026-01-01T00:00:00.000Z',
      finishedAt: '2026-01-01T00:01:00.000Z',
      progress: { step: 'done', completed: 1, total: 1 },
      subquestions: [],
      coverage: [],
      errors: [],
      timingsMs: { totalMs: 10, sources: {} },
      investigation: 'complete',
    },
    dossier: {
      contractVersion: '1.0.0',
      jobId: id,
      passages,
      claims: [],
      unresolved: [],
      disagreements: [],
      verificationNote: '',
      answer: null,
    },
  };
}

describe('seven-agent audit fixes — fallback status & confidence', () => {
  it('uses null confidence and sources_only/unavailable when live synthesis is off', async () => {
    process.env.SEVEN_AGENT_LIVE_SYNTHESIS = '0';
    const dossier = await runSevenAgentResearch(
      'What does Qur’an 49:6 teach about verifying news?',
      'en',
    );
    assert.equal(dossier.confidenceScore, null);
    assert.ok(dossier.status === 'sources_only' || dossier.status === 'unavailable');
    assert.ok(
      dossier.reportOrigin === 'sources_only' || dossier.reportOrigin === 'unavailable',
    );
    if (!(dossier.retrievedPassages?.length)) {
      assert.equal(dossier.status, 'unavailable');
      assert.equal(dossier.reportOrigin, 'unavailable');
      assert.match(dossier.verdictHeadline, /Executive Verdict Unavailable/);
      assert.doesNotMatch(dossier.verdictHeadline, /Sources Found/);
    } else {
      assert.equal(dossier.status, 'sources_only');
      assert.equal(dossier.reportOrigin, 'sources_only');
      assert.match(dossier.verdictHeadline, /Sources Found/);
    }
    assert.equal(dossier.agents.every(agent => agent.confidenceScore === '—'), true);
    assert.equal(dossier.agents.some(agent => /90\.0%/.test(agent.confidenceScore)), false);
    assert.equal(
      dossier.agents.some(agent => agent.citations.includes('Awaiting live 7-agent synthesis')),
      false,
    );
  });

  it('exposes provenance helpers for ResearchDesk precedence', () => {
    const sourcesOnly: Pick<SevenAgentResearchDossier, 'status'> = { status: 'sources_only' };
    const live: Pick<SevenAgentResearchDossier, 'status'> = { status: 'live_synthesis' };
    assert.equal(isSourcesOnlyOrUnavailable(sourcesOnly), true);
    assert.equal(isSourcesOnlyOrUnavailable({ status: 'unavailable' }), true);
    assert.equal(isSourcesOnlyOrUnavailable(live), false);
    assert.equal(reportOriginLabel('cached_dossier'), 'Cached Dossier');
    assert.equal(reportOriginLabel('curated_benchmark'), 'Curated Benchmark');
    assert.equal(reportOriginLabel('live_synthesis'), 'Live Synthesis');
    assert.equal(reportOriginLabel('sources_only'), 'Sources Only');
    assert.equal(reportOriginLabel('unavailable'), 'Unavailable');
  });

  it('omits sources_only / unavailable specialist stubs from the visible grid', async () => {
    process.env.SEVEN_AGENT_LIVE_SYNTHESIS = '0';
    const dossier = await runSevenAgentResearch(
      'What does Qur’an 49:6 teach about verifying news?',
      'en',
    );
    assert.equal(
      dossier.agents.every(agent => isSynthesisUnavailablePlaceholder(agent)),
      true,
    );
    assert.equal(
      dossier.agents.every(agent => specialistHasFindings(agent) === false),
      true,
    );
    assert.deepEqual(visibleSpecialistAgents(dossier.agents, dossier.retrievedPassages), []);

    const realFinding = {
      agentNumber: 1,
      agentId: 'quran_tafsir' as const,
      title: 'Qur’an & Tafsir',
      personaName: 'Dr. Amina',
      roleBadge: 'Agent 01',
      verdictBadge: 'STRONGLY SUPPORTED',
      confidenceScore: '92',
      summary: 'Qur’an 49:6 commands verifying news before acting.',
      keyPoints: ['Verify reports before harm spreads.'],
      citations: ['Qur’an 49:6'],
    } satisfies SpecialistAgentFinding;
    assert.equal(specialistHasFindings(realFinding), true);
    assert.equal(visibleSpecialistAgents([realFinding], []).length, 1);
  });
});

describe('seven-agent audit fixes — chapter stamps & Ajwa gate', () => {
  it('stamps Zainab hadith evidence as Scriptural, Science Foresight as Modern', () => {
    const turn = (
      speaker: string,
      role: string,
      text: string,
    ): RoundtableTurn => ({
      speaker,
      role,
      voiceProfile: 'noor',
      text,
    });
    const hadithCast = stampRoundtableChapters([
      turn('Brother Feroz (Host)', 'Brother Feroz (Host)', 'Assalamu Alaikum.'),
      turn('Dr. Zainab al-Mubarak', 'Dr. Zainab al-Mubarak', 'The narration is attested.'),
      turn('Brother Feroz (Host)', 'Brother Feroz (Host)', 'Thank you.'),
    ]);
    assert.match(hadithCast[1].chapter || '', /Scriptural Evidence/);

    const foresight = stampRoundtableChapters([
      turn('Brother Feroz (Host)', 'Executive Roundtable Moderator', 'Assalamu Alaikum.'),
      turn('Dr. Zainab al-Mubarak', 'Agent 06 · Science Foresight', 'Genetics echoes Fitrah.'),
      turn('Brother Feroz (Host)', 'Executive Roundtable Moderator', 'Verdict noted.'),
    ]);
    assert.match(foresight[1].chapter || '', /Climax|Science/);
  });

  it('host probes inherit the previous guest chapter for jump pills', () => {
    const turn = (
      speaker: string,
      role: string,
      text: string,
      voiceProfile: RoundtableTurn['voiceProfile'] = 'tariq',
    ): RoundtableTurn => ({ speaker, role, voiceProfile, text });
    const stamped = stampRoundtableChapters([
      turn('Brother Feroz (Host)', 'Executive Roundtable Moderator', 'Open.'),
      turn('Dr. Tariq al-Mansoor', 'Agent 02 · Hadith', 'Seerah timeline.'),
      turn('Brother Feroz (Host)', 'Executive Roundtable Moderator', 'Is that just chronology?'),
      turn('Shaykh Farhan al-Rashed', 'Agent 04 · Fiqh', 'Tadrij matters.', 'yusuf'),
      turn('Brother Feroz (Host)', 'Executive Roundtable Moderator', 'Close.'),
    ]);
    assert.equal(stamped[0].chapter, 'Cold Open Hook');
    assert.match(stamped[2].chapter || '', /Scriptural Evidence/);
    assert.match(stamped[3].chapter || '', /Climax/);
    assert.match(stamped[4].chapter || '', /Closing Takeaway/);

    const customHost = stampRoundtableChapters([
      turn('Brother Ahmed', 'Podcast Host', 'Open.'),
      turn('Dr. Tariq al-Mansoor', 'Agent 02 · Hadith', 'Seerah timeline.'),
      turn('Brother Ahmed', 'Podcast Host', 'Is that just chronology?'),
      turn('Shaykh Farhan al-Rashed', 'Agent 04 · Fiqh', 'Tadrij matters.', 'yusuf'),
      turn('Brother Ahmed', 'Podcast Host', 'Close.'),
    ]);
    assert.match(customHost[2].chapter || '', /Scriptural Evidence/);
  });

  it('does not treat Ajwa detox wellness as a poison question', () => {
    assert.equal(isAjwaPoisonQuestion('Do Ajwa dates help with detoxification?'), false);
    assert.equal(isAjwaPoisonQuestion('Ajwa dates and a gentle detoxify routine'), false);
    assert.equal(isAjwaPoisonQuestion('Can Ajwa dates neutralize poison?'), true);
    assert.equal(isAjwaPoisonQuestion('Are Ajwa dates toxic if overeaten?'), true);
    assert.equal(isAjwaPoisonQuestion('What nutrients are in Ajwa dates?'), false);
  });

  it('hadith PodcastScriptPlayer chapters use desk roles, not research-board science cast', () => {
    const playerSource = readFileSync(
      path.join(root, 'src/engine/components/PodcastScriptPlayer.tsx'),
      'utf8',
    );
    // Must not map Zainab/Amina by name alone to Modern Application in this player.
    assert.equal(/zainab\|amina\|science\|foresight\|kindi/.test(playerSource), false);
    assert.match(playerSource, /Shawahid\/defects|source verification/);
    assert.match(playerSource, /science foresight\|modern/);
    assert.match(playerSource, /Scriptural Evidence/);
    // Close only when the last speech is a host — not a final specialist.
    assert.match(playerSource, /indexInSpeech === total - 1 && isHost/);
  });
});

describe('seven-agent audit fixes — ResearchDesk precedence & badges', () => {
  it('keeps sources_only boards from replacing research-job passages', () => {
    assert.match(deskSource, /isSourcesOnlyOrUnavailable/);
    assert.match(deskSource, /showCompletedJobReport/);
    assert.match(deskSource, /completed-job-report/);
    assert.match(deskSource, /jobPollNeeded/);
    assert.match(deskSource, /sevenAgentRemote\.reload\(\)/);
    assert.match(deskSource, /parallelSettled/);
    assert.match(deskSource, /prior\.parallel === 'running'/);
    assert.match(deskSource, /if \(sevenAgentRemote\.loading \|\| sevenAgentAsyncBusy\) return;/);
    assert.match(deskSource, /settlement pending|leave priorEvidenceSyncRef untouched|stays pending/i);
    assert.equal(/needsHydrationRefresh\s*=\s*[\s\S]*?parallelSettled\s*\|\|/.test(deskSource), false);
    // Consume settle only after the loading skip (loading return precedes prior update for settle path).
    const loadingGuardIdx = deskSource.indexOf(
      'if (sevenAgentRemote.loading || sevenAgentAsyncBusy) return;',
    );
    const settleConsumeIdx = deskSource.indexOf(
      'priorEvidenceSyncRef.current = {\n      job: jobStatus,\n      parallel: parallelStatus,\n    };\n    const needsHydrationRefresh',
    );
    assert.ok(loadingGuardIdx > 0 && settleConsumeIdx > loadingGuardIdx);
    assert.match(deskSource, /sourcesOnlyBoard\s*\?\s*undefined/);
    assert.match(deskSource, /job=\$\{encodeURIComponent\(jobParam\)\}/);
    assert.match(frameSource, /onRoundtable\?/);
    assert.match(boardSource, /seven-agent-report-origin-badge/);
    assert.match(boardSource, /Sources Found · Executive Verdict Unavailable/);
    assert.match(boardSource, /Executive Verdict Unavailable/);
    assert.match(boardSource, /retrievedPassages\?\.length/);
    assert.match(boardSource, /reportOriginLabel/);
    assert.match(serverSource, /getSevenAgentDossierById\(id, lang, \{ jobId, ownerId: getRequestSeeker\(req\)\?\.id \}\)/);
    assert.match(serviceSource, /withJobHydration/);
    assert.match(serviceSource, /freshPassages/);
    assert.match(serviceSource, /localizeDossierToLanguage\(\{ \.\.\.fallbackBoard/);
    assert.match(serviceSource, /dossierNeedsLocalization\(fallbackBoard/);
    assert.match(serviceSource, /synthesisFailCode/);
    assert.match(boardSource, /onRetrySynthesis/);
    assert.match(boardSource, /retry-seven-agent-synthesis-btn/);
    assert.match(boardSource, /synthesis-unavailable-audio-locked/);
    assert.match(deskSource, /next\.delete\('reportId'\)/);
    assert.match(deskSource, /force question-based async synthesis/);
  });
});

describe('seven-agent audit fixes — job hydration validation', () => {
  it('rejects mismatched/empty explicit jobId without substituting another job', () => {
    clearSharedResearchJobs();
    const verifyPassages = [passage('Q49-6', "Qur'an 49:6", 'Investigate news carefully.')];
    const embryoPassages = [
      passage('Q23-14', "Qur'an 23:14", 'Then We made the sperm-drop into a clinging clot.'),
    ];
    rememberCompletedSharedJob(
      jobResponse('job-verify-news', 'What does Qur’an 49:6 teach about verifying news?', 'en', verifyPassages),
      { scope: 'knowledge', teams: [], bookId: null, noticeId: null, forwardedFrom: null },
    );
    rememberCompletedSharedJob(
      jobResponse('job-embryo', 'Does embryonic development appear in Qur’an 23:14?', 'en', embryoPassages),
      { scope: 'knowledge', teams: [], bookId: null, noticeId: null, forwardedFrom: null },
    );

    // Mismatched question: do not substitute the embryo job even though it aligns with the ask.
    const mismatchedQuestion = hydrateRetrievedPassagesFromResearchJobs({
      question: 'Does embryonic development appear in Qur’an 23:14?',
      language: 'en',
      jobId: 'job-verify-news',
    });
    assert.equal(mismatchedQuestion.length, 0);

    const mismatchedLang = hydrateRetrievedPassagesFromResearchJobs({
      question: 'What does Qur’an 49:6 teach about verifying news?',
      language: 'ta',
      jobId: 'job-verify-news',
    });
    assert.equal(mismatchedLang.length, 0);

    const missingJob = hydrateRetrievedPassagesFromResearchJobs({
      question: 'What does Qur’an 49:6 teach about verifying news?',
      language: 'en',
      jobId: 'job-does-not-exist',
    });
    assert.equal(missingJob.length, 0);

    const matched = hydrateRetrievedPassagesFromResearchJobs({
      question: 'What does Qur’an 49:6 teach about verifying news?',
      language: 'en',
      jobId: 'job-verify-news',
    });
    assert.equal(matched.length, 1);
    assert.equal(matched[0]?.id, 'Q49-6');

    // Without jobId, question-aligned lookup still works.
    const byQuestion = hydrateRetrievedPassagesFromResearchJobs({
      question: 'Does embryonic development appear in Qur’an 23:14?',
      language: 'en',
    });
    assert.equal(byQuestion.length, 1);
    assert.equal(byQuestion[0]?.id, 'Q23-14');
    clearSharedResearchJobs();
  });

  it('keeps unfinished reports out of history and hydrates an explicitly saved report on reopen', async context => {
    const previousDir = process.env.DD_PERSIST_DIR;
    const previousSynthesis = process.env.SEVEN_AGENT_LIVE_SYNTHESIS;
    const dir = mkdtempSync(path.join(tmpdir(), 'seven-agent-reopen-'));
    context.after(() => {
      if (previousDir === undefined) delete process.env.DD_PERSIST_DIR;
      else process.env.DD_PERSIST_DIR = previousDir;
      if (previousSynthesis === undefined) delete process.env.SEVEN_AGENT_LIVE_SYNTHESIS;
      else process.env.SEVEN_AGENT_LIVE_SYNTHESIS = previousSynthesis;
      clearSharedResearchJobs();
      rmSync(dir, { recursive: true, force: true });
    });
    process.env.DD_PERSIST_DIR = dir;
    process.env.SEVEN_AGENT_LIVE_SYNTHESIS = '0';
    clearSharedResearchJobs();
    const question = 'What does Qur’an 49:6 teach about verifying news?';
    const verifyPassages = [passage('Q49-6', "Qur'an 49:6", 'Investigate news carefully.')];
    rememberCompletedSharedJob(
      jobResponse('job-verify-hydrate', question, 'en', verifyPassages),
      { scope: 'knowledge', teams: [], bookId: null, noticeId: null, forwardedFrom: null },
    );

    const live = await runSevenAgentResearch(question, 'en', { jobId: 'job-verify-hydrate' });
    assert.equal(live.status, 'sources_only');
    assert.equal(live.reportOrigin, 'sources_only');
    assert.equal(live.retrievedPassages?.length, 1);
    assert.equal(live.retrievedPassages?.[0]?.id, 'Q49-6');
    assert.match(live.verdictHeadline, /Sources Found/);

    // An unavailable response is ephemeral until the user explicitly saves it.
    const emptyStub = await runSevenAgentResearch(
      'A unique offline question with no shared research job yet xyz-7721',
      'en',
    );
    assert.equal(emptyStub.status, 'unavailable');
    assert.equal(emptyStub.retrievedPassages?.length ?? 0, 0);

    rememberCompletedSharedJob(
      jobResponse(
        'job-stub-hydrate',
        emptyStub.question,
        'en',
        [passage('Q49-6', "Qur'an 49:6", 'Investigate.')],
      ),
      { scope: 'knowledge', teams: [], bookId: null, noticeId: null, forwardedFrom: null },
    );
    const ownerId = 'first-seeker';
    assert.equal(await getSevenAgentDossierById(emptyStub.id, 'en', {
      ownerId, jobId: 'job-stub-hydrate',
    }), null);
    const saved = await toggleServerSavedDossier(ownerId, { dossier: emptyStub, saved: true });
    assert.ok(saved.savedIds.includes(emptyStub.id));
    assert.equal(await getSevenAgentDossierById(emptyStub.id, 'en', { jobId: 'job-stub-hydrate' }), null);
    assert.equal(await getSevenAgentDossierById(emptyStub.id, 'en', {
      ownerId: 'another-seeker', jobId: 'job-stub-hydrate',
    }), null);
    const reopened = await getSevenAgentDossierById(emptyStub.id, 'en', {
      ownerId, jobId: 'job-stub-hydrate',
    });
    assert.ok(reopened);
    assert.equal(reopened.status, 'sources_only');
    assert.equal(reopened.retrievedPassages?.length, 1);
    assert.equal(reopened.retrievedPassages?.[0]?.id, 'Q49-6');
  });

  it('isolates disk-cached live reports by owner and preserves unattributed files', async context => {
    const previousDir = process.env.DD_PERSIST_DIR;
    const dir = mkdtempSync(path.join(tmpdir(), 'seven-agent-cache-reopen-'));
    context.after(() => {
      if (previousDir === undefined) delete process.env.DD_PERSIST_DIR;
      else process.env.DD_PERSIST_DIR = previousDir;
      clearSharedResearchJobs();
      rmSync(dir, { recursive: true, force: true });
    });
    process.env.DD_PERSIST_DIR = dir;
    clearSharedResearchJobs();

    const hash = '0123456789abcdef0123456789abcdef';
    const dossierId = `7agent-${hash.slice(0, 16)}`;
    const question = 'What does Qur’an 49:6 teach about verifying news?';
    const validAgents = Array.from({ length: 7 }, (_, i) => ({
      seat: i + 1,
      summary: `Agent ${i + 1} verified Qur’an 49:6 on checking reports before acting.`,
    }));
    const validTurns = [
      { speaker: 'host', text: 'Welcome to the study.' },
      { speaker: 'agent_1', text: 'Qur’an 49:6 instructs believers to verify news before acting.' },
    ];
    const cacheDir = path.join(dir, 'seven-agent-cache');
    mkdirSync(cacheDir, { recursive: true });
    const privateLive = {
      id: dossierId,
      question,
      lang: 'en',
      status: 'live_synthesis',
      reportOrigin: 'live_synthesis',
      verdictHeadline: 'Verify reports before acting',
      executiveSummary: 'Qur’an 49:6 instructs believers to verify news.',
      agents: validAgents,
      roundtableTurns: validTurns,
      pipelineTiming: { stage7Complete: true },
      createdAt: '2026-05-01T12:00:00.000Z',
    };
    writeFileSync(path.join(cacheDir, `${hash}.json`), JSON.stringify(privateLive), 'utf8');
    // Ownership sidecar only — do not rewrite the generated-report JSON body.
    writeFileSync(path.join(cacheDir, `${hash}.owners.json`), JSON.stringify(['reader-a']), 'utf8');

    const unattributedHash = 'fedcba9876543210fedcba9876543210';
    const unattributedId = `7agent-${unattributedHash.slice(0, 16)}`;
    const unattributedPath = path.join(cacheDir, `${unattributedHash}.json`);
    const unattributedBody = JSON.stringify({
      id: unattributedId,
      question: 'An older unattributed live report',
      lang: 'en',
      status: 'live_synthesis',
      reportOrigin: 'live_synthesis',
      verdictHeadline: 'Legacy',
      executiveSummary: 'Left in place without owners.',
      agents: validAgents,
      roundtableTurns: validTurns,
      pipelineTiming: { stage7Complete: true },
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    writeFileSync(unattributedPath, unattributedBody, 'utf8');

    const publicHash = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const publicId = `7agent-${publicHash.slice(0, 16)}`;
    writeFileSync(
      path.join(cacheDir, `${publicHash}.json`),
      JSON.stringify({
        id: publicId,
        question: 'Public curated benchmark board',
        lang: 'en',
        status: 'authored',
        reportOrigin: 'curated_benchmark',
        verdictHeadline: 'Public board',
        executiveSummary: 'Explicitly public benchmark content.',
        agents: validAgents,
        roundtableTurns: validTurns,
        pipelineTiming: { stage7Complete: true },
        createdAt: '2026-02-01T00:00:00.000Z',
      }),
      'utf8',
    );

    rememberCompletedSharedJob(
      jobResponse(
        'job-live-cache-hydrate',
        question,
        'en',
        [passage('Q49-6', "Qur'an 49:6", 'Investigate news carefully.')],
      ),
      { scope: 'knowledge', teams: [], bookId: null, noticeId: null, forwardedFrom: null },
    );

    // Owner A can reopen the disk-cached live report (not only a saved-list row).
    const forA = await getSevenAgentDossierById(dossierId, 'en', {
      ownerId: 'reader-a',
      jobId: 'job-live-cache-hydrate',
    });
    assert.ok(forA);
    assert.equal(forA.id, dossierId);
    assert.equal(forA.status, 'live_synthesis');
    assert.equal(forA.retrievedPassages?.length, 1);
    assert.equal(forA.retrievedPassages?.[0]?.id, 'Q49-6');

    // Reader B and signed-out callers cannot retrieve A's private live report.
    assert.equal(
      await getSevenAgentDossierById(dossierId, 'en', {
        ownerId: 'reader-b',
        jobId: 'job-live-cache-hydrate',
      }),
      null,
    );
    assert.equal(
      await getSevenAgentDossierById(dossierId, 'en', { jobId: 'job-live-cache-hydrate' }),
      null,
    );

    // Unattributed generated-report files stay on disk and stay inaccessible by id.
    assert.equal(await getSevenAgentDossierById(unattributedId, 'en', { ownerId: 'reader-a' }), null);
    assert.equal(await getSevenAgentDossierById(unattributedId, 'en'), null);
    assert.equal(readFileSync(unattributedPath, 'utf8'), unattributedBody);

    // Public curated benchmarks remain reopenable without a private owner claim.
    const publicBoard = await getSevenAgentDossierById(publicId, 'en');
    assert.ok(publicBoard);
    assert.equal(publicBoard.id, publicId);
    assert.equal(publicBoard.reportOrigin, 'curated_benchmark');

    // Language mismatch must not trigger unauthenticated synthesis.
    assert.equal(await getSevenAgentDossierById(dossierId, 'ta', { ownerId: 'reader-a' }), null);
    assert.equal(await getSevenAgentDossierById(publicId, 'ta'), null);

    // Unlocalized Tamil-stamped or unsettled disk cache entries must be rejected.
    const badTaHash = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
    const badTaId = `7agent-${badTaHash.slice(0, 16)}`;
    writeFileSync(
      path.join(cacheDir, `${badTaHash}.json`),
      JSON.stringify({
        id: badTaId,
        question,
        lang: 'ta',
        status: 'live_synthesis',
        verdictHeadline: 'Verify reports before acting',
        executiveSummary: 'English prose stamped as Tamil should never be served from disk cache.',
        agents: validAgents,
        roundtableTurns: validTurns,
        pipelineTiming: { stage7Complete: true },
        createdAt: '2026-05-01T12:00:00.000Z',
      }),
      'utf8',
    );
    writeFileSync(path.join(cacheDir, `${badTaHash}.owners.json`), JSON.stringify(['reader-a']), 'utf8');
    assert.equal(await getSevenAgentDossierById(badTaId, 'ta', { ownerId: 'reader-a' }), null);

    const unsettledHash = '11112222333344445555666677778888';
    const unsettledId = `7agent-${unsettledHash.slice(0, 16)}`;
    writeFileSync(
      path.join(cacheDir, `${unsettledHash}.json`),
      JSON.stringify({
        id: unsettledId,
        question,
        lang: 'en',
        status: 'live_synthesis',
        verdictHeadline: 'Verify reports before acting',
        executiveSummary: 'Qur’an 49:6 instructs believers to verify news.',
        agents: validAgents,
        roundtableTurns: validTurns,
        pipelineTiming: { stage7Complete: false },
        createdAt: '2026-05-01T12:00:00.000Z',
      }),
      'utf8',
    );
    writeFileSync(path.join(cacheDir, `${unsettledHash}.owners.json`), JSON.stringify(['reader-a']), 'utf8');
    assert.equal(await getSevenAgentDossierById(unsettledId, 'en', { ownerId: 'reader-a' }), null);

    // A board generation would persist (settled + localized) must reopen for its
    // owner even when stricter question-reuse filters would reject a cache HIT.
    const persistedHash = '99998888777766665555444433332222';
    const persistedId = `7agent-${persistedHash.slice(0, 16)}`;
    writeFileSync(
      path.join(cacheDir, `${persistedHash}.json`),
      JSON.stringify({
        id: persistedId,
        question: 'Can a man wear a small gold ring?',
        lang: 'en',
        status: 'live_synthesis',
        reportOrigin: 'live_synthesis',
        verdictHeadline: 'Gold and rings for men',
        executiveSummary: 'Classical guidance on gold ornaments for men.',
        agents: validAgents,
        roundtableTurns: validTurns,
        pipelineTiming: { stage7Complete: true },
        createdAt: '2026-05-02T12:00:00.000Z',
      }),
      'utf8',
    );
    writeFileSync(path.join(cacheDir, `${persistedHash}.owners.json`), JSON.stringify(['reader-a']), 'utf8');
    const persisted = await getSevenAgentDossierById(persistedId, 'en', { ownerId: 'reader-a' });
    assert.ok(persisted);
    assert.equal(persisted.id, persistedId);
    assert.equal(await getSevenAgentDossierById(persistedId, 'en', { ownerId: 'reader-b' }), null);

    // Non-gold question with gold-ring prose / meta dialogue, and legacy ta board
    // omitting roundtableTurns and pipelineTiming, must still reopen cleanly.
    const goldMentionHash = '3333444455556666777788889999aaaa';
    const goldMentionId = `7agent-${goldMentionHash.slice(0, 16)}`;
    writeFileSync(
      path.join(cacheDir, `${goldMentionHash}.json`),
      JSON.stringify({
        id: goldMentionId,
        question: 'What jewelry rules apply to men in Islam?',
        lang: 'en',
        status: 'live_synthesis',
        reportOrigin: 'live_synthesis',
        verdictHeadline: 'Gold rings and gold jewelry are prohibited for men',
        executiveSummary: 'Classical rulings cite Muslim 2089, Nasa’i 5148, and Bukhari 5863 alongside silver ring exceptions.',
        agents: validAgents,
        roundtableTurns: [
          { speaker: 'host', text: 'Let us avoid any unrelated prior dossier and focus on this question.' },
        ],
        pipelineTiming: { stage7Complete: true },
        createdAt: '2026-05-01T12:00:00.000Z',
      }),
      'utf8',
    );
    writeFileSync(path.join(cacheDir, `${goldMentionHash}.owners.json`), JSON.stringify(['reader-a']), 'utf8');
    const reopenedGoldMention = await getSevenAgentDossierById(goldMentionId, 'en', { ownerId: 'reader-a' });
    assert.ok(reopenedGoldMention);
    assert.equal(reopenedGoldMention.id, goldMentionId);

    const legacyHash = '444455556666777788889999aaaabbbb';
    const legacyId = `7agent-${legacyHash.slice(0, 16)}`;
    writeFileSync(
      path.join(cacheDir, `${legacyHash}.json`),
      JSON.stringify({
        id: legacyId,
        question: 'திருக்குர்ஆன் 49:6 செய்திகளை உறுதிப்படுத்துவது பற்றி என்ன கூறுகிறது?',
        lang: 'ta',
        status: 'live_synthesis',
        reportOrigin: 'live_synthesis',
        verdictHeadline: 'செய்திகளை உறுதிப்படுத்தி செயல்பட வேண்டும்',
        executiveSummary: 'திருக்குர்ஆன் 49:6 செய்திகளை ஆராய்ந்து உறுதிப்படுத்தும்படி கட்டளையிடுகிறது.',
        agents: [],
        createdAt: '2026-01-01T00:00:00.000Z',
      }),
      'utf8',
    );
    writeFileSync(path.join(cacheDir, `${legacyHash}.owners.json`), JSON.stringify(['reader-a']), 'utf8');
    const reopenedLegacy = await getSevenAgentDossierById(legacyId, 'ta', { ownerId: 'reader-a' });
    assert.ok(reopenedLegacy);
    assert.equal(reopenedLegacy.id, legacyId);
    assert.ok(Array.isArray(reopenedLegacy.roundtableTurns));
    assert.equal(reopenedLegacy.roundtableTurns.length, 0);
  });
});

describe('seven-agent audit fixes — claim-to-passage linking', () => {
  it('auto-links Qur’an 49:6 via canonical identity without inventing support', () => {
    const passages = [
      passage('Q49-6', "Qur'an 49:6", 'O you who have believed, if there comes to you a disobedient one with information, investigate.'),
    ];
    assert.equal(passagesReferencedInText('See Qur’an 49:6 on verifying reports.', passages).length, 1);
    assert.equal(passageMatchesRef(passages[0]!, 49, 6), true);

    const claim: ClaimEvidence = {
      claim: 'Qur’an 49:6 requires verifying news before acting.',
      passageIds: [],
      support: 'insufficient',
      citationExists: false,
      quotationFaithful: null,
      citationRelevant: false,
      note: 'No passage linked yet.',
    };
    const linked = linkClaimToRetrievedPassages(claim, passages);
    assert.deepEqual(linked.passageIds, ['Q49-6']);
    assert.equal(linked.citationExists, true);
    // Locator match must not overwrite failed relevance / support / note.
    assert.equal(linked.citationRelevant, false);
    assert.equal(linked.support, 'insufficient');
    assert.equal(linked.note, 'No passage linked yet.');

    const unrelated: ClaimEvidence = {
      claim: 'The moon is made of cheese.',
      passageIds: [],
      support: 'insufficient',
      citationExists: false,
      quotationFaithful: null,
      citationRelevant: false,
      note: 'Unrelated.',
    };
    const still = linkClaimsToRetrievedPassages([unrelated], passages)[0];
    assert.equal(still.citationExists, false);
    assert.deepEqual(still.passageIds, []);
    assert.equal(still.support, 'insufficient');
  });

  it('does not match cross-references in hadith body text as the verse passage', () => {
    const hadith = passage(
      'H-bukhari-1',
      'Sahih al-Bukhari 1',
      'The Prophet mentioned the ruling also taught in 49:6 about verifying reports.',
      { contentType: 'hadith', provider: 'hadith-api' },
    );
    const quran = passage(
      'Q2-255',
      "Qur'an 2:255",
      'Allah — there is no deity except Him. Classical notes may cite 49:6 for related themes.',
    );
    assert.equal(passageMatchesRef(hadith, 49, 6), false);
    assert.equal(passageMatchesRef(quran, 49, 6), false);
    assert.equal(passagesReferencedInText('See Qur’an 49:6.', [hadith, quran]).length, 0);

    const real = passage('Q49-6', "Qur'an 49:6", 'Investigate.');
    assert.equal(passagesReferencedInText('See Qur’an 49:6.', [hadith, quran, real]).map(p => p.id).join(','), 'Q49-6');
  });

  it('does not treat commentary that cites a verse as that verse passage', () => {
    const tafsir: EvidencePassage = {
      ...passage(
        'T-49-6-notes',
        'Tafsir on related themes (mentions 49:6)',
        'Classical notes may cite 49:6 when discussing verification.',
      ),
      role: 'commentary',
      locator: 'Mukhtasar commentary citing 49:6',
    };
    assert.equal(passageMatchesRef(tafsir, 49, 6), false);
    assert.equal(passagesReferencedInText('See Qur’an 49:6.', [tafsir]).length, 0);

    const real = passage('Q49-6', "Qur'an 49:6", 'Investigate.');
    assert.equal(passagesReferencedInText('See Qur’an 49:6.', [tafsir, real]).map(p => p.id).join(','), 'Q49-6');
  });

  it('preserves unfaithful quotation diagnostics when attaching a locator', () => {
    const passages = [passage('Q49-6', "Qur'an 49:6", 'Investigate news carefully.')];
    const unfaithful: ClaimEvidence = {
      claim: 'Qur’an 49:6 says “never verify anything.”',
      passageIds: [],
      support: 'unfaithful',
      citationExists: false,
      quotationFaithful: false,
      citationRelevant: false,
      note: 'The citation exists. The quoted words are not in that passage.',
    };
    const linked = linkClaimToRetrievedPassages(unfaithful, passages);
    assert.deepEqual(linked.passageIds, ['Q49-6']);
    assert.equal(linked.citationExists, true);
    assert.equal(linked.support, 'unfaithful');
    assert.equal(linked.quotationFaithful, false);
    assert.equal(linked.citationRelevant, false);
    assert.match(linked.note, /quoted words are not/);
  });

  it('does not override science-domain empirical diagnostics with Qur’an verse links', () => {
    const passages = [
      passage(
        'Q23-14',
        "Qur'an 23:14",
        'Then We made the sperm-drop into a clinging clot, and We made the clot into a lump.',
      ),
    ];
    const scienceClaim: ClaimEvidence = {
      claim: 'Does embryonic biology in Qur’an 23:14 anticipate modern science?',
      passageIds: [],
      support: 'insufficient',
      citationExists: false,
      quotationFaithful: null,
      citationRelevant: false,
      note: 'No empirical record was retrieved for this part of the question. Religious passages were not used as scientific evidence.',
    };
    assert.equal(isScienceClaimDiagnostic(scienceClaim), true);
    const kept = linkClaimToRetrievedPassages(scienceClaim, passages);
    assert.deepEqual(kept.passageIds, []);
    assert.equal(kept.citationExists, false);
    assert.equal(kept.citationRelevant, false);
    assert.match(kept.note, /empirical record/);
  });
});

describe('seven-agent audit fixes — domain routing labels', () => {
  it('keeps isnad/rijal/takhrij out of non-hadith reconciliation prompts', () => {
    assert.equal(/\bisnad\b|\brijal\b|\bshawahid\b|\btakhrij\b|\bmatn\b/i.test(RECONCILIATION_BASE_PROMPT), false);
  });
});
