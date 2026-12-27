import type { Language } from '../types';

export interface ShareablePack {
  title?: string;
  language: Language;
  kind: 'trivia' | 'imposter' | 'draw';
  words: string[];
}

const MAX_ENCODED_LEN = 12_000;
const HASH_PREFIX_ZLIB = 'pack=z1.';
const HASH_PREFIX_RAW = 'pack=b1.';

function sanitizePackText(raw: string, maxLen: number): string {
  // eslint-disable-next-line no-control-regex
  return raw.replace(/[\u0000-\u001F\u007F]/g, '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64: string): Uint8Array {
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLen));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

const MAX_DECOMPRESSED_BYTES = 24_000;

async function compressRaw(bytes: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const cs = new CompressionStream('deflate-raw');
    const writer = cs.writable.getWriter();
    const writePromise = (async () => {
      await writer.write(bytes as BufferSource);
      await writer.close();
    })();
    const readPromise = new Response(cs.readable).arrayBuffer();
    const [, buf] = await Promise.all([writePromise, readPromise]);
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

async function decompressRaw(bytes: Uint8Array, maxBytes = MAX_DECOMPRESSED_BYTES): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === 'undefined') return null;
  try {
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    const reader = ds.readable.getReader();

    const writePromise = (async () => {
      try {
        await writer.write(bytes as BufferSource);
        await writer.close();
      } catch {
        // Reader may abort early if payload exceeds maxBytes
      }
    })();

    const chunks: Uint8Array[] = [];
    let total = 0;
    let exceeded = false;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          exceeded = true;
          await reader.cancel();
          break;
        }
        chunks.push(value);
      }
    }
    await writePromise;
    if (exceeded) return null;

    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return out;
  } catch {
    return null;
  }
}

export function normalizeShareablePack(input: unknown): ShareablePack | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const rec = input as Record<string, unknown>;
  if (
    Object.prototype.hasOwnProperty.call(rec, '__proto__') ||
    Object.prototype.hasOwnProperty.call(rec, 'constructor') ||
    Object.prototype.hasOwnProperty.call(rec, 'prototype')
  ) {
    return null;
  }

  const language: Language = rec.language === 'en' ? 'en' : 'sv';
  const kind =
    rec.kind === 'trivia' || rec.kind === 'imposter' || rec.kind === 'draw' ? rec.kind : 'draw';
  const rawWords = Array.isArray(rec.words) ? rec.words : [];
  const words = rawWords
    .filter((w): w is string => typeof w === 'string')
    .map((w) => sanitizePackText(w, 32))
    .filter((w) => w.length >= 2)
    .slice(0, 60);

  if (words.length === 0) return null;

  const title = typeof rec.title === 'string' ? sanitizePackText(rec.title, 60) : undefined;
  return {
    ...(title ? { title } : {}),
    language,
    kind,
    words,
  };
}

/** Encode a custom pack into a compact URL hash fragment (`pack=z1...` or `pack=b1...`). */
export async function encodePackToHash(pack: ShareablePack): Promise<string> {
  const safe = normalizeShareablePack(pack);
  if (!safe) throw new Error('Invalid pack');
  const jsonBytes = new TextEncoder().encode(JSON.stringify(safe));
  const compressed = await compressRaw(jsonBytes);
  if (compressed && compressed.length < jsonBytes.length) {
    return `#${HASH_PREFIX_ZLIB}${bytesToBase64Url(compressed)}`;
  }
  return `#${HASH_PREFIX_RAW}${bytesToBase64Url(jsonBytes)}`;
}

/** Extract and safely decode a `#pack=...` fragment (accepts full URL, `#hash`, or raw value). */
export async function decodePackFromHash(rawInput: string): Promise<ShareablePack | null> {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.length > MAX_ENCODED_LEN) return null;
  const hashIdx = trimmed.indexOf('#');
  const fragment = hashIdx >= 0 ? trimmed.slice(hashIdx + 1) : trimmed;

  let jsonText: string | null = null;
  try {
    if (fragment.startsWith(HASH_PREFIX_ZLIB)) {
      const payload = fragment.slice(HASH_PREFIX_ZLIB.length);
      if (payload.length > MAX_ENCODED_LEN) return null;
      const decompressed = await decompressRaw(base64UrlToBytes(payload));
      if (!decompressed || decompressed.length > 24_000) return null;
      jsonText = new TextDecoder().decode(decompressed);
    } else if (fragment.startsWith(HASH_PREFIX_RAW)) {
      const payload = fragment.slice(HASH_PREFIX_RAW.length);
      if (payload.length > MAX_ENCODED_LEN) return null;
      const bytes = base64UrlToBytes(payload);
      if (bytes.length > 24_000) return null;
      jsonText = new TextDecoder().decode(bytes);
    } else {
      return null;
    }

    const parsed = JSON.parse(jsonText) as unknown;
    return normalizeShareablePack(parsed);
  } catch {
    return null;
  }
}

export function isSixCharShareCode(raw: string): boolean {
  return /^[A-Za-z0-9]{6}$/.test(raw.trim());
}
