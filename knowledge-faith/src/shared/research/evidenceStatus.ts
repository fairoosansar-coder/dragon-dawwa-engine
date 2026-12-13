/**
 * Evidence-status labels replace unsupported confidence percentages.
 * Never convert a legacy confidence % into "verified".
 * Verified requires affirmative matched evidence — not a model label alone.
 */

import type { Lang } from '../sources.ts';
import type { NamedReferenceStatusKind } from './namedReferenceStatus.ts';

/** Local mirror of dossier synthesis status — avoids circular import with sevenAgentTypes. */
type SynthesisStatusMirror =
  | 'sources_only'
  | 'live_synthesis'
  | 'authored'
  | 'unavailable'
  | string
  | null
  | undefined;

/** Reader-facing evidence status (EN/TA/SI labels). */
export type EvidenceStatus =
  | 'verified'
  | 'corroborated'
  | 'partial'
  | 'ambiguous'
  | 'unavailable'
  | 'invalid'
  | 'legacy_unlabeled';

export function evidenceStatusLabel(status: EvidenceStatus, lang: Lang = 'en'): string {
  if (lang === 'ta') {
    const ta: Record<EvidenceStatus, string> = {
      verified: 'சரிபார்க்கப்பட்ட சான்று',
      corroborated: 'உறுதிப்படுத்தப்பட்ட சான்று',
      partial: 'பகுதி சான்று',
      ambiguous: 'தெளிவற்ற சான்று',
      unavailable: 'சான்று கிடைக்கவில்லை',
      invalid: 'செல்லாத மேற்கோள்',
      legacy_unlabeled: 'மரபு நிலை · சரிபார்ப்பு இல்லை',
    };
    return ta[status];
  }
  if (lang === 'si') {
    const si: Record<EvidenceStatus, string> = {
      verified: 'සත්‍යාපිත සාක්ෂි',
      corroborated: 'තහවුරු කළ සාක්ෂි',
      partial: 'අර්ධ සාක්ෂි',
      ambiguous: 'අපැහැදිලි සාක්ෂි',
      unavailable: 'සාක්ෂි නොමැත',
      invalid: 'අවලංගු උපුටා දැක්වීම',
      legacy_unlabeled: 'පැරණි තත්ත්වය · සත්‍යාපනය නැත',
    };
    return si[status];
  }
  const en: Record<EvidenceStatus, string> = {
    verified: 'Verified evidence',
    corroborated: 'Corroborated evidence',
    partial: 'Partial evidence',
    ambiguous: 'Ambiguous evidence',
    unavailable: 'Evidence unavailable',
    invalid: 'Invalid reference',
    legacy_unlabeled: 'Legacy · not verified',
  };
  return en[status];
}

function canClaimVerified(input: {
  hasOpenedEvidence?: boolean;
  hasMatchedEvidence?: boolean;
  matchedEvidenceCount?: number;
  namedStatuses?: ReadonlyArray<{ status: NamedReferenceStatusKind }> | null;
  hasCorroboration?: boolean;
}): boolean {
  const named = input.namedStatuses ?? [];
  const namedAllVerified = named.length > 0 && named.every(s => s.status === 'verified');
  const matched =
    input.hasMatchedEvidence === true
    || namedAllVerified;
  if (!matched) return false;
  if (input.hasOpenedEvidence === false) return false;
  // One matched passage alone cannot verify the whole dossier.
  const count = input.matchedEvidenceCount
    ?? (namedAllVerified ? named.length : matched ? 1 : 0);
  if (count < 2 && input.hasCorroboration !== true) return false;
  return true;
}

/**
 * Derive evidence status from synthesis + named-ref audit.
 * A legacy confidenceScore alone MUST NOT become "verified".
 * Model explicit='verified' requires affirmative matched evidence.
 */
export function deriveEvidenceStatus(input: {
  synthesisStatus?: SynthesisStatusMirror;
  namedStatuses?: ReadonlyArray<{ status: NamedReferenceStatusKind }> | null;
  /** Explicit status from live synthesis (preferred). */
  explicit?: EvidenceStatus | null;
  /** True when opened passages / primary packet confirm the claim. */
  hasOpenedEvidence?: boolean;
  /** True when multiple independent opened sources agree. */
  hasCorroboration?: boolean;
  /** True when at least one opened record affirmatively matches the claim/refs. */
  hasMatchedEvidence?: boolean;
  /** Count of affirmatively matched opened records (1 alone cannot verify). */
  matchedEvidenceCount?: number;
  /** Legacy dossiers that only have a confidence % and no evidenceStatus. */
  hasLegacyConfidencePercent?: boolean;
}): EvidenceStatus {
  const named = input.namedStatuses ?? [];
  // Named-ref audit always wins over a model "verified" claim.
  if (named.some(s => s.status === 'invalid')) return 'invalid';
  if (
    input.synthesisStatus === 'sources_only'
    || input.synthesisStatus === 'unavailable'
  ) {
    return 'unavailable';
  }
  if (named.some(s => s.status === 'ambiguous')) return 'ambiguous';
  if (named.some(s => s.status === 'unavailable') && input.hasOpenedEvidence === false) {
    return 'unavailable';
  }

  const verifiedOk = canClaimVerified(input);

  if (input.explicit) {
    if (input.explicit === 'verified' || input.explicit === 'corroborated') {
      if (!verifiedOk) {
        if (input.hasOpenedEvidence === true || input.hasMatchedEvidence === true) {
          return input.hasCorroboration ? 'corroborated' : 'partial';
        }
        if (input.hasOpenedEvidence === false) return 'partial';
        return 'partial';
      }
      return input.hasCorroboration || (input.matchedEvidenceCount ?? 0) >= 2 || named.length >= 2
        ? (input.explicit === 'corroborated' || input.hasCorroboration ? 'corroborated' : 'verified')
        : 'verified';
    }
    return input.explicit;
  }

  if (verifiedOk && named.length > 0 && named.every(s => s.status === 'verified')) {
    return input.hasCorroboration || named.length >= 2 ? 'corroborated' : 'verified';
  }
  // Passage count alone is not corroboration — require an explicit agreement signal
  // plus affirmative matched evidence before claiming "corroborated".
  if (input.hasOpenedEvidence && input.hasCorroboration && verifiedOk) return 'corroborated';
  if (input.hasOpenedEvidence) return 'partial';
  if (input.hasLegacyConfidencePercent) return 'legacy_unlabeled';
  if (input.synthesisStatus === 'authored' || input.synthesisStatus === 'live_synthesis') {
    return 'partial';
  }
  return 'unavailable';
}

/** Agent card label: prefer evidenceStatus; never show a naked invented %. */
export function formatAgentEvidenceLabel(
  agent: {
    evidenceStatus?: EvidenceStatus | null;
    confidenceScore?: string | number | null;
  },
  lang: Lang = 'en',
): string {
  if (agent.evidenceStatus) return evidenceStatusLabel(agent.evidenceStatus, lang);
  const raw = String(agent.confidenceScore ?? '').trim();
  if (!raw || raw === '—') return evidenceStatusLabel('unavailable', lang);
  // Legacy % strings → explicit non-verified label (do not map to verified).
  if (/%/.test(raw) || Number.isFinite(Number(raw.replace(/%/g, '').trim()))) {
    return evidenceStatusLabel('legacy_unlabeled', lang);
  }
  return raw;
}

/** Dossier badge label for the Hikmah header. */
export function formatDossierEvidenceLabel(
  dossier: {
    evidenceStatus?: EvidenceStatus | null;
    confidenceScore?: number | null;
    status?: SynthesisStatusMirror;
    namedReferenceStatuses?: ReadonlyArray<{ status: NamedReferenceStatusKind }> | null;
  },
  lang: Lang = 'en',
): string | null {
  if (dossier.status === 'sources_only' || dossier.status === 'unavailable') {
    return evidenceStatusLabel('unavailable', lang);
  }
  // Prefer the stored dossier status, but never leave a stored "verified" that
  // contradicts invalid named refs. Re-check verified claims that lack any
  // named verification trail when only a legacy % is present.
  if (dossier.evidenceStatus) {
    if (dossier.namedReferenceStatuses?.some(s => s.status === 'invalid')) {
      return evidenceStatusLabel('invalid', lang);
    }
    if (
      (dossier.evidenceStatus === 'verified' || dossier.evidenceStatus === 'corroborated')
      && dossier.namedReferenceStatuses?.length
      && !dossier.namedReferenceStatuses.every(s => s.status === 'verified')
    ) {
      return evidenceStatusLabel('partial', lang);
    }
    return evidenceStatusLabel(dossier.evidenceStatus, lang);
  }
  const status = deriveEvidenceStatus({
    explicit: dossier.evidenceStatus,
    synthesisStatus: dossier.status,
    namedStatuses: dossier.namedReferenceStatuses,
    hasLegacyConfidencePercent: dossier.confidenceScore != null && !dossier.evidenceStatus,
  });
  return evidenceStatusLabel(status, lang);
}
