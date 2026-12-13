import { useCallback, useEffect, useRef, useState } from 'react';
import {
  openSeekerAuthModal,
  readSeekerSession,
  refreshSeekerSessionAndConfig,
  writeSeekerSession,
} from './seekerAuth.ts';

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra ?? {}) };
  const session = readSeekerSession();
  if (session?.token) {
    headers.Authorization = `Bearer ${session.token}`;
  }
  return headers;
}

async function readJsonBody(res: Response): Promise<{ error?: string; requiresAuth?: boolean } & Record<string, unknown>> {
  return (await res.json().catch(() => ({}))) as { error?: string; requiresAuth?: boolean } & Record<string, unknown>;
}

/** Copy init headers but drop Authorization so a healed Bearer is not concatenated with a stale one. */
function headersForAuthRetry(init?: RequestInit): Record<string, string> {
  const merged: Record<string, string> = {};
  if (init?.headers) {
    for (const [key, value] of new Headers(init.headers).entries()) {
      if (key.toLowerCase() === 'authorization') continue;
      merged[key] = value;
    }
  }
  return authHeaders(merged);
}

/** Network / WebKit "Load failed" / LTE blips — one backoff retry, then surface. */
function isTransientNetworkError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = err.message || '';
  return (
    err.name === 'TypeError'
    || /load failed|failed to fetch|networkerror|network request failed|fetch failed|aborted|timeout/i.test(msg)
  );
}

async function sleep(ms: number): Promise<void> {
  await new Promise(resolve => setTimeout(resolve, ms));
}

function requestMethod(init?: RequestInit): string {
  return String(init?.method ?? 'GET').toUpperCase();
}

/** Safe to auto-retry on transport blips — never POST/PUT/PATCH/DELETE (duplicate side effects). */
function isIdempotentMethod(method: string): boolean {
  return method === 'GET' || method === 'HEAD' || method === 'OPTIONS';
}

/**
 * fetch with a single backoff retry on transient network failures (mobile LTE ~30s drops).
 * Retries only idempotent methods by default (GET/HEAD/OPTIONS) so a lost POST response
 * cannot spawn a second paid research job. Pass `allowNonIdempotent: true` only when the
 * caller enforces its own idempotency key / dedupe.
 * Does not retry HTTP 4xx/5xx bodies — only transport failures before a response.
 */
export async function fetchWithNetworkRetry(
  url: string,
  init?: RequestInit,
  opts?: { retries?: number; backoffMs?: number; allowNonIdempotent?: boolean },
): Promise<Response> {
  const method = requestMethod(init);
  const canRetry = opts?.allowNonIdempotent === true || isIdempotentMethod(method);
  const retries = canRetry ? (opts?.retries ?? 1) : 0;
  const backoffMs = opts?.backoffMs ?? 800;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await fetch(url, init);
    } catch (err) {
      lastErr = err;
      if (attempt >= retries || !isTransientNetworkError(err) || init?.signal?.aborted) throw err;
      await sleep(backoffMs * (attempt + 1));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Load failed');
}

/**
 * On 401 requiresAuth: refresh session (cookie may still be valid while Bearer is stale),
 * retry once with the healed token, otherwise clear the ghost UI session and open sign-in.
 * Transient network errors (WebKit "Load failed") get one backoff retry.
 */
function isResearchUrl(url: string): boolean {
  return /\/api\/research\//i.test(url);
}

async function fetchJson<T>(url: string, init: RequestInit, retried = false): Promise<T> {
  let res: Response;
  try {
    // Auth heal may re-enter with retried=true (0 network retries). Otherwise GET-only transport retry.
    res = await fetchWithNetworkRetry(url, init, { retries: retried ? 0 : 1, backoffMs: 700 });
  } catch (err) {
    if (isTransientNetworkError(err)) {
      throw new Error(
        isResearchUrl(url)
          ? 'Connection interrupted while research was still running. Tap Retry — the server may already have results.'
          : 'Connection interrupted. Tap Retry.',
      );
    }
    throw err;
  }
  const body = await readJsonBody(res);
  if (res.status === 401 && body.requiresAuth) {
    if (!retried) {
      const { session } = await refreshSeekerSessionAndConfig();
      if (session?.token) {
        return fetchJson<T>(
          url,
          {
            ...init,
            headers: headersForAuthRetry(init),
          },
          true,
        );
      }
    }
    writeSeekerSession(null);
    openSeekerAuthModal();
    throw new Error(body.error ?? `Request failed (${res.status})`);
  }
  if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
  return body as T;
}

export const getJson = <T,>(url: string) => fetchJson<T>(url, { headers: authHeaders() });

export const postJson = <T,>(url: string, body: unknown) =>
  fetchJson<T>(url, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(body),
  });

/**
 * Authenticated fetch that heals stale Bearer once on 401 requiresAuth.
 * Returns the Response (does not throw on 4xx) so callers can branch on status.
 */
export async function authFetch(
  url: string,
  init?: RequestInit,
  opts?: { allowNonIdempotent?: boolean },
): Promise<Response> {
  const withAuth: RequestInit = {
    ...init,
    credentials: init?.credentials ?? 'include',
    headers: authHeaders(
      init?.headers
        ? Object.fromEntries(new Headers(init.headers).entries())
        : undefined,
    ),
  };
  let res = await fetchWithNetworkRetry(url, withAuth, {
    allowNonIdempotent: opts?.allowNonIdempotent,
  });
  if (res.status === 401) {
    const body = await res.clone().json().catch(() => ({})) as { requiresAuth?: boolean };
    if (body.requiresAuth) {
      const { session } = await refreshSeekerSessionAndConfig();
      if (session?.token) {
        res = await fetchWithNetworkRetry(
          url,
          { ...withAuth, headers: headersForAuthRetry(withAuth) },
          { allowNonIdempotent: opts?.allowNonIdempotent, retries: 0 },
        );
      }
    }
  }
  return res;
}

export interface Remote<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  reload: () => void;
}

/** Fetches `url` whenever it changes; a null url leaves the state idle. */
export function useRemote<T>(url: string | null): Remote<T> {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({
    data: null,
    error: null,
    loading: Boolean(url),
  });
  const [nonce, setNonce] = useState(0);
  const loadedUrlRef = useRef<string | null>(null);

  useEffect(() => {
    if (!url) {
      loadedUrlRef.current = null;
      setState({ data: null, error: null, loading: false });
      return;
    }
    let active = true;
    const urlChanged = loadedUrlRef.current !== url;
    loadedUrlRef.current = url;
    // URL change: drop prior payload so a new question/reportId cannot flash the previous dossier.
    // Same-URL reload (job polling): keep prior data so progress UI does not unmount/remount.
    setState(prev => ({
      data: urlChanged ? null : prev.data,
      error: null,
      loading: true,
    }));
    getJson<T>(url)
      .then(data => active && setState({ data, error: null, loading: false }))
      .catch((err: Error) =>
        active &&
        setState(prev => ({
          data: urlChanged ? null : prev.data,
          error: err.message,
          loading: false,
        })),
      );
    return () => {
      active = false;
    };
  }, [url, nonce]);

  const reload = useCallback(() => setNonce(n => n + 1), []);
  return { ...state, reload };
}
