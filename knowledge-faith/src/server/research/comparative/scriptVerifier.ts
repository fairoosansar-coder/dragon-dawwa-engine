/**
 * Role 7 — Independent Automated Verifier.
 * Runs separately from Role 6 (editor). Direct access to source records only.
 * Never relies on the writer's self-assessment. A verifier outage never produces a pass.
 */

import {
  CENTRAL_CLAIM_FRAGMENT_CHARS,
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
  // EN + TA + SI host/editor framing (do not treat greetings as unsupported central claims).
  return /comparative research desk|opened sources only|opened primary sources|script check|automated repair|personal playback|view sources|ai research|endorsement|assalamu alaikum|each tradition is presented|full citations stay|islamic perspective is stated|^\s*question:|அஸ்ஸலாமு அலைக்கும்|திறந்த மூலங்களை|ஒப்பீட்டு ஆய்வில்|கேள்வி:|அஸ்ஸலாமு|අස්සලාමු අලයිකුම්|විවෘත කළ මූලාශ්‍ර|සංසන්දනාත්මක|ප්‍රශ්නය:/i.test(
    text,
  );
}

/** Host/editor framing lines are never material assertions, in any language. */
function isFramingSpokenLine(line: SpokenLineForCheck): boolean {
  return line.id === 'line:host' || line.id === 'line:editor' || isBoilerplateSpeech(line.text);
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
      abstained: false,
      centralComparisonSupported: false,
    };
  }

  const byId = new Map(input.evidence.map(r => [r.id, r]));
  const failedClaims: string[] = [];
  const peripheralUnsupported: string[] = [];
  let centralOk = true;
  let abstain = false;

  for (const record of input.evidence) {
    if (!validateReference(record)) {
      failedClaims.push(`bad_ref:${record.id}`);
    }
  }

  for (const claim of input.claims) {
    const passages = claim.evidenceIds.map(id => byId.get(id)).filter(Boolean) as ComparativeEvidenceRecord[];
    if (!passages.length) {
      failedClaims.push(claim.claimId);
      if (claim.tradition === 'comparative') centralOk = false;
      continue;
    }
    const combined = passages
      .map(p => `${p.permittedExcerpt} ${p.translationText ?? ''} ${p.originalText ?? ''}`)
      .join(' ');
    // Comparative claims are grounded concatenations of short per-tradition fragments
    // (see CENTRAL_CLAIM_FRAGMENT_CHARS). Check each linked passage on its own — do not
    // require a contiguous join inside `combined` (original-language text interleaves).
    const supported =
      claim.tradition === 'comparative'
        ? passages.length >= 2
          && passages.every(p => {
            const frag = normalize(p.permittedExcerpt).slice(0, CENTRAL_CLAIM_FRAGMENT_CHARS);
            if (frag.length < 8) return false;
            const ct = normalize(claim.claimText);
            const loc = normalize(p.locator).split(' ').slice(0, 3).join(' ');
            // Fragment or locator must appear in claimText (claimText is built from these slices).
            return ct.includes(frag) || (Boolean(loc) && ct.includes(loc));
          })
        : passages.some(p =>
            excerptSupports(claim.claimText, `${p.permittedExcerpt} ${p.translationText ?? ''} ${p.originalText ?? ''}`),
          );
    if (!supported) {
      if (claim.support === 'abstain' || claim.support === 'insufficient') {
        abstain = true;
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
    const evidenceIds = linkedClaims.length
      ? linkedClaims.flatMap(c => c.evidenceIds)
      : input.evidence.map(e => e.id);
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

  // Prefer one automatic repair of peripheral unsupported claims before failing/abstaining.
  if (centralOk && peripheralUnsupported.length && !input.repairedOnce) {
    const drop = new Set(peripheralUnsupported);
    // Keep framing lines with empty claimIds — [].every(...) is vacuously true and must not drop them.
    const keptLines = input.spokenLines.filter(
      line => line.claimIds.length === 0 || !line.claimIds.every(id => drop.has(id)),
    );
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
