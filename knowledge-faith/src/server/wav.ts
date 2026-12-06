/** Wraps raw signed 16-bit little-endian mono PCM in a WAV container. */
export function pcmToWav(pcm: Buffer, sampleRate: number): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

export function toWavBase64(base64: string, mimeType: string | undefined): string {
  const mime = (mimeType ?? '').toLowerCase();
  if (mime.includes('wav')) return base64;
  const rate = Number(/rate=(\d+)/.exec(mime)?.[1] ?? 24000);
  return pcmToWav(Buffer.from(base64, 'base64'), rate).toString('base64');
}

/** Peel PCM payload from a mono 16-bit WAV (returns null when the container is unexpected). */
export function wavPcmPayload(wav: Buffer): { pcm: Buffer; sampleRate: number } | null {
  if (wav.length < 44) return null;
  if (wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') return null;
  let offset = 12;
  let sampleRate = 0;
  let pcm: Buffer | null = null;
  while (offset + 8 <= wav.length) {
    const id = wav.toString('ascii', offset, offset + 4);
    const size = wav.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === 'fmt ' && size >= 16 && body + 16 <= wav.length) {
      const format = wav.readUInt16LE(body);
      const channels = wav.readUInt16LE(body + 2);
      const bits = wav.readUInt16LE(body + 14);
      sampleRate = wav.readUInt32LE(body + 4);
      if (format !== 1 || channels !== 1 || bits !== 16 || !(sampleRate > 0)) return null;
    } else if (id === 'data') {
      pcm = wav.subarray(body, Math.min(wav.length, body + size));
      break;
    }
    offset = body + size + (size % 2);
  }
  if (!pcm || !(sampleRate > 0)) return null;
  return { pcm, sampleRate };
}

/** Concatenate mono 16-bit WAV clips that share a sample rate (Gemini AI multi-chunk rescue). */
export function stitchMonoWavBase64(parts: readonly string[]): string {
  if (!parts.length) return '';
  if (parts.length === 1) return parts[0]!;
  const decoded = parts.map(part => wavPcmPayload(Buffer.from(part, 'base64')));
  if (decoded.some(d => !d)) {
    // Fallback: keep the first clip rather than inventing a corrupt container.
    return parts[0]!;
  }
  const rate = decoded[0]!.sampleRate;
  if (decoded.some(d => d!.sampleRate !== rate)) return parts[0]!;
  const pcm = Buffer.concat(decoded.map(d => d!.pcm));
  return pcmToWav(pcm, rate).toString('base64');
}
