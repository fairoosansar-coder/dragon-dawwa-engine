/**
 * Fiqh house-on-fire / adhan scenario: concept anchors, no hard-abort on 0 keyword hits,
 * Supporting sources never blank, SSE heartbeat route, client network retry.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  applyFiqhCanonicalExpansion,
  expandSemanticQuery,
  mergeExpansionQueries,
} from '../src/server/research/semanticExpansion.ts';
import {
  fiqhAnchorAyahRefs,
  fiqhAnchorSearchQueries,
  fiqhAnchorSourceSummaries,
  formatFiqhAnchorEvidenceLines,
  matchFiqhCanonicalAnchors,
  passageMatchesFiqhConcepts,
} from '../src/shared/research/fiqhCanonicalAnchors.ts';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const houseFireEn =
  'A house on fire , adhan calling a Muslim to mosque, what will be his 1st thing ?';
const houseFireTa =
  'வீட்டில் நெருப்பு, அதான் முஸ்லிமை பள்ளிவாசலுக்கு அழைக்கிறது, அவன் முதலில் என்ன செய்வான்?';

describe('Fiqh canonical anchors — house fire + adhan', () => {
  it('matches English house-on-fire / adhan prompt', () => {
    const match = matchFiqhCanonicalAnchors(houseFireEn);
    assert.ok(match);
    assert.equal(match!.id, 'hifz-al-nafs-emergency');
    assert.ok(match!.concepts.some(c => /Hifz al-Nafs/i.test(c)));
    assert.ok(match!.concepts.some(c => /Darurah/i.test(c)));
    const ayahs = fiqhAnchorAyahRefs(match!);
    assert.ok(ayahs.some(a => a.surah === 2 && a.ayah === 195));
    assert.ok(ayahs.some(a => a.surah === 4 && a.ayah === 29));
    assert.ok(match!.hadiths.some(h => h.number === '668'));
    assert.ok(match!.hadiths.some(h => h.number === '551'));
    assert.match(match!.verdictHint, /preserve life first|save life first/i);
  });

  it('matches Tamil fire + adhan wording', () => {
    const match = matchFiqhCanonicalAnchors(houseFireTa);
    assert.ok(match);
    assert.equal(match!.id, 'hifz-al-nafs-emergency');
  });

  it('matches Tamil தீ (ASCII \\b does not) with adhan', () => {
    const match = matchFiqhCanonicalAnchors(
      'வீட்டில் தீ, அதான் முஸ்லிமை பள்ளிவாசலுக்கு அழைக்கிறது, அவன் முதலில் என்ன செய்வான்?',
    );
    assert.ok(match);
    assert.equal(match!.id, 'hifz-al-nafs-emergency');
  });

  it('does not match unrelated zakat asks', () => {
    assert.equal(matchFiqhCanonicalAnchors('How is zakat calculated on gold?'), null);
  });

  it('does not match afterlife burn-in-hell prayer questions', () => {
    assert.equal(
      matchFiqhCanonicalAnchors('Will I burn in hell if I miss prayer?'),
      null,
    );
    assert.equal(
      matchFiqhCanonicalAnchors('Does missing salah mean hellfire forever?'),
      null,
    );
  });

  it('does not match incense / ordinary burning before prayer', () => {
    assert.equal(
      matchFiqhCanonicalAnchors('Can a Muslim burn incense before prayer?'),
      null,
    );
    assert.equal(
      matchFiqhCanonicalAnchors('Is burning incense allowed before salah?'),
      null,
    );
  });

  it('builds EN/AR search seeds and evidence lines for empty keyword recovery', () => {
    const match = matchFiqhCanonicalAnchors(houseFireEn)!;
    const seeds = fiqhAnchorSearchQueries(match, 5);
    assert.ok(seeds.length >= 4);
    // Early budget reserved for hadith anchors + Arabic before thematic EN.
    assert.ok(seeds.some(s => /bukhari\s*668|abi\s*dawud\s*551|abu\s*dawud\s*551/i.test(s)));
    assert.ok(seeds.some(s => /حفظ|ضرورة|عذر|تهلكة|أنفسكم/i.test(s)));
    const lines = formatFiqhAnchorEvidenceLines(match);
    assert.ok(lines.some(l => /Canonical Fiqh anchors/i.test(l)));
    assert.ok(lines.some(l => /2:195/i.test(l)));
    const rows = fiqhAnchorSourceSummaries(match);
    assert.ok(rows.some(r => r.locator === 'Q 2:195'));
    assert.ok(rows.some(r => /Bukhari 668/i.test(r.locator)));
  });

  it('matches concept keywords against EN catalogue matn (ta seeker tokens)', () => {
    const match = matchFiqhCanonicalAnchors(houseFireTa)!;
    assert.equal(
      passageMatchesFiqhConcepts(
        match,
        'Do not throw yourselves into destruction with your own hands. Necessity and fear excuse leaving the congregation.',
      ),
      true,
    );
    assert.equal(
      passageMatchesFiqhConcepts(match, 'The necessity of washing the hands is emphasized'),
      false,
    );
    assert.equal(
      passageMatchesFiqhConcepts(match, 'fear and excuse leave'),
      false,
    );
  });
});

describe('Semantic expansion — deterministic Fiqh anchors without Gemini', () => {
  it('applyFiqhCanonicalExpansion injects ayah hints and EN seeds', () => {
    const expanded = applyFiqhCanonicalExpansion(
      {
        arabicRoots: [],
        keywordsEn: [],
        keywordsTa: [],
        keywordsSi: [],
        thematicPhrases: [],
        ayahHints: [],
        model: null,
        available: false,
      },
      houseFireEn,
    );
    assert.equal(expanded.available, true);
    assert.ok(expanded.ayahHints.some(h => h === '2:195' || h === '4:29'));
    assert.ok(expanded.keywordsEn.some(k => /save life|darurah|hifz/i.test(k)));
    const merged = mergeExpansionQueries(['house fire'], expanded, 'ta', 12);
    assert.ok(merged.some(q => /save life|darurah|hifz|عذر|تهلكة/i.test(q)));
  });

  it('expandSemanticQuery returns Fiqh anchors when Gemini skipped', async () => {
    process.env.DD_SKIP_SEMANTIC_EXPANSION = '1';
    try {
      const expansion = await expandSemanticQuery(houseFireEn, 'ta');
      assert.equal(expansion.available, true);
      assert.ok(expansion.fiqhMatch);
      assert.ok(expansion.ayahHints.includes('2:195'));
    } finally {
      delete process.env.DD_SKIP_SEMANTIC_EXPANSION;
    }
  });
});

describe('Wiring — SSE heartbeats, network retry, Supporting sources, Agent 02 anchors', () => {
  it('server exposes SSE status stream with heartbeats', () => {
    const server = readFileSync(path.join(root, 'server.ts'), 'utf8');
    assert.match(server, /\/api\/research\/status\/:jobId\/stream/);
    assert.match(server, /text\/event-stream/);
    assert.match(server, /heartbeat/);
    assert.match(server, /12_000/);
  });

  it('client uses fetchWithNetworkRetry and maps Load failed', () => {
    const api = readFileSync(path.join(root, 'src/lib/api.ts'), 'utf8');
    assert.match(api, /export async function fetchWithNetworkRetry/);
    assert.match(api, /isIdempotentMethod/);
    assert.match(api, /allowNonIdempotent/);
    assert.match(api, /load failed/i);
    assert.match(api, /isResearchUrl/);
    assert.match(api, /Connection interrupted while research was still running/);
    const desk = readFileSync(path.join(root, 'src/views/ResearchDesk.tsx'), 'utf8');
    assert.match(desk, /fetchWithNetworkRetry/);
    assert.match(desk, /\/stream/);
    assert.match(desk, /hardDeadlineMs/);
    // Hung SSE socket: race reader.read() against idle/cancel (not only between reads).
    assert.match(desk, /SSE_IDLE_MS/);
    assert.match(desk, /kind: 'idle'/);
    assert.match(desk, /kind: 'cancel'/);
    assert.match(desk, /finalStatusReserved/);
    assert.match(desk, /clearSoftTimer|softTimer/);
    assert.match(desk, /Never auto-retry POST/);
    assert.match(desk, /Load failed|Connection interrupted/i);
  });

  it('FullReport populates Fiqh anchors or collapses empty Supporting sources', () => {
    const report = readFileSync(path.join(root, 'src/views/FullReport.tsx'), 'utf8');
    assert.match(report, /fiqhAnchorSourceSummaries/);
    assert.match(report, /matchFiqhCanonicalAnchors/);
    assert.match(report, /showSupportingSources/);
    assert.match(report, /No passage was kept/);
  });

  it('Agent 02 anchors include Bukhari 668 / Abi Dawud 551 Darurah path', () => {
    const config = readFileSync(path.join(root, 'src/server/research/agentConfig.ts'), 'utf8');
    assert.match(config, /Bukhari 668/);
    assert.match(config, /Abi Dawud 551/);
    assert.match(config, /Hifz al-Nafs/);
    assert.match(config, /save life first/i);
  });

  it('primary evidence and seven-agent never hard-abort on empty connectors', () => {
    const primary = readFileSync(path.join(root, 'src/server/research/sources/primaryEvidence.ts'), 'utf8');
    assert.match(primary, /formatFiqhAnchorEvidenceLines/);
    assert.match(primary, /fiqhAnchorsInjected/);
    assert.match(primary, /Never hard-abort/);
    const seven = readFileSync(path.join(root, 'src/server/sevenAgentService.ts'), 'utf8');
    assert.match(seven, /fiqhAnchors/);
    assert.match(seven, /fiqhAnchored/);
    assert.match(seven, /parallelRequestForDesk\('fiqh'/);
  });

  it('engine keeps ar/en primary on ta translation miss for Fiqh', () => {
    const engine = readFileSync(path.join(root, 'src/server/research/engine.ts'), 'utf8');
    assert.match(engine, /keptPrimaryDespiteMissingTranslation/);
    assert.match(engine, /passageMatchesFiqhConcepts/);
    assert.match(engine, /hadithSourceLanguage/);
    assert.match(engine, /Never discard primary evidence/);
  });

  it('SSE streams clear timers on req and res close', () => {
    const server = readFileSync(path.join(root, 'server.ts'), 'utf8');
    assert.match(server, /res\.on\('close', stopStream\)/);
    assert.match(server, /req\.on\('close', stopStream\)/);
  });
});
