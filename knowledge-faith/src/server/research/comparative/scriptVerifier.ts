/**
 * Role 7 — Independent Automated Verifier.
 * Runs separately from Role 6 (editor). Direct access to source records only.
 * Never relies on the writer's self-assessment. A verifier outage never produces a pass.
 */

import {
  CENTRAL_CLAIM_FRAGMENT_CHARS,
  centralClaimPassageChunk,
  evidenceRevisionDigest,
  scriptDigest,
  type ComparativeEvidenceRecord,
  type MaterialClaimLink,
  type ScriptCheckBinding,
  type ScriptCheckOutcome,
} from '../../../shared/research/comparative.ts';
import { sha256Hex } from '../../../shared/research/revision.ts';

export interface SpokenLineForCheck {
  id: string;
  speaker: string;
  text: string;
  claimIds: string[];
  /** Opened primary-record ids for material claim/quote turns. */
  evidenceIds?: string[];
  /** Optional Second Descent act id (ignored by Role 7 grounding). */
  actId?: string;
}

export interface VerifierInput {
  runId: string;
  reportRevision: string;
  language: string;
  /** Exact final text that will be sent to speech (all languages / intros / fallbacks). */
  finalSpeechText: string;
  evidence: readonly ComparativeEvidenceRecord[];
  claims: readonly MaterialClaimLink[];
  spokenLines: readonly SpokenLineForCheck[];
  /** When rechecking after repair. */
  repairedOnce?: boolean;
  /** Simulate verifier timeout / outage in tests. */
  forceTimeout?: boolean;
  /** Simulate provider outage — must NOT pass. */
  forceOutage?: boolean;
  now?: string;
}

export interface VerifierResult {
  binding: ScriptCheckBinding;
  repairedSpeechText: string | null;
  /** When a repair drops unsupported lines, the kept spoken lines for studio playback. */
  repairedSpokenLines: SpokenLineForCheck[] | null;
  abstained: boolean;
  centralComparisonSupported: boolean;
}

function normalize(text: string): string {
  return text
    .toLocaleLowerCase('en')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function hasNegation(text: string): boolean {
  return /\b(not|no|never|neither|nor|without|cannot|cant|wont|dont|isnt|arent|wasnt|werent|nt)\b/.test(text);
}

/**
 * Meaning-preserving support check.
 * Bag-of-words overlap is rejected (it treats “entitled” as supporting “not entitled”).
 * Prefer exact/near inclusion, then contiguous multi-word phrases with matching negation polarity.
 */
export function excerptSupports(claim: string, excerpt: string): boolean {
  const c = normalize(claim);
  const e = normalize(excerpt);
  if (!c || !e) return false;
  if (e.includes(c)) return true;
  // Short excerpt may be fully contained in a longer quoted claim.
  if (c.length > 24 && e.length >= 12 && c.includes(e)) return true;

  const tokens = c.split(' ').filter(t => t.length > 2);
  if (tokens.length < 4) return false;
  const claimNeg = hasNegation(c);
  for (let n = Math.min(8, tokens.length); n >= 4; n--) {
    for (let i = 0; i + n <= tokens.length; i++) {
      const phrase = tokens.slice(i, i + n).join(' ');
      if (!e.includes(phrase)) continue;
      // Window around the match in the excerpt must share negation polarity with the claim.
      const at = e.indexOf(phrase);
      const window = e.slice(Math.max(0, at - 18), at + phrase.length + 18);
      if (hasNegation(window) !== claimNeg) continue;
      return true;
    }
  }
  return false;
}

function isBoilerplateSpeech(text: string): boolean {
  // EN + TA + SI host/editor framing only — keep phrases narrow so material claims
  // that merely mention “principled” / “takeaway” still get grounded.
  return /comparative research desk|opened sources only|opened primary sources|script check|automated repair|personal playback|view sources|ai research|endorsement|assalamu alaikum|each tradition is presented|full citations stay|islamic perspective is stated|^\s*question:|அஸ்ஸலாமு அலைக்கும்|திறந்த மூலங்களை|ஒப்பீட்டு ஆய்வில்|கேள்வி:|அஸ்ஸலாமு|අස්සලාමු අලයිකුම්|විවෘත කළ මූලාශ්‍ර|සංසන්දනාත්මක|ප්‍රශ්නය:/i.test(
    text,
  );
}

/** Known host/editor framing line ids — never skip grounding for arbitrary live ids. */
const FRAMING_LINE_IDS = new Set([
  'line:host',
  'line:host:close',
  'line:host:source-check',
  'line:editor',
  'line:editor:distinctions',
]);

/** Host/editor framing lines are never material assertions, in any language. */
function isFramingSpokenLine(line: SpokenLineForCheck): boolean {
  if (FRAMING_LINE_IDS.has(line.id)) return true;
  // Indexed live source-check prompts (no invented quotes) — still framing.
  if (/^line:host:source-check:\d+$/.test(line.id)) return true;
  // Narration-rights stubs (excerpt withheld) — framing, not material claims.
  if (/^line:rights:blocked(?::|$)/.test(line.id)) return true;
  // Locator-only live host/editor notes (no recited excerpt).
  if (/^line:(?:host|editor):live:\d+$/.test(line.id)) return true;
  // Live desk material turns must always be grounded.
  if (/^line:live:\d+$/.test(line.id)) {
    return false;
  }
  return isBoilerplateSpeech(line.text);
}

function validateReference(record: ComparativeEvidenceRecord): boolean {
  return Boolean(record.work && record.locator && (record.permittedExcerpt || record.originalText || record.translationText));
}

/**
 * Independent check of references, claim support, meaning preservation signals,
 * and exact speech text binding. Peripheral unsupported claims may be repaired once.
 */
export function runIndependentScriptCheck(input: VerifierInput): VerifierResult {
  const checkedAt = input.now ?? new Date().toISOString();
  const digest = scriptDigest(input.finalSpeechText);
  const evidenceRev = evidenceRevisionDigest(input.evidence);

  if (input.forceOutage) {
    return {
      binding: {
        runId: input.runId,
        reportRevision: input.reportRevision,
        language: input.language,
        scriptDigest: digest,
        evidenceRevision: evidenceRev,
        checkedAt,
        outcome: 'fail',
        repairedOnce: Boolean(input.repairedOnce),
        detail: 'Verifier outage — automated check did not pass. Personal playback remains locked.',
        failedClaims: ['verifier_outage'],
      },
      repairedSpeechText: null,
      repairedSpokenLines: null,
      abstained: false,
      centralComparisonSupported: false,
    };
  }

  if (input.forceTimeout) {
    return {
      binding: {
        runId: input.runId,
        reportRevision: input.reportRevision,
        language: input.language,
        scriptDigest: digest,
        evidenceRevision: evidenceRev,
        checkedAt,
        outcome: 'timeout',
        repairedOnce: Boolean(input.repairedOnce),
        detail: 'Verifier timed out. Timeout is not a pass.',
        failedClaims: ['verifier_timeout'],
      },
      repairedSpeechText: null,
      repairedSpokenLines: null,
      abstained: false,
      centralComparisonSupported: false,
    };
  }

  const byId = new Map(input.evidence.map(r => [r.id, r]));
  const failedClaims: string[] = [];
  const peripheralUnsupported: string[] = [];
  let centralOk = true;
  let abstain = false;
  /** Selected tradition(s) never opened a primary edition — Role 7 must abstain clearly. */
  let missingPrimaryEdition = false;

  for (const record of input.evidence) {
    if (!validateReference(record)) {
      failedClaims.push(`bad_ref:${record.id}`);
    }
  }

  for (const claim of input.claims) {
    const passages = claim.evidenceIds.map(id => byId.get(id)).filter(Boolean) as ComparativeEvidenceRecord[];
    if (!passages.length) {
      failedClaims.push(claim.claimId);
      if (claim.tradition === 'comparative') {
        centralOk = false;
      } else if (claim.support === 'abstain' || claim.support === 'insufficient') {
        // Empty evidence for a selected tradition = missing edition, not a peripheral speech glitch.
        abstain = true;
        missingPrimaryEdition = true;
      }
      continue;
    }
    // Comparative claims are grounded concatenations of short per-tradition fragments.
    // Match the exact raw-then-normalize chunk from buildClaims — never normalize-then-slice
    // the full excerpt (punctuation/diacritics shift the prefix). No locator-only fallback.
    const supported =
      claim.tradition === 'comparative'
        ? passages.length >= 2
          && passages.every(p => {
            const stored = normalize(centralClaimPassageChunk(p.locator, p.permittedExcerpt));
            const wording = normalize(p.permittedExcerpt.slice(0, CENTRAL_CLAIM_FRAGMENT_CHARS));
            if (wording.length < 8 || stored.length < 8) return false;
            const ct = normalize(claim.claimText);
            return ct.includes(stored);
          })
        : passages.some(p =>
            excerptSupports(claim.claimText, `${p.permittedExcerpt} ${p.translationText ?? ''} ${p.originalText ?? ''}`),
          );
    if (!supported) {
      if (claim.support === 'abstain' || claim.support === 'insufficient') {
        abstain = true;
        if (!claim.evidenceIds.length) missingPrimaryEdition = true;
        failedClaims.push(claim.claimId);
      } else if (claim.tradition === 'comparative') {
        centralOk = false;
        failedClaims.push(claim.claimId);
      } else {
        peripheralUnsupported.push(claim.claimId);
        failedClaims.push(claim.claimId);
      }
    }
  }

  // Meaning-preservation: speech must mention at least one opened locator.
  const speechNorm = normalize(input.finalSpeechText);
  const locatorsMentioned = input.evidence.some(r => {
    const loc = normalize(r.locator);
    return loc && speechNorm.includes(loc.split(' ').slice(0, 3).join(' '));
  });
  if (input.evidence.length && !locatorsMentioned && input.spokenLines.length) {
    abstain = true;
  }

  // Spoken assertions must themselves be grounded — claim metadata alone is not enough.
  // A supported quotation paired with “Unicorns prove…” in speech must fail.
  for (const line of input.spokenLines) {
    if (!line.text?.trim() || isFramingSpokenLine(line)) continue;
    const linkedClaims = input.claims.filter(c => line.claimIds.includes(c.claimId));
    const evidenceIds = (line.evidenceIds?.length
      ? line.evidenceIds
      : linkedClaims.length
        ? linkedClaims.flatMap(c => c.evidenceIds)
        : input.evidence.map(e => e.id));
    const passages = evidenceIds
      .map(id => byId.get(id))
      .filter(Boolean) as ComparativeEvidenceRecord[];
    if (!passages.length) {
      peripheralUnsupported.push(`spoken:${line.id}`);
      failedClaims.push(`spoken:${line.id}`);
      continue;
    }
    const combined = passages
      .map(p => `${p.permittedExcerpt} ${p.translationText ?? ''} ${p.originalText ?? ''} ${p.locator} ${p.work}`)
      .join(' ');
    const lineOk =
      excerptSupports(line.text, combined)
      || passages.some(p => {
        const loc = normalize(p.locator);
        const frag = normalize(p.permittedExcerpt).slice(0, 48);
        const ln = normalize(line.text);
        return (loc && ln.includes(loc.split(' ').slice(0, 3).join(' '))) && (frag.length < 12 || ln.includes(frag.slice(0, 24)));
      });
    if (!lineOk) {
      // Treat as peripheral unless this line is tagged to the central comparative claim.
      const isCentral = linkedClaims.some(c => c.tradition === 'comparative');
      if (isCentral) {
        centralOk = false;
        failedClaims.push(`spoken:${line.id}`);
      } else {
        peripheralUnsupported.push(`spoken:${line.id}`);
        failedClaims.push(`spoken:${line.id}`);
      }
    }
  }

  let outcome: ScriptCheckOutcome = 'pass';
  let detail = 'Automated script check passed against opened source records.';
  let repairedSpeechText: string | null = null;

  // Missing primary editions must abstain with a clear central message — never the peripheral-repair path.
  if (missingPrimaryEdition) {
    return {
      binding: {
        runId: input.runId,
        reportRevision: input.reportRevision,
        language: input.language,
        scriptDigest: digest,
        evidenceRevision: evidenceRev,
        checkedAt,
        outcome: 'abstain',
        repairedOnce: Boolean(input.repairedOnce),
        detail: 'Central comparison abstained: missing primary source edition for selected tradition',
        failedClaims,
      },
      repairedSpeechText: null,
      repairedSpokenLines: null,
      abstained: true,
      centralComparisonSupported: false,
    };
  }

  // Prefer one automatic repair of peripheral unsupported claims before failing/abstaining.
  if (centralOk && peripheralUnsupported.length && !input.repairedOnce) {
    const drop = new Set(peripheralUnsupported);
    // Drop lines tagged as spoken:* peripherals; also drop lines whose claimIds are all peripheral.
    // Keep framing lines with empty claimIds — [].every(...) is vacuously true and must not drop them.
    const keptLines = input.spokenLines.filter(line => {
      if (drop.has(`spoken:${line.id}`)) return false;
      return line.claimIds.length === 0 || !line.claimIds.every(id => drop.has(id));
    });
    const repaired = keptLines.map(l => `${l.speaker}: ${l.text}`).join('\n');
    const gapNote = `\n[Automated repair] Removed unsupported peripheral claims: ${peripheralUnsupported.join(', ')}.`;
    repairedSpeechText = `${repaired}${gapNote}`;
    const rechecked = runIndependentScriptCheck({
      ...input,
      finalSpeechText: repairedSpeechText,
      claims: input.claims.filter(c => !drop.has(c.claimId)),
      spokenLines: keptLines,
      repairedOnce: true,
    });
    // Inner pass sets repairedSpeechText null — preserve the repaired speech for the orchestrator.
    return {
      ...rechecked,
      repairedSpeechText: rechecked.repairedSpeechText ?? repairedSpeechText,
      repairedSpokenLines: rechecked.repairedSpokenLines ?? keptLines,
    };
  }

  if (!centralOk) {
    outcome = abstain ? 'abstain' : 'fail';
    detail = abstain
      ? 'Central comparison lacks clear source support — verifier abstains. Draft preserved; no pass issued.'
      : 'Central comparison is unsupported by opened sources. Draft preserved; personal playback locked.';
  } else if (peripheralUnsupported.length && input.repairedOnce) {
    outcome = 'fail';
    detail = 'Peripheral unsupported claims remained after one repair attempt.';
  } else if (abstain) {
    outcome = 'abstain';
    detail = 'Verifier abstains: translation/attribution meaning could not be confirmed with confidence.';
  } else if (failedClaims.length) {
    outcome = 'fail';
    detail = `Automated script check failed for claims: ${failedClaims.join(', ')}`;
  }

  return {
    binding: {
      runId: input.runId,
      reportRevision: input.reportRevision,
      language: input.language,
      scriptDigest: repairedSpeechText ? scriptDigest(repairedSpeechText) : digest,
      evidenceRevision: evidenceRev,
      checkedAt,
      outcome,
      repairedOnce: Boolean(input.repairedOnce),
      detail,
      failedClaims,
    },
    repairedSpeechText,
    repairedSpokenLines: null,
    abstained: outcome === 'abstain',
    centralComparisonSupported: centralOk,
  };
}

/** Reject stale checks when script, evidence, language, or report revision drifted. */
export function isScriptCheckCurrent(
  binding: ScriptCheckBinding,
  expected: {
    runId: string;
    reportRevision: string;
    language: string;
    scriptDigest: string;
    evidenceRevision: string;
  },
): boolean {
  return (
    binding.runId === expected.runId
    && binding.reportRevision === expected.reportRevision
    && binding.language === expected.language
    && binding.scriptDigest === expected.scriptDigest
    && binding.evidenceRevision === expected.evidenceRevision
    && (binding.outcome === 'pass')
  );
}

export function reportRevisionFrom(question: string, evidence: readonly ComparativeEvidenceRecord[], script: string): string {
  return `rev-${sha256Hex(`${question}|${evidenceRevisionDigest(evidence)}|${scriptDigest(script)}`).slice(0, 12)}`;
}
