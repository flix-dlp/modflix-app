import AsyncStorage from '@react-native-async-storage/async-storage';
import { BUNDLED_MANIFEST_ENTRIES, BUNDLED_PLUGIN_MODULES } from './bundledPlugins';
import { getDevProxyBase, modflixFetch } from './http';
import type {
  PluginCatalog,
  PluginEpisodeLink,
  PluginInfo,
  PluginManifestEntry,
  PluginPost,
  PluginStream,
  PluginSubtitle,
} from './types';

// Local built-in engine (AnyFilm-style: zero remote manifest, zero dynamic eval)
export const BUNDLED_MANIFEST_URL = 'local://modflix-servers';

const KV_PREFIX = 'modflix_plugin_kv_v1:';

export function isBundledManifestUrl(_url?: string): boolean {
  return true;
}

export function getLocalPluginsManifestUrl(): string {
  return `${getDevProxyBase()}/plugins/manifest.json`;
}

function createServerKvStore(serverId: string) {
  return {
    get: async <T = unknown>(key: string): Promise<T | undefined> => {
      try {
        const raw = await AsyncStorage.getItem(`${KV_PREFIX}${serverId}:${key}`);
        return raw ? (JSON.parse(raw) as T) : undefined;
      } catch {
        return undefined;
      }
    },
    set: async (key: string, value: unknown): Promise<void> => {
      try {
        await AsyncStorage.setItem(`${KV_PREFIX}${serverId}:${key}`, JSON.stringify(value));
      } catch {}
    },
    delete: async (key: string): Promise<boolean> => {
      try {
        await AsyncStorage.removeItem(`${KV_PREFIX}${serverId}:${key}`);
        return true;
      } catch {
        return false;
      }
    },
    keys: async (): Promise<string[]> => {
      try {
        const prefix = `${KV_PREFIX}${serverId}:`;
        const all = await AsyncStorage.getAllKeys();
        return all.filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length));
      } catch {
        return [];
      }
    },
    clear: async (): Promise<void> => {
      try {
        const prefix = `${KV_PREFIX}${serverId}:`;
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
    kvStore: createServerKvStore(providerId),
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
      const externalSignal = options?.signal;
      const onExternalAbort = () => {
        try {
          ctrl?.abort();
        } catch {}
      };
      if (externalSignal) {
        if (externalSignal.aborted) {
          onExternalAbort();
        } else {
          externalSignal.addEventListener?.('abort', onExternalAbort, { once: true });
        }
      }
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
          signal: ctrl?.signal || externalSignal,
        });
        const hdrObj: Record<string, string> = {};
        if (typeof res.headers?.forEach === 'function') {
          res.headers.forEach((v, k) => {
            hdrObj[k.toLowerCase()] = v;
          });
        }
        // Explicitly read headers React Native OkHttp / whatwg-fetch may skip in forEach
        for (const hName of ['x-user', 'X-User', 'set-cookie', 'Set-Cookie', 'content-type', 'location']) {
          try {
            const val = res.headers.get(hName);
            const lk = hName.toLowerCase();
            if (val && !hdrObj[lk]) hdrObj[lk] = val;
          } catch {}
        }
        try {
          const getSetCookie = (res.headers as any)?.getSetCookie;
          if (typeof getSetCookie === 'function') {
            const cookies: string[] = getSetCookie.call(res.headers);
            if (Array.isArray(cookies) && cookies.length > 0 && !hdrObj['set-cookie']) {
              hdrObj['set-cookie'] = cookies.join('; ');
            }
          }
        } catch {}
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
        if (externalSignal) {
          try {
            externalSignal.removeEventListener?.('abort', onExternalAbort);
          } catch {}
        }
      }
    },
  };
}

export async function loadManifest(
  _manifestUrl?: string,
  _forceRefresh = false
): Promise<PluginManifestEntry[]> {
  return BUNDLED_MANIFEST_ENTRIES.filter(
    (x) => x && x.value && x.display_name && !x.disabled
  );
}

function getLocalModule(
  providerId: string,
  moduleName: 'catalog' | 'posts' | 'meta' | 'episodes' | 'stream'
): Record<string, any> {
  const mod = BUNDLED_PLUGIN_MODULES[providerId]?.[moduleName];
  if (!mod) {
    throw new Error(`Built-in server module not found: ${providerId}/${moduleName}`);
  }
  return mod;
}

export async function clearPluginCache(): Promise<void> {
  try {
    const keys = await AsyncStorage.getAllKeys();
    const drop = keys.filter(
      (k) =>
        k.startsWith(KV_PREFIX) ||
        k.startsWith('modflix_vega_engine_manifest') ||
        k.startsWith('modflix_vega_engine_mod')
    );
    if (drop.length) await AsyncStorage.multiRemove(drop);
  } catch {}
}

export async function fetchPluginCatalog(
  _manifestUrl: string,
  entry: PluginManifestEntry
): Promise<{ catalog: PluginCatalog[]; genres: PluginCatalog[] }> {
  const mod = getLocalModule(entry.value, 'catalog');
  return {
    catalog: Array.isArray(mod.catalog) ? mod.catalog : [],
    genres: Array.isArray(mod.genres) ? mod.genres : [],
  };
}

export async function fetchPluginPosts(
  _manifestUrl: string,
  entry: PluginManifestEntry,
  filter: string,
  page = 1,
  signal?: AbortSignal
): Promise<PluginPost[]> {
  const mod = getLocalModule(entry.value, 'posts');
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
  _manifestUrl: string,
  entry: PluginManifestEntry,
  searchQuery: string,
  page = 1,
  signal?: AbortSignal
): Promise<PluginPost[]> {
  const mod = getLocalModule(entry.value, 'posts');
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
  _manifestUrl: string,
  entry: PluginManifestEntry,
  link: string
): Promise<PluginInfo> {
  const mod = getLocalModule(entry.value, 'meta');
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
  _manifestUrl: string,
  entry: PluginManifestEntry,
  episodesLink: string
): Promise<PluginEpisodeLink[]> {
  const mod = getLocalModule(entry.value, 'episodes');
  if (typeof mod.getEpisodes !== 'function') return [];
  const res = await mod.getEpisodes({
    url: episodesLink,
    providerContext: createProviderContext(entry.value),
  });
  return Array.isArray(res) ? res : [];
}

export async function fetchPluginStreams(
  _manifestUrl: string,
  entry: PluginManifestEntry,
  link: string,
  type: 'movie' | 'series',
  signal?: AbortSignal
): Promise<PluginStream[]> {
  const mod = getLocalModule(entry.value, 'stream');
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
