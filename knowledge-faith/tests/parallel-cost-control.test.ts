/**
 * Parallel cost-control: Search API only, max_results=5, no Task processors,
 * Postgres/memory cache hits, and test-env key isolation.
 */
import assert from 'node:assert/strict';
import { describe, it, beforeEach, afterEach } from 'node:test';
import {
  PARALLEL_SEARCH_ENDPOINT,
  PARALLEL_SEARCH_MAX_RESULTS,
  awaitParallelResult,
  buildParallelSearchQueries,
  clearParallelLookupMemoryCache,
  consultParallel,
  parallelLiveCallsBlocked,
  resolveParallelSearchMode,
} from '../src/server/research/parallelTask.ts';
import {
  hashParallelLookup,
  readParallelLookupCache,
  writeParallelLookupCache,
} from '../src/server/research/parallelLookupCache.ts';

const SEARCH_BODY = {
  search_id: 'search_cost_control_1',
  results: [
    {
      url: 'https://example.test/quran-2-255',
      title: 'Ayat al-Kursi',
      excerpts: ['Allah — there is no deity except Him, the Ever-Living, the Sustainer of existence.'],
    },
    {
      url: 'https://example.test/tafsir',
      title: 'Tafsir note',
      excerpts: ['The verse affirms tawhid and divine self-sufficiency for the believer.'],
    },
  ],
};

describe('Parallel cost control', () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevParallelLive = process.env.PARALLEL_LIVE;
  const prevKey = process.env.PARALLEL_API_KEY;
  const prevAiKey = process.env.PARALLEL_AI_API_KEY;

  beforeEach(() => {
    clearParallelLookupMemoryCache();
    delete process.env.PARALLEL_LIVE;
    delete process.env.DD_PARALLEL_DISABLE;
  });

  afterEach(() => {
    process.env.NODE_ENV = prevNodeEnv;
    if (prevParallelLive === undefined) delete process.env.PARALLEL_LIVE;
    else process.env.PARALLEL_LIVE = prevParallelLive;
    if (prevKey === undefined) delete process.env.PARALLEL_API_KEY;
    else process.env.PARALLEL_API_KEY = prevKey;
    if (prevAiKey === undefined) delete process.env.PARALLEL_AI_API_KEY;
    else process.env.PARALLEL_AI_API_KEY = prevAiKey;
    clearParallelLookupMemoryCache();
  });

  it('coerces expensive Task processors to fast Search mode', () => {
    assert.equal(resolveParallelSearchMode('pro'), 'fast');
    assert.equal(resolveParallelSearchMode('pro-fast'), 'fast');
    assert.equal(resolveParallelSearchMode('ultra'), 'fast');
    assert.equal(resolveParallelSearchMode('ultra8x'), 'fast');
    assert.equal(resolveParallelSearchMode('core'), 'fast');
    assert.equal(resolveParallelSearchMode('basic'), 'basic');
    assert.equal(resolveParallelSearchMode('turbo'), 'turbo');
    assert.equal(PARALLEL_SEARCH_MAX_RESULTS, 5);
  });

  it('blocks env Parallel keys in NODE_ENV=test without injected client', async () => {
    process.env.NODE_ENV = 'test';
    process.env.PARALLEL_API_KEY = 'must-not-be-used';
    assert.equal(parallelLiveCallsBlocked(), true);
    let called = false;
    const result = await consultParallel({
      question: 'What does Qur’an 2:255 mean?',
      language: 'en',
      fetchImpl: async () => {
        called = true;
        throw new Error('should not use env key path');
      },
    });
    assert.equal(called, false);
    assert.equal(result.liveCallMade, false);
    assert.equal(result.status, 'credentials_missing');
    assert.match(result.setup ?? '', /test\/fixture|PARALLEL_API_KEY was not used/i);
  });

  it('calls Search API once with max_results=5 and serves the second identical query from cache', async () => {
    process.env.NODE_ENV = 'test';
    const calls: Array<{ url: string; body: string }> = [];
    const memory = new Map<string, { queryText: string; endpoint: string; response: unknown; hitCount: number }>();
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      calls.push({ url, body: typeof init?.body === 'string' ? init.body : '' });
      assert.match(url, /\/v1\/search$/);
      assert.doesNotMatch(url, /\/v1\/tasks\//);
      const payload = JSON.parse(calls[calls.length - 1].body) as {
        mode: string;
        advanced_settings: { max_results: number };
        search_queries: string[];
      };
      assert.equal(payload.mode, 'fast');
      assert.equal(payload.advanced_settings.max_results, 5);
      assert.ok(payload.search_queries.length >= 1);
      return Response.json(SEARCH_BODY);
    };

    const first = await consultParallel({
      question: 'What does Qur’an 2:255 mean?',
      language: 'en',
      apiKey: 'test-key',
      fetchImpl,
      processor: 'pro-fast', // must be coerced away from Task API
      cache: { memory, fetchImpl },
    });
    assert.equal(first.status, 'completed');
    assert.equal(first.liveCallMade, true);
    assert.equal(first.cacheHit, false);
    assert.equal(first.processor, 'fast');
    assert.equal(first.findings.length, 2);
    assert.equal(first.endpoint, PARALLEL_SEARCH_ENDPOINT);
    assert.equal(calls.length, 1);

    const second = await consultParallel({
      question: 'What does Qur’an 2:255 mean?',
      language: 'en',
      apiKey: 'test-key',
      fetchImpl,
      processor: 'fast',
      cache: { memory, fetchImpl },
    });
    assert.equal(second.status, 'completed');
    assert.equal(second.liveCallMade, false);
    assert.equal(second.cacheHit, true);
    assert.equal(second.findings.length, 2);
    assert.equal(calls.length, 1, 'second identical query must not re-bill Parallel');
  });

  it('does not retry on 402 / 429 / 5xx', async () => {
    process.env.NODE_ENV = 'test';
    for (const status of [402, 429, 500, 503]) {
      let calls = 0;
      const result = await consultParallel({
        question: 'history of Badr',
        language: 'en',
        apiKey: 'test-key',
        fetchImpl: async () => {
          calls += 1;
          return new Response('no', { status });
        },
        cache: { memory: new Map() },
      });
      assert.equal(calls, 1, `status ${status} must not retry`);
      assert.equal(result.status, 'failed');
      assert.equal(result.liveCallMade, true);
      assert.equal(result.httpStatus, status);
      if (status === 402 || status === 429) {
        assert.equal(result.billingOrRateLimited, true);
      }
    }
  });

  it('awaitParallelResult never polls Task API or retries', async () => {
    let calls = 0;
    const result = await awaitParallelResult({
      runId: 'search_abc',
      apiKey: 'test-key',
      attempts: 8,
      fetchImpl: async () => {
        calls += 1;
        return new Response('no', { status: 500 });
      },
    });
    assert.equal(calls, 0);
    assert.equal(result.liveCallMade, false);
    assert.equal(result.status, 'completed');
    assert.equal(result.findings.length, 0);
  });

  it('hashes query+endpoint stably and blocks allowLive=false', async () => {
    const a = hashParallelLookup('hello', PARALLEL_SEARCH_ENDPOINT);
    const b = hashParallelLookup('  Hello  ', PARALLEL_SEARCH_ENDPOINT);
    assert.equal(a, b);
    const blocked = await consultParallel({
      question: 'x',
      language: 'en',
      allowLive: false,
      apiKey: 'test-key',
      fetchImpl: async () => {
        throw new Error('should not run');
      },
    });
    assert.equal(blocked.liveCallMade, false);
    assert.equal(blocked.status, 'credentials_missing');
  });

  it('builds short keyword search queries', () => {
    const queries = buildParallelSearchQueries('What does Surah Al-Baqarah verse 255 teach about Allah?', 'ta');
    assert.ok(queries.length >= 1 && queries.length <= 3);
    assert.ok(queries[0].split(' ').length <= 6);
  });

  it('memory cache read/write round-trips', async () => {
    const memory = new Map<string, { queryText: string; endpoint: string; response: unknown; hitCount: number }>();
    const miss = await readParallelLookupCache('q', PARALLEL_SEARCH_ENDPOINT, { memory, config: null });
    assert.equal(miss.hit, false);
    await writeParallelLookupCache('q', PARALLEL_SEARCH_ENDPOINT, SEARCH_BODY, { memory, config: null });
    const hit = await readParallelLookupCache('q', PARALLEL_SEARCH_ENDPOINT, { memory, config: null });
    assert.equal(hit.hit, true);
    if (hit.hit) assert.equal((hit.response as { search_id: string }).search_id, 'search_cost_control_1');
  });
});
