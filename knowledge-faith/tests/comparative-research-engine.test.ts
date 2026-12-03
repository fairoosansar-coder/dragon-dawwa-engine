/**
 * Acceptance journeys for Multi-Faith Comparative Research & Verified Studio Podcast Engine.
 * Fixture/simulated adapters by default — live provider calls are identified separately.
 */

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import {
  comparativeResearchEnabled,
  suggestTraditionsFromQuestion,
  scriptDigest,
} from '../src/shared/research/comparative.ts';
import { buildSourceRegistry } from '../src/server/research/sources/registry.ts';
import {
  ayahHint,
  createIslamAdapter,
  parseExplicitHadithCitations,
} from '../src/server/research/sources/islam.ts';
import {
  isPublicDomainBibleEdition,
  parseBibleLocator,
  rightsForBibleEdition,
  WEB_BIBLE_ID,
} from '../src/server/research/sources/bible.ts';
import { parseGitaLocator } from '../src/server/research/sources/hindu.ts';
import {
  parseSuttaLocator,
  toSuttaUid,
  rightsForBilaraEdition,
  BUDDHIST_SOURCE_RIGHTS,
  SUTTACENTRAL_PINNED_REVISION,
} from '../src/server/research/sources/suttacentral.ts';
import {
  clearMemoryJobClaims,
  tryClaimJob,
  releaseJobClaim,
  audioRenderIdentity,
} from '../src/server/research/comparative/jobClaim.ts';
import {
  archiveComparativeRun,
  clearComparativeArchiveMemory,
  readComparativeRun,
} from '../src/server/research/comparative/archive.ts';
import { runComparativeResearch } from '../src/server/research/comparative/orchestrator.ts';
import {
  isScriptCheckCurrent,
  runIndependentScriptCheck,
} from '../src/server/research/comparative/scriptVerifier.ts';
import { HumanReviewStore } from '../src/server/research/humanReviewStore.ts';
import { STRINGS } from '../src/lib/i18n.ts';

const PREV = {
  flag: process.env.DD_COMPARATIVE_RESEARCH,
  testCtx: process.env.NODE_TEST_CONTEXT,
};

before(() => {
  process.env.DD_COMPARATIVE_RESEARCH = '1';
  process.env.NODE_TEST_CONTEXT = '1';
  clearMemoryJobClaims();
  clearComparativeArchiveMemory();
});

after(() => {
  if (PREV.flag === undefined) delete process.env.DD_COMPARATIVE_RESEARCH;
  else process.env.DD_COMPARATIVE_RESEARCH = PREV.flag;
  if (PREV.testCtx === undefined) delete process.env.NODE_TEST_CONTEXT;
  else process.env.NODE_TEST_CONTEXT = PREV.testCtx;
  clearMemoryJobClaims();
  clearComparativeArchiveMemory();
});

describe('feature flag & registry', () => {
  it('enables comparative research via DD_COMPARATIVE_RESEARCH', () => {
    assert.equal(comparativeResearchEnabled({ DD_COMPARATIVE_RESEARCH: '1' }), true);
    assert.equal(comparativeResearchEnabled({ DD_COMPARATIVE_RESEARCH: '0' }), false);
    assert.equal(comparativeResearchEnabled({}), false);
  });

  it('lists four tradition adapters with rights metadata', () => {
    const registry = buildSourceRegistry();
    const ids = registry.list().map(e => e.tradition).sort();
    assert.deepEqual(ids, ['buddhism', 'christianity', 'hinduism', 'islam']);
    for (const entry of registry.list()) {
      assert.ok(entry.adapter.rights.source);
      assert.ok(entry.adapter.rights.conditions);
      assert.equal(entry.adapter.rights.generatedWork, false);
    }
  });

  it('never substitutes model memory for a missing Bible edition', async () => {
    const registry = buildSourceRegistry();
    const result = await registry.fetchTradition('christianity', {
      question: 'Compare mercy without any verse reference at all',
      language: 'en',
      fixtureMode: false,
    });
    assert.equal(result.availability, 'missing_edition');
    assert.equal(result.records.length, 0);
    assert.match(result.detail, /No book\/chapter\/verse|model memory/i);
  });
});

describe('Islamic-only regression', () => {
  it('keeps islamic default suggestions starting with islam', () => {
    const suggested = suggestTraditionsFromQuestion('What does the Qur’an say about patience?');
    assert.equal(suggested[0], 'islam');
    assert.ok(!suggested.includes('christianity') || suggested.length >= 1);
  });

  it('does not treat Bible or Gita N:N tokens as Qur’an ayahs', () => {
    assert.equal(ayahHint('Compare Micah 6:8 with Islamic mercy'), null);
    assert.equal(ayahHint('Bhagavad Gita 2:47 and intention'), null);
    assert.deepEqual(ayahHint('Qur’an 21:107 as mercy to the worlds'), { surah: 21, ayah: 107 });
  });

  it('refuses to simulate Islamic sources when ports are missing outside fixture mode', async () => {
    const adapter = createIslamAdapter(undefined);
    const result = await adapter.fetchPrimary({
      question: 'Qur’an 21:107',
      language: 'en',
      fixtureMode: false,
    });
    assert.equal(result.availability, 'unavailable');
    assert.equal(result.records.length, 0);
  });

  it('opens islamic fixture scripture without comparative traditions', async () => {
    const result = await runComparativeResearch({
      question: 'Qur’an 21:107 as mercy to the worlds',
      language: 'en',
      traditions: ['islam'],
      fixtureMode: true,
      islamicDomain: 'quran',
    });
    assert.equal(result.meta.researchMode, 'comparative');
    assert.deepEqual(result.meta.traditions, ['islam']);
    const christian = result.meta.roles.find(r => r.id === 'christian_researcher');
    assert.equal(christian?.status, 'not_needed');
    assert.ok(result.evidence.some(e => e.tradition === 'islam'));
    assert.equal(result.meta.humanReviewStatus, 'not_recorded');
    const islam = result.evidence.find(e => e.tradition === 'islam');
    assert.equal(islam?.locator, '21:107');
  });
});

describe('Christian–Islamic in Tamil', () => {
  it('keeps central claim support when four long tradition excerpts are attached', async () => {
    const result = await runComparativeResearch({
      question:
        'Compare mercy and compassion across Islam (21:107), Christianity (Micah 6:8), Hinduism (Bhagavad Gita 2.47), and Buddhism (Snp 1.8 Metta)',
      language: 'en',
      traditions: ['islam', 'christianity', 'hinduism', 'buddhism'],
      fixtureMode: true,
    });
    assert.equal(
      result.meta.scriptCheck?.outcome,
      'pass',
      `four-tradition central claim failed: ${result.meta.scriptCheck?.detail} ${JSON.stringify(result.meta.scriptCheck?.failedClaims)}`,
    );
    assert.equal(result.personalPlaybackUnlocked, true);
    const central = result.episode.claims.find(c => c.claimId === 'claim:comparative:central');
    assert.ok(central);
    assert.ok((central!.evidenceIds?.length ?? 0) >= 2);
    assert.equal(central!.evidenceIds?.length, central!.claimText.split(' · ').length);
    assert.ok((central!.claimText?.length ?? 0) <= 400);
    // Every attached evidence id must have its full chunk present (no mid-chunk truncation).
    const { centralClaimPassageChunk } = await import('../src/shared/research/comparative.ts');
    for (const id of central!.evidenceIds) {
      const rec = result.evidence.find(e => e.id === id);
      assert.ok(rec);
      assert.ok(central!.claimText.includes(centralClaimPassageChunk(rec!.locator, rec!.permittedExcerpt)));
    }
  });

  it('fitCentralClaimChunks never cuts mid-chunk or retains overflow evidence', async () => {
    const { fitCentralClaimChunks, CENTRAL_CLAIM_MAX_CHARS } = await import('../src/shared/research/comparative.ts');
    const chunks = [
      'A'.repeat(90),
      'B'.repeat(90),
      'C'.repeat(90),
      'D'.repeat(90),
    ];
    const fitted = fitCentralClaimChunks(chunks, CENTRAL_CLAIM_MAX_CHARS);
    assert.ok(fitted.length >= 2);
    assert.ok(fitted.length < 4 || fitted.join(' · ').length <= CENTRAL_CLAIM_MAX_CHARS);
    assert.ok(fitted.every(c => chunks.includes(c)));
    assert.equal(fitted.join(' · ').length <= CENTRAL_CLAIM_MAX_CHARS, true);
  });

  it('unlocks personal playback for Tamil and Sinhala framing without treating host lines as central claims', async () => {
    for (const language of ['ta', 'si'] as const) {
      const result = await runComparativeResearch({
        question: 'Compare Micah 6:8 justice and kindness with Islamic mercy in Qur’an 21:107',
        language,
        traditions: ['islam', 'christianity'],
        fixtureMode: true,
      });
      assert.equal(
        result.meta.scriptCheck?.outcome,
        'pass',
        `${language}: ${result.meta.scriptCheck?.detail} failed=${JSON.stringify(result.meta.scriptCheck?.failedClaims)}`,
      );
      assert.equal(result.personalPlaybackUnlocked, true);
    }
  });

  it('runs Micah 6:8 + Islamic fixture in Tamil with Role 7 unlock path', async () => {
    const question = 'Compare Micah 6:8 justice and kindness with Islamic mercy in Qur’an 21:107';
    assert.ok(suggestTraditionsFromQuestion(question).includes('christianity'));
    assert.ok(parseBibleLocator(question));
    const result = await runComparativeResearch({
      question,
      language: 'ta',
      traditions: ['islam', 'christianity'],
      fixtureMode: true,
    });
    assert.equal(result.language, 'ta');
    assert.ok(result.evidence.some(e => e.tradition === 'christianity'));
    assert.ok(result.evidence.some(e => e.tradition === 'islam'));
    assert.ok(result.episode.scriptText.includes('அஸ்ஸலாமு'));
    assert.equal(result.meta.roles.find(r => r.id === 'hindu_researcher')?.status, 'not_needed');
    assert.equal(result.meta.roles.find(r => r.id === 'buddhist_researcher')?.status, 'not_needed');
    // Role counts must not be treated as verification — verifier is separate
    assert.ok(result.meta.applicableRoleCount >= 4);
    assert.ok(result.meta.scriptCheck);
    assert.equal(result.meta.scriptCheck?.language, 'ta');
  });
});

describe('Hindu–Islamic in English', () => {
  it('opens Bhagavad Gita 2.47 fixture beside Islamic sources', async () => {
    const question = 'How does duty in Bhagavad Gita 2.47 compare with Islamic intention?';
    assert.ok(parseGitaLocator(question));
    const result = await runComparativeResearch({
      question,
      language: 'en',
      traditions: ['islam', 'hinduism'],
      fixtureMode: true,
    });
    const gita = result.evidence.find(e => e.tradition === 'hinduism');
    assert.ok(gita);
    assert.match(gita!.locator, /2\.47/);
    assert.ok(gita!.context?.toLowerCase().includes('transliteration'));
    assert.equal(result.meta.roles.find(r => r.id === 'christian_researcher')?.status, 'not_needed');
  });
});

describe('Theravāda–Islamic in Sinhala', () => {
  it('marks Bilara ms/sujato as CC0 narration-permitted', () => {
    assert.equal(BUDDHIST_SOURCE_RIGHTS.narrationReuseAllowed, true);
    assert.equal(BUDDHIST_SOURCE_RIGHTS.license, 'CC0-1.0');
    assert.equal(rightsForBilaraEdition('sujato').narrationReuseAllowed, true);
    assert.equal(rightsForBilaraEdition('ms').narrationReuseAllowed, true);
    assert.equal(rightsForBilaraEdition('restricted-edition').narrationReuseAllowed, false);
  });

  it('prioritises Pāli Canon Metta sutta for Sri Lankan Theravāda compassion vs Islamic mercy', async () => {
    const question =
      'Sri Lankan Theravāda compassion in the Metta Sutta compared with Islamic mercy — answer in Sinhala';
    assert.ok(parseSuttaLocator(question));
    const result = await runComparativeResearch({
      question,
      language: 'si',
      traditions: ['islam', 'buddhism'],
      fixtureMode: true,
    });
    const sutta = result.evidence.find(e => e.tradition === 'buddhism');
    assert.ok(sutta);
    assert.match(sutta!.school ?? '', /Theravāda/i);
    assert.match(sutta!.edition ?? '', new RegExp(SUTTACENTRAL_PINNED_REVISION));
    assert.equal(sutta!.rights.narrationReuseAllowed, true);
    assert.equal(sutta!.rights.license, 'CC0-1.0');
    assert.equal(result.episode.scriptText.includes('narration reuse not permitted'), false);
    // Deterministic SI fallback must not dump the raw English research brief into spoken turns.
    assert.equal(result.episode.scriptText.includes(question), false);
    assert.match(result.episode.scriptText, /Islamic Scholar Desk/);
    assert.match(result.episode.scriptText, /Buddhism Desk/);
    // Long English Metta dumps must not land in Sinhala spoken turns (short grounded phrase OK).
    assert.equal(
      /Those who are skilled in the meaning of scripture should practice as follows to realize the state of peace\. Let them be capable and upright, very upright/i.test(
        result.episode.scriptText,
      ),
      false,
    );
    assert.ok(result.episode.scriptText.includes('අස්සලාමු') || result.episode.scriptText.length > 20);
    assert.equal(result.language, 'si');
    // Second Descent cues stay off the spoken script.
    assert.ok((result.episode.studioCues?.length ?? 0) >= 2);
    assert.equal(/\[SFX:/i.test(result.episode.scriptText), false);
  });
});

describe('Four-tradition comparison', () => {
  it('runs all four researchers concurrently and marks none as Not needed', async () => {
    const result = await runComparativeResearch({
      question:
        'Compare mercy and compassion across Islam (21:107), Christianity (Micah 6:8), Hinduism (Bhagavad Gita 2.47), and Buddhism (Snp 1.8 Metta)',
      language: 'en',
      traditions: ['islam', 'christianity', 'hinduism', 'buddhism'],
      fixtureMode: true,
    });
    for (const id of [
      'islamic_researcher',
      'christian_researcher',
      'hindu_researcher',
      'buddhist_researcher',
    ] as const) {
      const role = result.meta.roles.find(r => r.id === id);
      assert.ok(role);
      assert.equal(role!.applicable, true);
      assert.notEqual(role!.status, 'not_needed');
    }
    assert.equal(result.evidence.length >= 4, true);
    archiveComparativeRun(result);
    const reloaded = readComparativeRun(result.runId);
    assert.ok(reloaded);
    assert.equal(reloaded!.runId, result.runId);
  });
});

describe('false premises, missing editions, verifier paths', () => {
  it('planner flags over-general premises', async () => {
    const result = await runComparativeResearch({
      question: 'Do all Christians and all Buddhists reject Micah 6:8 and Metta Sutta compassion unlike Islam 21:107?',
      language: 'en',
      traditions: ['islam', 'christianity', 'buddhism'],
      fixtureMode: true,
    });
    const planner = result.findings.find(f => f.roleId === 'planner');
    assert.match(planner?.summary ?? '', /over-general|premise/i);
  });

  it('reports missing Hindu edition when locator absent (live path, no fixture)', async () => {
    const registry = buildSourceRegistry();
    const result = await registry.fetchTradition('hinduism', {
      question: 'Tell me about Hindu duty in general without naming a verse',
      language: 'en',
      fixtureMode: false,
    });
    assert.equal(result.availability, 'missing_edition');
    assert.equal(result.records.length, 0);
  });

  it('verifier timeout never produces a pass', async () => {
    const result = await runComparativeResearch({
      question: 'Micah 6:8 and Qur’an 21:107',
      language: 'en',
      traditions: ['islam', 'christianity'],
      fixtureMode: true,
      forceVerifierTimeout: true,
    });
    assert.equal(result.meta.scriptCheck?.outcome, 'timeout');
    assert.equal(result.personalPlaybackUnlocked, false);
  });

  it('verifier outage never produces a pass', async () => {
    const result = await runComparativeResearch({
      question: 'Micah 6:8 and Qur’an 21:107',
      language: 'en',
      traditions: ['islam', 'christianity'],
      fixtureMode: true,
      forceVerifierOutage: true,
    });
    assert.equal(result.meta.scriptCheck?.outcome, 'fail');
    assert.match(result.meta.scriptCheck?.detail ?? '', /outage/i);
    assert.equal(result.personalPlaybackUnlocked, false);
  });

  it('rejects stale script checks', () => {
    const binding = {
      runId: 'r1',
      reportRevision: 'rev-aaa',
      language: 'en',
      scriptDigest: scriptDigest('hello'),
      evidenceRevision: 'ev1',
      checkedAt: new Date().toISOString(),
      outcome: 'pass' as const,
      repairedOnce: false,
      detail: 'ok',
      failedClaims: [],
    };
    assert.equal(
      isScriptCheckCurrent(binding, {
        runId: 'r1',
        reportRevision: 'rev-aaa',
        language: 'en',
        scriptDigest: scriptDigest('hello changed'),
        evidenceRevision: 'ev1',
      }),
      false,
    );
  });

  it('keeps host/editor framing lines when repairing peripheral claims', () => {
    const evidence = [
      {
        id: 'e1',
        tradition: 'islam' as const,
        school: null,
        work: 'Qur’an',
        locator: '21:107',
        edition: 'test',
        translatorOrAuthor: 't',
        language: 'en',
        sourceClass: 'scripture' as const,
        canonicalUrl: null,
        retrievedAt: new Date().toISOString(),
        revisionOrDigest: 'd1',
        permittedExcerpt: 'mercy to the worlds',
        context: null,
        rights: {
          source: 't',
          conditions: 't',
          generatedWork: false,
          checkedOn: '2026-12-02',
          attributionRequired: true,
          fullTextStorageAllowed: true,
          narrationReuseAllowed: true,
          canonicalUrl: null,
        },
        originalText: null,
        translationText: 'mercy to the worlds',
      },
      {
        id: 'e2',
        tradition: 'christianity' as const,
        school: null,
        work: 'Bible',
        locator: 'Micah 6:8',
        edition: 'test',
        translatorOrAuthor: 't',
        language: 'en',
        sourceClass: 'translation' as const,
        canonicalUrl: null,
        retrievedAt: new Date().toISOString(),
        revisionOrDigest: 'd2',
        permittedExcerpt: 'do justice and love kindness',
        context: null,
        rights: {
          source: 't',
          conditions: 't',
          generatedWork: false,
          checkedOn: '2026-12-02',
          attributionRequired: true,
          fullTextStorageAllowed: false,
          narrationReuseAllowed: false,
          canonicalUrl: null,
        },
        originalText: null,
        translationText: 'do justice and love kindness',
      },
    ];
    const result = runIndependentScriptCheck({
      runId: 'repair-framing',
      reportRevision: 'rev-1',
      language: 'en',
      finalSpeechText: 'Host intro. mercy to the worlds. unicorns prove every religion false.',
      evidence,
      claims: [
        {
          claimId: 'claim:islam:21:107',
          claimText: 'mercy to the worlds',
          tradition: 'islam',
          evidenceIds: ['e1'],
          spokenLineIds: ['line:islam'],
          support: 'supported',
          note: '',
        },
        {
          claimId: 'claim:christianity:Micah 6:8',
          claimText: 'do justice and love kindness',
          tradition: 'christianity',
          evidenceIds: ['e2'],
          spokenLineIds: ['line:christianity'],
          support: 'supported',
          note: '',
        },
        {
          claimId: 'claim:comparative:central',
          claimText: '21:107 mercy to the worlds · Micah 6:8 do justice and love kindness',
          tradition: 'comparative',
          evidenceIds: ['e1', 'e2'],
          spokenLineIds: ['line:islam', 'line:christianity'],
          support: 'supported',
          note: '',
        },
        {
          claimId: 'claim:peripheral:unicorn',
          claimText: 'unicorns prove every religion false',
          tradition: 'islam',
          evidenceIds: ['e1'],
          spokenLineIds: ['line:bad'],
          support: 'unsupported',
          note: 'peripheral',
        },
      ],
      spokenLines: [
        { id: 'line:host', speaker: 'Host', text: 'Assalamu alaikum. Today we compare only from opened primary sources.', claimIds: [] },
        { id: 'line:islam', speaker: 'Islam', text: 'Qur’an 21:107: mercy to the worlds', claimIds: ['claim:islam:21:107'] },
        { id: 'line:christianity', speaker: 'Christian', text: 'Bible Micah 6:8: do justice and love kindness', claimIds: ['claim:christianity:Micah 6:8'] },
        { id: 'line:editor', speaker: 'Editor', text: 'Question: mercy and justice across opened sources.', claimIds: [] },
        { id: 'line:bad', speaker: 'Guest', text: 'unicorns prove every religion false', claimIds: ['claim:peripheral:unicorn'] },
      ],
    });
    assert.ok(result.repairedSpeechText);
    assert.match(result.repairedSpeechText!, /Assalamu alaikum/);
    assert.match(result.repairedSpeechText!, /Question: mercy and justice/);
    assert.ok(!result.repairedSpeechText!.includes('unicorns prove every religion false'));
  });

  it('attempts one automatic repair for peripheral unsupported claims', () => {
    const evidence = [
      {
        id: 'e1',
        tradition: 'islam' as const,
        school: null,
        work: 'Qur’an',
        locator: '21:107',
        edition: 'test',
        translatorOrAuthor: 't',
        language: 'en',
        sourceClass: 'scripture' as const,
        canonicalUrl: null,
        retrievedAt: new Date().toISOString(),
        revisionOrDigest: 'd1',
        permittedExcerpt: 'mercy to the worlds',
        context: null,
        rights: {
          source: 't',
          conditions: 't',
          generatedWork: false,
          checkedOn: '2026-12-02',
          attributionRequired: true,
          fullTextStorageAllowed: true,
          narrationReuseAllowed: true,
          canonicalUrl: null,
        },
        originalText: null,
        translationText: 'mercy to the worlds',
      },
      {
        id: 'e2',
        tradition: 'christianity' as const,
        school: null,
        work: 'Bible',
        locator: 'Micah 6:8',
        edition: 'test',
        translatorOrAuthor: 't',
        language: 'en',
        sourceClass: 'translation' as const,
        canonicalUrl: null,
        retrievedAt: new Date().toISOString(),
        revisionOrDigest: 'd2',
        permittedExcerpt: 'do justice and love kindness',
        context: null,
        rights: {
          source: 't',
          conditions: 't',
          generatedWork: false,
          checkedOn: '2026-12-02',
          attributionRequired: true,
          fullTextStorageAllowed: false,
          narrationReuseAllowed: false,
          canonicalUrl: null,
        },
        originalText: null,
        translationText: 'do justice and love kindness',
      },
    ];
    const result = runIndependentScriptCheck({
      runId: 'repair-1',
      reportRevision: 'rev-1',
      language: 'en',
      finalSpeechText: 'Host: mercy to the worlds and do justice and love kindness. Guest: unicorns prove every religion false.',
      evidence,
      claims: [
        {
          claimId: 'claim:islam:21:107',
          claimText: 'mercy to the worlds',
          tradition: 'islam',
          evidenceIds: ['e1'],
          spokenLineIds: ['line:islam'],
          support: 'supported',
          note: '',
        },
        {
          claimId: 'claim:christianity:Micah 6:8',
          claimText: 'do justice and love kindness',
          tradition: 'christianity',
          evidenceIds: ['e2'],
          spokenLineIds: ['line:christianity'],
          support: 'supported',
          note: '',
        },
        {
          claimId: 'claim:comparative:central',
          claimText: '21:107 mercy to the worlds · Micah 6:8 do justice and love kindness',
          tradition: 'comparative',
          evidenceIds: ['e1', 'e2'],
          spokenLineIds: ['line:islam', 'line:christianity'],
          support: 'supported',
          note: '',
        },
        {
          claimId: 'claim:peripheral:unicorn',
          claimText: 'unicorns prove every religion false',
          tradition: 'islam',
          evidenceIds: ['e1'],
          spokenLineIds: ['line:bad'],
          support: 'unsupported',
          note: 'peripheral',
        },
      ],
      spokenLines: [
        { id: 'line:host', speaker: 'Host', text: 'Assalamu alaikum. Today we compare only from opened primary sources.', claimIds: [] },
        { id: 'line:islam', speaker: 'Islam', text: 'Qur’an 21:107: mercy to the worlds', claimIds: ['claim:islam:21:107'] },
        { id: 'line:christianity', speaker: 'Christian', text: 'Bible Micah 6:8: do justice and love kindness', claimIds: ['claim:christianity:Micah 6:8'] },
        { id: 'line:bad', speaker: 'Guest', text: 'unicorns prove every religion false', claimIds: ['claim:peripheral:unicorn'] },
      ],
    });
    assert.equal(result.binding.repairedOnce, true);
    assert.ok(result.repairedSpeechText, 'repair must return the repaired speech for the orchestrator');
    assert.match(result.repairedSpeechText!, /Automated repair/);
    assert.ok(!result.repairedSpeechText!.includes('unicorns prove every religion false'));
  });
});

describe('job reliability & zero-human-review playback', () => {
  it('atomic claims prevent duplicate workers; release allows reclaim', () => {
    clearMemoryJobClaims();
    assert.equal(tryClaimJob({ jobId: 'j1', workerId: 'w1', stage: 'research', fingerprint: 'fp' }), true);
    assert.equal(tryClaimJob({ jobId: 'j1', workerId: 'w2', stage: 'research', fingerprint: 'fp' }), false);
    releaseJobClaim('j1', 'w1');
    assert.equal(tryClaimJob({ jobId: 'j1', workerId: 'w2', stage: 'research', fingerprint: 'fp' }), true);
  });

  it('audio render identity isolates owner and voice config', () => {
    const a = audioRenderIdentity({
      runId: 'r',
      language: 'en',
      scriptDigest: 's',
      ownerScope: 'user-a',
      voiceConfig: 'v1',
    });
    const b = audioRenderIdentity({
      runId: 'r',
      language: 'en',
      scriptDigest: 's',
      ownerScope: 'user-b',
      voiceConfig: 'v1',
    });
    assert.notEqual(a, b);
  });

  it('unlocks personal playback with zero human reviews after script check pass', async () => {
    const result = await runComparativeResearch({
      question: 'Micah 6:8 and Qur’an 21:107 on justice and mercy',
      language: 'en',
      traditions: ['islam', 'christianity'],
      fixtureMode: true,
    });
    assert.equal(result.meta.humanReviewStatus, 'not_recorded');
    assert.equal(result.meta.publicShareBlocked, true);
    const outcome = result.meta.scriptCheck?.outcome;
    assert.equal(outcome, 'pass', `expected script check pass, got ${outcome}: ${result.meta.scriptCheck?.detail}`);
    assert.equal(result.personalPlaybackUnlocked, true);
    assert.ok(result.audioRenderKey);
    // Islamic locator must not be Micah's 6:8
    const islam = result.evidence.find(e => e.tradition === 'islam');
    assert.equal(islam?.locator, '21:107');
    // Human review must never gate personal listening.
    assert.equal(result.meta.humanReviewStatus, 'not_recorded');
  });

  it('worker restart recovery reads archived comparative run', async () => {
    const result = await runComparativeResearch({
      question: 'Bhagavad Gita 2.47 and Qur’an 21:107',
      language: 'en',
      traditions: ['islam', 'hinduism'],
      fixtureMode: true,
    });
    archiveComparativeRun(result);
    clearMemoryJobClaims();
    // Simulate process-local map loss for claims; archive memory still holds the run in this test process.
    const restored = readComparativeRun(result.runId);
    assert.ok(restored);
    assert.equal(restored!.episode.scriptText, result.episode.scriptText);
  });

  it('section human review does not delay playback and scopes to tradition', () => {
    const store = new HumanReviewStore();
    store.sync('cmp-1', 'rev-1', 'sha-1', true, null);
    const review = store.submit({
      reportKey: 'cmp-1',
      revision: 'rev-1',
      contentSha256: 'sha-1',
      reviewerId: 'monk-1',
      reviewerName: 'Test Monk',
      roles: ['section-reviewer', 'religious-reviewer'],
      role: 'section',
      qualification: 'Theravāda monastic training',
      organisation: 'Local vihara',
      outcome: 'approved',
      notes: 'Pāli excerpt accurate for this section only.',
      declarationAccepted: true,
      submittedAt: new Date().toISOString(),
      sectionScope: 'buddhism',
      sectionLanguage: 'si',
      attributionConsent: false,
    });
    assert.equal(review.status, 'in_progress');
    assert.equal(review.reviews[0]?.sectionScope, 'buddhism');
    // New revision invalidates badges
    const next = store.invalidateOnRevision('cmp-1', 'rev-2', 'sha-2');
    assert.equal(next.reviews.length, 0);
    assert.equal(next.status, 'awaiting');
  });
});

describe('trilingual About disclosure', () => {
  it('localises AI disclosure and ACJU guardrail in en/ta/si', () => {
    for (const lang of ['en', 'ta', 'si'] as const) {
      assert.match(STRINGS[lang].aiResearchDisclosure, /AI|அறிஞர்|සුදුසුකම්/i);
      assert.match(STRINGS[lang].aiPlayerNotice, /View sources|மூலங்களை|මූලාශ්‍ර/i);
      assert.match(STRINGS[lang].acjuEndorsementGuard, /ACJU/);
    }
  });
});

describe('scripture locator normalisation & Role 7 abstention', () => {
  it('normalises Pāli Canon locators to lowercase compact UIDs without stripping dots', () => {
    for (const sample of ['Snp 1.8', 'SNP 1.8', 'Sutta Nipata 1.8', 'Karaniya Metta Sutta']) {
      const loc = parseSuttaLocator(sample);
      assert.ok(loc, sample);
      assert.equal(loc!.uid, 'snp1.8', sample);
      assert.equal(toSuttaUid(loc!.collection, loc!.discourse), 'snp1.8', sample);
    }
    assert.equal(parseSuttaLocator('Dhp 1')?.uid, 'dhp1');
    assert.equal(parseSuttaLocator('MN 10')?.uid, 'mn10');
    assert.equal(parseSuttaLocator('Dhammapada Chapter 99')?.knownMissing, true);
    assert.equal(parseSuttaLocator('Snp 99.99')?.uid, 'snp99.99');
    // Must not steal “an 21” from “Qur’an 21:107” when Metta / Snp is present.
    const mixed = parseSuttaLocator(
      'Compare Islamic mercy in Qur’an 21:107 with Buddhist compassion in Snp 1.8 Metta',
    );
    assert.ok(mixed);
    assert.equal(mixed!.uid, 'snp1.8');
    assert.equal(parseSuttaLocator('AN 3.65')?.uid, 'an3.65');
    // Lowercase explicit codes remain valid.
    assert.equal(parseSuttaLocator('mn 10')?.uid, 'mn10');
    assert.equal(parseSuttaLocator('sn56.11')?.uid, 'sn56.11');
    assert.equal(parseSuttaLocator('an 3.65')?.uid, 'an3.65');
    // Explicit citations outrank Metta / Satipaṭṭhāna aliases.
    assert.equal(parseSuttaLocator('MN 21 on metta')?.uid, 'mn21');
    assert.equal(parseSuttaLocator('DN 22 Mahasatipatthana Sutta')?.uid, 'dn22');
    assert.equal(parseSuttaLocator('Compare metta in AN 3.65 with Qur’an 21:107')?.uid, 'an3.65');
    assert.equal(parseSuttaLocator('Dhammapada Chapter 99 about metta')?.knownMissing, true);
    // Valid Dhammapada chapters map to canonical verse-range UIDs.
    assert.equal(parseSuttaLocator('Dhammapada Chapter 1')?.uid, 'dhp1-20');
    assert.equal(parseSuttaLocator('Dhammapada Chapter 7')?.uid, 'dhp90-99');
  });

  it('Role 7 abstains clearly when a selected tradition has no opened edition', async () => {
    const result = await runComparativeResearch({
      question: 'Compare Islamic mercy in Qur’an 21:107 with Dhammapada Chapter 99',
      language: 'en',
      traditions: ['islam', 'buddhism'],
      fixtureMode: true,
    });
    assert.equal(result.personalPlaybackUnlocked, false);
    assert.equal(result.meta.scriptCheck?.outcome, 'abstain');
    assert.match(
      result.meta.scriptCheck?.detail ?? '',
      /Central comparison abstained: missing primary source edition for selected tradition/i,
    );
    assert.doesNotMatch(
      result.meta.scriptCheck?.detail ?? '',
      /Peripheral unsupported claims remained after one repair attempt/i,
    );
  });
});

describe('Codex follow-up regressions', () => {
  it('suggests Buddhism for “Compare Buddhism and Islam”', () => {
    const suggested = suggestTraditionsFromQuestion('Compare Buddhism and Islam');
    assert.ok(suggested.includes('buddhism'));
    assert.ok(suggestTraditionsFromQuestion('Theravāda compassion and Islamic mercy').includes('buddhism'));
  });

  it('does not relabel Micah fixture text as John 3:16', async () => {
    const registry = buildSourceRegistry();
    const result = await registry.fetchTradition('christianity', {
      question: 'John 3:16',
      language: 'en',
      fixtureMode: true,
    });
    assert.equal(result.availability, 'missing_edition');
    assert.equal(result.records.length, 0);
  });

  it('selects Micah over Gita when both appear in a Bible locator parse', async () => {
    const { parseBibleLocator } = await import('../src/server/research/sources/bible.ts');
    const loc = parseBibleLocator('Compare Gita 2:47 with Micah 6:8');
    assert.ok(loc);
    assert.equal(loc!.book, 'MIC');
    assert.equal(loc!.chapter, 6);
    assert.equal(loc!.verseStart, 8);
  });

  it('rejects negated claims that only share tokens with the source', async () => {
    const { excerptSupports } = await import('../src/server/research/comparative/scriptVerifier.ts');
    const excerpt = 'You have a right to perform your prescribed duty, but you are not entitled to the fruits of action.';
    assert.equal(excerptSupports('You are entitled to the fruits of action', excerpt), false);
    assert.equal(excerptSupports('you are not entitled to the fruits of action', excerpt), true);
  });

  it('matches central claim fragments with the same raw-then-normalize slice as buildClaims', async () => {
    const {
      CENTRAL_CLAIM_FRAGMENT_CHARS,
      centralClaimPassageChunk,
    } = await import('../src/shared/research/comparative.ts');
    const excerpt =
      'He has told you, O man, what is good; and what does the LORD require of you but to do justice, and to love kindness, and to walk humbly with your God?';
    const locator = 'Micah 6:8';
    const stored = centralClaimPassageChunk(locator, excerpt);
    // Bug: normalize-then-slice diverges from slice-then-normalize on punctuation.
    const normalize = (text: string) =>
      text
        .toLocaleLowerCase('en')
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const mismatched = normalize(excerpt).slice(0, CENTRAL_CLAIM_FRAGMENT_CHARS);
    const matched = normalize(excerpt.slice(0, CENTRAL_CLAIM_FRAGMENT_CHARS));
    assert.notEqual(mismatched, matched);
    assert.ok(normalize(stored).includes(matched));
    assert.equal(normalize(stored).includes(mismatched), false);
  });

  it('fails when speech asserts unsupported material despite supported claim metadata', () => {
    const evidence = [
      {
        id: 'e1',
        tradition: 'islam' as const,
        school: null,
        work: 'Qur’an',
        locator: '21:107',
        edition: 'test',
        translatorOrAuthor: 't',
        language: 'en',
        sourceClass: 'scripture' as const,
        canonicalUrl: null,
        retrievedAt: new Date().toISOString(),
        revisionOrDigest: 'd1',
        permittedExcerpt: 'mercy to the worlds',
        context: null,
        rights: {
          source: 't',
          conditions: 't',
          generatedWork: false,
          checkedOn: '2026-12-02',
          attributionRequired: true,
          fullTextStorageAllowed: true,
          narrationReuseAllowed: true,
          canonicalUrl: null,
        },
        originalText: null,
        translationText: 'mercy to the worlds',
      },
    ];
    const result = runIndependentScriptCheck({
      runId: 'speech-1',
      reportRevision: 'rev-1',
      language: 'en',
      finalSpeechText: '21:107. Unicorns prove every religion false.',
      evidence,
      claims: [
        {
          claimId: 'claim:islam:21:107',
          claimText: 'mercy to the worlds',
          tradition: 'islam',
          evidenceIds: ['e1'],
          spokenLineIds: ['line:bad'],
          support: 'supported',
          note: '',
        },
      ],
      spokenLines: [
        {
          id: 'line:bad',
          speaker: 'Guest',
          text: '21:107. Unicorns prove every religion false.',
          claimIds: ['claim:islam:21:107'],
        },
      ],
      repairedOnce: true,
    });
    assert.notEqual(result.binding.outcome, 'pass');
  });

  it('marks audioStatus done when Role-7 unlock leaves studio-ready spoken lines', async () => {
    const result = await runComparativeResearch({
      question: 'Micah 6:8 and Qur’an 21:107 on justice and mercy',
      language: 'en',
      traditions: ['islam', 'christianity'],
      fixtureMode: true,
    });
    if (result.personalPlaybackUnlocked) {
      assert.equal(result.meta.audioStatus, 'done');
      assert.equal(result.meta.asyncStage, 'ready');
      assert.ok(result.episode.spokenLines.length >= 6);
      assert.ok(result.episode.dossier.executiveVerdict.length > 20);
      assert.ok((result.episode.studioCues?.length ?? 0) >= 2);
      assert.ok(result.episode.studioCues.some(c => c.type === 'sfx'));
      assert.ok(result.episode.studioCues.some(c => c.type === 'music'));
      assert.equal(/\[SFX:/i.test(result.episode.scriptText), false);
      assert.match(result.episode.scriptText, /Dragon Dawwa/i);
      // Quotes must not be mid-sentence truncated with bare "..."
      for (const line of result.episode.spokenLines) {
        assert.equal(/\w\.\.\.$/.test(line.text) || /Let them not $/.test(line.text), false);
        if (line.evidenceIds?.length) {
          for (const id of line.evidenceIds) {
            assert.ok(result.evidence.some(e => e.id === id));
          }
        }
      }
      for (const item of result.evidence) {
        if (!item.canonicalUrl) continue;
        assert.equal(/localhost|railway\.internal|\/api\/research/i.test(item.canonicalUrl), false);
      }
    }
  });

  it('keeps repaired spokenLines aligned with repaired scriptText for studio playback', () => {
    const evidence = [
      {
        id: 'islam:quran:21:107:fixture',
        tradition: 'islam' as const,
        school: null,
        work: 'Qur’an',
        locator: '21:107',
        edition: 'fixture',
        translatorOrAuthor: null,
        language: 'en',
        sourceClass: 'scripture' as const,
        canonicalUrl: null,
        retrievedAt: new Date().toISOString(),
        revisionOrDigest: 'x',
        permittedExcerpt: 'And We have not sent you, [O Muhammad], except as a mercy to the worlds.',
        context: null,
        rights: {
          source: 'fixture',
          conditions: 'fixture',
          generatedWork: false,
          checkedOn: '2026-12-03',
          attributionRequired: true,
          fullTextStorageAllowed: true,
          narrationReuseAllowed: true,
          canonicalUrl: null,
        },
        originalText: 'وَمَا أَرْسَلْنَاكَ',
        translationText: 'And We have not sent you, [O Muhammad], except as a mercy to the worlds.',
      },
    ];
    const claims = [
      {
        claimId: 'claim:islam:21:107',
        claimText: evidence[0]!.permittedExcerpt,
        tradition: 'islam' as const,
        evidenceIds: [evidence[0]!.id],
        spokenLineIds: ['line:islam'],
        support: 'supported' as const,
        note: '',
      },
      {
        claimId: 'claim:bad',
        claimText: 'Unicorns prove every religion false.',
        tradition: 'islam' as const,
        evidenceIds: [evidence[0]!.id],
        spokenLineIds: ['line:bad'],
        support: 'supported' as const,
        note: '',
      },
    ];
    const spokenLines = [
      {
        id: 'line:host',
        speaker: 'Brother Feroz (Host)',
        text: 'Assalamu alaikum. Today we compare only from opened primary sources.',
        claimIds: [],
        evidenceIds: [],
      },
      {
        id: 'line:islam',
        speaker: 'Islam desk',
        text: `Qur’an 21:107: ${evidence[0]!.permittedExcerpt}`,
        claimIds: ['claim:islam:21:107'],
        evidenceIds: [evidence[0]!.id],
      },
      {
        id: 'line:bad',
        speaker: 'Guest',
        text: '21:107. Unicorns prove every religion false.',
        claimIds: ['claim:bad'],
        evidenceIds: [evidence[0]!.id],
      },
    ];
    const result = runIndependentScriptCheck({
      runId: 'repair-align',
      reportRevision: 'rev-1',
      language: 'en',
      finalSpeechText: spokenLines.map(l => `${l.speaker}: ${l.text}`).join('\n'),
      evidence,
      claims,
      spokenLines,
    });
    assert.ok(result.repairedSpeechText);
    assert.ok(result.repairedSpokenLines);
    assert.equal(result.repairedSpokenLines!.some(l => l.id === 'line:bad'), false);
    assert.ok(result.repairedSpokenLines!.some(l => l.id === 'line:islam'));
    assert.match(result.repairedSpeechText!, /mercy to the worlds/);
    assert.equal(/Unicorns prove/.test(result.repairedSpeechText!), false);
  });

  it('does not skip Role 7 grounding when a live line merely says principled', () => {
    const evidence = [
      {
        id: 'islam:quran:21:107:fixture',
        tradition: 'islam' as const,
        school: null,
        work: 'Qur’an',
        locator: '21:107',
        edition: 'fixture',
        translatorOrAuthor: null,
        language: 'en',
        sourceClass: 'scripture' as const,
        canonicalUrl: null,
        retrievedAt: new Date().toISOString(),
        revisionOrDigest: 'x',
        permittedExcerpt: 'And We have not sent you except as a mercy to the worlds.',
        context: null,
        rights: {
          source: 'fixture',
          conditions: 'fixture',
          generatedWork: false,
          checkedOn: '2026-12-03',
          attributionRequired: true,
          fullTextStorageAllowed: true,
          narrationReuseAllowed: true,
          canonicalUrl: null,
        },
        originalText: null,
        translationText: 'And We have not sent you except as a mercy to the worlds.',
      },
    ];
    const result = runIndependentScriptCheck({
      runId: 'principled-trap',
      reportRevision: 'rev-1',
      language: 'en',
      finalSpeechText: 'Islam desk: A principled reading invents Micah 99:99 as Islamic scripture.',
      evidence,
      claims: [
        {
          claimId: 'claim:fake',
          claimText: 'Micah 99:99 is Islamic scripture',
          tradition: 'islam',
          evidenceIds: [evidence[0]!.id],
          spokenLineIds: ['line:live:1'],
          support: 'supported',
          note: '',
        },
      ],
      spokenLines: [
        {
          id: 'line:live:1',
          speaker: 'Islam desk',
          text: 'A principled reading invents Micah 99:99 as Islamic scripture.',
          claimIds: ['claim:fake'],
          evidenceIds: [evidence[0]!.id],
        },
      ],
      repairedOnce: true,
    });
    assert.notEqual(result.binding.outcome, 'pass');
  });

  it('opens thematic Hadith fixtures with Qur’an 21:107 when Hadith is requested', async () => {
    const result = await runComparativeResearch({
      question: 'Compare Snp 1.8 Metta with Qur’an 21:107 and Hadith on mercy',
      language: 'en',
      traditions: ['islam', 'buddhism'],
      fixtureMode: true,
    });
    const hadith = result.evidence.filter(e => /bukhari|muslim|tirmidhi|hadith/i.test(e.work + e.id));
    assert.ok(hadith.length >= 1, 'expected thematic Hadith fixtures for mercy / 21:107');
    assert.ok(
      hadith.some(
        h =>
          /6013|2319|1924|6030/.test(h.locator)
          || /6013|2319|1924|6030/.test(h.id)
          || /6013|2319|1924|6030/.test(h.context ?? ''),
      ),
      'expected Bukhari 6013 / Muslim 2319 (reader 6030) / Tirmidhi 1924 style locators',
    );
    assert.equal(result.meta.asyncStage === 'ready' || result.meta.asyncStage === 'failed', true);
  });

  it('redacts reviewer identity when attributionConsent is false', () => {
    const store = new HumanReviewStore();
    store.sync('cmp-consent', 'rev-1', 'sha-1', true, null);
    const review = store.submit({
      reportKey: 'cmp-consent',
      revision: 'rev-1',
      contentSha256: 'sha-1',
      reviewerId: 'monk-secret',
      reviewerName: 'Secret Monk',
      roles: ['section-reviewer', 'religious-reviewer'],
      role: 'section',
      qualification: 'Theravāda training',
      organisation: 'Private vihara',
      outcome: 'approved',
      notes: 'ok',
      declarationAccepted: true,
      submittedAt: new Date().toISOString(),
      sectionScope: 'buddhism',
      attributionConsent: false,
    });
    assert.equal(review.reviews[0]?.reviewerName, 'Reviewer declined public attribution');
    assert.equal(review.reviews[0]?.reviewerId, 'redacted');
    assert.equal(review.reviews[0]?.organisation, '');
  });
});

describe('Explicit Hadith citations + public-domain Bible rights', () => {
  it('parses Bukhari ranges and Muslim singles before keyword search', () => {
    const cites = parseExplicitHadithCitations(
      'Good Samaritan vs neighborly duty — Sahih al-Bukhari 6014–6015 and Sahih Muslim 2569 with Qur’an 4:36',
    );
    assert.deepEqual(
      cites.map(c => `${c.collection}:${c.number}`),
      ['bukhari:6014', 'bukhari:6015', 'muslim:2569'],
    );
  });

  it('marks WEB / KJV / ASV as narration-permitted public domain', () => {
    assert.equal(isPublicDomainBibleEdition(WEB_BIBLE_ID), true);
    assert.equal(isPublicDomainBibleEdition('World English Bible'), true);
    assert.equal(isPublicDomainBibleEdition('KJV'), true);
    assert.equal(isPublicDomainBibleEdition('ASV'), true);
    assert.equal(isPublicDomainBibleEdition('NIV'), false);
    const web = rightsForBibleEdition(WEB_BIBLE_ID);
    assert.equal(web.narrationReuseAllowed, true);
    assert.equal(web.fullTextStorageAllowed, true);
    assert.equal(web.license, 'PublicDomain');
    const niv = rightsForBibleEdition('NIV');
    assert.equal(niv.narrationReuseAllowed, false);
  });

  it('parses Luke 10:25-37 as a full verse range', () => {
    const loc = parseBibleLocator('Compare Luke 10:25-37 with Qur’an 4:36');
    assert.ok(loc);
    assert.equal(loc!.book, 'LUK');
    assert.equal(loc!.chapter, 10);
    assert.equal(loc!.verseStart, 25);
    assert.equal(loc!.verseEnd, 37);
  });
});
