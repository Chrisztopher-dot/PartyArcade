import net from 'node:net';

/**
 * Checks whether a hostname or IP literal targets loopback, private RFC1918,
 * link-local / cloud metadata (169.254.169.254), or internal cluster domains.
 */
export function isPrivateOrInternalHost(rawHostname: string): boolean {
  const host = rawHostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }

  const ipVersion = net.isIP(host);
  if (ipVersion === 4) {
    const parts = host.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // AWS IMDS / link-local
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    return false;
  }

  if (ipVersion === 6) {
    if (host === '::' || host === '::1') return true;
    if (host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) return true;
    if (host.startsWith('::ffff:')) {
      return isPrivateOrInternalHost(host.slice('::ffff:'.length));
    }
    return false;
  }

  return false;
}

/**
 * Validates an outbound URL against HTTPS and SSRF/internal-host policies.
 * HTTP to localhost/127.0.0.1 is allowed strictly outside production.
 */
export function assertSafeExternalUrl(url: URL, isProd: boolean, label: string): void {
  const isLocalDevHttp =
    !isProd &&
    url.protocol === 'http:' &&
    (url.hostname === 'localhost' || url.hostname === '127.0.0.1');

  if (url.protocol !== 'https:' && !isLocalDevHttp) {
    throw new Error(`${label} must use HTTPS (HTTP allowed only for localhost in dev).`);
  }

  if (isProd && isPrivateOrInternalHost(url.hostname)) {
    throw new Error(`${label} must not target loopback, link-local, or private network hosts in production.`);
  }
}

/**
 * Reads a Fetch JSON response with a strict streaming byte cap to prevent
 * upstream OOM DoS from oversized or malicious payloads.
 */
export async function readBoundedJson(res: Response, maxBytes: number): Promise<unknown> {
  const contentLengthHeader = res.headers.get('content-length');
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new Error(`Upstream response exceeded ${maxBytes} byte limit`);
    }
  }

  if (!res.body) {
    const text = await res.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) {
      throw new Error(`Upstream response exceeded ${maxBytes} byte limit`);
    }
    return JSON.parse(text);
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error(`Upstream response exceeded ${maxBytes} byte limit`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = Buffer.concat(chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength)));
  return JSON.parse(merged.toString('utf8'));
}
