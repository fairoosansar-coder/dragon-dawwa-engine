import { accountStorageKey } from './seekerAuth.ts';
import type { ResearchJobResponse, ResearchNoticeId, ResearchScope } from '../shared/contracts/v1.ts';
import type { ResearchDeskName } from './route.ts';
import type { Lang } from '../shared/sources.ts';
import { postJson } from './api.ts';
import { getPodcastHostLabel } from './podcastHost.ts';

const HISTORY_KEY = 'kf-research-history';

export interface StoredResearch {
  id: string;
  question: string;
  language: string;
  scope: string;
  savedAt: string;
  response: ResearchJobResponse;
}

export function researchRoot(scope: ResearchScope): string {
  return scope === 'knowledge' ? 'hub' : scope;
}

/** Canonical Unified Research Desk entry; optional `q` seeds the ask box from scripture/study prompts. */
export function openUnifiedResearchDeskHref(question?: string | null, lang?: string | null): string {
  const params = new URLSearchParams();
  if (lang?.trim()) params.set('lang', lang.trim());
  const asked = question?.replace(/\s+/g, ' ').trim().slice(0, 4000);
  if (asked) params.set('q', asked);
  const query = params.toString();
  return query ? `#/hub/research?${query}` : '#/hub/research';
}

export function researchHref(
  scope: ResearchScope,
  jobId: string,
  lang: Lang,
  forwarded: boolean,
  bookId?: number | null,
  question?: string,
  reportId?: string | null,
): string {
  const params = new URLSearchParams({ job: jobId, lang });
  if (forwarded) params.set('fwd', '1');
  if (bookId && bookId > 0) params.set('book', String(bookId));
  if (question?.trim()) params.set('q', question.trim().slice(0, 4000));
  if (reportId?.trim()) params.set('reportId', reportId.trim());
  return `#/${researchRoot(scope)}/research?${params.toString()}`;
}

/** Fiqh and Seerah keep their own page. Other desks use the scope address. */
export function researchDeskHref(
  desk: ResearchDeskName,
  scope: ResearchScope,
  jobId: string,
  lang: Lang,
  forwarded: boolean,
  bookId?: number | null,
  question?: string,
  reportId?: string | null,
): string {
  if (desk === 'fiqh' || desk === 'seerah') {
    const params = new URLSearchParams({ job: jobId, lang });
    if (forwarded) params.set('fwd', '1');
    if (question?.trim()) params.set('q', question.trim().slice(0, 4000));
    if (reportId?.trim()) params.set('reportId', reportId.trim());
    return `#/hub/${desk}?${params.toString()}`;
  }
  return researchHref(scope, jobId, lang, forwarded, bookId, question, reportId);
}

export function readResearchHistory(): StoredResearch[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(accountStorageKey(HISTORY_KEY)) || '[]') as StoredResearch[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function rememberResearch(item: StoredResearch) {
  const next = [item, ...readResearchHistory().filter(entry => entry.id !== item.id)].slice(0, 20);
  localStorage.setItem(accountStorageKey(HISTORY_KEY), JSON.stringify(next));
}

export interface StartedResearch {
  action: 'research' | 'forward' | 'clarify';
  id?: string;
  scope?: ResearchScope;
  noticeId?: ResearchNoticeId | null;
  clarificationId?: 'meaning' | null;
}

export async function beginResearch(input: {
  question: string;
  entry: ResearchScope;
  desk?: ResearchDeskName;
  lang: Lang;
  bookId?: number | null;
  forwarded?: boolean;
  clarified?: boolean;
  priorQuestion?: string | null;
  force?: boolean;
  domainContext?: string | null;
}): Promise<StartedResearch> {
  return postJson<StartedResearch>('/api/research/jobs', {
    question: input.question,
    lang: input.lang,
    entry: input.entry,
    desk: input.desk ?? input.entry,
    bookId: input.bookId ?? null,
    forwarded: input.forwarded === true,
    clarified: input.clarified === true,
    priorQuestion: input.priorQuestion ?? null,
    force: input.force === true,
    hostName: getPodcastHostLabel(),
    domainContext: input.domainContext ?? null,
  });
}

export function noticeText(id: ResearchNoticeId | null | undefined, t: Record<string, string>): string | null {
  if (id === 'forward-hadith') return t.noticeForwardHadith;
  if (id === 'forward-quran') return t.noticeForwardQuran;
  if (id === 'forward-books') return t.noticeForwardBooks;
  if (id === 'forward-knowledge') return t.noticeForwardKnowledge;
  return null;
}
