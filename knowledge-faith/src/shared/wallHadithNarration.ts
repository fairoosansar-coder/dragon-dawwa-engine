import { splitArabicHadith, splitTranslationHadith } from './hadithSegmentation.ts';
import type { Lang } from './sources.ts';

/** One expressive narrator for Faith Wall Arabic. Speeds are applied by the player. */
export const WALL_HADITH_ARABIC_VOICE = 'bPMKpgEe88vKSwusXTMU';
export const WALL_HADITH_ARABIC_MODEL = 'eleven_v4';
export const WALL_HADITH_NARRATION_REVISION = 'wall-hadith-ar-dialogue-v1';
// Leave room for delivery cues within the provider's recommended 2,000 characters.
export const WALL_HADITH_PASSAGE_LIMIT = 1700;

/** Keep the narration and its commentary together when they fit. */
export function splitWallHadithPassages(text: string): string[] {
  let rest = text.replace(/\r\n?/g, '\n').trim();
  const passages: string[] = [];
  while (rest.length > WALL_HADITH_PASSAGE_LIMIT) {
    const window = rest.slice(0, WALL_HADITH_PASSAGE_LIMIT);
    const boundaries = [/\n+/g, /[.!؟؛۔»]\s+/gu, /\s+/gu];
    let cut = WALL_HADITH_PASSAGE_LIMIT;
    for (const boundary of boundaries) {
      const last = Array.from(window.matchAll(boundary)).at(-1);
      if (last && last.index + last[0].length >= WALL_HADITH_PASSAGE_LIMIT / 2) {
        cut = last.index + last[0].length;
        break;
      }
    }
    passages.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trimStart();
  }
  if (rest) passages.push(rest);
  return passages;
}

/** A shared record may have a standalone introduction before the report and commentary. */
export function wallReportParagraph(text: string, skipIntroduction: boolean): string {
  const [first = '', following] = text.trim().split(/\r?\n(?:[ \t]*\r?\n)+/u, 2);
  return skipIntroduction && following && /[:：]$/u.test(first.trimEnd()) ? following.trim() : first.trim();
}

/** Multiple quotations or trailing text stay with their original context. */
export function wallReportQuotation(report: string): string | undefined {
  const match = /^(?:[^«“"]{1,400}[:：]\s*)?(?:«([^»«]+)»|“([^”“]+)”|"([^"]+)")[.!؟۔]?\s*$/su.exec(report);
  return match?.[1] ?? match?.[2] ?? match?.[3];
}

export function wallEncyclopediaMatn(arabic: string, translation: string, lang: Lang) {
  const arReport = wallReportParagraph(arabic, false);
  const trReport = wallReportParagraph(translation, true);
  return {
    arabic: wallReportQuotation(arReport) ?? splitArabicHadith(arReport).matn,
    translation: wallReportQuotation(trReport) ?? splitTranslationHadith(trReport, lang).matn,
  };
}

const CUE = /^\[(thoughtful|short pause|calm|informative)\]/i;

/** Only the synthesis payload receives cues. Keep source spelling, punctuation and tashkeel. */
export function prepareWallHadithDialogue(passage: string): string {
  const text = passage.replace(/\[([A-Za-z][A-Za-z -]*)\]/g, (tag: string) =>
    CUE.test(tag) ? tag : '',
  ).trim();
  let added = 0;
  const sections = text.split(/\n+/).map(line => line.trim()).filter(Boolean);
  return sections.map((section, index) => {
    if (CUE.test(section) || added >= 12) return section;
    // Use an unvowelled copy only for choosing delivery.
    const opening = section.normalize('NFD').replace(/\p{M}/gu, '');
    let cue = '[calm]';
    if (/^فيه دليل/u.test(opening)) cue = '[informative]';
    else if (/^قال\s+/u.test(opening) || index === 0) cue = '[thoughtful]';
    else if (index === 1) cue = '[short pause]';
    added++;
    return cue + ' ' + section;
  }).join('\n');
}
