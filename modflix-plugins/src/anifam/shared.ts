import type { ProviderContext } from '../types';
import { parseJsonSafe } from '../lib/http';

export const ANIFAM_BASE = 'https://anifam.net';
export const API_HEADERS: Record<string, string> = {
  Accept: 'application/json',
  'Content-Type': 'application/json',
  'x-app-version': '20',
  'x-app-platform': 'android',
  'User-Agent': 'okhttp/4.12.0',
};

export function fullImg(p?: string | null): string {
  if (!p) return '';
  if (/^https?:\/\//i.test(p)) return p;
  return `${ANIFAM_BASE}${p.startsWith('/') ? p : `/${p}`}`;
}

export async function aniFamApi(
  method: 'GET' | 'POST',
  path: string,
  ctx: ProviderContext,
  body?: Record<string, any>,
  signal?: AbortSignal
): Promise<any> {
  const url = `${ANIFAM_BASE}/${path.replace(/^\/+/, '')}`;
  const res = await ctx.fetch(url, {
    method,
    headers: API_HEADERS,
    body: body ? JSON.stringify(body) : undefined,
    timeoutMs: 15000,
    signal,
  });
  if (!res.ok) throw new Error(`AniFam HTTP ${res.status}`);
  return parseJsonSafe(await res.text());
}

export function buildMediaHeaders(url: string, extra?: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {
    'User-Agent': 'okhttp/4.12.0',
  };
  if (/shiora|embermeadow|megaplay|laggedduringcutscene/i.test(url)) {
    out.Referer = 'https://megaplay.buzz/';
    out.Origin = 'https://megaplay.buzz';
    out['User-Agent'] = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
  } else if (!/anipixcdn/i.test(url)) {
    out.Referer = 'https://zokoanime.video/';
    out.Origin = 'https://zokoanime.video';
  }
  if (extra && typeof extra === 'object') {
    for (const [k, v] of Object.entries(extra)) {
      if (v) out[k] = String(v);
    }
  }
  return out;
}
