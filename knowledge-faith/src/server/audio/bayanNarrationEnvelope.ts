import { open } from 'node:fs/promises';
import { BAYAN_RMS_FRAME_MS } from '../../shared/research/bayanNarrationTiming.ts';
import { readPcmWavHeader } from './ffmpegTools.ts';

/** Store 25 small loudness measurements per second from the isolated voice clip. */
export async function bayanNarrationEnvelope(wav: string, signal?: AbortSignal): Promise<string | undefined> {
  const header = readPcmWavHeader(wav);
  if (!header || header.bitsPerSample !== 16) return undefined;
  const { channels, sampleRate, dataOffset, dataBytes } = header;
  const samplesPerWindow = Math.max(1, Math.round(sampleRate * BAYAN_RMS_FRAME_MS / 1000)) * channels;
  const windowBytes = samplesPerWindow * 2;
  const handle = await open(wav, 'r');
  try {
    if (dataBytes % (2 * channels) || dataOffset + dataBytes > (await handle.stat()).size) return undefined;
    const envelope = Buffer.alloc(Math.ceil(dataBytes / windowBytes));
    // Read fixed-size batches to bound memory for longer chapters and yield between reads.
    const batch = Buffer.alloc(Math.min(dataBytes, windowBytes * 16));
    let frame = 0;
    for (let offset = 0; offset < dataBytes; offset += batch.length) {
      signal?.throwIfAborted();
      const size = Math.min(batch.length, dataBytes - offset);
      let read = 0;
      while (read < size) {
        const { bytesRead } = await handle.read(batch, read, size - read, dataOffset + offset + read);
        if (!bytesRead) return undefined;
        read += bytesRead;
      }
      for (let start = 0; start < size; start += windowBytes) {
        const end = Math.min(size, start + windowBytes);
        let squares = 0;
        for (let i = start; i < end; i += 2) {
          const sample = batch.readInt16LE(i) / 32768;
          squares += sample * sample;
        }
        envelope[frame++] = Math.round(255 * Math.sqrt(squares / ((end - start) / 2)));
      }
    }
    return envelope.toString('base64');
  } finally {
    await handle.close();
  }
}
