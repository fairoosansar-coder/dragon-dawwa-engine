import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { UpstreamError } from '../src/server/http.ts';
import { MEDIA_TOO_LARGE, probeMedia, readMedia } from '../src/server/media.ts';

const BIG = 21 * 1024 * 1024;
const OK_URL = new URL('https://d1.islamhouse.com/data/ta/ih_books/single/example.pdf');

function fakeResponse(init: {
  ok?: boolean;
  status?: number;
  length?: number | null;
  body?: ArrayBuffer;
}): Response {
  const headers = new Headers();
  if (init.length != null) headers.set('content-length', String(init.length));
  headers.set('content-type', 'application/pdf');
  const body = init.body ?? new ArrayBuffer(0);
  return {
    ok: init.ok ?? true,
    status: init.status ?? 200,
    url: OK_URL.toString(),
    headers,
    arrayBuffer: async () => body,
    body: { cancel: async () => undefined },
  } as unknown as Response;
}

describe('library media size limit', () => {
  afterEach(() => {
    mock.restoreAll();
  });

  it('rejects oversized Content-Length with 413 and the reader message', async () => {
    mock.method(globalThis, 'fetch', async () => fakeResponse({ length: BIG }));

    await assert.rejects(
      () => readMedia(OK_URL),
      (err: unknown) => {
        assert.ok(err instanceof UpstreamError);
        assert.equal(err.status, 413);
        assert.equal(err.message, MEDIA_TOO_LARGE);
        return true;
      },
    );
  });

  it('probeMedia rejects oversized files without reading the body', async () => {
    let cancelled = false;
    mock.method(globalThis, 'fetch', async () => {
      const response = fakeResponse({ length: BIG });
      return {
        ...response,
        body: {
          cancel: async () => {
            cancelled = true;
          },
        },
      } as unknown as Response;
    });

    await assert.rejects(
      () => probeMedia(OK_URL),
      (err: unknown) => err instanceof UpstreamError && err.status === 413 && err.message === MEDIA_TOO_LARGE,
    );
    assert.equal(cancelled, true);
  });

  it('accepts files within the reader limit', async () => {
    const bytes = new Uint8Array([37, 80, 68, 70]).buffer; // %PDF
    mock.method(globalThis, 'fetch', async () => fakeResponse({ length: bytes.byteLength, body: bytes }));
    const file = await readMedia(OK_URL);
    assert.equal(file.type, 'application/pdf');
    assert.equal(file.body.length, 4);
  });

  it('probeMedia rejects oversized chunked bodies when Content-Length is missing', async () => {
    const oversized = new Uint8Array(BIG);
    mock.method(globalThis, 'fetch', async () => {
      let pulled = false;
      return {
        ok: true,
        status: 200,
        url: OK_URL.toString(),
        headers: new Headers({ 'content-type': 'application/pdf' }),
        arrayBuffer: async () => oversized.buffer,
        body: {
          getReader: () => ({
            read: async () => {
              if (pulled) return { done: true as const, value: undefined };
              pulled = true;
              return { done: false as const, value: oversized };
            },
            cancel: async () => undefined,
          }),
        },
      } as unknown as Response;
    });

    await assert.rejects(
      () => probeMedia(OK_URL),
      (err: unknown) => err instanceof UpstreamError && err.status === 413 && err.message === MEDIA_TOO_LARGE,
    );
  });

  it('probeMedia verifies decoded size when Content-Encoding is set', async () => {
    const oversized = new Uint8Array(BIG);
    mock.method(globalThis, 'fetch', async () => {
      let pulled = false;
      return {
        ok: true,
        status: 200,
        url: OK_URL.toString(),
        headers: new Headers({
          'content-type': 'application/pdf',
          'content-length': String(1024),
          'content-encoding': 'gzip',
        }),
        arrayBuffer: async () => oversized.buffer,
        body: {
          getReader: () => ({
            read: async () => {
              if (pulled) return { done: true as const, value: undefined };
              pulled = true;
              return { done: false as const, value: oversized };
            },
            cancel: async () => undefined,
          }),
        },
      } as unknown as Response;
    });

    await assert.rejects(
      () => probeMedia(OK_URL),
      (err: unknown) => err instanceof UpstreamError && err.status === 413 && err.message === MEDIA_TOO_LARGE,
    );
  });
});
