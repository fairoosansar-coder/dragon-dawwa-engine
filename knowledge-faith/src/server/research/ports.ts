import type { Lang } from '../../shared/sources.ts';
import { worshipTopicForQuestion } from '../../shared/research/themes.ts';
import { passageMatchesLanguage } from '../../shared/research/materialCoverage.ts';
import { assessRelevance, geminiConfigured, generateJson, listWordings, suggestSearchPlan, writeAnswer as writeGroundedAnswer } from '../gemini.ts';
import type { Evidence } from '../../shared/types.ts';
import { findStudyHadiths } from '../hadith.ts';
import { loadHadeeth, searchHadeeth } from '../hadeethenc.ts';
import { loadLibrary } from '../islamhouse.ts';
import { readLibraryItem } from '../libraryRead.ts';
import { loadBookShelf } from '../bookShelf.ts';
import { getVerses, searchQuranAyahs } from '../quran.ts';
import { loadMukhtasar } from '../quranenc.ts';
import { translateTextToLanguage } from '../ayahStudyService.ts';
import type { BookRead, ResearchPorts } from './engine.ts';
import { searchOpenAlex } from './science.ts';

function aborted(signal: AbortSignal) {
  return Object.assign(new Error('aborted'), { name: 'AbortError' });
}

function mapHadith(hadith: Awaited<ReturnType<typeof loadHadeeth>>) {
  return {
    id: hadith.id,
    title: hadith.title,
    text: hadith.text,
    arabic: hadith.arabic,
    grade: hadith.grade,
    attribution: hadith.attribution,
    explanation: hadith.explanation,
    url: hadith.sourceUrl,
    version: hadith.sourceVersion ?? null,
  };
}

export function defaultResearchPorts(): ResearchPorts {
  return {
    async searchHadeeth(lang: Lang, phrase: string, page: number, signal: AbortSignal) {
      if (signal.aborted) throw aborted(signal);
      const found = await searchHadeeth(lang, phrase, page);
      if (signal.aborted) throw aborted(signal);
      // English seeker phrasing against a ta/si catalogue often returns empty —
      // fall back to the English catalogue; loadHadeeth + localizeText will render it.
      if ((lang === 'ta' || lang === 'si') && found.items.length === 0) {
        const en = await searchHadeeth('en', phrase, page);
        if (signal.aborted) throw aborted(signal);
        return en.items;
      }
      return found.items;
    },
    async loadHadeeth(lang: Lang, id: string, signal: AbortSignal) {
      if (signal.aborted) throw aborted(signal);
      try {
        const hadith = await loadHadeeth(lang, id);
        if (signal.aborted) throw aborted(signal);
        const mapped = mapHadith(hadith);
        if (
          (lang === 'ta' || lang === 'si')
          && !passageMatchesLanguage({ text: mapped.text, role: 'source_text' }, lang)
        ) {
          // Native catalogue returned Latin prose — translate into the selected script.
          const [text, title, explanation] = await Promise.all([
            translateTextToLanguage(mapped.text, lang, 'en'),
            mapped.title ? translateTextToLanguage(mapped.title, lang, 'en') : Promise.resolve(mapped.title),
            mapped.explanation
              ? translateTextToLanguage(mapped.explanation, lang, 'en')
              : Promise.resolve(mapped.explanation),
          ]);
          if (signal.aborted) throw aborted(signal);
          if (passageMatchesLanguage({ text, role: 'source_text' }, lang)) {
            return { ...mapped, text, title: title || mapped.title, explanation: explanation || mapped.explanation };
          }
        }
        return mapped;
      } catch (err) {
        if (signal.aborted) throw err;
        if (lang !== 'ta' && lang !== 'si') throw err;
        // Missing ta/si edition: open English and localize (engine gate still verifies script).
        const en = await loadHadeeth('en', id);
        if (signal.aborted) throw aborted(signal);
        const mapped = mapHadith(en);
        const [text, title, explanation] = await Promise.all([
          translateTextToLanguage(mapped.text, lang, 'en'),
          mapped.title ? translateTextToLanguage(mapped.title, lang, 'en') : Promise.resolve(mapped.title),
          mapped.explanation
            ? translateTextToLanguage(mapped.explanation, lang, 'en')
            : Promise.resolve(mapped.explanation),
        ]);
        if (signal.aborted) throw aborted(signal);
        return { ...mapped, text, title: title || mapped.title, explanation: explanation || mapped.explanation };
      }
    },
    async localizeText(text: string, targetLang: Lang, sourceLang = 'en', signal?: AbortSignal) {
      if (signal?.aborted) throw aborted(signal);
      if (!text.trim() || targetLang === 'en') return text;
      const translated = await translateTextToLanguage(text, targetLang, sourceLang);
      if (signal?.aborted) throw aborted(signal);
      return translated || text;
    },
    async searchStudyHadith(lang, question, phrases, collectionIds, signal) {
      if (signal.aborted) throw aborted(signal);
      const found = await findStudyHadiths(lang, question, phrases, collectionIds);
      if (signal.aborted) throw aborted(signal);
      return found.map(hadith => ({
        id: `${hadith.collection}:${hadith.number}`,
        collectionName: hadith.collectionName,
        number: hadith.number,
        book: hadith.book,
        inBook: hadith.inBook,
        section: hadith.section,
        text: hadith.text,
        arabic: hadith.arabic,
        grade: hadith.grades.map(grade => [grade.name, grade.grade].filter(Boolean).join(': ')).filter(Boolean).join('; ') || null,
        url: `https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/eng-${hadith.collection}/${hadith.number}.min.json`,
      }));
    },
    async getVerses(refs, lang, signal) {
      if (signal.aborted) throw aborted(signal);
      const verses = await getVerses(refs, lang);
      if (signal.aborted) throw aborted(signal);
      return verses.map(verse => ({
        surah: verse.surah,
        ayah: verse.ayah,
        arabic: verse.arabic,
        translation: verse.translation,
        translator: verse.translator,
        version: verse.translationVersion ?? null,
        edition: verse.translationKey ?? null,
        url: verse.translationKey
          ? `https://quranenc.com/api/v1/translation/aya/${encodeURIComponent(verse.translationKey)}/${verse.surah}/${verse.ayah}`
          : 'https://quranenc.com/api/v1/translation/aya',
      }));
    },
    searchScience: searchOpenAlex,
    async searchQuran(phrase, signal) {
      if (signal.aborted) throw aborted(signal);
      const found = await searchQuranAyahs(phrase);
      if (signal.aborted) throw aborted(signal);
      return found;
    },
    async listWordings(question, subject, signal) {
      if (signal.aborted) throw aborted(signal);
      const limited = AbortSignal.any([signal, AbortSignal.timeout(12_000)]);
      try {
        return await listWordings(question, subject, limited);
      } catch (err) {
        if (signal.aborted) throw err;
        return { available: true, failed: true, english: [], arabic: [] };
      }
    },
    async assessRelevance(question, meaning, passages, signal) {
      if (signal.aborted) throw aborted(signal);
      const limited = AbortSignal.any([signal, AbortSignal.timeout(12_000)]);
      try {
        return await assessRelevance(question, meaning, passages, limited);
      } catch (err) {
        if (signal.aborted) throw err;
        return { available: true, failed: true, keep: [], events: [] };
      }
    },
    async suggestSearch(question, lang, signal) {
      if (signal.aborted) throw aborted(signal);
      const limited = AbortSignal.any([signal, AbortSignal.timeout(10_000)]);
      try {
        return await suggestSearchPlan(question, lang, limited);
      } catch (err) {
        if (signal.aborted) throw err;
        return { available: true, failed: true, phrases: [], ayahs: [] };
      }
    },
    async writeAnswer(question, lang, evidence: Evidence[], signal) {
      if (signal.aborted) throw aborted(signal);
      if (!geminiConfigured() || !evidence.length) return { paragraphs: [], insufficientEvidence: true };
      const limited = AbortSignal.any([signal, AbortSignal.timeout(12_000)]);
      try {
        const written = await writeGroundedAnswer(question, lang, evidence, (prompt, schema) => generateJson(prompt, schema, limited));
        return { paragraphs: written.paragraphs, insufficientEvidence: written.insufficientEvidence };
      } catch (err) {
        if (signal.aborted) throw err;
        return { paragraphs: [], insufficientEvidence: true };
      }
    },
    async loadCommentary(lang, surah, ayahs, signal) {
      if (signal.aborted) throw aborted(signal);
      try {
        const passage = await loadMukhtasar(lang, surah);
        if (signal.aborted) throw aborted(signal);
        const spans = passage.spans
          .filter(span => ayahs.some(ayah => ayah >= span.fromAya && ayah <= span.toAya))
          .slice(0, 4)
          .map(span => ({
            locator: `Al-Mukhtasar ${surah}:${span.fromAya}${span.toAya !== span.fromAya ? `–${span.toAya}` : ''}`,
            text: span.text,
            url: `https://quranenc.com/en/browse/english_mokhtasar/${surah}`,
          }));
        if (!spans.length) return { ok: false as const, detail: `Al-Mukhtasar for surah ${surah} did not include the opened ayahs. No other commentary was substituted.` };
        return { ok: true as const, spans };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Al-Mukhtasar could not be opened.';
        return { ok: false as const, detail: message };
      }
    },
    async searchBooks(lang, question, signal) {
      if (signal.aborted) throw aborted(signal);
      const topic = worshipTopicForQuestion(question);
      if (topic) {
        const page = await loadLibrary(topic, lang, 1);
        if (signal.aborted) throw aborted(signal);
        return page.items
          .filter(item => item.type === 'books' || item.type === 'articles')
          .slice(0, 4)
          .map(item => ({ id: item.id, title: item.title }));
      }
      const shelf = await loadBookShelf({
        lang,
        page: 1,
        categoryId: null,
        q: question.slice(0, 80),
        essential: false,
        format: 'any',
        sort: 'newest',
      });
      if (signal.aborted) throw aborted(signal);
      return shelf.items.slice(0, 4).map(item => ({ id: item.id, title: item.title }));
    },
    async readBook(lang, id, signal): Promise<BookRead> {
      if (signal.aborted) throw aborted(signal);
      const doc = await readLibraryItem(id, lang);
      if (signal.aborted) throw aborted(signal);
      return {
        id: doc.id,
        title: doc.title,
        availability: doc.availability,
        limitation: doc.limitation,
        url: doc.canonicalUrl,
        language: doc.language,
        blocks: doc.blocks.filter(block => block.kind !== 'heading').map(block => ({ id: block.id, text: block.text })),
      };
    },
  };
}
