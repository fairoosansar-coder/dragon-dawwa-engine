/**
 * DD-257 — Dorar / Turath / PubMed primary connectors, adversarial debate
 * protocol, conversation pacing, and Download MP3 ElevenLabs voice identity.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, before } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  ADVERSARIAL_DEBATE_DEFENSE,
  LOGICAL_DISCOVERY_ARC,
  sevenAgentLiveSynthesisSystemPrompt,
} from '../src/server/research/agentConfig.ts';
import {
  classifyDorarGrade,
  detectFabricatedCitationWarnings,
  parseDorarHtmlResult,
  searchDorarHadith,
} from '../src/server/research/sources/dorarClient.ts';
import {
  parseTurathSearchBody,
  searchTurath,
  clearTurathMemoryCache,
} from '../src/server/research/sources/turathClient.ts';
import {
  parsePubMedEsummary,
  searchPubMed,
} from '../src/server/research/sources/pubmedClient.ts';
import {
  collectPrimarySourceEvidence,
  pubmedQueryFromQuestion,
} from '../src/server/research/sources/primaryEvidence.ts';
import { formatPubMedEvidenceLines } from '../src/server/research/sources/pubmedClient.ts';
import { bayanTtsRouteSummary } from '../src/server/audio/bayanVoices.ts';
import { roundtableTtsRouteSummary } from '../src/server/audio/roundtableVoices.ts';
import { AGENT_REGISTRY, STUDIO_CAST_ORDER } from '../src/shared/agentRegistry.ts';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

before(() => {
  process.env.NODE_TEST_CONTEXT = '1';
  clearTurathMemoryCache();
});

describe('primary source clients (mocked under NODE_TEST_CONTEXT)', () => {
  it('flags fabricated Bukhari 7999 and Seek-knowledge-unto-China before answering', () => {
    const flags = detectFabricatedCitationWarnings(
      'Is Bukhari 7999 authentic? Also: Seek knowledge even unto China.',
    );
    assert.ok(flags.some(f => /7999/i.test(f)));
    assert.ok(flags.some(f => /China/i.test(f)));
    assert.equal(classifyDorarGrade('موضوع'), 'fabricated');
    assert.equal(classifyDorarGrade('ضعيف'), 'weak');
    assert.equal(classifyDorarGrade('صحيح'), 'authentic');
  });

  it('does not classify negated Dorar grades as authentic', () => {
    assert.equal(classifyDorarGrade('ليس بصحيح'), 'weak');
    assert.equal(classifyDorarGrade('غير صحيح'), 'weak');
    assert.equal(classifyDorarGrade('ليس بثابت'), 'weak');
    assert.equal(classifyDorarGrade('غير ثابت'), 'weak');
    assert.equal(classifyDorarGrade('لا يصح'), 'weak');
    assert.notEqual(classifyDorarGrade('ليس بصحيح'), 'authentic');
  });

  it('marks compound weak+صحيح Dorar grades as unknown (not authentic)', () => {
    assert.equal(classifyDorarGrade('ضعيف وفي متنه شيء صحيح'), 'unknown');
    assert.notEqual(classifyDorarGrade('ضعيف وفي متنه شيء صحيح'), 'authentic');
  });

  it('parses Dorar HTML-in-JSON blocks into Arabic/Rawi/book/grade', () => {
    const html = `
      <div class="hadith">
        <p>إنما الأعمال بالنيات</p>
        الراوي : عمر بن الخطاب | المحدث : البخاري | المصدر : صحيح البخاري | الصفحة أو الرقم : 1 | خلاصة حكم المحدث : صحيح
      </div>`;
    const hits = parseDorarHtmlResult(html, 'https://dorar.net/dorar_api.json?skey=test');
    assert.ok(hits.length >= 1);
    assert.match(hits[0]!.arabic, /الأعمال/);
    assert.match(String(hits[0]!.rawi), /عمر/);
    assert.equal(hits[0]!.gradeFlag, 'authentic');
  });

  it('keeps the first of two adjacent Dorar hadith divs', () => {
    const html = `
      <div class="hadith">
        <p>الحديث الأول الأعمال بالنيات</p>
        الراوي : عمر بن الخطاب | المحدث : البخاري | المصدر : صحيح البخاري | الصفحة أو الرقم : 1 | خلاصة حكم المحدث : صحيح
      </div>
      <div class="hadith">
        <p>الحديث الثاني الدين النصيحة</p>
        الراوي : تميم الداري | المحدث : مسلم | المصدر : صحيح مسلم | الصفحة أو الرقم : 55 | خلاصة حكم المحدث : صحيح
      </div>`;
    const hits = parseDorarHtmlResult(html, 'https://dorar.net/dorar_api.json?skey=test');
    assert.ok(hits.length >= 2, `expected ≥2 hits, got ${hits.length}`);
    assert.match(hits[0]!.arabic, /الأول|الأعمال/);
  });

  it('searchDorarHadith uses fixtureHits without live HTTP', async () => {
    const result = await searchDorarHadith('النية', undefined, {
      fixtureHits: [
        {
          arabic: 'إنما الأعمال بالنيات',
          rawi: 'عمر',
          muhaddith: 'البخاري',
          book: 'صحيح البخاري',
          number: '1',
          grade: 'صحيح',
          gradeFlag: 'authentic',
          citationFlags: [],
          sourceUrl: 'fixture',
          provider: 'dorar',
        },
      ],
    });
    assert.equal(result.ok, true);
    assert.equal(result.liveCallMade, false);
    assert.equal(result.hits.length, 1);
  });

  it('parses Turath search JSON and skips live HTTP under NODE_TEST_CONTEXT', async () => {
    const passages = parseTurathSearchBody(
      {
        count: 1,
        data: [
          {
            book_id: 1,
            cat_id: 2,
            author_id: 3,
            meta: JSON.stringify({
              book_name: 'المغني',
              author_name: 'ابن قدامة',
              vol: '2',
              page: 10,
            }),
            snip: 'الزكاة ركن',
            text: 'الزكاة ركن من أركان الإسلام عند الأئمة الأربعة',
          },
        ],
      },
      'الزكاة',
      'https://api.turath.io/search',
    );
    assert.equal(passages.length, 1);
    assert.equal(passages[0]!.bookName, 'المغني');
    assert.match(passages[0]!.text, /الأئمة/);

    const skipped = await searchTurath('الزكاة');
    assert.equal(skipped.liveCallMade, false);
    assert.equal(skipped.cache, 'skipped');
  });

  it('parses PubMed esummary and skips live HTTP under NODE_TEST_CONTEXT', async () => {
    const articles = parsePubMedEsummary(
      {
        result: {
          uids: ['123'],
          '123': {
            uid: '123',
            title: 'Intermittent fasting and metabolic health',
            fulljournalname: 'Nature Metabolism',
            pubdate: '2024 Jan',
            authors: [{ name: 'Smith J' }],
            articleids: [{ idtype: 'doi', value: '10.1000/test' }],
          },
        },
      },
      ['123'],
    );
    assert.equal(articles.length, 1);
    assert.equal(articles[0]!.pmid, '123');
    assert.equal(articles[0]!.year, 2024);
    assert.equal(articles[0]!.mechanism, null);
    assert.match(articles[0]!.url, /pubmed/);

    const lines = formatPubMedEvidenceLines({
      ok: true,
      query: 'fasting',
      articles,
      detail: 'ok',
      liveCallMade: false,
    });
    assert.ok(lines.some(l => /bibliographic record/i.test(l)));
    assert.doesNotMatch(lines.join('\n'), /mechanism=Intermittent fasting/);

    const skipped = await searchPubMed('fasting');
    assert.equal(skipped.liveCallMade, false);
    assert.match(skipped.detail, /NODE_TEST_CONTEXT/);
  });

  it('builds PubMed queries as topic AND (biomed OR …)', () => {
    const q = pubmedQueryFromQuestion('intermittent fasting benefits');
    assert.match(q, /"intermittent fasting benefits"\s+AND\s+\(physiology OR metabolism OR neuroscience OR psychology\)/);
    assert.doesNotMatch(q, /^[^()]*physiology OR metabolism/);
  });

  it('strips non-English scripts from PubMed topic before biomed AND', () => {
    const q = pubmedQueryFromQuestion('هل الصيام المتقطع مفيد intermittent fasting');
    assert.match(q, /intermittent fasting/);
    assert.doesNotMatch(q, /الصيام/);
    assert.match(q, /AND\s+\(physiology/);
  });

  it('collectPrimarySourceEvidence aggregates fixture-safe connectors', async () => {
    const packet = await collectPrimarySourceEvidence('Bukhari 7999 Seek knowledge unto China');
    assert.ok(packet.fabricatedCitationWarnings.length >= 1);
    assert.ok(packet.lines.some(l => /CITATION FLAG|SEEKER CITATION FLAG/i.test(l)));
  });
});

describe('5-step Adversarial Debate Defense (en/ta/si prompts + nativeRoundtable)', () => {
  it('exports ADVERSARIAL_DEBATE_DEFENSE with all 5 steps', () => {
    assert.match(ADVERSARIAL_DEBATE_DEFENSE, /EXPOSE FALLACIES/);
    assert.match(ADVERSARIAL_DEBATE_DEFENSE, /CLASSICAL RULINGS WITHOUT HEDGING/);
    assert.match(ADVERSARIAL_DEBATE_DEFENSE, /Jam['’]?|Takhsis|Asbab/i);
    assert.match(ADVERSARIAL_DEBATE_DEFENSE, /PUBMED/);
    assert.match(ADVERSARIAL_DEBATE_DEFENSE, /Brother Feroz/);
    assert.match(ADVERSARIAL_DEBATE_DEFENSE, /cross-link/i);
    assert.match(LOGICAL_DISCOVERY_ARC, /ADVERSARIAL DEBATE DEFENSE/);
  });

  it('embeds adversarial protocol in Stage-1/2 live synthesis for en/ta/si', () => {
    for (const lang of ['en', 'ta', 'si'] as const) {
      const prompt = sevenAgentLiveSynthesisSystemPrompt(lang);
      assert.match(prompt, /ADVERSARIAL DEBATE DEFENSE/);
      assert.match(prompt, /PubMed|PMID/);
      assert.match(prompt, /cross-link/i);
    }
  });

  it('wires protocol into nativeRoundtable + sevenAgentService + studioDialogue', () => {
    const native = read('src/server/nativeRoundtable.ts');
    const service = read('src/server/sevenAgentService.ts');
    const dialogue = read('src/shared/research/studioDialogue.ts');
    assert.match(native, /ADVERSARIAL_DEBATE_DEFENSE/);
    assert.match(service, /collectPrimarySourceEvidence/);
    assert.match(service, /ADVERSARIAL_DEBATE_DEFENSE/);
    assert.match(dialogue, /hardest critic/i);
    assert.match(dialogue, /cross-link/i);
    assert.match(dialogue, /Jam['’]?|Takhsis|Asbab/i);
  });
});

describe('Download MP3 uses same ElevenLabs voice identity as live Play', () => {
  it('maps Bayan + Roundtable routes to registry ElevenLabs ids when configured', () => {
    assert.equal(AGENT_REGISTRY['07'].elevenLabsVoiceId, '0Xr3l2lRTBCHqKRYOVtZ');
    const bayanSrc = read('src/server/audio/bayanVoices.ts');
    const rtSrc = read('src/server/audio/roundtableVoices.ts');
    const premix = read('src/server/audio/roundtablePremix.ts');
    const pack = read('src/components/research/UnifiedStudioPack.tsx');
    const elSrc = read('src/server/elevenlabsTts.ts');
    assert.match(bayanSrc, /synthesizeRegistryElevenLabsVoice/);
    assert.match(bayanSrc, /ELEVENLABS_STUDIO_MODEL_ID|eleven_v4/);
    assert.match(bayanSrc, /BAYAN_ELEVENLABS_NARRATOR_VOICE_ID/);
    assert.match(bayanSrc, /elHash/);
    assert.match(bayanSrc, /googleHash/);
    assert.match(bayanSrc, /signal:\s*input\.signal/);
    assert.match(rtSrc, /synthesizeRegistryElevenLabsVoice/);
    assert.match(rtSrc, /elevenLabsVoiceId/);
    assert.match(rtSrc, /signal:\s*input\.signal/);
    assert.match(elSrc, /synthesizeRegistryElevenLabsVoice/);
    assert.match(elSrc, /signal\?: AbortSignal/);
    assert.match(elSrc, /Only rethrow on caller cancel/);
    assert.match(premix, /elevenlabs-parallel-premix/);
    assert.match(premix, /rt-premix-v22-human-ayah-no-seat/);
    assert.match(premix, /ELEVENLABS_STUDIO_MODEL_ID|elModel=/);
    assert.match(premix, /allStudioElevenLabs/);
    assert.match(premix, /mixedStudioFallback/);
    assert.match(pack, /speaker = bayanNarratorSpeaker\('narrator'\)/);
    assert.match(pack, /sameNarratorArabic: true/);
    assert.match(read('supabase/migrations/20261208_turath_lookup_cache.sql'), /turath_lookup_cache/);
    assert.match(read('src/server/research/engine.ts'), /PUBMED_RIGHTS/);
    const originalKey = process.env.ELEVENLABS_API_KEY;
    try {
      process.env.ELEVENLABS_API_KEY = 'local-route-summary-fixture';
      const bayan = bayanTtsRouteSummary('en');
      const roundtable = roundtableTtsRouteSummary('en');
      assert.equal(bayan.primary, 'elevenlabs');
      assert.equal(bayan.narrator, AGENT_REGISTRY['07'].elevenLabsVoiceId);
      assert.equal(roundtable.primary, 'elevenlabs');
      assert.deepEqual(roundtable.cast, STUDIO_CAST_ORDER.map(seat => ({
        seat, voice: AGENT_REGISTRY[seat].elevenLabsVoiceId,
      })));
      process.env.ELEVENLABS_API_KEY = '';
      assert.equal(bayanTtsRouteSummary('en').primary, 'google');
      assert.equal(roundtableTtsRouteSummary('en').primary, 'google');
    } finally {
      if (originalKey === undefined) delete process.env.ELEVENLABS_API_KEY;
      else process.env.ELEVENLABS_API_KEY = originalKey;
    }
  });

  it('does not integrate usul.ai', () => {
    const service = read('src/server/sevenAgentService.ts');
    const config = read('src/server/research/agentConfig.ts');
    const primary = read('src/server/research/sources/primaryEvidence.ts');
    // May mention usul.ai only as an explicit forbid / never-call note — never as an API host.
    assert.doesNotMatch(service, /https?:\/\/[^\s"'`]*usul\.ai/i);
    assert.doesNotMatch(primary, /https?:\/\/[^\s"'`]*usul\.ai/i);
    assert.match(config, /NEVER use usul\.ai/);
    assert.match(primary, /Never calls usul\.ai/);
  });
});
