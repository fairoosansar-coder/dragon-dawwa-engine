import type { Lang } from '../sources.ts';
import type { SevenAgentResearchDossier, RoundtableTurn } from '../sevenAgentTypes.ts';

/**
 * Body prose only — never host-open roundtable intros.
 * Language-aware host templates inject ta/si script even when Claude/Gemini bodies stayed English.
 */
export function dossierBodyProseSample(dossier: SevenAgentResearchDossier): string {
  const bayan = dossier.islamicBayan;
  return [
    dossier.verdictHeadline,
    dossier.executiveSummary,
    dossier.verdictClassification,
    bayan?.openingInvocation ?? '',
    bayan?.quranicPropheticAnchor ?? '',
    bayan?.fiqhHikmah ?? '',
    bayan?.modernForesightNaseehah ?? '',
    ...(Array.isArray(dossier.agents) ? dossier.agents : []).flatMap(a => [
      a.executiveHeadline ?? '',
      a.summary,
      a.detailedAnalysis ?? '',
      ...(a.keyPoints ?? []),
    ]),
    dossier.scienceForesight?.headline ?? '',
    dossier.scienceForesight?.summary ?? '',
    ...(dossier.scienceForesight?.empiricalPillars ?? []).flatMap(p => [
      p.domain,
      p.finding,
      p.oneStepAheadNote,
    ]),
    // Skip turn[0] host open (always language-aware templates).
    ...(Array.isArray(dossier.roundtableTurns) ? dossier.roundtableTurns : []).slice(1).map(t => t.text),
  ].join(' ');
}

export function bodyLacksTargetScript(body: string, requestedLang: Lang): boolean {
  if (requestedLang === 'ta') {
    return !/[\u0B80-\u0BFF]/.test(body) && /[A-Za-z]{12,}/.test(body);
  }
  if (requestedLang === 'si') {
    return !/[\u0D80-\u0DFF]/.test(body) && /[A-Za-z]{12,}/.test(body);
  }
  return false;
}

export function bodyLooksMixedEnglish(body: string, requestedLang: Lang): boolean {
  const latinChars = (body.match(/[A-Za-z]/g) ?? []).length;
  const scriptRe = requestedLang === 'ta' ? /[\u0B80-\u0BFF]/g : /[\u0D80-\u0DFF]/g;
  const scriptChars = (body.match(scriptRe) ?? []).length;
  // Substantial Latin prose with little target script → still needs localization.
  return latinChars >= 120 && scriptChars < Math.max(40, latinChars * 0.25);
}

/** True when a board is still English prose despite a non-English request (fallback / failed synthesis). */
export function dossierNeedsLocalization(
  dossier: SevenAgentResearchDossier,
  requestedLang: Lang,
): boolean {
  if (requestedLang === 'en') return false;
  if (dossier.lang === 'en') return true;
  const body = dossierBodyProseSample(dossier);
  if (
    /AWAITING LIVE SYNTHESIS|board is prepared for|Retry when the live synthesis|executive verdict is unavailable until live|Opened sources were found for|Classical fiqh rulings are not asserted|Modern Science foresight is deferred|We report only the opened Hadith|Please review the opened passages below/i.test(
      body,
    )
  ) {
    return true;
  }
  if (bodyLacksTargetScript(body, requestedLang)) return true;
  if (bodyLooksMixedEnglish(body, requestedLang)) return true;
  return false;
}

/**
 * Skip paid /bayan-mix and /studio-mix when the body is not in the mix language.
 * Uses script in the prose, not dossier.lang vs UI lang (those can disagree).
 * English mix of English fallback is allowed; ta/si mix of Latin-only body is not.
 */
export function shouldSkipPaidStudioMix(
  dossier: SevenAgentResearchDossier,
  mixLang: Lang,
): boolean {
  if (mixLang === 'en') return false;
  const body = dossierBodyProseSample(dossier);
  return bodyLacksTargetScript(body, mixLang) || bodyLooksMixedEnglish(body, mixLang);
}

export function roundtableBodyNeedsNativeComposition(
  turns: readonly RoundtableTurn[],
  language: Lang,
): boolean {
  if (language === 'en' || turns.length === 0) return false;
  const body = turns.slice(1).map(t => t.text).join(' ');
  if (
    /Today's 7-Agent|We ground this in|Classical schools read|Assalamu Alaikum\. Today's|Assalamu Alaikum\. Opened sources were found|executive verdict is unavailable until live|Classical fiqh rulings are not asserted|Modern Science foresight is deferred|We report only the opened Hadith|Please review the opened passages below/i.test(
      body,
    )
  ) {
    return true;
  }
  if (bodyLacksTargetScript(body, language)) return true;
  if (bodyLooksMixedEnglish(body, language)) return true;
  return false;
}
