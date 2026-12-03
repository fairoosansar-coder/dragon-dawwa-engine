import { UpstreamError } from './http.ts';
import { MEDIA_TOO_LARGE } from '../shared/libraryMedia.ts';

export { MEDIA_TOO_LARGE } from '../shared/libraryMedia.ts';

const MAX_BYTES = 20 * 1024 * 1024;

/** Only IslamHouse attachment files. Arbitrary URLs are refused. */
export function allowedMediaUrl(raw: string): URL | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password) return null;
  if (url.hostname !== 'd1.islamhouse.com') return null;
  if (!url.pathname.startsWith('/data/')) return null;
  return url;
}

export function mediaViewUrl(sourceUrl: string, kind: 'pdf' | 'audio' | 'video' | 'file'): string {
  if (kind !== 'pdf') return sourceUrl;
  return `/api/library/media?url=${encodeURIComponent(sourceUrl)}`;
}

function assertIslamHouseFile(response: Response): URL {
  const finalUrl = new URL(response.url);
  if (finalUrl.hostname !== 'd1.islamhouse.com' || !finalUrl.pathname.startsWith('/data/')) {
    throw new UpstreamError('The file moved off the IslamHouse file host.', 502);
  }
  if (!response.ok) throw new UpstreamError(`The file host returned ${response.status}.`, 502);
  return finalUrl;
}

function assertFitsReader(length: number): void {
  if (length > MAX_BYTES) throw new UpstreamError(MEDIA_TOO_LARGE, 413);
}

async function fetchIslamHouse(url: URL): Promise<Response> {
  return fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(20_000),
    headers: { 'User-Agent': 'DragonDawwa/1.0' },
  });
}

/**
 * Size check only (cancels the body). Used by `?check=1` so the Publication file
 * UI can refuse oversized PDFs before embedding the proxy URL.
 */
export async function probeMedia(url: URL): Promise<{ type: string; length: number }> {
  const response = await fetchIslamHouse(url);
  assertIslamHouseFile(response);
  const length = Number(response.headers.get('content-length') || 0);
  await response.body?.cancel().catch(() => undefined);
  assertFitsReader(length);
  return {
    type: response.headers.get('content-type') || 'application/octet-stream',
    length,
  };
}

export async function readMedia(url: URL): Promise<{ type: string; body: Buffer }> {
  const response = await fetchIslamHouse(url);
  assertIslamHouseFile(response);
  const length = Number(response.headers.get('content-length') || 0);
  assertFitsReader(length);
  const body = Buffer.from(await response.arrayBuffer());
  assertFitsReader(body.length);
  return { type: response.headers.get('content-type') || 'application/octet-stream', body };
}
