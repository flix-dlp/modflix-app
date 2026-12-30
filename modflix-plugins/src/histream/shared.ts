import type { ProviderContext } from '../types';
import { parseJsonSafe } from '../lib/http';

// Vega HiStream plugin shared client (histream.app returns 404 on /enter and /sapi/*)
export const HISTREAM_HOSTS = ['https://histream.lol'];
export const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const SESSION_KEY = 'modflix_histream_cookie_v1';
const SESSION_TTL = 10 * 60 * 60 * 1000;
let activeBase = HISTREAM_HOSTS[0];

function extractCookie(headers: Record<string, string>): string {
  for (const [k, v] of Object.entries(headers || {})) {
    if (k.toLowerCase() === 'set-cookie') {
      const m = String(v).match(/hs_pass=([^;]+)/);
      if (m) return `hs_pass=${m[1]}`;
    }
  }
  return '';
}

export async function ensureHiStreamCookie(ctx: ProviderContext, force = false): Promise<string> {
  if (!force) {
    const cached = await ctx.kvStore.get<{ cookie: string; base: string; ts: number }>(SESSION_KEY);
    if (cached?.cookie && Date.now() - cached.ts < SESSION_TTL) {
      activeBase = HISTREAM_HOSTS[0];
      return cached.cookie;
    }
  }
  for (const base of HISTREAM_HOSTS) {
    try {
      const res = await ctx.fetch(`${base}/enter`, {
        method: 'GET',
        redirect: 'manual',
        headers: { 'User-Agent': DEFAULT_UA, Referer: `${base}/` },
        timeoutMs: 7000,
      });
      const cookie = extractCookie(res.headers);
      if (cookie) {
        activeBase = base;
        await ctx.kvStore.set(SESSION_KEY, { cookie, base, ts: Date.now() });
        return cookie;
      }
    } catch {}
  }
  return '';
}

export async function hiStreamJson(path: string, ctx: ProviderContext, signal?: AbortSignal): Promise<any> {
  let cookie = await ensureHiStreamCookie(ctx, false);
  const doReq = (c: string) =>
    ctx.fetch(activeBase + path, {
      headers: {
        'User-Agent': DEFAULT_UA,
        Accept: 'application/json, text/plain, */*',
        Referer: `${activeBase}/`,
        ...(c ? { Cookie: c } : {}),
      },
      timeoutMs: 8500,
      signal,
    });

  let res = await doReq(cookie);
  let text = await res.text();
  if (!res.ok || !text.trim() || text.trim().startsWith('<')) {
    cookie = await ensureHiStreamCookie(ctx, true);
    res = await doReq(cookie);
    text = await res.text();
  }
  if (!res.ok || text.trim().startsWith('<')) return null;
  return parseJsonSafe(text);
}
