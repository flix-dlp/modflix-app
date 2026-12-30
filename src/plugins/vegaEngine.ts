import AsyncStorage from '@react-native-async-storage/async-storage';
import { BUNDLED_MANIFEST_ENTRIES, BUNDLED_PLUGIN_MODULES } from './bundledPlugins';
import { getDevProxyBase, isWebPlatform, modflixFetch } from './http';
import type {
  PluginCatalog,
  PluginEpisodeLink,
  PluginInfo,
  PluginManifestEntry,
  PluginPost,
  PluginStream,
  PluginSubtitle,
} from './types';

// Built-in Vega plugin source (works offline/standalone inside Android APK & Web)
export const BUNDLED_MANIFEST_URL = 'bundled://modflix-plugins';

// Default remote manifest URL (All-in-One Vega Providers — 10 plugins on GitHub)
export const DEFAULT_REMOTE_MANIFEST_URL =
  'https://raw.githubusercontent.com/flix-dlp/vega-providers/main/manifest.json';

const VALID_PROVIDER_VALUE = /^[A-Za-z0-9_.-]+$/;

function parseManifestPayload(data: unknown): PluginManifestEntry[] {
  let rawEntries: unknown[] = [];
  if (Array.isArray(data)) {
    rawEntries = data;
  } else if (
    data &&
    typeof data === 'object' &&
    Array.isArray((data as Record<string, unknown>).providers)
  ) {
    rawEntries = (data as Record<string, unknown>).providers as unknown[];
  }
  return rawEntries.filter((x: any) => {
    if (!x || typeof x !== 'object') return false;
    if (String(x.type || '').trim().toLowerCase() === 'source') return false;
    return (
      typeof x.value === 'string' &&
      VALID_PROVIDER_VALUE.test(x.value.trim()) &&
      typeof x.display_name === 'string' &&
      x.display_name.trim().length > 0 &&
      !x.disabled
    );
  }) as PluginManifestEntry[];
}

function validateModuleVersionHeader(
  code: string,
  providerId: string,
  version: string,
  moduleName: string
): void {
  const prefix = code.slice(0, 512);
  const match =
    /^\uFEFF?\/\/ @vega-provider ([A-Za-z0-9_.-]+)\r?\n\/\/ @vega-version ([A-Za-z0-9_.+-]+)(?:\r?\n|$)/.exec(
      prefix
    );
  if (!match) return;
  if (match[1] !== providerId || match[2] !== version) {
    throw new Error(
      `Module ${providerId}/${moduleName}.js version mismatch (got ${match[1]} v${match[2]}, expected v${version})`
    );
  }
}

const MANIFEST_CACHE_KEY = 'modflix_vega_engine_manifest_v1';
const MOD_CACHE_PREFIX = 'modflix_vega_engine_mod_v1:';
const KV_PREFIX = 'modflix_plugin_kv_v1:';

const moduleInstanceCache = new Map<string, Record<string, any>>();
let manifestCache: { url: string; entries: PluginManifestEntry[] } | null = null;

export function isBundledManifestUrl(url?: string): boolean {
  const clean = String(url || '').trim();
  return !clean || clean === BUNDLED_MANIFEST_URL;
}

export function getLocalPluginsManifestUrl(): string {
  return `${getDevProxyBase()}/plugins/manifest.json`;
}

function getBaseFromManifestUrl(manifestUrl: string): string {
  return manifestUrl.replace(/\/manifest\.json(?:[?#].*)?$/i, '');
}

function createPluginKvStore(providerId: string) {
  return {
    get: async <T = unknown>(key: string): Promise<T | undefined> => {
      try {
        const raw = await AsyncStorage.getItem(`${KV_PREFIX}${providerId}:${key}`);
        return raw ? (JSON.parse(raw) as T) : undefined;
      } catch {
        return undefined;
      }
    },
    set: async (key: string, value: unknown): Promise<void> => {
      try {
        await AsyncStorage.setItem(`${KV_PREFIX}${providerId}:${key}`, JSON.stringify(value));
      } catch {}
    },
    delete: async (key: string): Promise<boolean> => {
      try {
        await AsyncStorage.removeItem(`${KV_PREFIX}${providerId}:${key}`);
        return true;
      } catch {
        return false;
      }
    },
    keys: async (): Promise<string[]> => {
      try {
        const prefix = `${KV_PREFIX}${providerId}:`;
        const all = await AsyncStorage.getAllKeys();
        return all.filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length));
      } catch {
        return [];
      }
    },
    clear: async (): Promise<void> => {
      try {
        const prefix = `${KV_PREFIX}${providerId}:`;
        const all = await AsyncStorage.getAllKeys();
        const drop = all.filter((k) => k.startsWith(prefix));
        if (drop.length) await AsyncStorage.multiRemove(drop);
      } catch {}
    },
  };
}

function createProviderContext(providerId: string) {
  return {
    commonHeaders: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    },
    kvStore: createPluginKvStore(providerId),
    fetch: async (
      url: string,
      options?: {
        method?: string;
        headers?: Record<string, string>;
        body?: string;
        redirect?: 'follow' | 'manual';
        timeoutMs?: number;
        signal?: AbortSignal;
      }
    ) => {
      const ms = options?.timeoutMs || 15000;
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = setTimeout(() => {
        try {
          ctrl?.abort();
        } catch {}
      }, ms);

      try {
        const res = await modflixFetch(url, {
          method: options?.method || 'GET',
          headers: options?.headers,
          body: options?.body,
          redirect: options?.redirect || 'follow',
          signal: options?.signal || ctrl?.signal,
        });
        const hdrObj: Record<string, string> = {};
        if (typeof res.headers?.forEach === 'function') {
          res.headers.forEach((v, k) => {
            hdrObj[k.toLowerCase()] = v;
          });
        }
        // Explicitly read headers that React Native OkHttp/whatwg-fetch may skip in forEach
        for (const hName of ['x-user', 'set-cookie', 'content-type', 'location']) {
          try {
            const val = res.headers.get(hName);
            if (val && !hdrObj[hName]) hdrObj[hName] = val;
          } catch {}
        }
        let cachedText: string | null = null;
        const textFn = async () => {
          if (cachedText === null) cachedText = await res.text();
          return cachedText;
        };
        const jsonFn = async () => JSON.parse(await textFn());
        return {
          status: res.status,
          ok: res.ok,
          url: res.url || url,
          headers: hdrObj,
          data: null,
          text: textFn,
          json: jsonFn,
        };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

export async function loadManifest(
  manifestUrl: string,
  forceRefresh = false
): Promise<PluginManifestEntry[]> {
  const url = manifestUrl.trim() || BUNDLED_MANIFEST_URL;

  if (isBundledManifestUrl(url)) {
    return BUNDLED_MANIFEST_ENTRIES.filter(
      (x) => x && x.value && x.display_name && !x.disabled
    );
  }

  if (!forceRefresh && manifestCache && manifestCache.url === url) {
    return manifestCache.entries;
  }

  try {
    const res = await modflixFetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Manifest HTTP ${res.status}`);
    const data = await res.json();
    const entries = parseManifestPayload(data);
    if (entries.length === 0) {
      throw new Error('Manifest contains no enabled Vega providers');
    }
    manifestCache = { url, entries };
    await AsyncStorage.setItem(MANIFEST_CACHE_KEY, JSON.stringify({ url, entries })).catch(() => {});
    return entries;
  } catch (err) {
    try {
      const raw = await AsyncStorage.getItem(MANIFEST_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.url === url && Array.isArray(parsed?.entries) && parsed.entries.length > 0) {
          return parsed.entries as PluginManifestEntry[];
        }
      }
    } catch {}
    throw err;
  }
}

async function loadPluginModule(
  manifestUrl: string,
  providerId: string,
  moduleName: 'catalog' | 'posts' | 'meta' | 'episodes' | 'stream',
  version = '1.0.0'
): Promise<Record<string, any>> {
  if (isBundledManifestUrl(manifestUrl)) {
    const mod = BUNDLED_PLUGIN_MODULES[providerId]?.[moduleName];
    if (!mod) {
      throw new Error(`Bundled Vega plugin module not found: ${providerId}/${moduleName}`);
    }
    return mod;
  }

  if (!VALID_PROVIDER_VALUE.test(providerId)) {
    throw new Error(`Invalid provider ID: ${providerId}`);
  }

  const memKey = `${manifestUrl}:${providerId}:${version}:${moduleName}`;
  if (moduleInstanceCache.has(memKey)) {
    return moduleInstanceCache.get(memKey)!;
  }

  const storageKey = `${MOD_CACHE_PREFIX}${memKey}`;
  let code = '';

  if (!isWebPlatform()) {
    try {
      const cached = await AsyncStorage.getItem(storageKey);
      if (cached && cached.length > 20) {
        validateModuleVersionHeader(cached, providerId, version, moduleName);
        code = cached;
      }
    } catch {
      code = '';
      await AsyncStorage.removeItem(storageKey).catch(() => {});
    }
  }

  if (!code) {
    const base = getBaseFromManifestUrl(manifestUrl);
    const modUrl = `${base}/dist/${encodeURIComponent(providerId)}/${moduleName}.js?v=${encodeURIComponent(version)}`;
    const res = await modflixFetch(modUrl, {
      headers: { Accept: 'application/javascript, text/plain, */*' },
    });
    if (!res.ok) throw new Error(`Plugin module ${providerId}/${moduleName}.js HTTP ${res.status}`);
    code = await res.text();
    validateModuleVersionHeader(code, providerId, version, moduleName);
    if (!isWebPlatform() && code.length > 20) {
      await AsyncStorage.setItem(storageKey, code).catch(() => {});
    }
  }

  const mod: { exports: Record<string, any> } = { exports: {} };
  const scopedFetch = (input: RequestInfo | URL, init?: RequestInit) =>
    modflixFetch(input, init);
  // eslint-disable-next-line no-new-func
  const factory = new Function(
    'module',
    'exports',
    'require',
    'fetch',
    'globalThis',
    'self',
    'window',
    `"use strict";\n${code}`
  );
  factory(mod, mod.exports, () => ({}), scopedFetch, undefined, undefined, undefined);
  moduleInstanceCache.set(memKey, mod.exports);
  return mod.exports;
}

export async function clearPluginCache(): Promise<void> {
  moduleInstanceCache.clear();
  manifestCache = null;
  try {
    await AsyncStorage.removeItem(MANIFEST_CACHE_KEY);
    const keys = await AsyncStorage.getAllKeys();
    const drop = keys.filter((k) => k.startsWith(MOD_CACHE_PREFIX) || k.startsWith(KV_PREFIX));
    if (drop.length) await AsyncStorage.multiRemove(drop);
  } catch {}
}

export async function fetchPluginCatalog(
  manifestUrl: string,
  entry: PluginManifestEntry
): Promise<{ catalog: PluginCatalog[]; genres: PluginCatalog[] }> {
  const mod = await loadPluginModule(manifestUrl, entry.value, 'catalog', entry.version);
  return {
    catalog: Array.isArray(mod.catalog) ? mod.catalog : [],
    genres: Array.isArray(mod.genres) ? mod.genres : [],
  };
}

export async function fetchPluginPosts(
  manifestUrl: string,
  entry: PluginManifestEntry,
  filter: string,
  page = 1,
  signal?: AbortSignal
): Promise<PluginPost[]> {
  const mod = await loadPluginModule(manifestUrl, entry.value, 'posts', entry.version);
  if (typeof mod.getPosts !== 'function') return [];
  const res = await mod.getPosts({
    filter,
    page,
    providerValue: entry.value,
    signal,
    providerContext: createProviderContext(entry.value),
  });
  return Array.isArray(res) ? res : [];
}

export async function searchPluginPosts(
  manifestUrl: string,
  entry: PluginManifestEntry,
  searchQuery: string,
  page = 1,
  signal?: AbortSignal
): Promise<PluginPost[]> {
  const mod = await loadPluginModule(manifestUrl, entry.value, 'posts', entry.version);
  if (typeof mod.getSearchPosts !== 'function') return [];
  const res = await mod.getSearchPosts({
    searchQuery,
    page,
    providerValue: entry.value,
    signal,
    providerContext: createProviderContext(entry.value),
  });
  return Array.isArray(res) ? res : [];
}

export async function fetchPluginMeta(
  manifestUrl: string,
  entry: PluginManifestEntry,
  link: string
): Promise<PluginInfo> {
  const mod = await loadPluginModule(manifestUrl, entry.value, 'meta', entry.version);
  if (typeof mod.getMeta !== 'function') {
    throw new Error(`${entry.display_name} does not implement getMeta`);
  }
  return await mod.getMeta({
    link,
    provider: entry.value,
    providerContext: createProviderContext(entry.value),
  });
}

export async function fetchPluginEpisodes(
  manifestUrl: string,
  entry: PluginManifestEntry,
  episodesLink: string
): Promise<PluginEpisodeLink[]> {
  const mod = await loadPluginModule(manifestUrl, entry.value, 'episodes', entry.version);
  if (typeof mod.getEpisodes !== 'function') return [];
  const res = await mod.getEpisodes({
    url: episodesLink,
    providerContext: createProviderContext(entry.value),
  });
  return Array.isArray(res) ? res : [];
}

export async function fetchPluginStreams(
  manifestUrl: string,
  entry: PluginManifestEntry,
  link: string,
  type: 'movie' | 'series',
  signal?: AbortSignal
): Promise<PluginStream[]> {
  const mod = await loadPluginModule(manifestUrl, entry.value, 'stream', entry.version);
  if (typeof mod.getStream !== 'function') return [];
  const raw = await mod.getStream({
    link,
    type,
    signal,
    providerContext: createProviderContext(entry.value),
  });
  if (!Array.isArray(raw)) return [];

  return raw
    .filter((s) => s && s.link && /^https?:\/\//i.test(String(s.link)))
    .map((s) => {
      const subs: PluginSubtitle[] = Array.isArray(s.subtitles)
        ? s.subtitles
            .filter((t: any) => t && (t.uri || t.url))
            .map((t: any) => ({
              url: String(t.uri || t.url),
              language: String(t.language || 'en'),
              name: String(t.title || t.name || t.language || 'Subtitle'),
            }))
        : [];
      return {
        providerId: entry.value,
        providerName: entry.display_name,
        server: String(s.server || entry.display_name),
        link: String(s.link),
        type: String(s.type || 'm3u8').toLowerCase(),
        quality: String(s.quality || 'Auto'),
        tag: s.tag ? String(s.tag) : undefined,
        tags: Array.isArray(s.tags) ? s.tags.map(String) : [],
        headers: s.headers && typeof s.headers === 'object' ? s.headers : {},
        subtitles: subs,
        isPreview: Boolean(s.isPreview),
        skip: Array.isArray(s.skip) ? s.skip : undefined,
      };
    });
}
