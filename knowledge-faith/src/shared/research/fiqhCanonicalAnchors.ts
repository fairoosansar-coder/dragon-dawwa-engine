/**
 * Deterministic Fiqh concept + canonical-anchor expansion before catalogue retrieval.
 * Used when local keyword hits are empty (e.g. Tamil house-on-fire / adhan asks) so
 * Stage-1/2 still open Q 2:195 / 4:29, Bukhari 668, Abi Dawud 551 and synthesize
 * a Hifz al-Nafs / Darurah verdict instead of aborting to an empty desk.
 */

export interface FiqhAyahAnchor {
  surah: number;
  ayah: number;
  label: string;
}

export interface FiqhHadithAnchor {
  collection: string;
  number: string;
  label: string;
  /** Catalogue / Dorar search seeds (Arabic + English). */
  searchSeeds: readonly string[];
}

export interface FiqhCanonicalMatch {
  id: 'hifz-al-nafs-emergency' | 'darurah-jamaah-excuse';
  concepts: readonly string[];
  ayahs: readonly FiqhAyahAnchor[];
  hadiths: readonly FiqhHadithAnchor[];
  keywordsEn: readonly string[];
  keywordsTa: readonly string[];
  keywordsSi: readonly string[];
  thematicPhrases: readonly string[];
  arabicRoots: readonly string[];
  /** Grounded synthesis hint — never a fabricated citation. */
  verdictHint: string;
}

const HIFZ_AL_NAFS_EMERGENCY: FiqhCanonicalMatch = {
  id: 'hifz-al-nafs-emergency',
  concepts: [
    'Maqasid al-Shariah',
    'Hifz al-Nafs',
    "A'dhar Tark al-Jama'ah",
    'Darurah',
  ],
  ayahs: [
    { surah: 2, ayah: 195, label: 'Q 2:195' },
    { surah: 4, ayah: 29, label: 'Q 4:29' },
  ],
  hadiths: [
    {
      collection: 'Sahih al-Bukhari',
      number: '668',
      label: 'Bukhari 668',
      searchSeeds: [
        'bukhari 668',
        'fear prayer congregation',
        'excuse leaving jamaah',
        'عذر ترك الجماعة',
        'خوف الصلاة',
      ],
    },
    {
      collection: 'Sunan Abi Dawud',
      number: '551',
      label: 'Abi Dawud 551',
      searchSeeds: [
        'abi dawud 551',
        'abu dawud 551',
        'excuse congregation rain fear',
        'عذر الجماعة',
        'من سمع النداء',
      ],
    },
  ],
  keywordsEn: [
    'save life',
    'necessity',
    'emergency',
    'darurah',
    'hifz al-nafs',
    'excuse congregation',
    'house fire',
    'adhan',
    'mosque',
  ],
  keywordsTa: [
    'உயிர் காப்பாற்று',
    'அவசரம்',
    'தருரா',
    'அதான்',
    'பள்ளிவாசல்',
    'நெருப்பு',
  ],
  keywordsSi: [
    'ජීවිතය රැකගන්න',
    'හදිසි',
    'දරූරා',
    'අදාන්',
    'පල්ලිය',
    'ගින්න',
  ],
  thematicPhrases: [
    'hifz al-nafs save life before prayer',
    'darurah house on fire adhan',
    "a'dhar tark al-jama'ah fear excuse",
    'do not throw yourselves into destruction 2:195',
    'do not kill yourselves 4:29',
  ],
  arabicRoots: [
    'حفظ النفس',
    'ضرورة',
    'عذر ترك الجماعة',
    'لا تلقوا بأيديكم إلى التهلكة',
    'ولا تقتلوا أنفسكم',
  ],
  verdictHint:
    'Classical Fiqh / Maqasid: Hifz al-Nafs and Darurah — preserve life first when a house is on fire even if the adhan calls; congregation admits excuses of fear/harm (A\'dhar Tark al-Jama\'ah). Ground in opened Q 2:195 / 4:29 and preferred Hadith anchors Bukhari 668 / Abi Dawud 551 when retrieved; never invent matn or grades.',
};

/**
 * Literal worldly emergency / life-risk (not afterlife “burn in hell”).
 * Prefer concrete scene words (house fire, drowning, collapse) over bare “burn”.
 * Tamil/Sinhala tokens use Unicode-aware edges — JS `\b` is ASCII-only and misses `தீ `.
 */
const LITERAL_EMERGENCY_RE =
  /(?:^|[^\p{L}\p{N}_])(?:house\s+on\s+fire|on\s+fire|building\s+(?:on\s+)?fire|fire\s+in\s+(?:the\s+)?(?:house|home|building)|blaze|conflagration|drowning|earthquake|collapse|accident|ambulance|bleeding|heart\s+attack|emergency|danger(?:ous)?|life[-\s]?threat(?:ening)?|save\s+(?:a\s+|his\s+|her\s+|their\s+)?life|lives?\s+first|hifz\s*al[-\s]?nafs|darurah|darura)(?=$|[^\p{L}\p{N}_])|حريق|تهلكة|ضرورة|حفظ\s*النفس|நெருப்பு|(?:^|[^\p{L}\p{N}_])தீ(?=$|[^\p{L}\p{N}_])|உயிர்\s*காப்பாற்று|அவசரம்|தருரா|ගින්න|ජීවිතය\s*රැක|හදිසි|දරූරා/iu;

/** Afterlife / eschatology fire — must NOT trigger house-fire Darurah expansion. */
const AFTERLIFE_FIRE_RE =
  /(?:^|[^\p{L}\p{N}_])(?:hell|jahannam|hereafter|afterlife|akhira|akhirah|burn\s+in\s+hell|hellfire|fire\s+of\s+hell|brimstone)(?=$|[^\p{L}\p{N}_])|جهنم|نار\s*جهنم|நரகம்|ஜஹன்னம்|නිරය/iu;

/** Prayer / adhan / mosque / congregation cues. */
const PRAYER_CALL_RE =
  /\b(?:adhan|azan|athan|mosque|masjid|jama(?:\'|`)ah|jamaah|congregation|salah|salat|prayer|mosque\s+call|call(?:ing)?\s+to\s+(?:prayer|mosque))\b|أذان|مسجد|جماعة|صلاة|அதான்|ஆதான்|பள்ளிவாசல்|தொழுகை|ஜமாஅத்|අදාන්|අසාන්|පල්ලිය|නමස්කාර/i;

/** Priority / first-action cues. */
const PRIORITY_RE =
  /\b(?:1st|first|priority|before|which\s+first|what\s+(?:will|should|does)\s+(?:he|she|they|a\s+muslim)\s+(?:do|thing)|should\s+(?:he|she|they)\s+(?:do|save)|go\s+to\s+(?:the\s+)?mosque)\b|முதல்|முதலாவது|என்ன\s+செய்|පළමු|කලින්/i;

function normalizeQuestion(question: string): string {
  return question.replace(/\s+/g, ' ').trim();
}

/**
 * Detect Fiqh scenarios that need canonical Maqasid / Darurah anchors before retrieval.
 * House-on-fire + adhan is the primary live failure case. Requires a *literal* emergency —
 * eschatological “burn in hell if I miss prayer” must not match.
 */
export function matchFiqhCanonicalAnchors(question: string): FiqhCanonicalMatch | null {
  const q = normalizeQuestion(question);
  if (q.length < 8) return null;
  if (AFTERLIFE_FIRE_RE.test(q) && !LITERAL_EMERGENCY_RE.test(q)) return null;
  const emergency = LITERAL_EMERGENCY_RE.test(q);
  if (!emergency) return null;
  const prayer = PRAYER_CALL_RE.test(q);
  const priority = PRIORITY_RE.test(q);
  if (prayer || priority) return HIFZ_AL_NAFS_EMERGENCY;
  if (/\b(?:muslim|islam|fiqh|shariah|sharia|adhan|mosque)\b|முஸ்லிம்|ඉස්ලාම්|அதான்|பள்ளிவாசல்/i.test(q)) {
    return HIFZ_AL_NAFS_EMERGENCY;
  }
  return null;
}

/** Search phrases for HadeethEnc / Dorar / Turath / Parallel — prefer EN+AR for catalogues. */
export function fiqhAnchorSearchQueries(match: FiqhCanonicalMatch, limit = 10): string[] {
  // Reserve early slots for both hadith anchors + an Arabic root before thematic EN fills the budget.
  const hadithSeeds = match.hadiths.flatMap(h => h.searchSeeds.slice(0, 2));
  const seeds = [
    ...hadithSeeds,
    ...match.arabicRoots.slice(0, 2),
    ...match.thematicPhrases,
    ...match.arabicRoots.slice(2),
    ...match.keywordsEn,
    ...match.hadiths.flatMap(h => h.searchSeeds.slice(2)),
  ];
  return [...new Set(seeds.map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean))].slice(0, limit);
}

/** Ayah refs for QuranEnc / AlQuran opens. */
export function fiqhAnchorAyahRefs(match: FiqhCanonicalMatch): { surah: number; ayah: number }[] {
  return match.ayahs.map(({ surah, ayah }) => ({ surah, ayah }));
}

/** Evidence lines injected into the 7-agent packet when live connectors are empty. */
export function formatFiqhAnchorEvidenceLines(match: FiqhCanonicalMatch): string[] {
  const lines = [
    '— Canonical Fiqh anchors (deterministic concept expansion; cite only after open) —',
    `Concepts: ${match.concepts.join(' · ')}`,
    `Verdict grounding: ${match.verdictHint}`,
    `Qur’an targets: ${match.ayahs.map(a => a.label).join(', ')}`,
    `Hadith retrieval targets: ${match.hadiths.map(h => h.label).join(', ')} (open via Dorar/HadeethEnc; never invent matn)`,
  ];
  for (const h of match.hadiths) {
    lines.push(`  · Prefer search: ${h.searchSeeds.slice(0, 3).join(' | ')}`);
  }
  return lines;
}

/** Supporting-sources UI rows when no passage was kept but anchors were expanded. */
export function fiqhAnchorSourceSummaries(match: FiqhCanonicalMatch): { locator: string; detail: string }[] {
  return [
    ...match.ayahs.map(a => ({
      locator: a.label,
      detail: `${match.concepts[0] ?? 'Fiqh'} · Qur’an open target for ${match.id}`,
    })),
    ...match.hadiths.map(h => ({
      locator: h.label,
      detail: `${h.collection} · preferred retrieval target (open before citing)`,
    })),
  ];
}

/** True when passage text overlaps concept keywords (EN/AR), not only seeker-script tokens. */
export function passageMatchesFiqhConcepts(match: FiqhCanonicalMatch, passageText: string): boolean {
  const hay = passageText.toLocaleLowerCase('en');
  // Distinct needles only — `necessity` in keywordsEn must not double-count as two hits.
  const needles = [...new Set([
    ...match.keywordsEn,
    ...match.arabicRoots,
    'destruction',
    'kill yourselves',
    'do not throw',
    'excuse leaving',
    'excuse congregation',
    'fear excuse',
    'congregation',
    'jamaah',
    'jama\'ah',
    'darurah',
    'hifz al-nafs',
    'حفظ النفس',
  ].map(n => n.toLocaleLowerCase('en').trim()).filter(n => n.length >= 4))];
  let hits = 0;
  for (const n of needles) {
    if (hay.includes(n)) hits += 1;
    if (hits >= 2) return true;
  }
  return hits >= 1 && /2\s*:\s*195|4\s*:\s*29|bukhari\s*668|dawud\s*551|تهلكة|أنفسكم/i.test(passageText);
}
