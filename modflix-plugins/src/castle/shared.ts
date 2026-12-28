import type { ProviderContext } from '../types';
import { aes128CbcDecryptBase64, base64ToBytes, utf8ToBytes } from '../lib/aes128';
import { parseJsonSafe } from '../lib/http';

// Vega Castle plugin shared client (AnyFilm multi-host failover + okhttp/4.9.0 headers)
export const CASTLE_BASES = [
  'https://api.hwnou.com',
  'https://api.flucn.com',
  'https://api.fszcxy.com',
  'https://api.hlowb.com',
  'https://api.castlemov.in',
];

export const PKG = 'com.external.castle';
export const CHANNEL = 'IndiaA';
export const CLIENT = '1';
export const LANG = 'en-US';
export const APK_SIGN_KEY = 'ED0955EB04E67A1D9F3305B95454FED485261475';

const KEY_CACHE = 'modflix_castle_key_v1';
const KEY_TTL_MS = 6 * 60 * 60 * 1000;
let activeBase = CASTLE_BASES[0];

export const API_HEADERS: Record<string, string> = {
  'User-Agent': 'okhttp/4.9.0',
  Accept: 'application/json',
  'Accept-Language': 'en-US,en;q=0.9',
};

export const PLAYBACK_HEADERS: Record<string, string> = {
  'User-Agent': 'okhttp/4.9.0',
  Accept: '*/*',
  'Accept-Language': 'en-US,en;q=0.9',
};

function orderedBases(): string[] {
  return [activeBase, ...CASTLE_BASES.filter((b) => b !== activeBase)];
}

export function extractDataBlock(obj: any): any {
  if (obj && obj.data && typeof obj.data === 'object') return obj.data;
  return obj || {};
}

function extractCipher(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) throw new Error('Empty Castle payload');
  const parsed = parseJsonSafe(trimmed);
  if (parsed && typeof parsed.data === 'string') return parsed.data.trim();
  return trimmed;
}

export function decryptCastlePayload(raw: string, secKey: string): any {
  const keyBytes = base64ToBytes(secKey);
  const saltBytes = utf8ToBytes('T!BgJB');
  const merged = new Uint8Array(16);
  for (let i = 0; i < 16; i++) {
    merged[i] = i < keyBytes.length ? keyBytes[i] : i - keyBytes.length < saltBytes.length ? saltBytes[i - keyBytes.length] : 0;
  }
  const plain = aes128CbcDecryptBase64(extractCipher(raw), merged, merged);
  return JSON.parse(plain.replace(/:\s*(\d{15,})\b/g, ':"$1"'));
}

export async function getCastleKey(ctx: ProviderContext, forceRefresh = false): Promise<string> {
  if (!forceRefresh) {
    const cached = await ctx.kvStore.get<{ key: string; ts: number }>(KEY_CACHE);
    if (cached && cached.key && Date.now() - cached.ts < KEY_TTL_MS) {
      return cached.key;
    }
  }
  let lastErr: unknown;
  for (const base of orderedBases()) {
    try {
      const url = `${base}/v0.1/system/getSecurityKey/1?channel=${CHANNEL}&clientType=${CLIENT}&lang=${LANG}`;
      const res = await ctx.fetch(url, { headers: API_HEADERS, timeoutMs: 7000 });
      const json = parseJsonSafe(await res.text());
      if (json && json.code === 200 && json.data) {
        activeBase = base;
        const key = String(json.data);
        await ctx.kvStore.set(KEY_CACHE, { key, ts: Date.now() });
        return key;
      }
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('Castle security key unavailable');
}

export async function castleGet(path: string, ctx: ProviderContext, signal?: AbortSignal): Promise<any> {
  let key = await getCastleKey(ctx, false);
  let lastErr: unknown;
  for (const base of orderedBases()) {
    try {
      const res = await ctx.fetch(base + path, { headers: API_HEADERS, timeoutMs: 8500, signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      try {
        const dec = decryptCastlePayload(text, key);
        activeBase = base;
        return dec;
      } catch {
        key = await getCastleKey(ctx, true);
        const retry = await ctx.fetch(base + path, { headers: API_HEADERS, timeoutMs: 8500, signal });
        const dec = decryptCastlePayload(await retry.text(), key);
        activeBase = base;
        return dec;
      }
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('Castle GET failed');
}

export async function castlePost(
  path: string,
  body: Record<string, any>,
  ctx: ProviderContext,
  signal?: AbortSignal
): Promise<any> {
  let key = await getCastleKey(ctx, false);
  const headers = { ...API_HEADERS, 'Content-Type': 'application/json' };
  const payload = JSON.stringify(body);
  let lastErr: unknown;
  for (const base of orderedBases()) {
    try {
      const res = await ctx.fetch(base + path, {
        method: 'POST',
        headers,
        body: payload,
        timeoutMs: 8500,
        signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      try {
        const dec = decryptCastlePayload(text, key);
        activeBase = base;
        return dec;
      } catch {
        key = await getCastleKey(ctx, true);
        const retry = await ctx.fetch(base + path, {
          method: 'POST',
          headers,
          body: payload,
          timeoutMs: 8500,
          signal,
        });
        const dec = decryptCastlePayload(await retry.text(), key);
        activeBase = base;
        return dec;
      }
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('Castle POST failed');
}

export function isAdultCastleItem(row: any): boolean {
  if (!row) return false;
  const hay = [
    row.name,
    row.title,
    row.movieTypeName,
    ...(Array.isArray(row.tags) ? row.tags : []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return /\b(?:erotic|adult|18\+|nsfw|softcore|porn|xxx)\b/.test(hay);
}

export function pickImage(row: any): string {
  return String(row?.coverVerticalImage || row?.coverImage || row?.coverHorizontalImage || '');
}
