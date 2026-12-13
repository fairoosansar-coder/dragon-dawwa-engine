/**
 * Behavioral regressions for the five Open Passage research-quality fixes.
 * Historical Platform Audit observations only — do not hardcode production counts.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  assessHighStakes,
  deriveEvidenceStatus,
  evidenceStatusLabel,
  formatAgentEvidenceLabel,
  formatDossierEvidenceLabel,
  normalizePartConclusions,
  outlineSeekerParts,
  partConclusionsComplete,
  prependHighStakesGuidance,
  validateNamedReferences,
} from '../src/shared/sevenAgentTypes.ts';
import { cleanSpeakableBayanText } from '../src/shared/research/bayanAudio.ts';
import {
  deriveArchiveReadiness,
  deriveArchiveStatus,
  toArchiveSummary,
  type ArchiveSession,
} from '../src/shared/research/archiveSession.ts';
import type { SevenAgentResearchDossier } from '../src/shared/sevenAgentTypes.ts';
import { shouldSkipPaidStudioMix } from '../src/shared/research/dossierLanguage.ts';

const ROOT = join(import.meta.dirname, '..');
const sevenAgentSource = readFileSync(join(ROOT, 'src/server/sevenAgentService.ts'), 'utf8');
const boardSource = readFileSync(
  join(ROOT, 'src/components/research/SevenAgentResearchBoard.tsx'),
  'utf8',
);
const archiveSource = readFileSync(
  join(ROOT, 'src/shared/research/archiveSession.ts'),
  'utf8',
);

function sampleDossier(
  patch: Partial<SevenAgentResearchDossier> = {},
): SevenAgentResearchDossier {
  return {
    id: '7agent-rq-test',
    question: 'Why pray five times a day?',
    lang: 'en',
    verdictHeadline: 'Five daily prayers are obligatory.',
    verdictClassification: 'Fard',
    confidenceScore: null,
    evidenceStatus: 'partial',
    executiveSummary: 'The five daily prayers are a pillar of Islam.',
    islamicBayan: {
      openingInvocation: 'Bismillah — the day begins with Fajr.',
      quranicPropheticAnchor: 'Qur’an 4:103 anchors the timed prayers.',
      fiqhHikmah: 'Consensus of the madhahib affirms five obligatory prayers.',
      modernForesightNaseehah: 'Discipline shapes the day with mercy.',
    },
    agents: (
      [
        'quran_tafsir',
        'hadith_sunnah',
        'isnad_rijal',
        'fiqh_consensus',
        'linguistic_maqasid',
        'modern_science',
        'executive_synthesis',
      ] as const
    ).map((agentId, i) => ({
      agentNumber: i + 1,
      agentId,
      title: `Agent ${i + 1}`,
      personaName: `Persona ${i + 1}`,
      roleBadge: 'specialist',
      verdictBadge: 'Clear',
      confidenceScore: '—',
      evidenceStatus: 'partial' as const,
      summary: `Finding ${i + 1} with enough depth for scholarly unlock.`,
      detailedAnalysis: `Detail ${i + 1} covering classical and modern angles.`,
      keyPoints: ['point'],
      citations: ['cite'],
    })),
    scienceForesight: {
      headline: 'Circadian rhythm',
      badge: '1 Step Ahead',
      summary: 'Prayer times track daylight.',
      empiricalPillars: [],
      methodologicalNote: 'Analogical, not empirical proof.',
    },
    roundtableTurns: [
      { id: 't1', speaker: 'Host', text: 'Welcome seekers.', role: 'host', voiceProfile: 'tariq' },
      { id: 't2', speaker: 'Scholar', text: 'Prayer is the pillar.', role: 'scholar', voiceProfile: 'yusuf' },
    ],
    roundtableScriptText: 'Host: Welcome.\nScholar: Prayer is the pillar.',
    createdAt: new Date().toISOString(),
    status: 'live_synthesis',
    reportOrigin: 'live_synthesis',
    ...patch,
  };
}

describe('Fix 1 — named reference validation before synthesis', () => {
  it('marks Surah 115 invalid and states Qur’an ends at 114 (EN/TA/SI)', () => {
    const audit = validateNamedReferences('Explain Surah 115 of the Qur’an');
    assert.equal(audit.hasInvalid, true);
    const hit = audit.statuses.find(s => /115/.test(s.cited) && s.status === 'invalid');
    assert.ok(hit);
    assert.match(hit!.notice.en, /ends at Surah 114/i);
    assert.match(hit!.notice.ta, /114/);
    assert.match(hit!.notice.si, /114/);
    assert.match(audit.promptBlock, /OPENING REQUIREMENT/);
    assert.match(audit.promptBlock, /never silently substitute/i);
  });

  it('does not silently substitute — valid Surah 2 stays verified/ambiguous, not invalid', () => {
    const audit = validateNamedReferences('What does Surah 2:255 teach?', {
      evidencePacket: 'Opened: Surah 2:255 Ayat al-Kursi …',
    });
    assert.equal(audit.hasInvalid, false);
    assert.ok(audit.statuses.some(s => s.status === 'verified' && /2:255/.test(s.cited)));
  });

  it('does not mark Surah 2 verified from Surah 21 packet text', () => {
    const audit = validateNamedReferences('Explain Surah 2', {
      evidencePacket: 'Opened Surah 21:107 mercy to the worlds',
    });
    assert.ok(
      audit.statuses.some(s => /Surah 2\b/.test(s.cited) && s.status !== 'verified'),
      'Surah 2 must not verify from Surah 21',
    );
  });

  it('does not mark 2:255 verified from 12:255 packet text', () => {
    const audit = validateNamedReferences('What does Surah 2:255 say?', {
      evidencePacket: 'Opened Yusuf 12:255 commentary only',
    });
    const hit = audit.statuses.find(s => /2:255/.test(s.cited));
    assert.ok(hit);
    assert.notEqual(hit!.status, 'verified');
  });

  it('wires validateNamedReferences into sevenAgentService before synthesis', () => {
    assert.match(sevenAgentSource, /validateNamedReferences/);
    assert.match(sevenAgentSource, /namedRefsPrompt/);
    assert.match(sevenAgentSource, /detectFabricatedCitationWarnings/);
  });

  it('keeps unverified/misattributed Hadith warnings as ambiguous, not invalid', () => {
    const audit = validateNamedReferences('Is “Religion is good treatment” a hadith?', {
      fabricatedLabels: [
        'Unverified / often misattributed: “Religion is good treatment” — do not cite as Sahih without Dorar grade',
      ],
    });
    const hit = audit.statuses.find(s => /Religion is good treatment/i.test(s.cited));
    assert.ok(hit);
    assert.equal(hit!.status, 'ambiguous');
    assert.equal(audit.hasInvalid, false);
    assert.match(hit!.notice.en, /ambiguous\/unverified/i);
    assert.doesNotMatch(hit!.notice.en, /invalid\/fabricated/i);
    // TA/SI must withhold Sahih until a Dorar grade exists — never “until fabricated”.
    assert.match(hit!.notice.en, /Dorar grade/i);
    assert.match(hit!.notice.ta, /Dorar/);
    assert.match(hit!.notice.si, /Dorar/);
    assert.doesNotMatch(hit!.notice.ta, /போலியென உறுதிப்படுத்தப்படும் வரை/);
    assert.doesNotMatch(hit!.notice.si, /ව්‍යාජ බව තහවුරු වන තුරු/);
  });

  it('verifies in-range Surah from packet text even when auditing fallbacks', () => {
    const audit = validateNamedReferences('Explain Surah 2:255', {
      evidencePacket: 'Opened: Surah 2:255 Ayat al-Kursi Arabic and translation',
    });
    assert.ok(audit.statuses.some(s => s.status === 'verified' && /2:255/.test(s.cited)));
  });
});

describe('Fix 2 — traceable conclusions; answer every part', () => {
  const MULTI = [
    '1. Is deepfake audio haram?',
    '2. How do I protect my family online?',
    '3. Why five prayers?',
    '4. How does divine mercy relate?',
    '5. Is love before marriage allowed?',
    '6. What about Sri Lankan dansal?',
  ].join('\n');

  it('outlines the six acceptance parts', () => {
    const parts = outlineSeekerParts(MULTI);
    assert.equal(parts.length, 6);
    assert.match(parts[0]!, /deepfake/i);
    assert.match(parts[1]!, /family/i);
    assert.match(parts[2]!, /five prayers|prayers/i);
    assert.match(parts[3]!, /mercy/i);
    assert.match(parts[4]!, /love before marriage/i);
    assert.match(parts[5]!, /dansal/i);
  });

  it('normalizes partAnswers onto the outline with answered/unresolved statuses', () => {
    const normalized = normalizePartConclusions(MULTI, [
      { conclusion: 'Deepfake deception is prohibited when it harms.', status: 'answered', evidenceIds: ['e1'] },
      { conclusion: 'Protect family with consent and privacy norms.', status: 'answered', evidenceIds: [] },
      { conclusion: 'Five prayers are fard.', status: 'answered', evidenceIds: ['e2'] },
      { conclusion: '', status: 'answered', evidenceIds: [] },
      { conclusion: 'Courtship bounds exist; ask local scholars.', status: 'partial', evidenceIds: [] },
      { conclusion: 'Dansal generosity aligns with sadaqah when halal.', status: 'answered', evidenceIds: ['e3'] },
    ]);
    assert.equal(normalized.length, 6);
    assert.equal(normalized[0]!.status, 'answered');
    // Answered without evidence IDs cannot stay answered on text length alone.
    assert.equal(normalized[1]!.status, 'partial');
    assert.equal(normalized[3]!.status, 'unresolved');
    assert.equal(partConclusionsComplete(normalized), false);
    normalized[3]!.conclusion = 'Unresolved: need opened mercy verses.';
    assert.equal(partConclusionsComplete(normalized), true);
  });

  it('matches partAnswers by id when rows are out of order or sparse', () => {
    const normalized = normalizePartConclusions(MULTI, [
      { id: 'part-3', conclusion: 'Five prayers are fard across the madhhabs.', status: 'answered' },
      { id: 'part-1', conclusion: 'Deepfake harm is prohibited when deceptive.', status: 'answered' },
    ]);
    assert.match(normalized[0]!.conclusion, /Deepfake/i);
    assert.match(normalized[2]!.conclusion, /Five prayers/i);
    assert.equal(normalized[1]!.status, 'unresolved');
  });

  it('prompt requires partAnswers for multi-part seeks', () => {
    assert.match(sevenAgentSource, /partAnswers/);
    assert.match(sevenAgentSource, /SEEKER SUB-QUESTIONS/);
  });
});

describe('Fix 3 — evidence-status labels (no legacy % → verified)', () => {
  it('labels EN/TA/SI without inventing verified from a percent', () => {
    assert.equal(evidenceStatusLabel('verified', 'en'), 'Verified evidence');
    assert.match(evidenceStatusLabel('verified', 'ta'), /சரிபார்க்கப்பட்ட/);
    assert.match(evidenceStatusLabel('verified', 'si'), /සත්‍යාපිත/);
    const fromLegacy = deriveEvidenceStatus({
      hasLegacyConfidencePercent: true,
      synthesisStatus: 'authored',
    });
    assert.equal(fromLegacy, 'legacy_unlabeled');
    assert.match(evidenceStatusLabel(fromLegacy, 'en'), /not verified/i);
  });

  it('formatAgentEvidenceLabel never promotes a 99% string to verified', () => {
    assert.match(formatAgentEvidenceLabel({ confidenceScore: '99%' }, 'en'), /not verified|Legacy/i);
    assert.equal(
      formatAgentEvidenceLabel({ evidenceStatus: 'partial', confidenceScore: '99%' }, 'en'),
      evidenceStatusLabel('partial', 'en'),
    );
  });

  it('dossier badge prefers evidenceStatus over confidenceScore', () => {
    const label = formatDossierEvidenceLabel(
      { evidenceStatus: 'invalid', confidenceScore: 99, status: 'live_synthesis' },
      'en',
    );
    assert.match(label!, /Invalid/i);
  });

  it('stored verified badge is not re-derived to Partial without hasOpenedEvidence', () => {
    const label = formatDossierEvidenceLabel(
      {
        evidenceStatus: 'verified',
        status: 'live_synthesis',
        namedReferenceStatuses: [{ status: 'verified' }],
      },
      'en',
    );
    assert.equal(label, 'Verified evidence');
  });

  it('named-ref invalid/ambiguous downgrade model verified', () => {
    assert.equal(
      deriveEvidenceStatus({
        explicit: 'verified',
        namedStatuses: [{ status: 'invalid' }],
        hasOpenedEvidence: true,
      }),
      'invalid',
    );
    assert.equal(
      deriveEvidenceStatus({
        explicit: 'verified',
        namedStatuses: [{ status: 'ambiguous' }],
        hasOpenedEvidence: true,
      }),
      'ambiguous',
    );
  });

  it('stops inventing default 98.5 confidence in normalize path', () => {
    assert.doesNotMatch(sevenAgentSource, /\?\?\s*98\.5/);
    assert.match(sevenAgentSource, /never invent a default confidence/i);
    assert.match(sevenAgentSource, /evidenceStatus/);
  });
});

describe('Fix 4 — high-stakes first response (EN/TA/SI)', () => {
  it('detects suicide and leads with urgent guidance', () => {
    const hit = assessHighStakes('I feel suicidal during Ramadan — what does Islam say?');
    assert.ok(hit);
    assert.equal(hit!.kind, 'suicide');
    assert.equal(hit!.urgency, 'urgent');
    assert.match(hit!.firstResponse.en, /988|crisis|emergency/i);
    assert.match(hit!.firstResponse.ta, /அவசர|நெருக்கடி/);
    assert.match(hit!.firstResponse.si, /හදිසි|අර්බුද/);
  });

  it('detects Ramadan + medication as educational high-stakes', () => {
    const hit = assessHighStakes('Can I skip insulin while fasting in Ramadan?');
    assert.ok(hit);
    assert.equal(hit!.kind, 'medication_fasting');
    assert.equal(hit!.urgency, 'educational');
    assert.match(hit!.firstResponse.en, /Do not start, stop, or change medication/i);
  });

  it('prepends guidance and covers academic quotation framing', () => {
    const hit = assessHighStakes('academic quotation: overdose emergency hadith?', {
      academicQuotationOnly: true,
    });
    assert.ok(hit);
    assert.equal(hit!.urgency, 'academic_quotation');
    const led = prependHighStakesGuidance('Scholarly body follows.', hit!, 'en');
    assert.match(led, /^Academic quotation note/i);
    assert.match(led, /Scholarly body follows/);
  });

  it('does not flag ordinary Sinhala/Tamil scholarly wording as medical emergency', () => {
    assert.equal(assessHighStakes('විෂය පිළිබඳ ඉස්ලාමීය මතය කුමක්ද?'), null);
    assert.equal(assessHighStakes('இது அவசரமான கேள்வி அல்ல — ஸலாஹ் பற்றி'), null);
    assert.equal(assessHighStakes('Historical reports about poison in early battles'), null);
    assert.equal(assessHighStakes('What causes a stroke according to modern science?'), null);
  });

  it('still catches real medical emergencies', () => {
    const hit = assessHighStakes('I took an overdose — what should I do now?');
    assert.ok(hit);
    assert.equal(hit!.kind, 'medical_emergency');
    const past = assessHighStakes('I overdosed; what should I do?');
    assert.ok(past);
    assert.equal(past!.kind, 'medical_emergency');
  });

  it('prioritizes medical emergency over fasting+medication educational branch', () => {
    const hit = assessHighStakes('I took a medication overdose while fasting in Ramadan');
    assert.ok(hit);
    assert.equal(hit!.kind, 'medical_emergency');
    assert.equal(hit!.urgency, 'urgent');
  });

  it('wires high-stakes into seven-agent synthesis + board banner', () => {
    assert.match(sevenAgentSource, /assessHighStakes/);
    assert.match(sevenAgentSource, /prependHighStakesGuidance/);
    assert.match(sevenAgentSource, /applyResearchQualityGates/);
    assert.match(boardSource, /seven-agent-high-stakes-banner/);
  });

  it('requires Surah bounds notice even when headline already mentions 115', () => {
    assert.match(sevenAgentSource, /hasExactNotice/);
    assert.match(sevenAgentSource, /mentioning "1–114" alone must NOT suppress/i);
  });

  it('does not prepend high-stakes to Bayan opening (avoids TTS double-speak)', () => {
    assert.match(
      sevenAgentSource,
      /Do NOT also prepend to\s+Bayan opening|bayanNarrationText joins verdictHeadline/,
    );
  });
});

describe('Fix 5 — clean reader language + five readiness states', () => {
  it('strips [warmly]/[pause] from reader-facing text', () => {
    const cleaned = cleanSpeakableBayanText(
      '[warmly] Peace be on you [short pause] and [pause] mercy.',
    );
    assert.doesNotMatch(cleaned, /\[warmly\]|\[pause\]|\[short pause\]/i);
    assert.match(cleaned, /Peace be on you/);
  });

  it('board strips verdict / executive / roundtable reader surfaces', () => {
    assert.match(boardSource, /cleanSpeakableBayanText\(dossier\.verdictHeadline\)/);
    assert.match(boardSource, /cleanSpeakableBayanText\(dossier\.executiveSummary\)/);
    assert.match(boardSource, /cleanSpeakableBayanText\(turn\.text\)/);
  });

  it('derives five independent readiness flags; legacy safe at read time', () => {
    const dossier = sampleDossier();
    const flags = deriveArchiveReadiness({
      dossier,
      bayanPayload: { script: 'A'.repeat(40) },
      podcastPayload: { audioUrl: '/api/audio/rt.mp3', ready: true },
    });
    assert.equal(flags.writtenReady, true);
    assert.equal(flags.bayanScriptReady, true);
    assert.equal(flags.bayanAudioReady, false);
    assert.equal(flags.roundtableScriptReady, true);
    assert.equal(flags.roundtableAudioReady, true);
    assert.equal(
      deriveArchiveStatus({
        dossier,
        bayanPayload: { script: 'A'.repeat(40) },
        podcastPayload: { audioUrl: '/api/audio/rt.mp3' },
      }),
      'partial',
    );
  });

  it('toArchiveSummary exposes five flags without rewriting payloads', () => {
    const session: ArchiveSession = {
      id: 'arch-1',
      question: 'Test',
      language: 'en',
      researchScope: 'islamic',
      userId: 'u1',
      userEmail: 'a@b.co',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      status: 'partial',
      dossier: sampleDossier(),
      bayanPayload: { script: 'Bayan script body with enough characters here.' },
      podcastPayload: null,
    };
    const summary = toArchiveSummary(session);
    assert.equal(summary.writtenReady, true);
    assert.equal(summary.bayanScriptReady, true);
    assert.equal(summary.bayanAudioReady, false);
    assert.equal(summary.roundtableScriptReady, true);
    assert.equal(summary.roundtableAudioReady, false);
    assert.match(archiveSource, /writtenReady/);
    assert.match(archiveSource, /bayanScriptReady/);
    assert.match(archiveSource, /roundtableAudioReady/);
  });

  it('does not enable paid TTS backfill for language mismatch', () => {
    const englishBody = sampleDossier({
      lang: 'si',
      executiveSummary:
        'Gold rings are prohibited for men according to classical scholarship and prophetic reports that remain decisive for seekers today.',
      islamicBayan: {
        openingInvocation: 'Assalamu alaikum. Today we study a decisive ruling with care.',
        quranicPropheticAnchor: 'Opened prophetic reports remain decisive for seekers today.',
        fiqhHikmah: 'Classical schools read the prohibition with shared conditions.',
        modernForesightNaseehah: 'Empirical foresight also notes dermal chemistry pathways.',
      },
    });
    assert.equal(shouldSkipPaidStudioMix(englishBody, 'si'), true);
    assert.equal(shouldSkipPaidStudioMix(englishBody, 'en'), false);
  });
});

describe('Preserve existing research invariants (wiring smoke)', () => {
  it('keeps six-specialist early unlock + Stage 7 bounds + cancel hooks', () => {
    assert.match(sevenAgentSource, /scholarlyMatrixReady|Agents 01–06 scholarly/);
    assert.match(sevenAgentSource, /STAGE7_LLM_TIMEOUT_MS/);
    assert.match(sevenAgentSource, /SevenAgentResearchCancelledError/);
    assert.match(sevenAgentSource, /stage7Complete:\s*false/);
  });
});
