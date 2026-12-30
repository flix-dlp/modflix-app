import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { DownloadItem, ThreadCount } from '@/downloads/downloadManager';
import { DEFAULT_LOCAL_PROXY, setDevProxyBase } from '@/plugins/http';
import {
  BUNDLED_MANIFEST_URL,
  getLocalPluginsManifestUrl,
} from '@/plugins/vegaEngine';
import type {
  PluginEpisodeLink,
  PluginManifestEntry,
  PluginStream,
  WatchProgressItem,
  WatchlistEntry,
} from '@/plugins/types';
import type { AccentPresetId, HeroStyleId, SurfacePresetId } from '@/theme';

export type PluginSourceMode = 'bundled' | 'local' | 'remote';

export interface PlayerPrefs {
  hwdec: 'auto' | 'mediacodec' | 'no';
  defaultSpeed: number;
  subtitleDelay: number;
  autoSkipIntro: boolean;
}

export interface AppearancePrefs {
  surface: SurfacePresetId;
  accent: AccentPresetId;
  heroStyle: HeroStyleId;
  showCardBadges: boolean;
}

export interface ActiveStreamPayload {
  provider: string; // stream provider ID
  providerName: string; // stream provider display name
  metaProvider: string; // Vega plugin ID that owns metaLink & episodes
  metaLink: string;
  mediaType?: 'movie' | 'series';
  stream: PluginStream;
  allStreams: PluginStream[];
  title: string;
  image?: string;
  episodeTitle?: string;
  episodes?: PluginEpisodeLink[];
  currentEpisodeIndex?: number;
  startPosition?: number;
}

const DEFAULT_APPEARANCE: AppearancePrefs = {
  surface: 'oled',
  accent: 'white',
  heroStyle: 'fullbleed',
  showCardBadges: true,
};

const DEFAULT_PLAYER_PREFS: PlayerPrefs = {
  hwdec: 'auto',
  defaultSpeed: 1,
  subtitleDelay: 0,
  autoSkipIntro: false,
};

const ALLOWED_BUNDLED_IDS = new Set(['moviebox', 'castle']);

interface AppState {
  pluginSource: PluginSourceMode;
  manifestUrl: string;
  devProxyUrl: string;
  activeProviderId: string;
  disabledProviderIds: string[];
  manifestEntries: PluginManifestEntry[];
  watchlist: WatchlistEntry[];
  continueWatching: WatchProgressItem[];
  downloads: DownloadItem[];
  downloadThreads: ThreadCount;
  watchedKeys: Record<string, boolean>;
  recentSearches: string[];
  appearance: AppearancePrefs;
  playerPrefs: PlayerPrefs;
  activeStreamPayload: ActiveStreamPayload | null;
  only2PluginsMigrated: boolean;

  getEffectiveManifestUrl: () => string;
  setPluginSource: (mode: PluginSourceMode) => void;
  setManifestUrl: (url: string) => void;
  setDevProxyUrl: (url: string) => void;
  setActiveProviderId: (id: string) => void;
  setManifestEntries: (entries: PluginManifestEntry[]) => void;
  toggleProvider: (id: string) => void;
  toggleWatchlist: (entry: WatchlistEntry) => void;
  removeWatchlist: (key: string) => void;
  toggleWatchedKey: (key: string) => void;
  upsertDownload: (item: DownloadItem) => void;
  patchDownload: (patch: Partial<DownloadItem> & { id: string }) => void;
  removeDownload: (id: string) => void;
  setDownloadThreads: (threads: ThreadCount) => void;
  upsertProgress: (item: WatchProgressItem) => void;
  removeProgress: (key: string) => void;
  clearHistory: () => void;
  addRecentSearch: (term: string) => void;
  removeRecentSearch: (term: string) => void;
  clearRecentSearches: () => void;
  setAppearance: (patch: Partial<AppearancePrefs>) => void;
  setPlayerPrefs: (patch: Partial<PlayerPrefs>) => void;
  setActiveStreamPayload: (payload: ActiveStreamPayload | null) => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      pluginSource: 'bundled',
      manifestUrl: BUNDLED_MANIFEST_URL,
      devProxyUrl: DEFAULT_LOCAL_PROXY,
      activeProviderId: 'moviebox',
      disabledProviderIds: [],
      manifestEntries: [],
      watchlist: [],
      continueWatching: [],
      downloads: [],
      downloadThreads: 8,
      watchedKeys: {},
      recentSearches: [],
      appearance: DEFAULT_APPEARANCE,
      playerPrefs: DEFAULT_PLAYER_PREFS,
      activeStreamPayload: null,
      only2PluginsMigrated: true,

      getEffectiveManifestUrl: () => {
        const s = get();
        setDevProxyBase(s.devProxyUrl);
        if (s.pluginSource === 'local') return getLocalPluginsManifestUrl();
        if (s.pluginSource === 'remote') {
          return s.manifestUrl.trim() || BUNDLED_MANIFEST_URL;
        }
        return BUNDLED_MANIFEST_URL;
      },

      setPluginSource: (mode) => set({ pluginSource: mode }),
      setManifestUrl: (url) => set({ manifestUrl: url.trim() }),
      setDevProxyUrl: (url) => {
        const cleaned = url.trim().replace(/\/+$/, '') || DEFAULT_LOCAL_PROXY;
        setDevProxyBase(cleaned);
        set({ devProxyUrl: cleaned });
      },
      setActiveProviderId: (id) => set({ activeProviderId: id }),
      setManifestEntries: (entries) => set({ manifestEntries: entries }),

      toggleProvider: (id) =>
        set((state) => {
          const off = state.disabledProviderIds.includes(id);
          return {
            disabledProviderIds: off
              ? state.disabledProviderIds.filter((x) => x !== id)
              : [...state.disabledProviderIds, id],
          };
        }),

      toggleWatchlist: (entry) =>
        set((state) => {
          const exists = state.watchlist.some((w) => w.key === entry.key);
          return {
            watchlist: exists
              ? state.watchlist.filter((w) => w.key !== entry.key)
              : [entry, ...state.watchlist],
          };
        }),

      removeWatchlist: (key) =>
        set((state) => ({
          watchlist: state.watchlist.filter((w) => w.key !== key),
        })),

      toggleWatchedKey: (key) =>
        set((state) => {
          const next = { ...(state.watchedKeys || {}) };
          if (next[key]) delete next[key];
          else next[key] = true;
          return { watchedKeys: next };
        }),

      upsertDownload: (item) =>
        set((state) => ({
          downloads: [item, ...state.downloads.filter((d) => d.id !== item.id)].slice(0, 60),
        })),

      patchDownload: (patch) =>
        set((state) => ({
          downloads: state.downloads.map((d) =>
            d.id === patch.id ? { ...d, ...patch } : d
          ),
        })),

      removeDownload: (id) =>
        set((state) => ({
          downloads: state.downloads.filter((d) => d.id !== id),
        })),

      setDownloadThreads: (threads) => set({ downloadThreads: threads }),

      upsertProgress: (item) =>
        set((state) => {
          const filtered = state.continueWatching.filter((x) => x.key !== item.key);
          return {
            continueWatching: [item, ...filtered].slice(0, 40),
          };
        }),

      removeProgress: (key) =>
        set((state) => ({
          continueWatching: state.continueWatching.filter((x) => x.key !== key),
        })),

      clearHistory: () => set({ continueWatching: [] }),

      addRecentSearch: (term) =>
        set((state) => {
          const clean = term.trim();
          if (clean.length < 2) return state;
          const next = [
            clean,
            ...state.recentSearches.filter((x) => x.toLowerCase() !== clean.toLowerCase()),
          ].slice(0, 12);
          return { recentSearches: next };
        }),

      removeRecentSearch: (term) =>
        set((state) => ({
          recentSearches: state.recentSearches.filter((x) => x !== term),
        })),

      clearRecentSearches: () => set({ recentSearches: [] }),

      setAppearance: (patch) =>
        set((state) => ({
          appearance: { ...DEFAULT_APPEARANCE, ...state.appearance, ...patch },
        })),

      setPlayerPrefs: (patch) =>
        set((state) => ({
          playerPrefs: { ...DEFAULT_PLAYER_PREFS, ...state.playerPrefs, ...patch },
        })),

      setActiveStreamPayload: (payload) => set({ activeStreamPayload: payload }),
    }),
    {
      name: 'modflix-vega-engine-store-v1',
      storage: createJSONStorage(() => AsyncStorage),
      merge: (persistedState: any, currentState) => {
        const persisted = persistedState || {};
        const validWatchlist = Array.isArray(persisted.watchlist)
          ? persisted.watchlist.filter(
              (w: any) => w && typeof w.provider === 'string' && !w.provider.startsWith('addon:')
            )
          : [];
        const validHistory = Array.isArray(persisted.continueWatching)
          ? persisted.continueWatching.filter(
              (c: any) => c && typeof c.provider === 'string' && !c.provider.startsWith('addon:')
            )
          : [];
        const validWatched: Record<string, boolean> = {};
        if (persisted.watchedKeys && typeof persisted.watchedKeys === 'object') {
          for (const [k, v] of Object.entries(persisted.watchedKeys)) {
            if (v && !k.startsWith('addon:')) validWatched[k] = true;
          }
        }
        const rawManifestUrl =
          typeof persisted.manifestUrl === 'string' && persisted.manifestUrl.trim()
            ? persisted.manifestUrl.trim()
            : currentState.manifestUrl;
        const needs2PluginMigration = !persisted.only2PluginsMigrated;
        const isDeadLegacyManifest = /flix-dlp\/(?:modflix-vega|vega-providers)/i.test(rawManifestUrl);
        const migratedManifestUrl =
          needs2PluginMigration || isDeadLegacyManifest
            ? BUNDLED_MANIFEST_URL
            : rawManifestUrl;
        const source: PluginSourceMode = needs2PluginMigration
          ? 'bundled'
          : persisted.pluginSource === 'local' ||
              persisted.pluginSource === 'remote' ||
              persisted.pluginSource === 'bundled'
            ? persisted.pluginSource
            : 'bundled';
        const rawActiveId =
          typeof persisted.activeProviderId === 'string' && persisted.activeProviderId.trim()
            ? persisted.activeProviderId.trim()
            : 'moviebox';
        const activeProviderId =
          source === 'bundled' && !ALLOWED_BUNDLED_IDS.has(rawActiveId)
            ? 'moviebox'
            : rawActiveId;
        const rawDisabled = Array.isArray(persisted.disabledProviderIds)
          ? persisted.disabledProviderIds.filter((x: any) => typeof x === 'string')
          : [];
        const safeDisabled =
          source === 'bundled'
            ? rawDisabled.filter((id: string) => ALLOWED_BUNDLED_IDS.has(id))
            : rawDisabled;
        const disabledProviderIds =
          source === 'bundled' && safeDisabled.length >= ALLOWED_BUNDLED_IDS.size
            ? []
            : safeDisabled;

        return {
          ...currentState,
          pluginSource: source,
          manifestUrl: migratedManifestUrl,
          only2PluginsMigrated: true,
          devProxyUrl:
            typeof persisted.devProxyUrl === 'string' && persisted.devProxyUrl.trim()
              ? persisted.devProxyUrl
              : currentState.devProxyUrl,
          activeProviderId,
          disabledProviderIds,
          watchlist: validWatchlist,
          continueWatching: validHistory,
          downloads: Array.isArray(persisted.downloads)
            ? persisted.downloads
                .filter((d: any) => d && d.id && d.url)
                .map((d: any) => ({
                  ...d,
                  mode:
                    d.mode === 'hls' || d.mode === 'direct'
                      ? d.mode
                      : /\.m3u8(?:$|[?#])/i.test(String(d.url || '')) || String(d.streamType || '').toLowerCase() === 'm3u8'
                        ? 'hls'
                        : 'direct',
                  threads: Number(d.threads) > 0 ? Number(d.threads) : 8,
                  filename: typeof d.filename === 'string' && d.filename ? d.filename : `${String(d.title || 'ModFlix').replace(/[^a-zA-Z0-9._-]+/g, '.')}.mp4`,
                }))
            : [],
          downloadThreads:
            persisted.downloadThreads === 2 ||
            persisted.downloadThreads === 4 ||
            persisted.downloadThreads === 8 ||
            persisted.downloadThreads === 16
              ? persisted.downloadThreads
              : 8,
          watchedKeys: validWatched,
          recentSearches: Array.isArray(persisted.recentSearches) ? persisted.recentSearches : [],
          appearance: { ...DEFAULT_APPEARANCE, ...(persisted.appearance || {}) },
          playerPrefs: { ...DEFAULT_PLAYER_PREFS, ...(persisted.playerPrefs || {}) },
        };
      },
      partialize: (state) => ({
        pluginSource: state.pluginSource,
        manifestUrl: state.manifestUrl,
        devProxyUrl: state.devProxyUrl,
        activeProviderId: state.activeProviderId,
        disabledProviderIds: state.disabledProviderIds,
        watchlist: state.watchlist,
        continueWatching: state.continueWatching,
        downloads: state.downloads,
        downloadThreads: state.downloadThreads,
        watchedKeys: state.watchedKeys,
        recentSearches: state.recentSearches,
        appearance: state.appearance,
        playerPrefs: state.playerPrefs,
        only2PluginsMigrated: state.only2PluginsMigrated,
      }),
    }
  )
);
