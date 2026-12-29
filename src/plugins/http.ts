import { Platform } from 'react-native';

function resolveDefaultLocalProxy(): string {
  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.hostname) {
    const proto = window.location.protocol === 'https:' ? 'https:' : 'http:';
    return `${proto}//${window.location.hostname}:3002`;
  }
  return 'http://localhost:3002';
}

export const DEFAULT_LOCAL_PROXY = resolveDefaultLocalProxy();

let activeProxyBase = DEFAULT_LOCAL_PROXY;

function rewriteLocalhostForLan(url: string): string {
  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.hostname) {
    const host = window.location.hostname;
    if (host && host !== 'localhost' && host !== '127.0.0.1') {
      return url.replace(/^(https?:\/\/)(?:localhost|127\.0\.0\.1)(:\d+)?/i, `$1${host}$2`);
    }
  }
  return url;
}

export function setDevProxyBase(url: string) {
  const cleaned = rewriteLocalhostForLan(String(url || '').trim().replace(/\/+$/, ''));
  if (cleaned) activeProxyBase = cleaned;
}

export function getDevProxyBase(): string {
  return activeProxyBase;
}

export function isWebPlatform(): boolean {
  return Platform.OS === 'web';
}

function base64ToBytes(b64: string): Uint8Array {
  if (!b64) return new Uint8Array(0);
  const binary = globalThis.atob(b64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const sub = bytes.subarray(i, i + chunk);
    binary += String.fromCharCode.apply(null, Array.from(sub));
  }
  return globalThis.btoa(binary);
}

function normalizeHeaders(raw: HeadersInit | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw) return out;
  if (typeof Headers !== 'undefined' && raw instanceof Headers) {
    raw.forEach((value, key) => {
      out[key] = value;
    });
    return out;
  }
  if (Array.isArray(raw)) {
    for (const [k, v] of raw) out[k] = v;
    return out;
  }
  for (const [k, v] of Object.entries(raw)) {
    if (v !== undefined && v !== null) out[k] = String(v);
  }
  return out;
}

/**
 * Fetch wrapper used by Vega plugins.
 * - Android / iOS: calls native fetch directly (zero VPS, zero CORS issues).
 * - Web (localhost): relays through scripts/dev-proxy.js so CORS & custom
 *   headers (like Castle's okhttp/4.9.0) work inside Chrome.
 */
export async function modflixFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

  if (!isWebPlatform() || url.startsWith(activeProxyBase) || url.startsWith('data:') || url.startsWith('blob:')) {
    return fetch(input, init);
  }

  const headers = normalizeHeaders(init?.headers);
  const method = String(init?.method || 'GET').toUpperCase();
  const redirect = init?.redirect === 'manual' ? 'manual' : 'follow';

  let body: string | undefined;
  let bodyEncoding: 'utf8' | 'base64' | undefined;
  if (init?.body !== undefined && init?.body !== null && method !== 'GET' && method !== 'HEAD') {
    if (typeof init.body === 'string') {
      body = init.body;
      bodyEncoding = 'utf8';
    } else if (init.body instanceof Uint8Array) {
      body = bytesToBase64(init.body);
      bodyEncoding = 'base64';
    } else if (init.body instanceof ArrayBuffer) {
      body = bytesToBase64(new Uint8Array(init.body));
      bodyEncoding = 'base64';
    } else if (typeof URLSearchParams !== 'undefined' && init.body instanceof URLSearchParams) {
      body = init.body.toString();
      bodyEncoding = 'utf8';
    } else {
      body = String(init.body);
      bodyEncoding = 'utf8';
    }
  }

  const proxyRes = await fetch(`${activeProxyBase}/api/proxy`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url,
      method,
      headers,
      body,
      bodyEncoding,
      redirect,
      timeoutMs: 14000,
    }),
    signal: init?.signal,
  });

  if (!proxyRes.ok) {
    const errText = await proxyRes.text().catch(() => '');
    throw new Error(`Dev proxy error (${proxyRes.status}): ${errText}`);
  }

  const payload = await proxyRes.json();
  if (payload.error) {
    throw new Error(payload.error);
  }

  const status = Number(payload.status || 200);
  const respHeaders = new Headers();
  if (payload.headers && typeof payload.headers === 'object') {
    for (const [k, v] of Object.entries(payload.headers)) {
      if (v === undefined || v === null) continue;
      try {
        respHeaders.set(k, String(v));
      } catch {
        // Ignore browser-forbidden response headers
      }
    }
  }

  const rawBytes = base64ToBytes(payload.bodyBase64 || '');
  const emptyBodyStatus = status === 204 || status === 205 || status === 304 || method === 'HEAD';
  const response = new Response(emptyBodyStatus ? null : (rawBytes as BodyInit), {
    status,
    statusText: payload.statusText || '',
    headers: respHeaders,
  });

  try {
    Object.defineProperty(response, 'url', {
      value: payload.url || url,
      configurable: true,
    });
  } catch {
    // Non-configurable in some runtimes
  }

  return response;
}

/**
 * Returns the URL the active player should load:
 * - Android (`expo-video` / Media3 ExoPlayer): raw CDN URL (headers passed via VideoSource).
 * - Web (`hls.js` / `<video>`): wrapped via `dev-proxy.js /api/stream` so CORS,
 *   custom headers, and Castle `.jpg` TS segments play in the browser.
 */
export function getStreamPlaybackUrl(
  rawUrl: string,
  headers?: Record<string, string>,
  forceProxyOnWeb = true
): string {
  if (!isWebPlatform() || !forceProxyOnWeb) return rawUrl;
  if (!rawUrl || rawUrl.startsWith(activeProxyBase) || rawUrl.startsWith('blob:')) return rawUrl;
  const qs =
    `url=${encodeURIComponent(rawUrl)}` +
    (headers && Object.keys(headers).length > 0
      ? `&headers=${encodeURIComponent(JSON.stringify(headers))}`
      : '');
  return `${activeProxyBase}/api/stream?${qs}`;
}
