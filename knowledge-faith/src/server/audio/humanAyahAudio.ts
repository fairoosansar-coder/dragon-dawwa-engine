/**
 * Rights-cleared human mushaf recitation for exact Qur’an ayah matches.
 * Uses local quran-en.json for Arabic matching + cdn.islamic.network Alafasy MP3s.
 * Never sends Qur’an Arabic to seat/narrator TTS.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { recitationUrl } from '../../shared/sources.ts';
import {
  classifyArabicSpeechKind,
  extractSurahAyahRefs,
  normalizeArabicForMatch,
  type ArabicSpeechKind,
} from '../../shared/research/arabicSpeechKind.ts';

export const STUDIO_QURAN_RECITER_ID = 'ar.alafasy' as const;
export const STUDIO_QURAN_RECITER_NAME = 'Mishary Rashid Alafasy';

export interface AyahHint {
  surah: number;
  ayah: number;
  arabic?: string | null;
  locator?: string | null;
}

export interface HumanAyahMatch {
  surah: number;
  ayah: number;
  /** Global 1-based ayah number for cdn.islamic.network. */
  globalAyahNumber: number;
  arabic: string;
  reciterId: typeof STUDIO_QURAN_RECITER_ID;
  reciterName: typeof STUDIO_QURAN_RECITER_NAME;
  audioUrl: string;
  matchMode: 'exact_text' | 'locator_ref';
}

export interface HumanAyahClip {
  audioBase64: string;
  mimeType: string;
  provider: 'human_reciter';
  modelId: typeof STUDIO_QURAN_RECITER_ID;
  voiceId: typeof STUDIO_QURAN_RECITER_ID;
  match: HumanAyahMatch;
}

type QuranEnJson = {
  surahs: Array<{
    id: number;
    v: Array<[string, string] | string[]>;
  }>;
};

type AyahCorpusRow = {
  surah: number;
  ayah: number;
  globalAyahNumber: number;
  arabic: string;
  normalized: string;
};

let cachedCorpus: AyahCorpusRow[] | null = null;

function resolveQuranEnPath(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(here, '../../../public/data/quran-en.json');
}

function loadCorpus(): AyahCorpusRow[] {
  if (cachedCorpus) return cachedCorpus;
  const raw = JSON.parse(readFileSync(resolveQuranEnPath(), 'utf8')) as QuranEnJson;
  const rows: AyahCorpusRow[] = [];
  let global = 0;
  for (const surah of raw.surahs || []) {
    const sid = Number(surah.id);
    const verses = Array.isArray(surah.v) ? surah.v : [];
    for (let i = 0; i < verses.length; i += 1) {
      global += 1;
      const arabic = String(verses[i]?.[0] || '');
      if (!arabic) continue;
      rows.push({
        surah: sid,
        ayah: i + 1,
        globalAyahNumber: global,
        arabic,
        normalized: normalizeArabicForMatch(arabic),
      });
    }
  }
  cachedCorpus = rows;
  return rows;
}

function toMatch(
  row: { surah: number; ayah: number; globalAyahNumber: number; arabic: string },
  matchMode: HumanAyahMatch['matchMode'],
): HumanAyahMatch {
  return {
    surah: row.surah,
    ayah: row.ayah,
    globalAyahNumber: row.globalAyahNumber,
    arabic: row.arabic,
    reciterId: STUDIO_QURAN_RECITER_ID,
    reciterName: STUDIO_QURAN_RECITER_NAME,
    audioUrl: recitationUrl(STUDIO_QURAN_RECITER_ID, row.globalAyahNumber),
    matchMode,
  };
}

/**
 * Prefer exact Arabic text match; else a single Surah:Ayah hint whose stored
 * Arabic also matches (or hint-only when the span is a near-exact fragment).
 */
export function matchHumanAyah(input: {
  arabicText: string;
  surroundingText?: string;
  hints?: readonly AyahHint[] | null;
}): HumanAyahMatch | null {
  const kind: ArabicSpeechKind = classifyArabicSpeechKind({
    arabicText: input.arabicText,
    surroundingText: input.surroundingText,
  });
  // Hadith / du‘ā Arabic must never take the mushaf reciter path.
  if (kind === 'hadith_or_dua') return null;

  const corpus = loadCorpus();
  const needle = normalizeArabicForMatch(input.arabicText);
  if (needle.length < 12) return null;

  // Exact (or near-exact) Uthmani match → rights-cleared human ayah, even when
  // the surrounding prose omitted an explicit Surah:Ayah locator.
  const exact = corpus.find(row => row.normalized === needle);
  if (exact) return toMatch(exact, 'exact_text');

  const contained = corpus.find(
    row =>
      row.normalized.length >= 12
      && (row.normalized.includes(needle) || needle.includes(row.normalized)),
  );
  if (contained && Math.abs(contained.normalized.length - needle.length) <= 24) {
    return toMatch(contained, 'exact_text');
  }

  // Locator hints only when context looks Qur’anic (or prose awaiting a hint).
  if (kind !== 'quran' && kind !== 'prose_arabic') return null;
  const refs = [
    ...(input.hints || []).map(h => ({ surah: h.surah, ayah: h.ayah })),
    ...extractSurahAyahRefs(input.surroundingText || ''),
  ];
  for (const ref of refs) {
    const row = corpus.find(r => r.surah === ref.surah && r.ayah === ref.ayah);
    if (!row) continue;
    if (
      !needle
      || row.normalized === needle
      || row.normalized.includes(needle)
      || needle.includes(row.normalized)
    ) {
      return toMatch(row, 'locator_ref');
    }
  }
  return null;
}

async function fetchMp3AsBase64(url: string, signal?: AbortSignal): Promise<string | null> {
  try {
    const res = await fetch(url, {
      signal: signal ?? AbortSignal.timeout(20_000),
      headers: { Accept: 'audio/mpeg,audio/*;q=0.9,*/*;q=0.8' },
    });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 1024) return null;
    return buf.toString('base64');
  } catch {
    return null;
  }
}

/**
 * Resolve rights-cleared human ayah audio when an exact match exists.
 * Returns null when no match / fetch fails — callers must use ar-XA, never seat TTS.
 */
export async function resolveHumanAyahClip(input: {
  arabicText: string;
  surroundingText?: string;
  hints?: readonly AyahHint[] | null;
  signal?: AbortSignal;
}): Promise<HumanAyahClip | null> {
  const match = matchHumanAyah(input);
  if (!match) return null;
  const audioBase64 = await fetchMp3AsBase64(match.audioUrl, input.signal);
  if (!audioBase64) return null;
  return {
    audioBase64,
    mimeType: 'audio/mpeg',
    provider: 'human_reciter',
    modelId: STUDIO_QURAN_RECITER_ID,
    voiceId: STUDIO_QURAN_RECITER_ID,
    match,
  };
}

/** Build ayah hints from dossier retrieved passages (Surah:Ayah + Arabic). */
export function ayahHintsFromPassages(
  passages: ReadonlyArray<{ locator?: string | null; arabic?: string | null }> | null | undefined,
): AyahHint[] {
  const out: AyahHint[] = [];
  for (const passage of passages || []) {
    const refs = extractSurahAyahRefs(String(passage.locator || ''));
    for (const ref of refs) {
      out.push({
        surah: ref.surah,
        ayah: ref.ayah,
        arabic: passage.arabic,
        locator: passage.locator,
      });
    }
  }
  return out;
}
