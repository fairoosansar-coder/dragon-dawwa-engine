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

function hasContentEncoding(response: Response): boolean {
  const encoding = response.headers.get('content-encoding');
  return Boolean(encoding && encoding !== 'identity');
}

async function fetchIslamHouse(url: URL): Promise<Response> {
  return fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(20_000),
    headers: { 'User-Agent': 'DragonDawwa/1.0' },
  });
}

/** Stream the body and refuse once it exceeds the reader limit (chunked / decoded). */
async function readBoundedBody(response: Response): Promise<Buffer> {
  if (!response.body || typeof (response.body as ReadableStream<Uint8Array>).getReader !== 'function') {
    const body = Buffer.from(await response.arrayBuffer());
    assertFitsReader(body.length);
    return body;
  }
  const reader = (response.body as ReadableStream<Uint8Array>).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > MAX_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw new UpstreamError(MEDIA_TOO_LARGE, 413);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks, total);
}

/**
 * Size check for `?check=1`.
 * Content-Length alone is enough when the body is not encoded; otherwise (or when the
 * header is missing) stream a bounded decoded-body check so the UI never embeds a 413.
 */
export async function probeMedia(url: URL): Promise<{ type: string; length: number }> {
  const response = await fetchIslamHouse(url);
  assertIslamHouseFile(response);
  const declared = Number(response.headers.get('content-length') || 0);
  const type = response.headers.get('content-type') || 'application/octet-stream';
  if (declared > MAX_BYTES) {
    await response.body?.cancel().catch(() => undefined);
    throw new UpstreamError(MEDIA_TOO_LARGE, 413);
  }
  // Wire Content-Length is not the decoded size when Content-Encoding is set.
  if (declared > 0 && !hasContentEncoding(response)) {
    await response.body?.cancel().catch(() => undefined);
    return { type, length: declared };
  }
  const body = await readBoundedBody(response);
  return { type, length: body.length };
}

export async function readMedia(url: URL): Promise<{ type: string; body: Buffer }> {
  const response = await fetchIslamHouse(url);
  assertIslamHouseFile(response);
  const declared = Number(response.headers.get('content-length') || 0);
  if (declared > MAX_BYTES) {
    await response.body?.cancel().catch(() => undefined);
    throw new UpstreamError(MEDIA_TOO_LARGE, 413);
  }
  const body =
    declared > 0 && !hasContentEncoding(response)
      ? Buffer.from(await response.arrayBuffer())
      : await readBoundedBody(response);
  assertFitsReader(body.length);
  return { type: response.headers.get('content-type') || 'application/octet-stream', body };
}
