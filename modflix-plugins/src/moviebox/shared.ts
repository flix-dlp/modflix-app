import type { ProviderContext } from '../types';
import { parseJsonSafe } from '../lib/http';
import {
  base64DecodeBytes,
  base64EncodeBytes,
  hmacMd5Bytes,
  md5Hex,
  utf8ToBytes,
} from './playCrypto';

export const BASE_URL = 'https://officialmoviebox.com';
export const H5_API_BASE = 'https://h5-api.aoneroom.com';
export const H5_ORIGIN = 'https://movieboxhd.net';
export const TV_API_BASE = 'https://tv.aoneroom.com';
export const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const TV_GATEWAY_SECRET_B64 = '76iRl07s0xSN9jqmEWAt79EBJZulIQIsV64FZr2O';
const STOCK_CERT_SHA256 = '03d4b741632d136bc23e2de4c6adcdb7712f1980b619c183221801730bbd0410';
const MOBILE_APP_ID = '4U01pxRu278GqCZKY9';
const MOBILE_VERSION_NAME = '4.0.03.0930.03';
const MOBILE_VERSION_CODE = 50020132;

const TRAP_URL_MARKERS = [
  'macdn.aoneroom.com',
  'b164fbfb43',
  '80da52722e',
  '1c7de0bd33',
  '9a0461bc39',
  'notice.mp4',
  'please_update',
  'update_app',
];

const H5_API_HOSTS = [H5_API_BASE, BASE_URL];

let h5BearerCache: { token: string; base: string; expiresAt: number } | null = null;
let h5BearerInflight: Promise<{ token: string; base: string } | null> | null = null;
let h5HomeJsonCache: { data: any; expiresAt: number } | null = null;
let h5HomeInflight: Promise<any | null> | null = null;
let lastH5Error = '';
let tvBearerCache: { token: string; expiresAt: number } | null = null;
let tvBearerInflight: Promise<string | null> | null = null;

export function getLastH5Error(): string {
  return lastH5Error;
}

export function slugifyHomeTitle(title: string): string {
  return String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function extractTokenFromHeaders(headers: Record<string, string> | undefined): {
  token: string | null;
  hasXUser: boolean;
  hasSetCookie: boolean;
} {
  const xUser = getHeaderCI(headers, 'x-user');
  const sc = getHeaderCI(headers, 'set-cookie');
  let token: string | null = parseJsonSafe(xUser)?.token || null;
  if (!token && xUser) {
    const mUser = String(xUser).match(/"token"\s*:\s*"([^"]+)"/);
    if (mUser && mUser[1]) token = mUser[1];
  }
  if (!token && sc) {
    const mCookie = String(sc).match(/(?:^|[,;\s])token=([^;,\s]+)/i);
    if (mCookie && mCookie[1]) token = mCookie[1];
  }
  return {
    token: token && typeof token === 'string' && token.length > 20 ? token : null,
    hasXUser: Boolean(xUser),
    hasSetCookie: Boolean(sc),
  };
}

function getHeaderCI(headers: Record<string, string> | undefined, target: string): string {
  if (!headers) return '';
  const lower = target.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === lower) return String(headers[key] || '');
  }
  return '';
}

function buildH5ClientToken(nowMs = Date.now()): string {
  const seconds = String(Math.floor(nowMs / 1000));
  const reversed = seconds.split('').reverse().join('');
  return `${seconds},${md5Hex(utf8ToBytes(reversed))}`;
}

function randomHex(len: number): string {
  const chars = '0123456789abcdef';
  let out = '';
  for (let i = 0; i < len; i++) out += chars.charAt(Math.floor(Math.random() * 16));
  return out;
}

function randomUuid(): string {
  return `${randomHex(8)}-${randomHex(4)}-4${randomHex(3)}-a${randomHex(3)}-${randomHex(12)}`;
}

function hasDrm(drm: any): boolean {
  if (drm === null || drm === undefined || drm === false) return false;
  if (typeof drm === 'string') return drm.trim().length > 0;
  return true;
}

export function isMovieBoxTrapUrl(url: string): boolean {
  const lower = String(url || '').trim().toLowerCase();
  if (!lower) return true;
  if (lower.includes('/preview/')) return true;
  for (const marker of TRAP_URL_MARKERS) {
    if (lower.includes(marker)) return true;
  }
  return false;
}

export function isUsableMovieBoxStream(source: any, isSeries: boolean): boolean {
  if (!source || source.vipLocked || hasDrm(source.drm)) return false;
  const url = String(source.url || '').trim();
  if (!/^https:\/\//i.test(url) || isMovieBoxTrapUrl(url)) return false;
  const dur = Number(source.duration || 0);
  if (dur > 0 && (isSeries ? dur <= 120 : dur <= 960)) return false;
  return true;
}

export function baseMediaUrl(url: string): string {
  const s = String(url || '');
  const q = s.indexOf('?');
  return q >= 0 ? s.slice(0, q) : s;
}

export function qualityLabel(resStr: any, url: string): string {
  const nums = String(resStr || '')
    .split(',')
    .map(Number)
    .filter((v) => v >= 240 && v <= 4320);
  const top = nums.length ? Math.max(...nums) : 0;
  if (top >= 2160) return '4K';
  if (top >= 1080) return '1080p';
  if (top >= 720) return '720p';
  if (top >= 480) return '480p';
  if (top >= 360) return '360p';
  const m = String(url || '').match(/\b(2160|1080|720|480|360)p\b/i);
  return m ? `${m[1]}p` : 'Auto';
}

export function qRank(q: string): number {
  const s = String(q || '').toUpperCase();
  if (s.includes('4K') || s.includes('2160')) return 4;
  if (s.includes('1080')) return 3;
  if (s.includes('720')) return 2;
  if (s.includes('480')) return 1;
  return 0;
}

export function extractPoster(subj: any): string {
  return String(subj?.cover?.url || subj?.thumbnail || subj?.poster || subj?.image || '').trim();
}

export function extractBackdrop(subj: any): string {
  return String(subj?.stills?.url || subj?.cover?.url || subj?.thumbnail || '').trim();
}

function isUnauthorized(status: number, bodyText: string, json: any): boolean {
  if (status === 401 || status === 403) return true;
  const code = Number(json?.code);
  if (code === 401 || code === 403 || code === 440 || code === 441) return true;
  return /JWT token has expired|invalid token|token.*expired|unauthorized/i.test(
    bodyText || String(json?.message || '')
  );
}

export async function fetchH5Bearer(
  providerContext: ProviderContext,
  _signal?: AbortSignal,
  forceNew = false
): Promise<string | null> {
  if (!forceNew && h5BearerCache && h5BearerCache.expiresAt > Date.now()) {
    return h5BearerCache.token;
  }
  if (!forceNew && h5BearerInflight) {
    const res = await h5BearerInflight;
    return res?.token || null;
  }

  // NOTE: Do NOT bind a single caller's AbortSignal to the shared token fetch,
  // otherwise typing a 2nd search character or leaving a screen aborts it for everyone!
  const task = (async (): Promise<{ token: string; base: string } | null> => {
    const notes: string[] = [];
    for (const apiBase of H5_API_HOSTS) {
      const origin = apiBase === BASE_URL ? BASE_URL : H5_ORIGIN;
      try {
        const res = await providerContext.fetch(`${apiBase}/wefeed-h5api-bff/home`, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'X-Client-Info': JSON.stringify({ timezone: 'Asia/Kolkata' }),
            'X-Request-Lang': 'en',
            Referer: `${origin}/`,
            Origin: origin,
            'User-Agent': DEFAULT_UA,
            'X-Client-Token': buildH5ClientToken(),
          },
          timeoutMs: 12000,
        });
        if (!res.ok) {
          notes.push(`${apiBase} HTTP ${res.status}`);
          continue;
        }
        const bodyText = await res.text().catch(() => '');
        const homeJson = parseJsonSafe(bodyText);
        if (homeJson && homeJson.code === 0 && homeJson.data) {
          h5HomeJsonCache = { data: homeJson, expiresAt: Date.now() + 3 * 60 * 1000 };
        }
        const { token, hasXUser, hasSetCookie } = extractTokenFromHeaders(res.headers);
        if (token) {
          lastH5Error = '';
          h5BearerCache = { token, base: apiBase, expiresAt: Date.now() + 25 * 60 * 1000 };
          return { token, base: apiBase };
        }
        notes.push(`${apiBase} no-token (x-user=${hasXUser}, set-cookie=${hasSetCookie})`);
      } catch (e: any) {
        notes.push(`${apiBase} ${e?.message || 'network error'}`);
      }
    }
    lastH5Error = notes.join(' | ') || 'Auth failed';
    return null;
  })();

  if (!forceNew) h5BearerInflight = task;
  try {
    const result = await task;
    return result?.token || null;
  } finally {
    if (!forceNew) h5BearerInflight = null;
  }
}

export async function fetchHomeJsonH5(
  providerContext: ProviderContext,
  _signal?: AbortSignal
): Promise<any | null> {
  if (h5HomeJsonCache && h5HomeJsonCache.expiresAt > Date.now()) {
    return h5HomeJsonCache.data;
  }
  if (h5HomeInflight) return h5HomeInflight;

  // Shared cache request must never be aborted by a single caller's AbortSignal
  const task = (async () => {
    const notes: string[] = [];
    for (const apiBase of H5_API_HOSTS) {
      const origin = apiBase === BASE_URL ? BASE_URL : H5_ORIGIN;
      try {
        const res = await providerContext.fetch(`${apiBase}/wefeed-h5api-bff/home`, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'X-Client-Info': JSON.stringify({ timezone: 'Asia/Kolkata' }),
            'X-Request-Lang': 'en',
            Referer: `${origin}/`,
            Origin: origin,
            'User-Agent': DEFAULT_UA,
            'X-Client-Token': buildH5ClientToken(),
          },
          timeoutMs: 12000,
        });
        if (!res.ok) {
          notes.push(`${apiBase} HTTP ${res.status}`);
          continue;
        }
        const bodyText = await res.text().catch(() => '');
        const json = parseJsonSafe(bodyText);
        if (json && json.code === 0 && json.data) {
          h5HomeJsonCache = { data: json, expiresAt: Date.now() + 3 * 60 * 1000 };
          const { token } = extractTokenFromHeaders(res.headers);
          if (token) {
            lastH5Error = '';
            h5BearerCache = { token, base: apiBase, expiresAt: Date.now() + 25 * 60 * 1000 };
          }
          return json;
        }
        notes.push(`${apiBase} bad-json`);
      } catch (e: any) {
        notes.push(`${apiBase} ${e?.message || 'network error'}`);
      }
    }
    if (!lastH5Error) lastH5Error = notes.join(' | ') || 'Home request failed';
    return null;
  })();

  h5HomeInflight = task;
  try {
    return await task;
  } finally {
    h5HomeInflight = null;
  }
}

export async function getHomeOperatingSectionsH5(
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<Map<string, any[]>> {
  const sections = new Map<string, any[]>();
  const json = await fetchHomeJsonH5(providerContext, signal);
  const ops = Array.isArray(json?.data?.operatingList) ? json.data.operatingList : [];
  for (const op of ops) {
    if (!op || op.type !== 'SUBJECTS_MOVIE') continue;
    const rawList = Array.isArray(op.subjects) ? op.subjects : [];
    const valid = rawList.filter(
      (s: any) =>
        s &&
        s.subjectId &&
        s.detailPath &&
        Number(s.subjectType || 0) <= 2 &&
        typeof s.title === 'string' &&
        s.title.trim() &&
        (s.cover?.url || s.thumbnail)
    );
    if (!valid.length) continue;
    const slug = slugifyHomeTitle(op.title || '');
    if (slug) sections.set(slug, valid);
  }
  return sections;
}

export async function h5ApiJson(
  method: 'GET' | 'POST',
  pathWithQuery: string,
  providerContext: ProviderContext,
  options: {
    body?: string;
    detailPath?: string;
    signal?: AbortSignal;
    timeoutMs?: number;
    throwOnError?: boolean;
  } = {}
): Promise<any> {
  let bearer = await fetchH5Bearer(providerContext, options.signal, false);
  if (!bearer) {
    if (options.throwOnError) {
      throw new Error(lastH5Error || 'MovieBox guest token unavailable');
    }
    return null;
  }

  const orderedHosts =
    h5BearerCache?.base && h5BearerCache.base !== H5_API_BASE
      ? [h5BearerCache.base, ...H5_API_HOSTS.filter((h) => h !== h5BearerCache?.base)]
      : H5_API_HOSTS;

  const errs: string[] = [];
  for (const apiBase of orderedHosts) {
    const origin = apiBase === BASE_URL ? BASE_URL : H5_ORIGIN;
    const referer = options.detailPath
      ? `${origin}/detail/${encodeURIComponent(options.detailPath)}`
      : `${origin}/`;

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await providerContext.fetch(`${apiBase}${pathWithQuery}`, {
          method,
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'X-Client-Info': JSON.stringify({ timezone: 'Asia/Kolkata' }),
            'X-Request-Lang': 'en',
            Referer: referer,
            Origin: origin,
            'User-Agent': DEFAULT_UA,
            Authorization: `Bearer ${bearer}`,
          },
          body: options.body,
          timeoutMs: options.timeoutMs || 12000,
          signal: options.signal,
        });
        const text = await res.text();
        const json = parseJsonSafe(text);
        if (attempt === 0 && isUnauthorized(res.status, text, json)) {
          h5BearerCache = null;
          h5HomeJsonCache = null;
          bearer = await fetchH5Bearer(providerContext, options.signal, true);
          if (!bearer) {
            errs.push(lastH5Error || 'Token refresh failed');
            break;
          }
          continue;
        }
        if (!res.ok) {
          errs.push(`${apiBase} HTTP ${res.status}${json?.message ? `: ${json.message}` : ''}`);
          break;
        }
        if (json && typeof json.code === 'number' && json.code !== 0) {
          errs.push(`${apiBase} API ${json.code}${json?.message ? `: ${json.message}` : ''}`);
          break;
        }
        lastH5Error = '';
        return json;
      } catch (e: any) {
        if (options.signal?.aborted) throw e;
        errs.push(`${apiBase} ${e?.message || 'network error'}`);
        break;
      }
    }
  }
  const msg = errs.join(' | ') || 'MovieBox API error';
  lastH5Error = msg;
  if (options.throwOnError) throw new Error(msg);
  return null;
}

export async function getHomeSubjectsH5(
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<any[]> {
  try {
    const json = await fetchHomeJsonH5(providerContext, signal);
    if (!json || json.code !== 0) return [];

    const out: any[] = [];
    const seen = new Set<string>();
    const visit = (node: any) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) {
        for (const item of node) visit(item);
        return;
      }
      if (
        node.subjectId &&
        node.detailPath &&
        Number(node.subjectType || 0) <= 2 &&
        typeof node.title === 'string' &&
        node.title.trim() &&
        (node.cover?.url || node.thumbnail)
      ) {
        const key = String(node.subjectId);
        if (!seen.has(key)) {
          seen.add(key);
          out.push(node);
        }
        return;
      }
      for (const k of Object.keys(node)) {
        visit(node[k]);
      }
    };
    visit(json.data);
    return out;
  } catch {
    return [];
  }
}

export async function searchSubjectsH5(
  keyword: string,
  providerContext: ProviderContext,
  options: {
    page?: number;
    perPage?: number;
    subjectType?: number;
    signal?: AbortSignal;
    throwOnError?: boolean;
  } = {}
): Promise<any[]> {
  const clean = String(keyword || '').trim();
  if (!clean) return [];
  try {
    const json = await h5ApiJson('POST', '/wefeed-h5api-bff/subject/search', providerContext, {
      body: JSON.stringify({
        keyword: clean,
        page: options.page || 1,
        perPage: options.perPage || 24,
        subjectType: options.subjectType || 0,
      }),
      signal: options.signal,
      timeoutMs: 12000,
      throwOnError: options.throwOnError,
    });
    if (json?.code !== 0) {
      if (options.throwOnError && json?.message) {
        throw new Error(String(json.message));
      }
      return [];
    }
    const items = json?.data?.items || json?.data?.list || [];
    return Array.isArray(items) ? items : [];
  } catch (e) {
    if (options.throwOnError) throw e;
    return [];
  }
}

export async function getDetailH5(
  detailPath: string,
  subjectId: string,
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<{ subject: any; resource: any; stars: any[]; metadata: any } | null> {
  const attempts: string[] = [];
  if (detailPath) attempts.push(`detailPath=${encodeURIComponent(detailPath)}`);
  if (subjectId) attempts.push(`subjectId=${encodeURIComponent(subjectId)}`);
  if (attempts.length === 0) return null;

  for (const qs of attempts) {
    try {
      const json = await h5ApiJson('GET', `/wefeed-h5api-bff/detail?${qs}`, providerContext, {
        detailPath: detailPath || undefined,
        signal,
        timeoutMs: 12000,
      });
      if (json?.code === 0 && json?.data?.subject) {
        return {
          subject: json.data.subject,
          resource: json.data.resource || {},
          stars: Array.isArray(json.data.stars) ? json.data.stars : [],
          metadata: json.data.metadata || {},
        };
      }
    } catch {
      // Try next identifier fallback
    }
  }
  return null;
}

// TV BFF signed fallback (returns clean streams when H5 returns preview/trap clips)
function buildTvTrSignature(
  method: string,
  pathname: string,
  params: [string, string][],
  bodyStr: string,
  timestampMs: number
): string {
  const sorted = params.slice().sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const qs = sorted.map(([k, v]) => `${k}=${v}`).join('&');
  const resource = qs ? `${pathname}?${qs}` : pathname;
  const bodyBytes = bodyStr ? utf8ToBytes(bodyStr) : [];
  const bodyLen = bodyBytes.length ? String(bodyBytes.length) : '';
  const bodyMd5 = bodyBytes.length ? md5Hex(bodyBytes.slice(0, 102400)) : '';
  const canonical = [
    method.toUpperCase(),
    'application/json',
    'application/json;charset=UTF-8',
    bodyLen,
    String(timestampMs),
    bodyMd5,
    resource,
  ].join('\n');
  const keyBytes = base64DecodeBytes(TV_GATEWAY_SECRET_B64);
  const sig = hmacMd5Bytes(keyBytes, utf8ToBytes(canonical));
  return `${timestampMs}|2|${base64EncodeBytes(sig)}`;
}

async function tvSignedRequest(
  method: 'GET' | 'POST',
  pathname: string,
  params: [string, string][],
  bodyStr: string,
  token: string | null,
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<{ status: number; ok: boolean; text: string; json: any }> {
  const nowMs = Date.now();
  const tsStr = String(nowMs);
  const allParams = params.slice();
  if (!allParams.some(([k]) => k === 'host')) allParams.push(['host', 'tv.aoneroom.com']);
  const query = allParams.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  const url = `${TV_API_BASE}${pathname}?${query}`;

  const sec = Math.floor(nowMs / 1000);
  const ms = String(nowMs % 1000).padStart(3, '0');
  const stamp = `${sec}${ms}000${Math.floor(Math.random() * 999)}`;
  const buildTag = `${stamp}.${md5Hex(utf8ToBytes(`${STOCK_CERT_SHA256}oneroom${stamp}`))}`;
  const revTs = tsStr.split('').reverse().join('');

  const clientInfo = {
    package_name: 'com.community.oneroom',
    version_name: MOBILE_VERSION_NAME,
    version_code: MOBILE_VERSION_CODE,
    os: 'android',
    os_version: '13',
    install_ch: 'ps',
    device_id: randomHex(32),
    install_store: 'ps',
    gaid: randomUuid(),
    brand: 'Redmi',
    model: '23078RKD5C',
    system_language: 'en',
    net: 'NETWORK_WIFI',
    region: 'IN',
    timezone: 'Asia/Kolkata',
    sp_code: '40401',
    'X-Play-Mode': '2',
    'X-Client-Build': buildTag,
  };

  const headers: Record<string, string> = {
    'User-Agent': `com.community.oneroom/${MOBILE_VERSION_CODE} (Linux; U; Android 13; en_US; 23078RKD5C; Build/TQ2A.230405.003; Cronet/135.0.7012.3)`,
    Accept: 'application/json',
    'Content-Type': 'application/json;charset=UTF-8',
    'X-M-Version': MOBILE_VERSION_NAME,
    'X-Sign-Version': '2.0',
    appid: MOBILE_APP_ID,
    region: 'IN',
    lang: 'en',
    os: 'android',
    'X-Timestamp': tsStr,
    Referer: `${TV_API_BASE}/`,
    'X-Client-Token': `${tsStr},${md5Hex(utf8ToBytes(revTs))}`,
    'X-Client-Build': buildTag,
    'x-tr-signature': buildTvTrSignature(method, pathname, allParams, bodyStr, nowMs),
    'X-Play-Mode': '2',
    'X-Client-Info': JSON.stringify(clientInfo),
    'X-Client-Status': token ? '0' : '1',
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await providerContext.fetch(url, {
    method,
    headers,
    body: method === 'POST' ? bodyStr : undefined,
    timeoutMs: 12000,
    signal,
  });
  const text = await res.text();
  return { status: res.status, ok: res.ok, text, json: parseJsonSafe(text) };
}

async function fetchTvBearer(
  providerContext: ProviderContext,
  signal?: AbortSignal,
  forceNew = false
): Promise<string | null> {
  if (!forceNew && tvBearerCache && tvBearerCache.expiresAt > Date.now()) {
    return tvBearerCache.token;
  }
  if (!forceNew && tvBearerInflight) return tvBearerInflight;

  // Shared TV visitor token must not be aborted by one caller
  const task = (async () => {
    try {
      const res = await tvSignedRequest(
        'POST',
        '/wefeed-tv-bff/user/visitor-login',
        [],
        '{}',
        null,
        providerContext
      );
      const token = res.json?.data?.token;
      if (!res.ok || !token || typeof token !== 'string') return null;
      tvBearerCache = { token, expiresAt: Date.now() + 25 * 60 * 1000 };
      return token;
    } catch {
      return null;
    } finally {
      tvBearerInflight = null;
    }
  })();
  if (!forceNew) tvBearerInflight = task;
  return task;
}

export async function fetchTvBffFallback(
  subjectId: string,
  season: number,
  episode: number,
  isSeries: boolean,
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<any[]> {
  if (!subjectId) return [];
  try {
    let token = await fetchTvBearer(providerContext, signal, false);
    if (!token) return [];
    const params: [string, string][] = [
      ['subjectId', String(subjectId)],
      ['se', isSeries && season > 0 ? String(season) : '0'],
      ['ep', isSeries && episode > 0 ? String(episode) : '0'],
      ['vipLevel', '1'],
      ['isVip', 'true'],
    ];
    let res = await tvSignedRequest(
      'GET',
      '/wefeed-tv-bff/subject/play-info/v2',
      params,
      '',
      token,
      providerContext,
      signal
    );
    if (isUnauthorized(res.status, res.text, res.json)) {
      tvBearerCache = null;
      token = await fetchTvBearer(providerContext, signal, true);
      if (!token) return [];
      res = await tvSignedRequest(
        'GET',
        '/wefeed-tv-bff/subject/play-info/v2',
        params,
        '',
        token,
        providerContext,
        signal
      );
    }
    if (!res.ok || res.json?.code !== 0) return [];
    const d = res.json?.data || {};
    const raw = [
      ...(Array.isArray(d.streams) ? d.streams : []),
      ...(Array.isArray(d.resources) ? d.resources : []),
    ];
    const usable = raw.filter((s) => isUsableMovieBoxStream(s, isSeries));
    if (!usable.length) return [];

    const urlResSet = new Map<string, Set<string>>();
    for (const item of usable) {
      const base = baseMediaUrl(String(item.url || ''));
      const resLabel = String(item.resolutions || item.resolution || item.quality || '')
        .replace(/p$/i, '')
        .trim();
      if (!urlResSet.has(base)) urlResSet.set(base, new Set());
      if (resLabel) urlResSet.get(base)!.add(resLabel);
    }

    const seen = new Set<string>();
    const out: any[] = [];
    for (const item of usable) {
      const url = String(item.url || '').trim();
      const base = baseMediaUrl(url);
      if (!base || seen.has(base)) continue;
      seen.add(base);
      const claimed = urlResSet.get(base);
      const isSameUrlMultiRes = Boolean(claimed && claimed.size > 1);
      const rawRes = isSameUrlMultiRes
        ? ''
        : String(item.resolutions || item.resolution || item.quality || '').replace(/p$/i, '').trim();
      const fmt = /\.mpd(\?|$)/i.test(url)
        ? 'DASH'
        : /\.m3u8(\?|$)/i.test(url)
          ? 'HLS'
          : String(item.format || 'MP4').toUpperCase();
      out.push({
        format: fmt,
        id: String(item.resourceId || item.id || ''),
        url,
        resolutions: rawRes,
        duration: Number(item.duration || 0),
        size: item.size ? String(item.size) : undefined,
        vipLocked: false,
        isSameUrlMultiRes,
      });
    }
    return out;
  } catch {
    return [];
  }
}
