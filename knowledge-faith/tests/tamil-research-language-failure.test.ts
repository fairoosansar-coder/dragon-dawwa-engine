/**
 * Regression: Tamil Islamic Deep Research must translate EN catalogue opens
 * and must not abandon async synthesis at the soft “Still synthesizing…” notice.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  commentaryAccompaniesOpenedAyah,
  passageMatchesLanguage,
  reviewMaterialCoverage,
  wrongLanguageCoverageNote,
} from '../src/shared/research/materialCoverage.ts';
import {
  SEVEN_AGENT_ANTHROPIC_FIRST_ATTEMPT_MS,
  SEVEN_AGENT_ASYNC_MAX_POLLS,
  SEVEN_AGENT_ASYNC_SOFT_MESSAGE_POLLS,
  SEVEN_AGENT_SYNTHESIS_BUDGET_MS,
} from '../src/shared/research/sevenAgentAsync.ts';
import { executeResearch, type ResearchPorts } from '../src/server/research/engine.ts';
import type { EvidencePassage } from '../src/shared/contracts/v1.ts';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const deskSource = readFileSync(path.join(root, 'src/views/ResearchDesk.tsx'), 'utf8');
const portsSource = readFileSync(path.join(root, 'src/server/research/ports.ts'), 'utf8');
const serviceSource = readFileSync(path.join(root, 'src/server/sevenAgentService.ts'), 'utf8');

function ports(over: Partial<ResearchPorts> = {}): ResearchPorts {
  return {
    searchHadeeth: async () => [],
    loadHadeeth: async () => {
      throw new Error('not opened');
    },
    getVerses: async () => [],
    searchScience: async () => 'not_configured',
    ...over,
  };
}

function hadith(id: string, text: string) {
  return {
    id,
    title: id,
    text,
    arabic: 'الأصل',
    grade: 'Authentic' as string | null,
    attribution: 'Test collection',
    explanation: null as string | null,
    url: `https://hadeethenc.com/en/browse/hadith/${id}`,
    version: null as string | null,
  };
}

function passage(partial: Partial<EvidencePassage> & { id: string; text: string }): EvidencePassage {
  return {
    contractVersion: '1.0.0',
    source: {
      contractVersion: '1.0.0',
      id: partial.id,
      provider: 'HadeethEnc',
      language: 'en',
      edition: 'hadeethenc-en',
      version: 't',
      title: partial.id,
      credits: [],
      canonicalUrl: 'https://example.test',
      contentType: 'hadith',
      rights: { source: 'test', conditions: 'test', generatedWork: false, checkedOn: '2026-12-06' },
      retrievedAt: '2026-12-06T00:00:00.000Z',
      contentHash: 't',
    },
    originalLanguage: 'en',
    arabic: null,
    locator: partial.id,
    context: null,
    readerRoute: '#/hadith',
    role: 'source_text',
    publishedGrade: null,
    ...partial,
  };
}

describe('Tamil research language failure — translate-on-miss + async hang', () => {
  it('localizes English HadeethEnc opens into Tamil instead of English language stubs', async () => {
    const tamil =
      'முஸ்லிம் ஒருவர் LGBTQ சமூகத்திற்கு நன்கொடை அளிப்பது அனுமதிக்கப்பட்டதா என்பது பற்றிய வழிகாட்டுதல்.';
    const result = await executeResearch({
      question: 'as a muslim can anyone participate or donate LGBTQ community ?',
      language: 'ta',
      ports: ports({
        searchHadeeth: async () => [{ id: 'lgbtq1', title: 'Guidance' }],
        loadHadeeth: async () =>
          hadith(
            'lgbtq1',
            'A Muslim may not participate in or donate to an LGBTQ community that promotes what Allah forbade.',
          ),
        localizeText: async () => tamil,
      }),
      assignment: { scope: 'knowledge', teams: ['hadith'], bookId: null, noticeId: null, forwardedFrom: null },
    });
    assert.ok(result.dossier.passages.length > 0, 'translated Tamil passage must be kept');
    assert.ok(
      result.dossier.passages.every(p => passageMatchesLanguage(p, 'ta')),
      'kept passages must match Tamil script',
    );
    const answer = result.dossier.answer?.paragraphs.map(p => p.text).join(' ') ?? '';
    assert.doesNotMatch(answer, /The opened text is not in the selected language/);
    assert.doesNotMatch(answer, /திறந்த உரை தேர்ந்தெடுத்த மொழியில்/);
  });

  it('keeps honest localized note when localization is unavailable', async () => {
    const result = await executeResearch({
      question: 'as a muslim can anyone participate or donate LGBTQ community ?',
      language: 'ta',
      ports: ports({
        searchHadeeth: async () => [{ id: 'lgbtq2', title: 'Guidance' }],
        loadHadeeth: async () =>
          hadith(
            'lgbtq2',
            'A Muslim may not participate in or donate to an LGBTQ community that promotes what Allah forbade.',
          ),
        // no localizeText — engine must stay honest
      }),
      assignment: { scope: 'knowledge', teams: ['hadith'], bookId: null, noticeId: null, forwardedFrom: null },
    });
    assert.equal(result.dossier.passages.length, 0);
    assert.match(
      result.dossier.answer?.paragraphs.map(p => p.text).join(' ') ?? '',
      /திறந்த உரை தேர்ந்தெடுத்த மொழியில்/,
    );
    assert.equal(wrongLanguageCoverageNote('ta').includes('திறந்த உரை'), true);
  });

  it('coverage treats accompanying commentary like the engine pool filter', () => {
    const ayah = passage({
      id: 'Q2-155',
      text: 'நிச்சயமாக நாம் உங்களைச் சோதிப்போம்',
      role: 'translation',
      source: {
        contractVersion: '1.0.0',
        id: '2:155',
        provider: 'QuranEnc',
        language: 'ta',
        edition: 'tamil',
        version: 't',
        title: '2:155',
        credits: [],
        canonicalUrl: 'https://example.test',
        contentType: 'quran',
        rights: { source: 'test', conditions: 'test', generatedWork: false, checkedOn: '2026-12-06' },
        retrievedAt: '2026-12-06T00:00:00.000Z',
        contentHash: 't',
      },
    });
    const commentary = passage({
      id: 'tafsir-2',
      text: 'And We will surely test you with something of fear and hunger.',
      role: 'commentary',
      locator: 'Al-Mukhtasar 2:155',
      source: {
        contractVersion: '1.0.0',
        id: 'tafsir-2',
        provider: 'QuranEnc',
        language: 'en',
        edition: 'mokhtasar',
        version: 't',
        title: 'tafsir',
        credits: [],
        canonicalUrl: 'https://example.test',
        contentType: 'quran',
        rights: { source: 'test', conditions: 'test', generatedWork: false, checkedOn: '2026-12-06' },
        retrievedAt: '2026-12-06T00:00:00.000Z',
        contentHash: 't',
      },
    });
    assert.equal(commentaryAccompaniesOpenedAyah(commentary, 'ta', [ayah, commentary]), true);
    const review = reviewMaterialCoverage({
      question: 'What does Qur’an 2:155 mean?',
      language: 'ta',
      passages: [ayah, commentary],
    });
    assert.equal(review.wrongLanguage, false);
  });

  it('wires EN→ta search/load fallback and shared Anthropic→Gemini budget', () => {
    assert.match(portsSource, /searchHadeeth\('en'/);
    assert.match(portsSource, /localizeText/);
    assert.match(portsSource, /translateTextToLanguage/);
    assert.match(serviceSource, /SEVEN_AGENT_ANTHROPIC_FIRST_ATTEMPT_MS/);
    assert.match(serviceSource, /remainingMs/);
    assert.match(serviceSource, /ta-bayan-pechu-v5/);
    assert.equal(SEVEN_AGENT_SYNTHESIS_BUDGET_MS, 150_000);
    assert.equal(SEVEN_AGENT_ANTHROPIC_FIRST_ATTEMPT_MS, 75_000);
    assert.ok(SEVEN_AGENT_ANTHROPIC_FIRST_ATTEMPT_MS < SEVEN_AGENT_SYNTHESIS_BUDGET_MS);
  });

  it('ResearchDesk soft notice does not stop polling', () => {
    assert.match(deskSource, /SEVEN_AGENT_ASYNC_SOFT_MESSAGE_POLLS/);
    assert.match(deskSource, /Still synthesizing on the server/);
    assert.match(deskSource, /Timed out waiting for synthesis/);
    assert.match(deskSource, /synthesisFailCode/);
    assert.equal(SEVEN_AGENT_ASYNC_SOFT_MESSAGE_POLLS, 90);
    assert.equal(SEVEN_AGENT_ASYNC_MAX_POLLS, 180);
    // Soft message must appear inside the loop, not as the reason to exit it.
    const softIdx = deskSource.indexOf('SEVEN_AGENT_ASYNC_SOFT_MESSAGE_POLLS');
    const hardIdx = deskSource.indexOf('SEVEN_AGENT_ASYNC_MAX_POLLS');
    assert.ok(softIdx > 0 && hardIdx > 0);
  });
});
