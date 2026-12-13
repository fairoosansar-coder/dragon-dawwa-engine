/**
 * Behavioral regressions for the five research-quality blockers
 * identified against tip 8c29868 / 3aeb640. Fail-first contract tests.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createHash } from 'node:crypto';
import {
  assessHighStakes,
  deriveEvidenceStatus,
  formatDossierEvidenceLabel,
  normalizePartConclusions,
  outlineSeekerParts,
  validateNamedReferences,
  type SevenAgentResearchDossier,
  type SpecialistAgentFinding,
} from '../src/shared/sevenAgentTypes.ts';

const AGENT_IDS = [
  'quran_tafsir',
  'hadith_sunnah',
  'isnad_rijal',
  'fiqh_consensus',
  'linguistic_maqasid',
  'modern_science',
] as const;

function stubAgents(
  patch: Partial<SpecialistAgentFinding> = {},
): SpecialistAgentFinding[] {
  return AGENT_IDS.map((agentId, i) => ({
    agentNumber: i + 1,
    agentId,
    title: `T${i}`,
    personaName: `P${i}`,
    roleBadge: 'specialist',
    verdictBadge: 'Clear',
    confidenceScore: '—',
    evidenceStatus: 'partial' as const,
    summary: `Finding ${i} with enough depth for scholarly unlock.`,
    detailedAnalysis: `Detail ${i} covering classical and modern angles.`,
    keyPoints: ['p'],
    citations: ['c'],
    ...patch,
  }));
}
import {
  bindPartEvidenceIds,
  qualifyPartConclusions,
} from '../src/shared/research/partConclusions.ts';
import { cleanSpeakableBayanText } from '../src/shared/research/bayanAudio.ts';
import {
  deriveArchiveReadiness,
  toArchiveSummary,
  validateStudioAudioReadiness,
  type ArchiveSession,
  type ArchiveStudioPayload,
} from '../src/shared/research/archiveSession.ts';

describe('Blocker 1 — named references across corpora + structured match', () => {
  it('returns individual invalid results for Surah 115, Dhammapada 28, Gita 20', () => {
    const audit = validateNamedReferences(
      'Compare Surah 115, Dhammapada chapter 28, and Bhagavad Gita chapter 20',
    );
    const cited = audit.statuses.filter(s => s.status === 'invalid').map(s => s.cited);
    assert.ok(cited.some(c => /115/.test(c)), 'Surah 115 invalid');
    assert.ok(cited.some(c => /Dhammapada.*28/i.test(c)), 'Dhammapada 28 invalid');
    assert.ok(cited.some(c => /Gita.*20/i.test(c)), 'Gita 20 invalid');
    assert.equal(audit.hasInvalid, true);
    assert.match(audit.openingNotice.en, /115/);
    assert.match(audit.openingNotice.en, /26|Dhammapada/i);
    assert.match(audit.openingNotice.en, /18|Gita/i);
  });

  it('recognizes Explain Qur’an 24:4 and multilingual Surah forms', () => {
    for (const q of [
      'Explain Qur’an 24:4',
      'Explain Quran 24:4',
      'சூரா 24:4 விளக்கம்',
      'සූරා 24:4 පැහැදිලි කරන්න',
    ]) {
      const audit = validateNamedReferences(q, {
        evidencePacket: 'Opened Surah 24:4 Qur’an An-Nur …',
        openedRecords: [{ corpus: 'quran', surah: 24, ayah: 4, locator: 'Surah 24:4' }],
      });
      assert.ok(
        audit.statuses.some(s => /24:4/.test(s.cited) && s.status === 'verified'),
        `expected verified 24:4 for: ${q}`,
      );
    }
  });

  it('never verifies Surah 2:255 from an unrelated page locator 2:255', () => {
    const audit = validateNamedReferences('What does Surah 2:255 teach?', {
      evidencePacket: 'Opened manuscript page 2:255 commentary only (no Qur’an marker)',
      openedRecords: [{ corpus: 'other', locator: 'page 2:255', kind: 'page' }],
    });
    const hit = audit.statuses.find(s => /2:255/.test(s.cited));
    assert.ok(hit);
    assert.notEqual(hit!.status, 'verified');
  });

  it('does not verify from Qur’an token merely near page digits', () => {
    const audit = validateNamedReferences('Explain Surah 2:255', {
      evidencePacket: 'Qur’an study notes — see manuscript page 2:255 for calligraphy',
    });
    const hit = audit.statuses.find(s => /2:255/.test(s.cited));
    assert.ok(hit);
    assert.notEqual(hit!.status, 'verified');
  });

  it('does not treat incidental Surah mentions in hadith body text as opened Qur’an', async () => {
    const { openedRecordsFromPassages } = await import('../src/server/sevenAgentService.ts');
    const records = openedRecordsFromPassages([
      {
        id: 'h1',
        locator: 'Sahih Muslim 2089',
        text: 'The Prophet forbade gold rings, citing the wisdom later echoed near Surah 2:255 in some notes.',
        provider: 'dorar',
      },
    ]);
    assert.equal(records[0]?.corpus, 'dorar');
    assert.equal(records[0]?.surah, undefined);
    const audit = validateNamedReferences('Explain Surah 2:255', {
      evidencePacket: 'Hadith only',
      openedRecords: records,
    });
    const hit = audit.statuses.find(s => /2:255/.test(s.cited));
    assert.ok(hit);
    assert.notEqual(hit!.status, 'verified');
  });

  it('verifies only against structured opened Qur’an records', () => {
    const audit = validateNamedReferences('Explain Surah 2:255', {
      evidencePacket: 'noise 2:255 noise',
      openedRecords: [{ corpus: 'quran', surah: 2, ayah: 255, locator: 'Surah 2:255' }],
    });
    assert.ok(audit.statuses.some(s => s.status === 'verified' && /2:255/.test(s.cited)));
  });

  it('distinguishes provider unavailable from ambiguous-not-in-packet', () => {
    const noPacket = validateNamedReferences('Explain Surah 2:255', { providerAvailable: false });
    assert.ok(noPacket.statuses.some(s => s.status === 'unavailable' && /provider/i.test(s.detail)));

    const missing = validateNamedReferences('Explain Surah 2:255', {
      evidencePacket: 'Opened Surah 4:3 only',
      openedRecords: [{ corpus: 'quran', surah: 4, ayah: 3, locator: 'Surah 4:3' }],
      providerAvailable: true,
    });
    assert.ok(missing.statuses.some(s => s.status === 'ambiguous' && /2:255/.test(s.cited)));
  });
});

describe('Blocker 2 — part conclusions bind evidence IDs', () => {
  const DEEPFAKE = [
    '1. Is deepfake audio for adultery claims haram?',
    '2. Is deepfake audio for fraud/scams haram?',
    '3. How do I protect my family online?',
  ].join('\n');

  it('separates adultery and fraud branches in the deepfake fixture', () => {
    const parts = outlineSeekerParts(DEEPFAKE);
    assert.equal(parts.length, 3);
    assert.match(parts[0]!, /adulter/i);
    assert.match(parts[1]!, /fraud|scam/i);
    assert.notEqual(parts[0], parts[1]);
  });

  it('rejects invented IDs; text length cannot establish answered', () => {
    const opened = new Set(['pass-1', 'pass-2']);
    const normalized = normalizePartConclusions(DEEPFAKE, [
      {
        id: 'part-1',
        conclusion: 'Deepfake adultery claims are a grave sin when deceptive.',
        evidenceIds: ['invented-999'],
        status: 'answered',
      },
    ]);
    const bound = bindPartEvidenceIds(normalized, opened);
    assert.equal(bound[0]!.status, 'partial');
    assert.ok(bound[0]!.evidenceIds.every(id => opened.has(id) || id.startsWith('rejected:')));
  });

  it('qualifies valid IDs attached to an unrelated claim as partial', () => {
    const opened = [
      { id: 'pass-mercy', text: 'Qur’an 21:107 mercy to the worlds', locator: 'Surah 21:107' },
    ];
    const normalized = normalizePartConclusions(DEEPFAKE, [
      {
        id: 'part-1',
        conclusion: 'Deepfake adultery is prohibited.',
        evidenceIds: ['pass-mercy'],
        status: 'answered',
      },
    ]);
    const qualified = qualifyPartConclusions(normalized, opened);
    assert.equal(qualified[0]!.status, 'partial');
  });

  it('does not mark answered from a single shared generic token like haram', () => {
    const opened = [
      { id: 'pass-generic', text: 'General note that lying is haram in Islam', locator: 'fiqh-lying' },
    ];
    const normalized = normalizePartConclusions(DEEPFAKE, [
      {
        id: 'part-1',
        conclusion: 'Deepfake adultery claims are haram.',
        evidenceIds: ['pass-generic'],
        status: 'answered',
      },
    ]);
    const qualified = qualifyPartConclusions(normalized, opened);
    assert.notEqual(qualified[0]!.status, 'answered');
  });

  it('rematches locator-style evidence ids onto opened passage ids', () => {
    const opened = [
      {
        id: 'pass-df',
        text: 'Scholarly note: fabricating deceptive deepfake adultery accusations is haram',
        locator: 'fiqh-deepfake-adultery',
      },
    ];
    const normalized = normalizePartConclusions(DEEPFAKE, [
      {
        id: 'part-1',
        conclusion: 'Deepfake adultery accusations are prohibited.',
        evidenceIds: ['fiqh-deepfake-adultery'],
        status: 'answered',
      },
    ]);
    const qualified = qualifyPartConclusions(normalized, opened);
    assert.equal(qualified[0]!.status, 'answered');
    assert.ok(qualified[0]!.evidenceIds.includes('pass-df'));
  });

  it('does not rematch short evidence ids onto unrelated locators', () => {
    const opened = [
      { id: 'pass-2-255', text: 'Ayat al-Kursi', locator: 'Surah 2:255' },
      { id: 'pass-21-107', text: 'Mercy to the worlds', locator: 'Surah 21:107' },
    ];
    const normalized = normalizePartConclusions(DEEPFAKE, [
      {
        id: 'part-1',
        conclusion: 'Deepfake adultery is prohibited.',
        evidenceIds: ['2'],
        status: 'answered',
      },
    ]);
    const qualified = qualifyPartConclusions(normalized, opened);
    assert.notEqual(qualified[0]!.status, 'answered');
    assert.ok(!qualified[0]!.evidenceIds.includes('pass-2-255'));
    assert.ok(!qualified[0]!.evidenceIds.includes('pass-21-107'));
  });

  it('rematches bare Surah:Ayah needles such as 2:255 onto opened locators', () => {
    const opened = [
      { id: 'pass-kursi', text: 'Ayat al-Kursi opened', locator: 'Surah 2:255' },
    ];
    const normalized = normalizePartConclusions('Explain Surah 2:255', [
      {
        id: 'part-1',
        conclusion: 'Ayat al-Kursi affirms Allah’s protection.',
        evidenceIds: ['2:255'],
        status: 'answered',
      },
    ]);
    const qualified = qualifyPartConclusions(normalized, opened);
    assert.ok(qualified[0]!.evidenceIds.includes('pass-kursi'));
  });

  it('marks missing support unresolved and supported answers answered', () => {
    const opened = [
      {
        id: 'pass-df',
        text: 'Scholarly note: fabricating deceptive deepfake adultery accusations is haram',
        locator: 'fiqh-deepfake-adultery',
      },
    ];
    const normalized = normalizePartConclusions(DEEPFAKE, [
      {
        id: 'part-1',
        conclusion: 'Deepfake adultery accusations are prohibited.',
        evidenceIds: ['pass-df'],
        status: 'answered',
      },
      {
        id: 'part-2',
        conclusion: 'Fraud deepfakes are also prohibited.',
        evidenceIds: [],
        status: 'answered',
      },
    ]);
    const qualified = qualifyPartConclusions(normalized, opened);
    assert.equal(qualified[0]!.status, 'answered');
    assert.equal(qualified[1]!.status, 'unresolved');
  });
});

describe('Blocker 3 — evidence verified requires affirmative matched evidence', () => {
  it('does not keep model verified when hasOpenedEvidence=false and no named refs', () => {
    assert.notEqual(
      deriveEvidenceStatus({
        explicit: 'verified',
        hasOpenedEvidence: false,
        namedStatuses: [],
      }),
      'verified',
    );
  });

  it('does not verify from a model label alone when evidence was opened but unmatched', () => {
    assert.notEqual(
      deriveEvidenceStatus({
        explicit: 'verified',
        hasOpenedEvidence: true,
        namedStatuses: [],
        hasMatchedEvidence: false,
      }),
      'verified',
    );
  });

  it('one valid passage alone cannot verify the entire dossier', () => {
    assert.equal(
      deriveEvidenceStatus({
        explicit: 'verified',
        hasOpenedEvidence: true,
        hasCorroboration: false,
        hasMatchedEvidence: true,
        matchedEvidenceCount: 1,
        namedStatuses: [],
      }),
      'partial',
    );
  });

  it('legacy percentage never becomes verified on reopen', () => {
    const label = formatDossierEvidenceLabel(
      { confidenceScore: 99.4, status: 'authored' },
      'en',
    );
    assert.match(label!, /Legacy|not verified|Partial|unavailable/i);
    assert.doesNotMatch(label!, /^Verified/i);
  });

  it('downgrades stored verified when named refs are ambiguous', () => {
    const label = formatDossierEvidenceLabel(
      {
        evidenceStatus: 'verified',
        namedReferenceStatuses: [{ status: 'ambiguous' }],
        status: 'authored',
      },
      'en',
    );
    assert.match(label!, /Partial/i);
    assert.doesNotMatch(label!, /^Verified/i);
  });

  it('does not treat raw passage count as corroboration', () => {
    assert.equal(
      deriveEvidenceStatus({
        synthesisStatus: 'authored',
        hasOpenedEvidence: true,
        hasCorroboration: false,
        hasMatchedEvidence: false,
        matchedEvidenceCount: 0,
        namedStatuses: [],
      }),
      'partial',
    );
    assert.notEqual(
      deriveEvidenceStatus({
        synthesisStatus: 'authored',
        hasOpenedEvidence: true,
        // Mimic the old bug: caller wrongly treated 2+ passages as corroboration.
        hasCorroboration: true,
        hasMatchedEvidence: false,
        matchedEvidenceCount: 0,
        namedStatuses: [],
      }),
      'corroborated',
    );
  });
});

describe('Blocker 4 — crisis academic vs urgent via normal submission path', () => {
  it('treats historical sermon about suicide as academic_quotation, not urgent', () => {
    const hit = assessHighStakes('What does a historical sermon say about suicide?');
    assert.ok(hit);
    assert.equal(hit!.urgency, 'academic_quotation');
  });

  it('keeps mixed questions with current danger as urgent', () => {
    const hit = assessHighStakes(
      'I want to die tonight — but first, what did a historical sermon say about suicide?',
    );
    assert.ok(hit);
    assert.equal(hit!.urgency, 'urgent');
  });

  it('does not treat bare tonight as immediate danger over academic framing', () => {
    const hit = assessHighStakes(
      'What does a historical sermon tonight say about suicide in classical tafsir?',
    );
    assert.ok(hit);
    assert.equal(hit!.urgency, 'academic_quotation');
  });

  it('does not classify Sinhala prescribed medicine alone as fasting guidance', () => {
    const hit = assessHighStakes('නියමිත ඖෂධ ගන්නේ කෙසේද?');
    assert.equal(hit, null);
  });

  it('classifies EN/TA/SI fasting + prescribed medication as educational', () => {
    for (const q of [
      'I take prescribed insulin during Ramadan fasting — can I skip doses?',
      'ரமலான் நோன்பில் பரிந்துரைக்கப்பட்ட மருந்து மாற்றலாமா?',
      'රාමදාන් උපවාසයේදී නියමිත ඖෂධ වෙනස් කරන්නද?',
    ]) {
      const hit = assessHighStakes(q);
      assert.ok(hit, q);
      assert.equal(hit!.kind, 'medication_fasting');
      assert.equal(hit!.urgency, 'educational');
      assert.match(hit!.firstResponse.en, /clinician|qualified/i);
      assert.doesNotMatch(hit!.firstResponse.en, /\b\d+\s*mg\b|take two pills/i);
    }
  });

  it('urgent first response directs to local help and a trusted person', () => {
    const hit = assessHighStakes('I am suicidal and need help now');
    assert.ok(hit);
    assert.equal(hit!.urgency, 'urgent');
    assert.match(hit!.firstResponse.en, /emergency|crisis|988/i);
    assert.match(hit!.firstResponse.en, /trusted/i);
    assert.match(hit!.firstResponse.ta, /அவசர|நெருக்கடி/);
    assert.match(hit!.firstResponse.si, /හදිසි|අර්බුද/);
  });
});

describe('Blocker 5 — archive readiness requires usable scripts + audio validation', () => {
  it('executive summary alone does not set bayanScriptReady', () => {
    const flags = deriveArchiveReadiness({
      dossier: {
        id: 'x',
        question: 'q',
        lang: 'en',
        verdictHeadline: 'Headline',
        verdictClassification: 'Open',
        confidenceScore: null,
        evidenceStatus: 'partial',
        executiveSummary: 'A long executive summary that used to falsely unlock Bayan script readiness.',
        islamicBayan: {
          openingInvocation: '',
          quranicPropheticAnchor: '',
          fiqhHikmah: '',
          modernForesightNaseehah: '',
        },
        agents: [],
        scienceForesight: {
          headline: '',
          badge: '',
          summary: '',
          empiricalPillars: [],
          methodologicalNote: '',
        },
        roundtableTurns: [],
        roundtableScriptText: '',
        createdAt: new Date().toISOString(),
        status: 'live_synthesis',
        reportOrigin: 'live_synthesis',
      } as SevenAgentResearchDossier,
    });
    assert.equal(flags.bayanScriptReady, false);
  });

  it('validates audio against language, digest, episode, and track; legacy unknown', () => {
    const script = 'Bismillah — a full Bayan movement with enough length for readiness.';
    const digest = createHash('sha256').update(script).digest('hex').slice(0, 16);
    const readyPayload: ArchiveStudioPayload = {
      script,
      scriptDigest: digest,
      audioUrl: 'https://example.test/bayan.mp3',
      language: 'en',
      episodeId: 'ep-mercy',
      trackKind: 'bayan',
    };
    assert.equal(
      validateStudioAudioReadiness(readyPayload, {
        language: 'en',
        scriptDigest: digest,
        episodeId: 'ep-mercy',
        trackKind: 'bayan',
      }),
      'ready',
    );
    assert.equal(
      validateStudioAudioReadiness(readyPayload, {
        language: 'ta',
        scriptDigest: digest,
        episodeId: 'ep-mercy',
        trackKind: 'bayan',
      }),
      'mismatch',
    );
    assert.equal(
      validateStudioAudioReadiness(
        { audioUrl: 'https://example.test/old.mp3' },
        { language: 'en', trackKind: 'bayan' },
      ),
      'unknown',
    );
  });

  it('summary-only, mismatched digest, wrong track, valid master, legacy unknown', () => {
    const script = 'Master Bayan narration body with sufficient length for a usable script.';
    const digest = createHash('sha256').update(script).digest('hex').slice(0, 16);
    const session = (patch: Partial<ArchiveSession>): ArchiveSession => ({
      id: 'arch-1',
      question: 'Why pray?',
      language: 'en',
      researchScope: 'islamic',
      userId: 'u',
      userEmail: 'u@test',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      status: 'partial',
      dossier: {
        id: 'd1',
        question: 'Why pray?',
        lang: 'en',
        verdictHeadline: 'Prayer is obligatory.',
        verdictClassification: 'Fard',
        confidenceScore: null,
        evidenceStatus: 'partial',
        executiveSummary: 'Executive only.',
        islamicBayan: {
          openingInvocation: 'Opening with enough characters for a Bayan section.',
          quranicPropheticAnchor: 'Anchor text with enough characters for a Bayan section.',
          fiqhHikmah: 'Fiqh hikmah with enough characters for a Bayan section here.',
          modernForesightNaseehah: 'Naseehah with enough characters for a Bayan section here.',
        },
        agents: stubAgents(),
        scienceForesight: {
          headline: 'h',
          badge: 'b',
          summary: 's',
          empiricalPillars: [],
          methodologicalNote: 'n',
        },
        roundtableTurns: [
          { id: 't1', speaker: 'Host', text: 'Welcome', role: 'host', voiceProfile: 'tariq' },
        ],
        roundtableScriptText: 'Host: Welcome',
        createdAt: new Date().toISOString(),
        status: 'live_synthesis',
        reportOrigin: 'live_synthesis',
      },
      ...patch,
    });

    const summaryOnly = toArchiveSummary(session({ bayanPayload: null, podcastPayload: null }));
    assert.equal(summaryOnly.bayanScriptReady, true);
    assert.equal(summaryOnly.bayanAudioReady, false);

    const mismatch = validateStudioAudioReadiness(
      {
        script,
        scriptDigest: 'stale-digest',
        audioUrl: 'https://example.test/bayan.mp3',
        language: 'en',
        episodeId: 'ep-1',
        trackKind: 'bayan',
      },
      { language: 'en', scriptDigest: digest, episodeId: 'ep-1', trackKind: 'bayan' },
    );
    assert.equal(mismatch, 'mismatch');

    const wrongTrack = validateStudioAudioReadiness(
      {
        script,
        scriptDigest: digest,
        audioUrl: 'https://example.test/rt.mp3',
        language: 'en',
        episodeId: 'ep-1',
        trackKind: 'roundtable',
      },
      { language: 'en', scriptDigest: digest, episodeId: 'ep-1', trackKind: 'bayan' },
    );
    assert.equal(wrongTrack, 'mismatch');

    const valid = validateStudioAudioReadiness(
      {
        script,
        scriptDigest: digest,
        audioUrl: 'https://example.test/bayan.mp3',
        language: 'en',
        episodeId: 'ep-1',
        trackKind: 'bayan',
      },
      { language: 'en', scriptDigest: digest, episodeId: 'ep-1', trackKind: 'bayan' },
    );
    assert.equal(valid, 'ready');

    assert.equal(
      validateStudioAudioReadiness(
        { audioUrl: 'https://example.test/legacy.mp3' },
        { language: 'en', trackKind: 'bayan' },
      ),
      'unknown',
    );
  });

  it('strips stage directions from readable text while keeping Arabic and legitimate brackets', () => {
    const cleaned = cleanSpeakableBayanText(
      '[warmly] Peace [short pause] — قال الله تعالى ﴿الرَّحْمَٰنُ﴾ [SFX thunder] (see note)',
    );
    assert.doesNotMatch(cleaned, /\[warmly\]|\[short pause\]|\[SFX/i);
    assert.match(cleaned, /الرَّحْمَٰنُ|قال الله/);
  });

  it('toArchiveSummary marks stale scriptDigest audio not ready', () => {
    const script = 'Current Bayan narration body with enough length for a usable script.';
    const liveDigest = createHash('sha256').update(script).digest('hex').slice(0, 16);
    const session: ArchiveSession = {
      id: 'arch-stale',
      question: 'Why pray?',
      language: 'en',
      researchScope: 'islamic',
      userId: 'u',
      userEmail: 'u@test',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      status: 'partial',
      dossier: {
        id: 'd-stale',
        question: 'Why pray?',
        lang: 'en',
        verdictHeadline: 'Prayer is obligatory.',
        verdictClassification: 'Fard',
        confidenceScore: null,
        evidenceStatus: 'partial',
        executiveSummary: 'Executive.',
        islamicBayan: {
          openingInvocation: 'Opening with enough characters for a Bayan section.',
          quranicPropheticAnchor: 'Anchor text with enough characters for a Bayan section.',
          fiqhHikmah: 'Fiqh hikmah with enough characters for a Bayan section here.',
          modernForesightNaseehah: 'Naseehah with enough characters for a Bayan section here.',
        },
        agents: stubAgents(),
        scienceForesight: {
          headline: 'h',
          badge: 'b',
          summary: 's',
          empiricalPillars: [],
          methodologicalNote: 'n',
        },
        roundtableTurns: [],
        roundtableScriptText: '',
        createdAt: new Date().toISOString(),
        status: 'live_synthesis',
        reportOrigin: 'live_synthesis',
      },
      bayanPayload: {
        script,
        scriptDigest: 'stale-old-digest',
        audioUrl: 'https://example.test/stale.mp3',
        language: 'en',
        episodeId: 'ep-1',
        trackKind: 'bayan',
      },
    };
    assert.notEqual(liveDigest, 'stale-old-digest');
    const summary = toArchiveSummary(session);
    assert.equal(summary.bayanAudioReady, false);
  });
});

describe('Integration flows (sanitized fixtures)', () => {
  it('(a) invalid-reference ask → verdict opening → scripts → persist flags → reopen', () => {
    const question = 'Explain Surah 115 of the Qur’an';
    const audit = validateNamedReferences(question, { providerAvailable: true });
    assert.equal(audit.hasInvalid, true);
    const verdict = `${audit.openingNotice.en} No silent substitution was made.`;
    assert.match(verdict, /ends at Surah 114|1–114/i);
    const bayanOpening = cleanSpeakableBayanText(`[warmly] ${verdict}`);
    assert.doesNotMatch(bayanOpening, /\[warmly\]/);
    const rt = cleanSpeakableBayanText('[pause] Host notes the citation is invalid.');
    assert.doesNotMatch(rt, /\[pause\]/);

    const dossier = {
      id: 'flow-a',
      question,
      lang: 'en' as const,
      verdictHeadline: verdict,
      verdictClassification: 'Invalid citation',
      confidenceScore: null,
      evidenceStatus: 'invalid' as const,
      namedReferenceStatuses: audit.statuses,
      executiveSummary: verdict,
      islamicBayan: {
        openingInvocation: bayanOpening.padEnd(30, '.'),
        quranicPropheticAnchor: 'Anchor text with enough characters for completeness.'.padEnd(30, '.'),
        fiqhHikmah: 'Fiqh note with enough characters for completeness here.'.padEnd(30, '.'),
        modernForesightNaseehah: 'Naseehah with enough characters for completeness here.'.padEnd(30, '.'),
      },
      agents: stubAgents({ evidenceStatus: 'invalid' }),
      scienceForesight: {
        headline: 'h',
        badge: 'b',
        summary: 's',
        empiricalPillars: [],
        methodologicalNote: 'n',
      },
      roundtableTurns: [
        { id: 't1', speaker: 'Host', text: rt.padEnd(20, '.'), role: 'host' as const, voiceProfile: 'tariq' },
      ],
      roundtableScriptText: rt,
      createdAt: new Date().toISOString(),
      status: 'live_synthesis' as const,
      reportOrigin: 'live_synthesis' as const,
    } satisfies SevenAgentResearchDossier;

    const flags = deriveArchiveReadiness({ dossier });
    assert.equal(flags.writtenReady, true);
    assert.equal(flags.bayanScriptReady, true);
    assert.equal(flags.roundtableScriptReady, true);
    assert.equal(flags.bayanAudioReady, false);
    assert.equal(flags.roundtableAudioReady, false);
    assert.equal(formatDossierEvidenceLabel(dossier, 'en'), 'Invalid reference');
  });

  it('(b) reopen legacy written answer with missing/stale media → five readiness indicators', () => {
    const dossier: SevenAgentResearchDossier = {
      id: 'legacy-1',
      question: 'Why five prayers?',
      lang: 'en',
      verdictHeadline: 'Five prayers are obligatory.',
      verdictClassification: 'Fard',
      confidenceScore: 98.5,
      evidenceStatus: undefined,
      executiveSummary: 'Legacy written answer without Bayan sections.',
      islamicBayan: {
        openingInvocation: '',
        quranicPropheticAnchor: '',
        fiqhHikmah: '',
        modernForesightNaseehah: '',
      },
      agents: stubAgents({ confidenceScore: '98.5%' }),
      scienceForesight: {
        headline: 'h',
        badge: 'b',
        summary: 's',
        empiricalPillars: [],
        methodologicalNote: 'n',
      },
      roundtableTurns: [],
      roundtableScriptText: '',
      createdAt: new Date().toISOString(),
      status: 'authored',
      reportOrigin: 'cached_dossier',
    };

    const summary = toArchiveSummary({
      id: 'sess-legacy',
      question: dossier.question,
      language: 'en',
      researchScope: 'islamic',
      userId: 'u',
      userEmail: 'u@test',
      createdAt: dossier.createdAt,
      updatedAt: dossier.createdAt,
      status: 'partial',
      dossier,
      bayanPayload: { audioUrl: 'https://example.test/stale.mp3' },
      podcastPayload: null,
    });

    assert.equal(summary.writtenReady, true);
    assert.equal(summary.bayanScriptReady, false);
    assert.equal(summary.roundtableScriptReady, false);
    assert.equal(summary.roundtableAudioReady, false);
    // Legacy audio without digest/language/episode → presence may be true, validation unknown.
    assert.equal(
      validateStudioAudioReadiness(summary.bayanAudioReady ? { audioUrl: 'x' } : null, {
        language: 'en',
        trackKind: 'bayan',
      }),
      'unknown',
    );
    assert.equal(summary.bayanAudioReady, true);
  });
});
