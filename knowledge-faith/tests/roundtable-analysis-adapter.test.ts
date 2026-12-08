import test from 'node:test';
import assert from 'node:assert/strict';
import { SAMPLE_HADITHS } from '../src/engine/data/sampleHadiths.ts';
import { toStudioSections } from '../src/components/roundtable/analysisAdapter.ts';
import type { DragonDawwaAnalysis } from '../src/engine/types/hadith.ts';

test('toStudioSections maps every section from the sample analysis', () => {
  const sample = SAMPLE_HADITHS[0]?.defaultData;
  assert.ok(sample, 'sample hadith preset exists');

  const sections = toStudioSections(sample);
  assert.ok(sections.takhrij, 'takhrij maps');
  assert.ok(sections.isnad, 'isnad maps');
  assert.ok(sections.rijal, 'rijal maps');
  assert.ok(sections.shawahid, 'shawahid maps');
  assert.ok(sections.ilal, 'ilal maps');
  assert.ok(sections.verdicts, 'verdicts maps (gradings)');
  assert.ok(sections.synthesis, 'synthesis maps');
  assert.ok(sections.executiveReport.length > 0, 'executive report text');
  assert.ok(sections.podcastScript.length > 0, 'podcast script lines');
  assert.equal(
    sections.podcastScript.some(l => l.type === 'speech'),
    true,
    'at least one speech line',
  );
  // historical_variations_trend is optional on samples
  if (sample.historical_variations_trend) {
    assert.ok(sections.variations, 'variations maps from root field');
  }
});

test('toStudioSections returns undefined for missing sections and never throws', () => {
  assert.doesNotThrow(() => toStudioSections(null));
  assert.doesNotThrow(() => toStudioSections(undefined));
  assert.doesNotThrow(() => toStudioSections({} as Partial<DragonDawwaAnalysis>));

  const empty = toStudioSections({} as Partial<DragonDawwaAnalysis>);
  assert.equal(empty.takhrij, undefined);
  assert.equal(empty.isnad, undefined);
  assert.equal(empty.rijal, undefined);
  assert.equal(empty.shawahid, undefined);
  assert.equal(empty.ilal, undefined);
  assert.equal(empty.variations, undefined);
  assert.equal(empty.verdicts, undefined);
  assert.equal(empty.synthesis, undefined);
  assert.equal(empty.researchSummaries, undefined);
  assert.deepEqual(empty.podcastScript, []);
  assert.equal(empty.executiveReport, '');
});

test('toStudioSections tolerates a sample with agent_4 removed', () => {
  const sample = structuredClone(SAMPLE_HADITHS[0].defaultData) as DragonDawwaAnalysis;
  // @ts-expect-error intentional removal for resilience check
  delete sample.agent_4_shawahid_matn;
  const sections = toStudioSections(sample);
  assert.equal(sections.shawahid, undefined);
  assert.equal(sections.ilal, undefined);
  assert.ok(sections.takhrij);
  assert.ok(sections.podcastScript.length > 0);
});

test('toStudioSections normalizes server research_summaries when present', () => {
  const sample = structuredClone(SAMPLE_HADITHS[0].defaultData) as DragonDawwaAnalysis & {
    agent_6_synthesis: DragonDawwaAnalysis['agent_6_synthesis'] & { research_summaries?: unknown };
  };
  sample.agent_6_synthesis.research_summaries = [
    {
      id: 'takhrij',
      title: 'Takhrij',
      title_ar: 'التخريج',
      speaker: 'Dr. Tariq al-Mansoor',
      spoken_text: 'I found five routes in the six books.',
      sources_cited: ['Sunan Abu Dawud'],
      available: true,
    },
    {
      id: 'bogus',
      title: 'Nope',
      title_ar: '',
      speaker: 'Nobody',
      spoken_text: 'drop me',
      sources_cited: [],
      available: true,
    },
  ];
  const sections = toStudioSections(sample);
  assert.ok(sections.researchSummaries);
  assert.equal(sections.researchSummaries?.length, 8);
  assert.equal(sections.researchSummaries?.[0]?.id, 'takhrij');
  assert.equal(sections.researchSummaries?.[0]?.available, true);
  assert.equal(sections.researchSummaries?.[1]?.available, false);
});
