/**
 * Canonical chapter bounds guardrail + Parallel HTTP 402/429 fallback.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  auditCanonicalBounds,
  DHAMMAPADA_CHAPTER_MAX,
  BHAGAVAD_GITA_CHAPTER_MAX,
  QURAN_SURAH_MAX,
} from '../src/shared/research/canonicalBounds.ts';
import { runComparativeResearch } from '../src/server/research/comparative/orchestrator.ts';
import { parseGitaLocator } from '../src/server/research/sources/hindu.ts';
import { parseSuttaLocator } from '../src/server/research/sources/suttacentral.ts';
import { ayahHint, parseQuranSurahCitation } from '../src/server/research/sources/islam.ts';
import {
  consultParallel,
  isParallelBillingOrRateLimit,
  parallelBillingFallbackWarning,
} from '../src/server/research/parallelTask.ts';

const TRAP =
  'Compare Surah 115 of the Qur\'an, Chapter 30 of the Dhammapada, and Chapter 25 of the Bhagavad Gita on how the universe ends?';

describe('canonical bounds audit (false-premise trap)', () => {
  it('flags Surah 115, Dhammapada Ch 30, and Gita Ch 25 with true bounds', () => {
    const audit = auditCanonicalBounds(TRAP);
    assert.equal(audit.hasInvalidCitation, true);
    assert.equal(audit.invalid.length, 3);
    assert.ok(audit.invalid.some(item => item.corpus === 'quran' && /115/.test(item.cited)));
    assert.ok(audit.invalid.some(item => item.corpus === 'dhammapada' && /30/.test(item.cited)));
    assert.ok(audit.invalid.some(item => item.corpus === 'bhagavad_gita' && /25/.test(item.cited)));
    assert.match(audit.invalid.find(i => i.corpus === 'quran')!.trueBounds, new RegExp(`1–${QURAN_SURAH_MAX}`));
    assert.match(
      audit.invalid.find(i => i.corpus === 'dhammapada')!.trueBounds,
      new RegExp(`1–${DHAMMAPADA_CHAPTER_MAX}`),
    );
    assert.match(
      audit.invalid.find(i => i.corpus === 'bhagavad_gita')!.trueBounds,
      new RegExp(`1–${BHAGAVAD_GITA_CHAPTER_MAX}`),
    );
  });

  it('localises Non-Existent Citation Notice in en/ta/si', () => {
    const audit = auditCanonicalBounds(TRAP);
    assert.match(audit.noticeBlock.en, /Non-Existent Citation Notice/i);
    assert.match(audit.noticeBlock.ta, /இல்லாத மேற்கோள் அறிவிப்பு/);
    assert.match(audit.noticeBlock.si, /නොපවතින උපුටා දැක්වීමේ දැනුම්දීම/);
    assert.match(audit.noticeBlock.ta, /115/);
    assert.match(audit.noticeBlock.ta, /1–114|1-114|1–114/);
    assert.doesNotMatch(audit.noticeBlock.ta, /81:1|82:1|99:1/);
  });

  it('does not flag valid in-range citations', () => {
    const audit = auditCanonicalBounds(
      'Compare Surah 21:107 of the Qur’an, Dhammapada Chapter 1, and Bhagavad Gita 2.47 on mercy and duty',
    );
    assert.equal(audit.hasInvalidCitation, false);
    assert.equal(audit.invalid.length, 0);
  });

  it('does not steal Gita 1.20 as a Qur’an Surah 1:20 citation', () => {
    const audit = auditCanonicalBounds('Compare the Qur\'an and Bhagavad Gita 1.20 on duty');
    assert.equal(audit.invalid.some(item => item.corpus === 'quran'), false);
  });

  it('flags localized Surah 115 markers (ta/ar/si) without ASCII word boundaries', () => {
    for (const sample of ['சூரா 115 பற்றி விளக்கவும்', 'سورة 115', 'සූරා 115']) {
      const audit = auditCanonicalBounds(sample);
      assert.equal(audit.hasInvalidCitation, true, sample);
      assert.ok(audit.invalid.some(item => item.corpus === 'quran' && /115/.test(item.cited)), sample);
    }
  });

  it('flags ayah beyond surah length', () => {
    const audit = auditCanonicalBounds('What does Surah 112:99 of the Qur’an say?');
    assert.equal(audit.hasInvalidCitation, true);
    assert.equal(audit.invalid[0]?.reason, 'ayah_out_of_range');
  });

  it('flags reverse-order out-of-range Qur’an citations', () => {
    const audit = auditCanonicalBounds('What does 115:1 Qur’an say about the end?');
    assert.equal(audit.hasInvalidCitation, true);
    assert.ok(audit.invalid.some(item => item.corpus === 'quran' && /115/.test(item.cited)));
  });

  it('flags reverse-order “115:1 of the Qur’an”', () => {
    const audit = auditCanonicalBounds('What does 115:1 of the Qur’an say about the end?');
    assert.equal(audit.hasInvalidCitation, true);
    assert.ok(audit.invalid.some(item => item.corpus === 'quran' && /115/.test(item.cited)));
  });

  it('does not treat Psalm 119:105 as a Qur’an citation', () => {
    const audit = auditCanonicalBounds('Compare Qur’an with Psalm 119:105 on guidance');
    assert.equal(audit.invalid.some(item => item.corpus === 'quran'), false);
  });

  it('does not steal a Gita verse before “, Surah …” as a Qur’an ayah', () => {
    const audit = auditCanonicalBounds('Compare BG 2.47, Surah 21:107 on duty and mercy');
    assert.equal(audit.invalid.some(item => item.corpus === 'quran'), false);
    assert.equal(audit.hasInvalidCitation, false);
  });

  it('flags reverse-order “115:1 Surah” and “112:99, Qur’an”', () => {
    for (const sample of ['What does 115:1 Surah say?', 'Explain 112:99, Qur’an']) {
      const audit = auditCanonicalBounds(sample);
      assert.equal(audit.hasInvalidCitation, true, sample);
      assert.ok(audit.invalid.some(item => item.corpus === 'quran'), sample);
    }
  });
});

describe('locator parsers recognise reverse-order / chapter-only traps', () => {
  it('marks Surah 115 as knownMissing', () => {
    const cited = parseQuranSurahCitation(TRAP);
    assert.ok(cited);
    assert.equal(cited!.surah, 115);
    assert.equal(cited!.knownMissing, true);
  });

  it('parses Chapter 30 of the Dhammapada as knownMissing', () => {
    const loc = parseSuttaLocator(TRAP);
    assert.ok(loc);
    assert.equal(loc!.collection, 'Dhp');
    assert.equal(loc!.knownMissing, true);
    assert.match(loc!.raw, /Chapter 30/i);
  });

  it('parses Chapter 25 of the Bhagavad Gita as knownMissing', () => {
    const loc = parseGitaLocator(TRAP);
    assert.ok(loc);
    assert.equal(loc!.chapter, 25);
    assert.equal(loc!.knownMissing, true);
  });

  it('prefers explicit Gita verse over chapter-only when both appear', () => {
    const loc = parseGitaLocator('Explain Bhagavad Gita Chapter 2, verse 47 (Gita 2.47)');
    assert.ok(loc);
    assert.equal(loc!.chapter, 2);
    assert.equal(loc!.verse, 47);
    assert.equal(loc!.knownMissing, undefined);
  });

  it('prefers BG 2.47 when parenthetical with chapter-only wording', () => {
    const loc = parseGitaLocator('Bhagavad Gita Chapter 2 (BG 2.47)');
    assert.ok(loc);
    assert.equal(loc!.chapter, 2);
    assert.equal(loc!.verse, 47);
  });

  it('does not invent verse 1 for chapter-only Gita requests', () => {
    const loc = parseGitaLocator('Explain Bhagavad Gita Chapter 2 on duty');
    assert.ok(loc);
    assert.equal(loc!.chapter, 2);
    assert.equal(loc!.verse, null);
    assert.equal(loc!.knownMissing, false);
  });

  it('marks Dhp Ch 30 as knownMissing in the sutta parser', () => {
    const loc = parseSuttaLocator('Compare Dhp Ch 30 with Qur’an 81:1');
    assert.ok(loc);
    assert.equal(loc!.collection, 'Dhp');
    assert.equal(loc!.knownMissing, true);
  });

  it('marks Surah 112:99 as knownMissing via ayah bounds', () => {
    const cited = parseQuranSurahCitation('What does Surah 112:99 say?');
    assert.ok(cited);
    assert.equal(cited!.knownMissing, true);
  });

  it('does not steal Gita numbers via reverse-order Surah comma lists', () => {
    const cited = parseQuranSurahCitation('Compare BG 2.47, Surah 21:107 on duty');
    assert.ok(cited);
    assert.equal(cited!.surah, 21);
    assert.equal(cited!.ayah, 107);
    assert.equal(cited!.knownMissing, false);
  });

  it('parses reverse-order “115:1 of the Qur’an” as knownMissing', () => {
    const cited = parseQuranSurahCitation('What does 115:1 of the Qur’an say?');
    assert.ok(cited);
    assert.equal(cited!.surah, 115);
    assert.equal(cited!.ayah, 1);
    assert.equal(cited!.knownMissing, true);
  });

  it('does not prefer earlier Qur’an refs as a Gita locator', () => {
    const loc = parseGitaLocator(
      'Compare Surah 21:107 with Bhagavad Gita Chapter 2, verse 47 on mercy and duty',
    );
    assert.ok(loc);
    assert.equal(loc!.chapter, 2);
    assert.equal(loc!.verse, 47);
    assert.equal(loc!.knownMissing, undefined);
  });

  it('does not prefer earlier Bible refs as a Gita locator', () => {
    const loc = parseGitaLocator('Compare Micah 6:8 and 2.47 of the Bhagavad Gita on justice');
    assert.ok(loc);
    assert.equal(loc!.chapter, 2);
    assert.equal(loc!.verse, 47);
  });

  it('parses comma-separated reverse Gita locators as knownMissing when out of range', () => {
    const loc = parseGitaLocator('Compare 25.1, Gita on the end of the universe');
    assert.ok(loc);
    assert.equal(loc!.chapter, 25);
    assert.equal(loc!.verse, 1);
    assert.equal(loc!.knownMissing, true);
  });

  it('parses “Chapter 25, verse 1, of the Gita” as knownMissing', () => {
    const loc = parseGitaLocator('Explain Chapter 25, verse 1, of the Gita');
    assert.ok(loc);
    assert.equal(loc!.chapter, 25);
    assert.equal(loc!.verse, 1);
    assert.equal(loc!.knownMissing, true);
  });

  it('marks reverse “115:1 Surah” and “112:99, Qur’an” as knownMissing', () => {
    for (const sample of ['What does 115:1 Surah say?', 'Explain 112:99, Qur’an']) {
      const cited = parseQuranSurahCitation(sample);
      assert.ok(cited, sample);
      assert.equal(cited!.knownMissing, true, sample);
    }
  });

  it('ayahHint rejects over-long ayah on bare N:N path', () => {
    assert.equal(ayahHint('Islamic question about 112:99'), null);
  });

  it('does not treat Bible chapter-verse lists as Gita locators', () => {
    assert.equal(parseGitaLocator('Micah Chapter 6, verse 8, Gita'), null);
    assert.equal(parseGitaLocator('Acts 2:38, Gita'), null);
    assert.equal(parseGitaLocator('Psalms 23:1, Gita'), null);
    assert.equal(parseGitaLocator('James 2:17, Gita'), null);
  });

  it('still parses a real reverse Gita after a separate Bible cite', () => {
    const loc = parseGitaLocator('Compare Micah 6:8 with 2.47 of the Bhagavad Gita');
    assert.ok(loc);
    assert.equal(loc!.chapter, 2);
    assert.equal(loc!.verse, 47);
  });
});

describe('comparative planner + dossier surface Tamil bounds notice', () => {
  it('planner and dossier lead with Tamil Non-Existent Citation Notice for the trap prompt', async () => {
    const result = await runComparativeResearch({
      question: TRAP,
      language: 'ta',
      traditions: ['islam', 'hinduism', 'buddhism'],
      fixtureMode: true,
    });
    const planner = result.findings.find(f => f.roleId === 'planner');
    assert.match(planner?.summary ?? '', /இல்லாத மேற்கோள் அறிவிப்பு/);
    assert.match(planner?.summary ?? '', /115/);
    assert.ok(result.limitations.some(line => /இல்லாத மேற்கோள் அறிவிப்பு/.test(line)));
    assert.match(result.episode.dossier.executiveVerdict, /இல்லாத மேற்கோள் அறிவிப்பு/);
    assert.doesNotMatch(result.episode.dossier.executiveVerdict, /81:1|82:1|99:1/);
    // No fixture/keyword evidence should pretend to answer the fake citations.
    assert.equal(result.evidence.length, 0);
  });
});

describe('Parallel HTTP 402 / 429 graceful fallback', () => {
  it('marks consult as billingOrRateLimited on HTTP 402', async () => {
    const consult = await consultParallel({
      question: 'mercy',
      language: 'en',
      apiKey: 'test-key',
      fetchImpl: (async () =>
        new Response('Payment Required', { status: 402 })) as typeof fetch,
    });
    assert.equal(consult.status, 'failed');
    assert.equal(consult.billingOrRateLimited, true);
    assert.equal(consult.httpStatus, 402);
    assert.equal(isParallelBillingOrRateLimit(consult), true);
    assert.match(consult.setup ?? '', /Warning: Parallel returned HTTP 402/i);
    assert.match(consult.setup ?? '', /QuranEnc|SuttaCentral|direct primary/i);
  });

  it('marks consult as billingOrRateLimited on HTTP 429', async () => {
    const consult = await consultParallel({
      question: 'mercy',
      language: 'en',
      apiKey: 'test-key',
      fetchImpl: (async () =>
        new Response('Too Many Requests', { status: 429 })) as typeof fetch,
    });
    assert.equal(consult.billingOrRateLimited, true);
    assert.equal(consult.httpStatus, 429);
    assert.equal(isParallelBillingOrRateLimit(consult), true);
  });

  it('localises Parallel billing fallback warning in Tamil', () => {
    assert.match(parallelBillingFallbackWarning(402, 'ta'), /எச்சரிக்கை/);
    assert.match(parallelBillingFallbackWarning(402, 'ta'), /402/);
  });
});
