/**
 * NCBI E-utilities PubMed client for Agent 06 (Modern Science / 1-Step-Ahead).
 * esearch → esummary; NCBI_API_KEY optional (higher rate limit).
 */

import { UpstreamError } from '../../http.ts';

export const PUBMED_ESEARCH_URL = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi';
export const PUBMED_ESUMMARY_URL = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi';

export interface PubMedArticle {
  pmid: string;
  title: string;
  journal: string | null;
  year: number | null;
  authors: string[];
  doi: string | null;
  url: string;
  /** Short mechanism / abstract snippet when present in summary. */
  mechanism: string | null;
  provider: 'pubmed';
}

export interface PubMedSearchResult {
  ok: boolean;
  query: string;
  articles: PubMedArticle[];
  detail: string;
  liveCallMade: boolean;
}

export interface PubMedClientPorts {
  fetchImpl?: typeof fetch;
  apiKey?: string;
  fixtureArticles?: PubMedArticle[];
  retmax?: number;
}

function underTest(): boolean {
  return process.env.NODE_TEST_CONTEXT != null || process.env.NODE_ENV === 'test';
}

function resolveApiKey(ports?: PubMedClientPorts): string {
  return (ports?.apiKey ?? process.env.NCBI_API_KEY ?? '').trim();
}

function yearFromPubDate(pubdate: unknown): number | null {
  const raw = String(pubdate || '');
  const m = raw.match(/\b(19|20)\d{2}\b/);
  return m ? Number(m[0]) : null;
}

export function parsePubMedEsummary(
  body: unknown,
  idList: string[],
): PubMedArticle[] {
  const root = body && typeof body === 'object' ? (body as { result?: Record<string, unknown> }) : null;
  const result = root?.result;
  if (!result || typeof result !== 'object') return [];
  const articles: PubMedArticle[] = [];
  for (const pmid of idList) {
    const row = result[pmid];
    if (!row || typeof row !== 'object') continue;
    const item = row as Record<string, unknown>;
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    if (!title) continue;
    const authors: string[] = [];
    if (Array.isArray(item.authors)) {
      for (const a of item.authors) {
        if (!a || typeof a !== 'object') continue;
        const name = (a as { name?: unknown }).name;
        if (typeof name === 'string' && name.trim()) authors.push(name.trim());
      }
    }
    let doi: string | null = null;
    if (Array.isArray(item.articleids)) {
      for (const id of item.articleids) {
        if (!id || typeof id !== 'object') continue;
        const typed = id as { idtype?: string; value?: string };
        if (typed.idtype === 'doi' && typed.value) {
          doi = typed.value;
          break;
        }
      }
    }
    const journal = typeof item.fulljournalname === 'string'
      ? item.fulljournalname
      : typeof item.source === 'string'
        ? item.source
        : null;
    articles.push({
      pmid,
      title,
      journal,
      year: yearFromPubDate(item.pubdate),
      authors: authors.slice(0, 8),
      doi,
      url: `https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(pmid)}/`,
      mechanism: null,
      provider: 'pubmed',
    });
  }
  return articles;
}

export async function searchPubMed(
  query: string,
  signal?: AbortSignal,
  ports: PubMedClientPorts = {},
): Promise<PubMedSearchResult> {
  const phrase = String(query || '').trim().slice(0, 300);
  if (!phrase) {
    return {
      ok: false,
      query: '',
      articles: [],
      detail: 'Empty PubMed query.',
      liveCallMade: false,
    };
  }

  if (ports.fixtureArticles) {
    return {
      ok: true,
      query: phrase,
      articles: ports.fixtureArticles,
      detail: `Fixture PubMed articles=${ports.fixtureArticles.length}`,
      liveCallMade: false,
    };
  }

  if (underTest() && !ports.fetchImpl) {
    return {
      ok: true,
      query: phrase,
      articles: [],
      detail: 'PubMed live HTTP skipped under NODE_TEST_CONTEXT (inject fixtureArticles / fetchImpl).',
      liveCallMade: false,
    };
  }

  const fetchImpl = ports.fetchImpl ?? fetch;
  const apiKey = resolveApiKey(ports);
  const retmax = Math.min(8, Math.max(1, ports.retmax ?? 3));
  const esearch = new URL(PUBMED_ESEARCH_URL);
  esearch.searchParams.set('db', 'pubmed');
  esearch.searchParams.set('retmode', 'json');
  esearch.searchParams.set('retmax', String(retmax));
  esearch.searchParams.set('term', phrase);
  if (apiKey) esearch.searchParams.set('api_key', apiKey);

  let searchResponse: Response;
  try {
    searchResponse = await fetchImpl(esearch.toString(), {
      signal: signal
        ? (typeof AbortSignal.any === 'function'
          ? AbortSignal.any([signal, AbortSignal.timeout(12_000)])
          : signal)
        : AbortSignal.timeout(12_000),
      headers: {
        Accept: 'application/json',
        'User-Agent': 'DragonDawwa/1.0 (+research; pubmed eutils)',
      },
    });
  } catch (err) {
    if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
      throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    }
    return {
      ok: false,
      query: phrase,
      articles: [],
      detail: `PubMed esearch failed: ${err instanceof Error ? err.message : 'network error'}`,
      liveCallMade: true,
    };
  }
  if (!searchResponse.ok) {
    if (searchResponse.status === 429) throw new UpstreamError('PubMed asked us to wait.', 429);
    return {
      ok: false,
      query: phrase,
      articles: [],
      detail: `PubMed esearch HTTP ${searchResponse.status}.`,
      liveCallMade: true,
    };
  }
  const searchBody = (await searchResponse.json()) as {
    esearchresult?: { idlist?: string[] };
  };
  const idList = Array.isArray(searchBody.esearchresult?.idlist)
    ? searchBody.esearchresult!.idlist!.filter(Boolean)
    : [];
  if (!idList.length) {
    return {
      ok: true,
      query: phrase,
      articles: [],
      detail: 'PubMed esearch returned no PMIDs.',
      liveCallMade: true,
    };
  }

  const esummary = new URL(PUBMED_ESUMMARY_URL);
  esummary.searchParams.set('db', 'pubmed');
  esummary.searchParams.set('retmode', 'json');
  esummary.searchParams.set('id', idList.join(','));
  if (apiKey) esummary.searchParams.set('api_key', apiKey);

  let summaryResponse: Response;
  try {
    summaryResponse = await fetchImpl(esummary.toString(), {
      signal: signal
        ? (typeof AbortSignal.any === 'function'
          ? AbortSignal.any([signal, AbortSignal.timeout(12_000)])
          : signal)
        : AbortSignal.timeout(12_000),
      headers: {
        Accept: 'application/json',
        'User-Agent': 'DragonDawwa/1.0 (+research; pubmed eutils)',
      },
    });
  } catch (err) {
    if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
      throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    }
    return {
      ok: false,
      query: phrase,
      articles: [],
      detail: `PubMed esummary failed: ${err instanceof Error ? err.message : 'network error'}`,
      liveCallMade: true,
    };
  }
  if (!summaryResponse.ok) {
    return {
      ok: false,
      query: phrase,
      articles: [],
      detail: `PubMed esummary HTTP ${summaryResponse.status}.`,
      liveCallMade: true,
    };
  }
  const summaryBody = await summaryResponse.json();
  // Keep mechanism null for bibliographic esummary records (no abstract fetched).
  const articles = parsePubMedEsummary(summaryBody, idList);

  return {
    ok: true,
    query: phrase,
    articles,
    detail: articles.length
      ? `PubMed opened ${articles.length} bibliographic record(s).`
      : 'PubMed esummary returned no articles.',
    liveCallMade: true,
  };
}

export function formatPubMedEvidenceLines(result: PubMedSearchResult): string[] {
  const lines: string[] = [];
  for (const a of result.articles.slice(0, 5)) {
    const mechanismPart = a.mechanism
      ? ` · mechanism=${a.mechanism.slice(0, 220)}`
      : ' · bibliographic record (no abstract/mechanism from esummary)';
    lines.push(
      `PubMed (Agent 06): PMID ${a.pmid} · ${a.journal || 'journal —'} · ${a.year ?? 'year —'} · ${a.title}${a.doi ? ` · doi:${a.doi}` : ''}${mechanismPart} (${a.url})`,
    );
  }
  if (!result.ok && result.detail) lines.push(`PubMed status: ${result.detail}`);
  return lines;
}
