import type { ProviderContext } from '../types';
import { parseJsonSafe } from '../lib/http';

// Live verify hosts ordered by current availability (net90.cc responds ~400ms; net89.cc timed out)
export const VERIFY_BASES = ['https://net90.cc', 'https://net52.cc', 'https://net89.cc'];
export const DEFAULT_API_BASE = 'https://tv.imgcdn.kim';
export const API_DISCOVERY_HOSTS = [
  'https://mobiledetect.app',
  'https://mobidetect.art',
  'https://mobiledetects.com',
  'https://mobidetect.cc',
];
export const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:136.0) Gecko/20100101 Firefox/136.0';

export const OTT_PLATFORMS = [
  { id: 'hs', name: 'Hotstar' },
  { id: 'nf', name: 'Netflix' },
  { id: 'pv', name: 'Prime Video' },
];

const SESSION_KEY = 'modflix_net77_session_v2';
const SESSION_TTL = 18 * 3600 * 1000;
const NEWTV_DEAD_TTL = 5 * 60 * 1000;

let activeVerifyBase = VERIFY_BASES[0];
let activeApiBase = DEFAULT_API_BASE;
let newTvDeadUntil = 0;
let verifyDeadUntil = 0;

function uuid(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

function originOf(url: string, fallback: string): string {
  const m = String(url || '').match(/^(https?:\/\/[^/?#]+)/i);
  return m ? m[1] : fallback;
}

/**
 * Safely parses JSON even when NetMirror PHP endpoints prepend `<br /><b>Warning</b>` text.
 */
export function parseLooseJson(raw: string): any {
  const direct = parseJsonSafe(raw);
  if (direct !== null && direct !== undefined) return direct;
  const s = String(raw || '').trim();
  const objIdx = s.indexOf('{');
  const arrIdx = s.indexOf('[');
  const start =
    objIdx === -1 ? arrIdx : arrIdx === -1 ? objIdx : Math.min(objIdx, arrIdx);
  if (start > 0) {
    return parseJsonSafe(s.slice(start));
  }
  return null;
}

export function net77MobilePrefix(ott: string): string {
  if (ott === 'pv') return '/mobile/pv';
  if (ott === 'hs') return '/mobile/hs';
  return '/mobile';
}

export function posterFor(id: string, ott: string): string {
  if (ott === 'pv') return `https://imgcdn.kim/pv/v/${id}.jpg`;
  if (ott === 'hs') return `https://imgcdn.kim/hs/v/166/${id}.jpg`;
  return `https://imgcdn.kim/poster/v/${id}.jpg`;
}

export async function refreshNet77ApiBase(ctx: ProviderContext): Promise<string> {
  const probes = API_DISCOVERY_HOSTS.map(async (host) => {
    try {
      const r = await ctx.fetch(`${host}/checknewtv.php`, {
        headers: {
          'X-Requested-With': 'NetmirrorNewTV v1.0',
          'User-Agent': DEFAULT_UA,
          Accept: 'application/json',
        },
        timeoutMs: 3500,
      });
      if (!r.ok) return null;
      const json = parseLooseJson(await r.text());
      if (json?.token_hash && typeof globalThis.atob === 'function') {
        return globalThis.atob(String(json.token_hash)).replace(/\/+$/, '');
      }
    } catch {}
    return null;
  });
  const list = await Promise.all(probes);
  const found = list.find(Boolean);
  if (found) activeApiBase = found;
  return activeApiBase;
}

export async function getNet77Cookie(ctx: ProviderContext, force = false): Promise<string> {
  if (!force) {
    const cached = await ctx.kvStore.get<{
      cookie: string;
      verifyBase: string;
      apiBase: string;
      ts: number;
    }>(SESSION_KEY);
    if (cached?.cookie && Date.now() - cached.ts < SESSION_TTL) {
      activeVerifyBase = cached.verifyBase || activeVerifyBase;
      activeApiBase = cached.apiBase || activeApiBase;
      return cached.cookie;
    }
  }

  if (!force && Date.now() < verifyDeadUntil) {
    return '';
  }

  const formBody = `g-recaptcha-response=${encodeURIComponent(uuid())}`;
  for (const start of VERIFY_BASES) {
    let cur = `${start}/verify.php`;
    for (let hop = 0; hop < 3; hop++) {
      try {
        const curOrigin = originOf(cur, start);
        const res = await ctx.fetch(cur, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Origin: curOrigin,
            Referer: `${curOrigin}/verify2`,
            'User-Agent': DEFAULT_UA,
          },
          body: formBody,
          redirect: 'manual',
          timeoutMs: 3000,
        });
        const sc = res.headers['set-cookie'] || res.headers['Set-Cookie'] || '';
        const m = String(sc).match(/t_hash_t=([^;]+)/);
        if (m) {
          const cookie = `t_hash_t=${m[1]}`;
          activeVerifyBase = curOrigin;
          await ctx.kvStore.set(SESSION_KEY, {
            cookie,
            verifyBase: activeVerifyBase,
            apiBase: activeApiBase,
            ts: Date.now(),
          });
          return cookie;
        }
        if (res.status >= 300 && res.status < 400) {
          const loc = res.headers.location || res.headers.Location || '';
          if (loc) {
            cur = /^https?:\/\//i.test(loc)
              ? loc
              : `${curOrigin}${loc.startsWith('/') ? '' : '/'}${loc}`;
            continue;
          }
        }
        break;
      } catch {
        break;
      }
    }
  }
  verifyDeadUntil = Date.now() + 3 * 60 * 1000;
  return '';
}

export async function net77Headers(
  ott: string,
  ctx: ProviderContext,
  forceCookie = false
): Promise<Record<string, string>> {
  const cookie = await getNet77Cookie(ctx, forceCookie);
  const rawToken = decodeURIComponent(cookie.replace(/^t_hash_t=/, ''));
  return {
    'Cache-Control': 'no-cache, no-store, must-revalidate',
    Pragma: 'no-cache',
    'X-Requested-With': 'NetmirrorNewTV v1.0',
    'User-Agent': DEFAULT_UA,
    Accept: 'application/json, text/plain, */*',
    Ott: ott,
    Cookie: cookie,
    Usertoken: rawToken,
    Lastep: '',
    Referer: `${activeVerifyBase}/`,
  };
}

export async function net77MobileHeaders(
  ctx: ProviderContext,
  forceCookie = false
): Promise<Record<string, string>> {
  const cookie = await getNet77Cookie(ctx, forceCookie);
  return {
    'User-Agent': DEFAULT_UA,
    Accept: 'application/json, text/plain, */*',
    Cookie: cookie,
    Referer: `${activeVerifyBase}/`,
  };
}

/**
 * Queries the legacy NewTV API with a short timeout; marks it offline briefly when unreachable
 * so requests switch immediately to the fast net90.cc /mobile endpoints.
 */
export async function net77GetJson(
  path: string,
  ott: string,
  ctx: ProviderContext,
  signal?: AbortSignal
): Promise<any> {
  if (Date.now() < newTvDeadUntil) return null;
  try {
    const hdrs = await net77Headers(ott, ctx, false);
    const res = await ctx.fetch(activeApiBase + path, {
      headers: hdrs,
      timeoutMs: 3200,
      signal,
    });
    if (res.ok) {
      const parsed = parseLooseJson(await res.text());
      if (parsed) return parsed;
    }
  } catch {
    newTvDeadUntil = Date.now() + NEWTV_DEAD_TTL;
  }
  return null;
}

/**
 * Queries the live net90.cc /mobile/{ott}/ endpoints (~400ms).
 */
export async function net77MobileGetJson(
  subPath: string,
  ott: string,
  ctx: ProviderContext,
  signal?: AbortSignal
): Promise<any> {
  const prefix = net77MobilePrefix(ott);
  const doFetch = async (forceCookie: boolean) => {
    const hdrs = await net77MobileHeaders(ctx, forceCookie);
    return ctx.fetch(`${activeVerifyBase}${prefix}${subPath}`, {
      headers: hdrs,
      timeoutMs: 5000,
      signal,
    });
  };
  try {
    if (Date.now() < verifyDeadUntil) return null;
    let res = await doFetch(false);
    if (!res.ok && Date.now() >= verifyDeadUntil) res = await doFetch(true);
    if (!res.ok) return null;
    const text = await res.text();
    const parsed = parseLooseJson(text);
    if (parsed && parsed.status === 'n') {
      res = await doFetch(true);
      if (res.ok) return parseLooseJson(await res.text());
    }
    return parsed;
  } catch {
    return null;
  }
}

export function getActiveVerifyBase(): string {
  return activeVerifyBase;
}

export function getActiveApiBase(): string {
  return activeApiBase;
}
