import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  AlertTriangle,
  ArrowDownUp,
  ArrowLeft,
  Bookmark,
  Captions,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleCheck,
  Download,
  FastForward,
  Film,
  GalleryHorizontalEnd,
  Layers,
  List,
  MoreHorizontal,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  Sparkles,
  Star,
  X,
} from 'lucide-react-native';
import { ScrimGradient } from '@/components/ScrimGradient';
import { SmartImage } from '@/components/SmartImage';
import { DetailsSkeleton } from '@/components/Skeleton';
import {
  buildFfmpegCommand,
  createDownloadRecord,
  isDownloadSupported,
  isHlsStream,
  sanitizeFileName,
  startStreamDownload,
  THREAD_OPTIONS,
} from '@/downloads/downloadManager';
import {
  resolveStreamsAcrossPlugins,
  type PluginResolveStatus,
} from '@/plugins/streamResolver';
import {
  fetchPluginEpisodes,
  fetchPluginMeta,
  fetchPluginStreams,
  loadManifest,
} from '@/plugins/vegaEngine';
import type {
  PluginEpisodeLink,
  PluginInfo,
  PluginManifestEntry,
  PluginStream,
} from '@/plugins/types';
import { useAppStore } from '@/store/useAppStore';
import { qualityColor, radius, rgbaFromHex, useTheme } from '@/theme';

type StreamFilter = 'all' | '4k' | '1080p' | '720p' | 'hls' | 'direct';
const CHUNK_SIZE = 20;
const HORIZ_CARD_W = 240;
const HORIZ_THUMB_H = 135;

const CAST_TINTS = [
  'rgba(229, 9, 20, 0.22)',
  'rgba(139, 92, 246, 0.22)',
  'rgba(56, 189, 248, 0.20)',
  'rgba(52, 211, 153, 0.18)',
  'rgba(251, 191, 36, 0.18)',
  'rgba(148, 163, 184, 0.20)',
];

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function tintFor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return CAST_TINTS[h % CAST_TINTS.length];
}

function decodeHtml(s: string): string {
  return String(s || '')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function formatMinutesLeft(position: number, duration: number): string | null {
  if (!duration || duration <= 0) return null;
  const rem = Math.max(0, duration - position);
  const mins = Math.ceil(rem / 60);
  if (mins <= 1) return '<1m left';
  if (mins >= 60) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m === 0 ? `${h}h left` : `${h}h ${m}m left`;
  }
  return `${mins}m left`;
}

function matchesFilter(stream: PluginStream, filter: StreamFilter): boolean {
  if (filter === 'all') return true;
  const q = (stream.quality || '').toUpperCase();
  const t = (stream.type || '').toLowerCase();
  if (filter === '4k') return q.includes('4K') || q.includes('2160');
  if (filter === '1080p') return q.includes('1080');
  if (filter === '720p') return q.includes('720');
  if (filter === 'hls') return t === 'm3u8' || t.includes('hls');
  if (filter === 'direct') return t === 'mp4' || t === 'mkv' || t === 'webm';
  return true;
}

interface UnifiedEpisode {
  key: string;
  season: number;
  episode: number;
  title: string;
  overview?: string;
  thumbnail?: string;
  link: string;
}

/**
 * MovieBox Details Screen:
 * - Metadata, seasons, episodes, cast & crew come directly from MovieBox.
 * - Zero TMDB, zero multi-server clutter.
 * - Play resolves best MovieBox stream immediately; Download supports multi-thread MP4/HLS.
 */
export default function DetailsScreen() {
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const isTablet = width >= 820;

  const params = useLocalSearchParams<{
    provider?: string | string[];
    link?: string | string[];
    title?: string | string[];
  }>();
  const rawProvider = Array.isArray(params.provider) ? params.provider[0] : params.provider;
  const rawLink = Array.isArray(params.link) ? params.link[0] : params.link;
  const rawTitle = Array.isArray(params.title) ? params.title[0] : params.title;
  const providerParam = String(rawProvider || 'moviebox').trim() || 'moviebox';
  const linkParam = String(rawLink || '').trim();

  const getEffectiveManifestUrl = useAppStore((s) => s.getEffectiveManifestUrl);
  const disabledProviderIds = useAppStore((s) => s.disabledProviderIds);
  const watchlist = useAppStore((s) => s.watchlist);
  const toggleWatchlist = useAppStore((s) => s.toggleWatchlist);
  const watchedKeys = useAppStore((s) => s.watchedKeys);
  const toggleWatchedKey = useAppStore((s) => s.toggleWatchedKey);
  const continueWatching = useAppStore((s) => s.continueWatching);
  const downloads = useAppStore((s) => s.downloads);
  const downloadThreads = useAppStore((s) => s.downloadThreads);
  const setDownloadThreads = useAppStore((s) => s.setDownloadThreads);
  const upsertDownload = useAppStore((s) => s.upsertDownload);
  const patchDownload = useAppStore((s) => s.patchDownload);
  const setActiveStreamPayload = useAppStore((s) => s.setActiveStreamPayload);

  const [pluginEntry, setPluginEntry] = useState<PluginManifestEntry | null>(null);
  const [meta, setMeta] = useState<PluginInfo | null>(null);
  const [episodes, setEpisodes] = useState<PluginEpisodeLink[]>([]);
  const [episodesLoading, setEpisodesLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const [groupIdx, setGroupIdx] = useState<number>(0);
  const [episodeLayout, setEpisodeLayout] = useState<'carousel' | 'list'>('list');
  const [instantLoadingKey, setInstantLoadingKey] = useState<string | null>(null);
  const [seeAllExpanded, setSeeAllExpanded] = useState(false);
  const [chunkIdx, setChunkIdx] = useState(0);
  const [sortDesc, setSortDesc] = useState(false);
  const [epSearchOpen, setEpSearchOpen] = useState(false);
  const [epQuery, setEpQuery] = useState('');
  const [synopsisExpanded, setSynopsisExpanded] = useState(false);
  const [headerSolid, setHeaderSolid] = useState(false);
  const [seasonSheetOpen, setSeasonSheetOpen] = useState(false);
  const [moreActionsOpen, setMoreActionsOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Multi-Plugin Vega Streams Sheet state
  const [pickerVisible, setPickerVisible] = useState(false);
  const [pickerLabel, setPickerLabel] = useState('');
  const [pickerSeason, setPickerSeason] = useState<number | undefined>(undefined);
  const [pickerEpisode, setPickerEpisode] = useState<number | undefined>(undefined);
  const [pickerPrimaryLink, setPickerPrimaryLink] = useState<string | undefined>(undefined);
  const [pickerStartPos, setPickerStartPos] = useState(0);
  const [streams, setStreams] = useState<PluginStream[]>([]);
  const [pluginStatuses, setPluginStatuses] = useState<PluginResolveStatus[]>([]);
  const [resolving, setResolving] = useState(false);
  const [resolveErr, setResolveErr] = useState<string | null>(null);
  const [streamFilter, setStreamFilter] = useState<StreamFilter>('all');
  const [providerFilter, setProviderFilter] = useState<string>('all');
  const [downloadMode, setDownloadMode] = useState(false);
  const resolveAbortRef = useRef<AbortController | null>(null);
  const instantAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      resolveAbortRef.current?.abort();
      instantAbortRef.current?.abort();
      setInstantLoadingKey(null);
    };
  }, []);

  const flashToast = (msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(null), 2000);
  };

  const watchKey = `${providerParam}:${linkParam}`;
  const saved = watchlist.some((w) => w.key === watchKey);
  const titleWatched = Boolean(watchedKeys[watchKey]);
  const savedProgress = useMemo(
    () => continueWatching.find((c) => c.key === watchKey) || null,
    [continueWatching, watchKey]
  );
  const savedRatio =
    savedProgress && savedProgress.duration > 0
      ? Math.max(0, Math.min(1, savedProgress.position / savedProgress.duration))
      : 0;
  const savedPct = Math.round(savedRatio * 100);
  const timeLeftLabel = savedProgress
    ? formatMinutesLeft(savedProgress.position, savedProgress.duration)
    : null;

  // Load metadata strictly from the item's Vega plugin
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      setSynopsisExpanded(false);
      setEpQuery('');
      setEpSearchOpen(false);
      setSortDesc(false);
      setChunkIdx(0);
      setSeeAllExpanded(false);
      setMoreActionsOpen(false);
      setEpisodes([]);
      setGroupIdx(0);

      if (!linkParam) {
        setError('Open this title from Home or Search.');
        setLoading(false);
        return;
      }

      try {
        const mUrl = getEffectiveManifestUrl();
        const manifest = await loadManifest(mUrl);
        const found = manifest.find((p) => p.value === 'moviebox') || manifest[0];
        if (!found) {
          throw new Error('MovieBox is unavailable right now.');
        }
        const loaded = await fetchPluginMeta(mUrl, found, linkParam);
        if (cancelled) return;
        setPluginEntry(found);
        setMeta(loaded);
      } catch (e: any) {
        if (!cancelled) setError(e?.message || 'Could not load details from MovieBox');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [providerParam, linkParam, getEffectiveManifestUrl, reloadTick]);

  // Load episodes for selected season group
  useEffect(() => {
    if (!meta || !pluginEntry) return;
    const grp = meta.linkList[groupIdx];
    if (!grp) {
      setEpisodes([]);
      return;
    }
    if (grp.directLinks?.length) {
      setEpisodes(
        grp.directLinks.map((d, i) => ({
          seasonNumber: d.seasonNumber ?? grp.seasonNumber ?? groupIdx + 1,
          episodeNumber: d.episodeNumber ?? i + 1,
          title: d.title,
          link: d.link,
        }))
      );
      setEpisodesLoading(false);
      return;
    }
    if (!grp.episodesLink) {
      setEpisodes([]);
      setEpisodesLoading(false);
      return;
    }
    let cancelled = false;
    setEpisodesLoading(true);
    (async () => {
      try {
        const eps = await fetchPluginEpisodes(
          getEffectiveManifestUrl(),
          pluginEntry,
          grp.episodesLink!
        );
        if (!cancelled) setEpisodes(eps);
      } catch {
        if (!cancelled) setEpisodes([]);
      } finally {
        if (!cancelled) setEpisodesLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [meta, pluginEntry, groupIdx, getEffectiveManifestUrl]);

  const title = meta?.title || String(rawTitle || 'Details');
  const mediaType: 'movie' | 'series' = meta?.type || 'movie';
  const backdropUri = meta?.image || meta?.poster || '';
  const posterUri = meta?.poster || backdropUri;
  const synopsis = decodeHtml(meta?.synopsis || '');
  const rating = meta?.rating;
  const year = meta?.year;
  const runtime = meta?.runtime;
  const status = meta?.status;
  const genres = meta?.tags || [];
  const directors = meta?.directors || [];
  const writers = meta?.writers || [];
  const imdbId = meta?.imdbId || '';

  const activeGroup = meta?.linkList[groupIdx];
  const activeSeasonNumber = activeGroup?.seasonNumber ?? groupIdx + 1;

  const activeEpisodes = useMemo<UnifiedEpisode[]>(() => {
    return episodes.map((e, i) => ({
      key: `${groupIdx}:${i}:${e.link.slice(0, 14)}`,
      season: e.seasonNumber ?? activeSeasonNumber,
      episode: e.episodeNumber ?? i + 1,
      title: e.title,
      overview: e.description,
      thumbnail: e.image,
      link: e.link,
    }));
  }, [episodes, groupIdx, activeSeasonNumber]);

  const filteredEpisodes = useMemo(() => {
    const q = epQuery.trim().toLowerCase();
    const base = q
      ? activeEpisodes.filter(
          (ep) =>
            ep.title.toLowerCase().includes(q) ||
            String(ep.episode).includes(q)
        )
      : activeEpisodes;
    return sortDesc ? [...base].reverse() : base;
  }, [activeEpisodes, epQuery, sortDesc]);

  const chunkSize = filteredEpisodes.length > 200 ? 50 : CHUNK_SIZE;
  const totalChunks = Math.ceil(filteredEpisodes.length / chunkSize);
  const safeChunkIdx = Math.min(chunkIdx, Math.max(0, totalChunks - 1));
  const chunkedEpisodes = useMemo(() => {
    if (epQuery.trim() || filteredEpisodes.length <= chunkSize) return filteredEpisodes;
    const start = safeChunkIdx * chunkSize;
    return filteredEpisodes.slice(start, start + chunkSize);
  }, [filteredEpisodes, safeChunkIdx, epQuery, chunkSize]);

  // Smart primary Play target: resume saved progress OR first unwatched episode
  const targetEp = useMemo<UnifiedEpisode | null>(() => {
    if (mediaType === 'movie') return null;
    if (!activeEpisodes.length) return null;
    if (savedProgress?.episodeTitle) {
      const m = activeEpisodes.find((e) => {
        const re = new RegExp(`(?:\\bE|episode\\s*)0*${e.episode}\\b`, 'i');
        return re.test(savedProgress.episodeTitle!) || savedProgress.episodeTitle === e.title;
      });
      if (m) return m;
    }
    const nextUnwatched = activeEpisodes.find(
      (e) => !watchedKeys[`${watchKey}:s${e.season}e${e.episode}`]
    );
    return nextUnwatched || activeEpisodes[0];
  }, [mediaType, activeEpisodes, savedProgress, watchedKeys, watchKey]);

  // Auto-jump chunk pill to target resume/next episode for long shows (e.g. One Piece Ep 1050+)
  const autoChunkKeyRef = useRef<string>('');
  useEffect(() => {
    if (!activeEpisodes.length || !targetEp || sortDesc || epQuery.trim()) return;
    const key = `${watchKey}:${groupIdx}:${activeEpisodes.length}`;
    if (autoChunkKeyRef.current === key) return;
    autoChunkKeyRef.current = key;
    const idx = activeEpisodes.findIndex((e) => e.episode === targetEp.episode);
    if (idx >= 0) {
      const cs = activeEpisodes.length > 200 ? 50 : CHUNK_SIZE;
      setChunkIdx(Math.floor(idx / cs));
    }
  }, [activeEpisodes, targetEp, sortDesc, epQuery, watchKey, groupIdx]);

  const openStreamResolver = useCallback(
    async (opts: {
      label: string;
      season?: number;
      episode?: number;
      primaryLink?: string;
      extraMovieLinks?: string[];
      startPos?: number;
      forDownload?: boolean;
    }) => {
      resolveAbortRef.current?.abort();
      const ctrl = new AbortController();
      resolveAbortRef.current = ctrl;

      setPickerLabel(opts.label);
      setPickerSeason(opts.season);
      setPickerEpisode(opts.episode);
      setPickerPrimaryLink(opts.primaryLink);
      setPickerStartPos(opts.startPos || 0);
      setDownloadMode(Boolean(opts.forDownload));
      setStreamFilter('all');
      setProviderFilter('all');
      setStreams([]);
      setPluginStatuses([]);
      setResolveErr(null);
      setResolving(true);
      setPickerVisible(true);

      try {
        const mUrl = getEffectiveManifestUrl();
        const extraMoviePromise =
          pluginEntry && opts.extraMovieLinks && opts.extraMovieLinks.length > 0
            ? Promise.allSettled(
                opts.extraMovieLinks.map((lnk) =>
                  fetchPluginStreams(mUrl, pluginEntry, lnk, 'movie', ctrl.signal)
                )
              )
            : null;

        let latestExtraStreams: PluginStream[] = [];
        let latestBaseStreams: PluginStream[] = [];
        let latestStatuses: PluginResolveStatus[] = [];

        const mergeAndSet = () => {
          if (ctrl.signal.aborted) return;
          const seen = new Set<string>();
          const merged: PluginStream[] = [];
          for (const s of [...latestBaseStreams, ...latestExtraStreams]) {
            if (!s?.link || seen.has(s.link)) continue;
            seen.add(s.link);
            merged.push(s);
          }
          setStreams(merged);
          setPluginStatuses([...latestStatuses]);
        };

        const extraTask = extraMoviePromise
          ? extraMoviePromise.then((settled) => {
              if (ctrl.signal.aborted) return;
              latestExtraStreams = settled.flatMap((r) =>
                r.status === 'fulfilled' ? r.value : []
              );
              mergeAndSet();
            })
          : null;

        await resolveStreamsAcrossPlugins(
          mUrl,
          disabledProviderIds,
          {
            title,
            year,
            imdbId,
            type: mediaType,
            season: opts.season,
            episode: opts.episode,
            preferredProviderId: pluginEntry?.value || providerParam,
          },
          (liveStreams, liveStatuses) => {
            latestBaseStreams = liveStreams;
            latestStatuses = liveStatuses;
            mergeAndSet();
          },
          ctrl.signal,
          pluginEntry && opts.primaryLink
            ? { entry: pluginEntry, link: opts.primaryLink }
            : undefined,
          true
        );
        if (extraTask) await extraTask;
      } catch (e: any) {
        if (!ctrl.signal.aborted) {
          setResolveErr(e?.message || 'Failed to fetch MovieBox streams');
        }
      } finally {
        if (!ctrl.signal.aborted) setResolving(false);
      }
    },
    [
      getEffectiveManifestUrl,
      pluginEntry,
      disabledProviderIds,
      title,
      year,
      imdbId,
      mediaType,
    ]
  );

  const movieDirectLinks = useMemo(() => {
    if (mediaType !== 'movie') return [] as string[];
    const grp = meta?.linkList[groupIdx] || meta?.linkList[0];
    if (grp?.directLinks?.length) {
      return grp.directLinks.map((d) => d.link).filter(Boolean).slice(0, 4);
    }
    return linkParam ? [linkParam] : [];
  }, [mediaType, meta?.linkList, groupIdx, linkParam]);

  const handleOpenDownload = () => {
    if (mediaType === 'movie') {
      openStreamResolver({
        label: title,
        primaryLink: movieDirectLinks[0],
        extraMovieLinks: movieDirectLinks.slice(1),
        forDownload: true,
      });
    } else if (targetEp) {
      const label = `S${String(targetEp.season).padStart(2, '0')}E${String(targetEp.episode).padStart(2, '0')} · ${targetEp.title}`;
      openStreamResolver({
        label,
        season: targetEp.season,
        episode: targetEp.episode,
        primaryLink: targetEp.link,
        forDownload: true,
      });
    }
  };

  const handleDownloadStream = async (stream: PluginStream) => {
    const epLabel = mediaType === 'series' ? pickerLabel : undefined;
    if (!isDownloadSupported(stream)) {
      const fn = sanitizeFileName(
        `${title}${epLabel ? ` ${epLabel}` : ''} ${stream.quality || ''}`,
        'mp4'
      );
      const cmd = buildFfmpegCommand(stream, fn);
      try {
        if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
          await navigator.clipboard.writeText(cmd);
          flashToast('DASH stream — ffmpeg cmd copied');
        } else {
          await Share.share({ message: cmd });
        }
      } catch {
        flashToast('Unsupported stream format');
      }
      return;
    }

    const record = createDownloadRecord(title, stream, {
      episodeTitle: epLabel,
      image: posterUri || backdropUri,
      threads: downloadThreads,
    });
    upsertDownload(record);
    flashToast(
      `Download started (${record.threads}T · ${record.mode === 'hls' ? 'HLS' : 'Direct'}) → Library`
    );
    await startStreamDownload({
      record,
      onUpdate: patchDownload,
    });
  };

  const instantPlay = useCallback(
    async (opts: {
      loadingKey: string;
      label: string;
      season?: number;
      episode?: number;
      primaryLink?: string;
      extraMovieLinks?: string[];
      startPos?: number;
    }) => {
      instantAbortRef.current?.abort();
      const ctrl = new AbortController();
      instantAbortRef.current = ctrl;
      setInstantLoadingKey(opts.loadingKey);
      flashToast(`Starting ${opts.label}…`);

      const epIdx = activeEpisodes.findIndex(
        (e) => e.season === opts.season && e.episode === opts.episode
      );
      const targetEpLabel = mediaType === 'series' ? opts.label : undefined;
      const mUrl = getEffectiveManifestUrl();
      const ownerProvider = pluginEntry?.value || providerParam;

      let launched = false;
      let latestExtraStreams: PluginStream[] = [];
      let latestBaseStreams: PluginStream[] = [];

      const mergeStreams = (): PluginStream[] => {
        const seen = new Set<string>();
        const merged: PluginStream[] = [];
        for (const s of [...latestBaseStreams, ...latestExtraStreams]) {
          if (!s?.link || seen.has(s.link)) continue;
          seen.add(s.link);
          merged.push(s);
        }
        return merged;
      };

      const pushOrSync = () => {
        if (ctrl.signal.aborted) return;
        const merged = mergeStreams();
        if (!merged.length) return;

        if (!launched) {
          const best = merged.find((s) => !s.isPreview) || merged[0];
          launched = true;
          setInstantLoadingKey(null);
          setActiveStreamPayload({
            provider: best.providerId,
            providerName: best.providerName,
            metaProvider: ownerProvider,
            metaLink: linkParam,
            mediaType,
            stream: best,
            allStreams: merged,
            title,
            image: posterUri || backdropUri,
            episodeTitle: targetEpLabel,
            episodes: mediaType === 'series' ? episodes : undefined,
            currentEpisodeIndex: epIdx >= 0 ? epIdx : undefined,
            startPosition: opts.startPos && opts.startPos > 5 ? opts.startPos : 0,
          });
          router.push('/player');
        } else {
          // Live update Sources list inside Player while other Vega plugins finish!
          const cur = useAppStore.getState().activeStreamPayload;
          if (
            cur &&
            cur.metaLink === linkParam &&
            cur.metaProvider === ownerProvider &&
            cur.episodeTitle === targetEpLabel
          ) {
            useAppStore.getState().setActiveStreamPayload({
              ...cur,
              allStreams: merged,
            });
          }
        }
      };

      try {
        const extraTask =
          pluginEntry && opts.extraMovieLinks && opts.extraMovieLinks.length > 0
            ? Promise.allSettled(
                opts.extraMovieLinks.map((lnk) =>
                  fetchPluginStreams(mUrl, pluginEntry, lnk, 'movie', ctrl.signal)
                )
              ).then((settled) => {
                if (ctrl.signal.aborted) return;
                latestExtraStreams = settled.flatMap((r) =>
                  r.status === 'fulfilled' ? r.value : []
                );
                pushOrSync();
              })
            : null;

        await resolveStreamsAcrossPlugins(
          mUrl,
          disabledProviderIds,
          {
            title,
            year,
            imdbId,
            type: mediaType,
            season: opts.season,
            episode: opts.episode,
            preferredProviderId: pluginEntry?.value || providerParam,
          },
          (liveStreams) => {
            latestBaseStreams = liveStreams;
            pushOrSync();
          },
          ctrl.signal,
          pluginEntry && opts.primaryLink
            ? { entry: pluginEntry, link: opts.primaryLink }
            : undefined,
          true
        );
        if (extraTask) await extraTask;

        if (!ctrl.signal.aborted && !launched) {
          setInstantLoadingKey(null);
          flashToast('No playable streams found');
          openStreamResolver({
            label: opts.label,
            season: opts.season,
            episode: opts.episode,
            primaryLink: opts.primaryLink,
            extraMovieLinks: opts.extraMovieLinks,
            startPos: opts.startPos,
          });
        }
      } catch {
        if (!ctrl.signal.aborted && !launched) {
          setInstantLoadingKey(null);
          flashToast('Could not start stream');
        }
      }
    },
    [
      activeEpisodes,
      mediaType,
      getEffectiveManifestUrl,
      pluginEntry,
      providerParam,
      linkParam,
      title,
      posterUri,
      backdropUri,
      episodes,
      disabledProviderIds,
      year,
      imdbId,
      setActiveStreamPayload,
      router,
      openStreamResolver,
    ]
  );

  const handlePrimaryPlay = () => {
    if (mediaType === 'movie') {
      instantPlay({
        loadingKey: 'primary',
        label: title,
        primaryLink: movieDirectLinks[0],
        extraMovieLinks: movieDirectLinks.slice(1),
        startPos: savedProgress ? savedProgress.position : 0,
      });
    } else if (targetEp) {
      const label = `S${String(targetEp.season).padStart(2, '0')}E${String(targetEp.episode).padStart(2, '0')} · ${targetEp.title}`;
      const isResumeTarget = Boolean(
        savedProgress?.episodeTitle &&
          (new RegExp(`(?:\\bE|episode\\s*)0*${targetEp.episode}\\b`, 'i').test(
            savedProgress.episodeTitle
          ) ||
            savedProgress.episodeTitle === targetEp.title)
      );
      instantPlay({
        loadingKey: 'primary',
        label,
        season: targetEp.season,
        episode: targetEp.episode,
        primaryLink: targetEp.link,
        startPos: isResumeTarget && savedProgress ? savedProgress.position : 0,
      });
    }
  };

  const playStream = (stream: PluginStream) => {
    const epIdx = activeEpisodes.findIndex(
      (e) => e.season === pickerSeason && e.episode === pickerEpisode
    );
    setActiveStreamPayload({
      provider: stream.providerId,
      providerName: stream.providerName,
      metaProvider: pluginEntry?.value || providerParam,
      metaLink: linkParam,
      mediaType,
      stream,
      allStreams: streams,
      title,
      image: posterUri || backdropUri,
      episodeTitle: mediaType === 'series' ? pickerLabel : undefined,
      episodes: mediaType === 'series' ? episodes : undefined,
      currentEpisodeIndex: epIdx >= 0 ? epIdx : undefined,
      startPosition: pickerStartPos > 5 ? pickerStartPos : 0,
    });
    setPickerVisible(false);
    router.push('/player');
  };

  const handleToggleWatchlist = () => {
    toggleWatchlist({
      key: watchKey,
      provider: pluginEntry?.value || providerParam,
      link: linkParam,
      title,
      image: posterUri,
      type: mediaType,
      tag: pluginEntry?.display_name || providerParam,
    });
    flashToast(saved ? 'Removed from Watchlist' : 'Saved to Watchlist');
  };

  const handleShare = async () => {
    const text = `${title}${year ? ` (${year})` : ''}${imdbId ? ` · https://www.imdb.com/title/${imdbId}/` : ''}`;
    try {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(text);
        flashToast('Link copied');
      } else {
        await Share.share({ message: text });
      }
    } catch {
      flashToast('Share unavailable');
    }
  };

  const goBackSafe = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  const availableFilters = useMemo<StreamFilter[]>(() => {
    const out: StreamFilter[] = ['all'];
    for (const f of ['4k', '1080p', '720p', 'hls', 'direct'] as StreamFilter[]) {
      if (streams.some((s) => matchesFilter(s, f))) out.push(f);
    }
    return out;
  }, [streams]);

  const filteredStreams = useMemo(
    () =>
      streams.filter(
        (s) =>
          matchesFilter(s, streamFilter) &&
          (providerFilter === 'all' || s.providerId === providerFilter)
      ),
    [streams, streamFilter, providerFilter]
  );

  const activeProvidersCount = useMemo(
    () => new Set(streams.map((s) => s.providerId)).size,
    [streams]
  );

  const bestStream = useMemo(
    () => (streams.length > 0 && !streams[0].isPreview ? streams[0] : null),
    [streams]
  );

  const detailRows = useMemo(() => {
    const rows: { label: string; value: string; mono?: boolean }[] = [];
    const add = (label: string, val?: string) => {
      if (val && val.trim()) rows.push({ label, value: val.trim() });
    };
    add('Source', 'MovieBox');
    add('Released', meta?.releaseDate || year);
    add('Runtime', runtime);
    add('Status', status);
    add('Studio', meta?.studio);
    add('Quality', meta?.quality);
    add('Age Rating', meta?.ageRating);
    add('Country', meta?.countries?.join(', '));
    add('Languages', meta?.languages?.join(', '));
    add('Subtitles', meta?.subtitles?.slice(0, 6).join(', '));
    add('Director', directors.map((d) => d.name).join(', '));
    add('Writers', writers.join(', '));
    add('Views', meta?.watchCount);
    if (imdbId) rows.push({ label: 'IMDb ID', value: imdbId, mono: true });
    return rows;
  }, [pluginEntry, providerParam, meta, year, runtime, status, directors, writers, imdbId]);

  const castPeople = useMemo(() => {
    const out: { name: string; role?: string; avatar?: string }[] = [];
    const seen = new Set<string>();
    for (const d of directors) {
      if (d.name && !seen.has(d.name)) {
        seen.add(d.name);
        out.push({ name: d.name, role: d.role || 'Director', avatar: d.avatar });
      }
    }
    const detailed = meta?.castDetails || [];
    if (detailed.length > 0) {
      for (const c of detailed.slice(0, 14)) {
        if (c.name && !seen.has(c.name)) {
          seen.add(c.name);
          out.push(c);
        }
      }
    } else {
      for (const name of (meta?.cast || []).slice(0, 14)) {
        if (name && !seen.has(name)) {
          seen.add(name);
          out.push({ name });
        }
      }
    }
    return out;
  }, [directors, meta?.castDetails, meta?.cast]);

  const backdropH = Math.min(390, Math.max(280, Math.round(height * 0.4)));
  const isVerticalMode = episodeLayout === 'list' || seeAllExpanded;
  const posterW = isTablet ? 144 : 118;
  const posterH = Math.round(posterW * 1.5);
  const synopsisLong = synopsis.length > 165;
  const inlineMetaParts = [
    meta?.isAnime ? 'Anime' : mediaType === 'series' ? 'Series' : 'Movie',
    year || null,
    runtime || null,
    meta?.quality || null,
    meta?.ageRating || null,
    status || null,
  ].filter(Boolean) as string[];
  const primaryCtaText =
    savedProgress && savedPct > 2
      ? mediaType === 'series' && targetEp
        ? `Resume S${targetEp.season} E${targetEp.episode}`
        : `Resume · ${savedPct}%`
      : mediaType === 'movie'
        ? 'Play Movie'
        : targetEp
          ? `Play S${targetEp.season} E${targetEp.episode}`
          : 'Play';

  return (
    <View style={[styles.root, { backgroundColor: theme.bg }]}>
      {/* Ambient Blurred Glow */}
      {!loading && backdropUri ? (
        <View pointerEvents="none" style={styles.ambientWrap}>
          <SmartImage
            uri={backdropUri}
            maxWidth={720}
            style={[StyleSheet.absoluteFill, { opacity: 0.2 }]}
            contentFit="cover"
            blurRadius={Platform.OS === 'web' ? 56 : 32}
          />
          <ScrimGradient
            colors={[rgbaFromHex(theme.bg, 0.2), rgbaFromHex(theme.bg, 0.88), theme.bg]}
            offsets={[0, 0.65, 1]}
          />
        </View>
      ) : null}

      {loading ? (
        <DetailsSkeleton />
      ) : error ? (
        <View style={[styles.center, { paddingTop: insets.top }]}>
          <View style={[styles.errIcon, { backgroundColor: theme.dangerSoft }]}>
            <AlertTriangle size={26} color={theme.danger} />
          </View>
          <Text style={[styles.errTitle, { color: theme.text }]}>Couldn&apos;t load details</Text>
          <Text style={[styles.err, { color: theme.textMuted }]}>{error}</Text>
          <View style={styles.errActions}>
            <Pressable
              style={[styles.errBackBtn, { backgroundColor: theme.accent }]}
              onPress={() => setReloadTick((t) => t + 1)}
            >
              <RefreshCw size={15} color={theme.accentFg} />
              <Text style={{ color: theme.accentFg, fontWeight: '800' }}>Retry</Text>
            </Pressable>
            <Pressable
              style={[
                styles.errBackBtn,
                { backgroundColor: theme.card, borderWidth: 1, borderColor: theme.cardBorderStrong },
              ]}
              onPress={goBackSafe}
            >
              <ArrowLeft size={15} color={theme.text} />
              <Text style={{ color: theme.text, fontWeight: '700' }}>Go Back</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <ScrollView
          showsVerticalScrollIndicator={false}
          onScroll={(e) => {
            const solid = e.nativeEvent.contentOffset.y > backdropH - 120;
            if (solid !== headerSolid) setHeaderSolid(solid);
          }}
          scrollEventThrottle={16}
          contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 20) + 48 }}
        >
          {/* Softened Hero Backdrop */}
          <View style={[styles.banner, { height: backdropH }]}>
            {backdropUri ? (
              <SmartImage
                uri={backdropUri}
                maxWidth={960}
                priority="high"
                style={StyleSheet.absoluteFill}
                contentFit="cover"
                blurRadius={backdropUri === posterUri ? (Platform.OS === 'web' ? 18 : 10) : 0}
                transition={220}
              />
            ) : null}
            <ScrimGradient
              colors={[
                rgbaFromHex(theme.bg, 0.36),
                rgbaFromHex(theme.bg, 0.08),
                rgbaFromHex(theme.bg, 0.56),
                rgbaFromHex(theme.bg, 0.92),
                theme.bg,
              ]}
              offsets={[0, 0.3, 0.62, 0.88, 1]}
            />
          </View>

          <View style={styles.container}>
            {/* Editorial Side-by-Side Poster + Title & Badges Lockup */}
            <View style={styles.heroEditorialRow}>
              <View
                style={[
                  styles.heroPosterCard,
                  {
                    width: posterW,
                    height: posterH,
                    backgroundColor: theme.card,
                    borderColor: 'rgba(255,255,255,0.16)',
                  },
                ]}
              >
                {posterUri ? (
                  <SmartImage
                    uri={posterUri}
                    maxWidth={360}
                    priority="high"
                    style={styles.fillImg}
                    contentFit="cover"
                    transition={180}
                  />
                ) : (
                  <Film size={28} color={theme.textSubtle} />
                )}
              </View>

              <View style={styles.heroInfoCol}>
                <View style={styles.heroBadgesTop}>
                  {pluginEntry?.display_name ? (
                    <View
                      style={[
                        styles.pluginChip,
                        { backgroundColor: 'rgba(255,255,255,0.1)', borderColor: 'rgba(255,255,255,0.18)' },
                      ]}
                    >
                      <View style={[styles.pluginDot, { backgroundColor: theme.emerald }]} />
                      <Text style={[styles.pluginChipText, { color: 'rgba(255,255,255,0.92)' }]}>
                        {pluginEntry.display_name}
                      </Text>
                    </View>
                  ) : null}
                  {meta?.honorTag ? (
                    <View style={[styles.honorPill, { backgroundColor: theme.goldSoft }]}>
                      <Sparkles size={10} color={theme.gold} />
                      <Text style={[styles.honorText, { color: theme.gold }]}>{meta.honorTag}</Text>
                    </View>
                  ) : null}
                </View>

                <Text style={[styles.title, { color: theme.text }]} numberOfLines={3}>
                  {title}
                </Text>

                {meta?.originalTitle && meta.originalTitle !== title ? (
                  <Text style={[styles.originalTitle, { color: theme.textMuted }]} numberOfLines={1}>
                    {meta.originalTitle}
                  </Text>
                ) : null}

                <View style={styles.metaInlineRow}>
                  {rating ? (
                    <View style={[styles.ratingPillHero, { backgroundColor: theme.goldSoft, borderColor: 'rgba(245,197,24,0.34)' }]}>
                      <Star size={10.5} color="#F5C518" fill="#F5C518" />
                      <Text style={styles.ratingPillHeroText}>{rating}</Text>
                    </View>
                  ) : null}
                  {inlineMetaParts.map((part, idx) => (
                    <React.Fragment key={`${part}-${idx}`}>
                      {(idx > 0 || rating) ? <View style={styles.metaInlineDot} /> : null}
                      <Text style={styles.metaInlineText}>{part}</Text>
                    </React.Fragment>
                  ))}
                </View>
              </View>
            </View>

            {/* Primary Action Block: Full-Width Play CTA + 4-Button Quick Utility Dock */}
            <View style={styles.actionBlock}>
              <Pressable
                style={({ pressed }) => [
                  styles.primaryPlayBtn,
                  { backgroundColor: '#FFFFFF' },
                  pressed && { opacity: 0.9, transform: [{ scale: 0.985 }] },
                  Platform.OS === 'web'
                    ? ({ boxShadow: '0 10px 28px rgba(0,0,0,0.52)', cursor: 'pointer' } as any)
                    : styles.playShadow,
                ]}
                onPress={handlePrimaryPlay}
                disabled={instantLoadingKey === 'primary'}
              >
                {instantLoadingKey === 'primary' ? (
                  <ActivityIndicator size="small" color="#0D0D0D" />
                ) : (
                  <Play size={18} color="#0D0D0D" fill="#0D0D0D" style={{ marginLeft: 2 }} />
                )}
                <Text style={[styles.primaryPlayText, { color: '#0D0D0D' }]} numberOfLines={1}>
                  {instantLoadingKey === 'primary' ? 'Starting stream…' : primaryCtaText}
                </Text>
              </Pressable>

              {savedProgress && savedPct > 2 ? (
                <View style={styles.resumeInlineRow}>
                  <View style={styles.resumeThinTrack}>
                    <View
                      style={[
                        styles.resumeThinFill,
                        { width: `${savedPct}%`, backgroundColor: '#FFFFFF' },
                      ]}
                    />
                  </View>
                  <Text style={[styles.resumeTimeText, { color: theme.textMuted }]}>
                    {timeLeftLabel || `${savedPct}%`}
                  </Text>
                </View>
              ) : null}

              <View
                style={[
                  styles.utilityDock,
                  {
                    backgroundColor: 'rgba(255,255,255,0.04)',
                    borderColor: 'rgba(255,255,255,0.09)',
                  },
                ]}
              >
                <Pressable
                  style={({ pressed }) => [styles.utilityItem, pressed && { opacity: 0.65 }]}
                  onPress={handleOpenDownload}
                  accessibilityLabel="Download"
                >
                  <View
                    style={[
                      styles.utilityIconWrap,
                      { backgroundColor: theme.emeraldSoft, borderColor: 'rgba(34,211,124,0.32)' },
                    ]}
                  >
                    <Download size={17} color={theme.emerald} />
                  </View>
                  <Text style={[styles.utilityLabel, { color: theme.emerald }]}>Download</Text>
                </Pressable>

                <Pressable
                  style={({ pressed }) => [styles.utilityItem, pressed && { opacity: 0.65 }]}
                  onPress={handleToggleWatchlist}
                  accessibilityLabel={saved ? 'Remove from watchlist' : 'Add to watchlist'}
                >
                  <View
                    style={[
                      styles.utilityIconWrap,
                      saved && { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
                    ]}
                  >
                    {saved ? (
                      <Check size={17} color="#0D0D0D" strokeWidth={2.5} />
                    ) : (
                      <Bookmark size={17} color="#FFFFFF" />
                    )}
                  </View>
                  <Text style={[styles.utilityLabel, saved && { color: '#FFFFFF' }]}>
                    {saved ? 'Saved' : 'My List'}
                  </Text>
                </Pressable>

                <Pressable
                  style={({ pressed }) => [styles.utilityItem, pressed && { opacity: 0.65 }]}
                  onPress={() => {
                    toggleWatchedKey(watchKey);
                    flashToast(titleWatched ? 'Marked Unwatched' : 'Marked Watched');
                  }}
                  accessibilityLabel={titleWatched ? 'Mark unwatched' : 'Mark watched'}
                >
                  <View
                    style={[
                      styles.utilityIconWrap,
                      titleWatched && {
                        backgroundColor: theme.emeraldSoft,
                        borderColor: 'rgba(34,211,124,0.38)',
                      },
                    ]}
                  >
                    <CheckCircle2 size={17} color={titleWatched ? theme.emerald : '#FFFFFF'} />
                  </View>
                  <Text style={[styles.utilityLabel, titleWatched && { color: theme.emerald }]}>
                    {titleWatched ? 'Watched' : 'Mark Seen'}
                  </Text>
                </Pressable>

                <Pressable
                  style={({ pressed }) => [styles.utilityItem, pressed && { opacity: 0.65 }]}
                  onPress={handleShare}
                  accessibilityLabel="Share"
                >
                  <View style={styles.utilityIconWrap}>
                    <Share2 size={16} color="#FFFFFF" />
                  </View>
                  <Text style={styles.utilityLabel}>Share</Text>
                </Pressable>
              </View>
            </View>

            {/* Left-Aligned Editorial Synopsis */}
            {synopsis ? (
              <Pressable
                disabled={!synopsisLong}
                onPress={() => setSynopsisExpanded((v) => !v)}
                style={styles.synopsisBlock}
              >
                <Text
                  style={[styles.overview, { color: 'rgba(255,255,255,0.78)' }]}
                  numberOfLines={synopsisExpanded ? undefined : 4}
                >
                  {synopsis}
                </Text>
                {synopsisLong ? (
                  <Text style={[styles.readMore, { color: theme.accentBright }]}>
                    {synopsisExpanded ? 'Show less' : 'Read more'}
                  </Text>
                ) : null}
              </Pressable>
            ) : null}

            {/* Unified Languages & Genres Rail */}
            {genres.length > 0 || (meta?.languages?.length || 0) > 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.genreChipsRail}
              >
                {(meta?.languages || []).slice(0, 4).map((lang) => (
                  <View
                    key={`l-${lang}`}
                    style={[
                      styles.genreTagChip,
                      { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder },
                    ]}
                  >
                    <Text style={[styles.genreTagText, { color: theme.accentBright }]}>{lang}</Text>
                  </View>
                ))}
                {genres.slice(0, 8).map((g) => (
                  <View
                    key={`g-${g}`}
                    style={[
                      styles.genreTagChip,
                      { backgroundColor: theme.bgElevated, borderColor: theme.cardBorder },
                    ]}
                  >
                    <Text style={[styles.genreTagText, { color: theme.textSecondary }]}>{g}</Text>
                  </View>
                ))}
              </ScrollView>
            ) : null}

            {/* Episodes Shelf */}
            {mediaType === 'series' && (activeEpisodes.length > 0 || episodesLoading || (meta?.linkList.length || 0) > 0) ? (
              <View style={styles.episodesSection}>
                <View style={styles.epHeaderRow}>
                  <Pressable
                    disabled={(meta?.linkList.length || 0) <= 1}
                    onPress={() => setSeasonSheetOpen(true)}
                    style={[
                      styles.seasonTriggerPill,
                      {
                        backgroundColor: 'rgba(255,255,255,0.06)',
                        borderColor: 'rgba(255,255,255,0.12)',
                      },
                    ]}
                  >
                    <Text style={[styles.seasonHeading, { color: theme.text }]}>
                      {meta?.linkList[groupIdx]?.title || 'Season 1'}
                    </Text>
                    <View style={styles.seasonCountBadge}>
                      <Text style={styles.seasonCountBadgeText}>
                        {episodesLoading ? '…' : activeEpisodes.length}
                      </Text>
                    </View>
                    {(meta?.linkList.length || 0) > 1 ? (
                      <ChevronDown size={16} color="rgba(255,255,255,0.72)" />
                    ) : null}
                  </Pressable>

                  <View style={styles.epHeaderControls}>
                    <Pressable
                      hitSlop={6}
                      style={[
                        styles.layoutToggleBtn,
                        epSearchOpen && { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder },
                      ]}
                      onPress={() => setEpSearchOpen((v) => !v)}
                      accessibilityLabel="Search episodes"
                    >
                      <Search size={15} color={epSearchOpen ? theme.accentBright : 'rgba(255,255,255,0.82)'} />
                    </Pressable>
                    <Pressable
                      hitSlop={6}
                      style={[
                        styles.layoutToggleBtn,
                        sortDesc && { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder },
                      ]}
                      onPress={() => {
                        setSortDesc((v) => !v);
                        flashToast(sortDesc ? 'Oldest First' : 'Newest First');
                      }}
                      accessibilityLabel="Toggle episode order"
                    >
                      <ArrowDownUp size={15} color={sortDesc ? theme.accentBright : 'rgba(255,255,255,0.82)'} />
                    </Pressable>
                    <Pressable
                      hitSlop={6}
                      style={styles.layoutToggleBtn}
                      onPress={() => {
                        setSeeAllExpanded(false);
                        setEpisodeLayout((m) => (m === 'carousel' ? 'list' : 'carousel'));
                      }}
                    >
                      {isVerticalMode ? (
                        <GalleryHorizontalEnd size={16} color="rgba(255,255,255,0.82)" />
                      ) : (
                        <List size={16} color="rgba(255,255,255,0.82)" />
                      )}
                    </Pressable>
                    {filteredEpisodes.length > chunkSize || episodeLayout === 'carousel' ? (
                      <Pressable hitSlop={6} onPress={() => setSeeAllExpanded((v) => !v)}>
                        <Text style={[styles.seeAllText, { color: theme.textSecondary }]}>
                          {seeAllExpanded ? 'Less' : 'All'}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                </View>

                {epSearchOpen ? (
                  <View
                    style={[
                      styles.epSearchBox,
                      { backgroundColor: theme.bgElevated, borderColor: theme.cardBorderStrong },
                    ]}
                  >
                    <Search size={14} color={theme.textMuted} />
                    <TextInput
                      style={[styles.epSearchInput, { color: theme.text }]}
                      value={epQuery}
                      onChangeText={setEpQuery}
                      autoFocus
                      placeholder="Jump to episode # (e.g. 1071)…"
                      placeholderTextColor={theme.textSubtle}
                      autoCapitalize="none"
                      autoCorrect={false}
                    />
                    <Pressable
                      hitSlop={8}
                      onPress={() => {
                        if (epQuery) setEpQuery('');
                        else setEpSearchOpen(false);
                      }}
                    >
                      <X size={14} color={theme.textMuted} />
                    </Pressable>
                  </View>
                ) : null}

                {!epQuery.trim() && totalChunks > 1 ? (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.chunkRail}
                  >
                    {Array.from({ length: totalChunks }).map((_, ci) => {
                      const sliceStart = ci * chunkSize;
                      const sliceEnd = Math.min(filteredEpisodes.length - 1, (ci + 1) * chunkSize - 1);
                      const firstEpNum = filteredEpisodes[sliceStart]?.episode ?? sliceStart + 1;
                      const lastEpNum = filteredEpisodes[sliceEnd]?.episode ?? sliceEnd + 1;
                      const active = ci === safeChunkIdx;
                      return (
                        <Pressable
                          key={ci}
                          onPress={() => setChunkIdx(ci)}
                          style={[
                            styles.chunkPill,
                            {
                              backgroundColor: active ? theme.accent : 'rgba(255,255,255,0.06)',
                              borderColor: active ? theme.accent : theme.cardBorder,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.chunkText,
                              { color: active ? theme.accentFg : theme.textMuted },
                            ]}
                          >
                            {firstEpNum}–{lastEpNum}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                ) : null}

                {episodesLoading ? (
                  <View style={styles.epLoadingWrap}>
                    <ActivityIndicator size="small" color={theme.accent} />
                    <Text style={[styles.epCountSub, { color: theme.textMuted }]}>
                      Loading episodes…
                    </Text>
                  </View>
                ) : isVerticalMode ? (
                  <View style={[styles.vertList, isTablet && styles.vertListTablet]}>
                    {chunkedEpisodes.map((ep) => {
                      const epKey = `${watchKey}:s${ep.season}e${ep.episode}`;
                      const epWatched = Boolean(watchedKeys[epKey]);
                      const epLoading = instantLoadingKey === ep.key;
                      const isNextUp = Boolean(targetEp && targetEp.key === ep.key && !epWatched);
                      const hasOwnThumb = Boolean(ep.thumbnail && ep.thumbnail !== backdropUri);
                      const epLabel = `S${String(ep.season).padStart(2, '0')}E${String(ep.episode).padStart(2, '0')} · ${ep.title}`;
                      return (
                        <Pressable
                          key={ep.key}
                          style={({ pressed }) => [
                            styles.vertRow,
                            isTablet && styles.vertRowTablet,
                            {
                              backgroundColor: isNextUp
                                ? 'rgba(255,255,255,0.055)'
                                : theme.bgElevated,
                              borderColor: isNextUp
                                ? theme.accentBorder
                                : theme.cardBorder,
                            },
                            pressed && { opacity: 0.8 },
                          ]}
                          onPress={() =>
                            instantPlay({
                              loadingKey: ep.key,
                              label: epLabel,
                              season: ep.season,
                              episode: ep.episode,
                              primaryLink: ep.link,
                            })
                          }
                        >
                          {hasOwnThumb ? (
                            <View style={[styles.vertThumbWrap, { backgroundColor: theme.card }]}>
                              <SmartImage
                                uri={ep.thumbnail!}
                                maxWidth={300}
                                style={styles.fillImg}
                                contentFit="cover"
                              />
                              <ScrimGradient
                                colors={['rgba(0,0,0,0.08)', 'rgba(0,0,0,0.5)']}
                                offsets={[0.3, 1]}
                              />
                              <View style={styles.thumbCornerNum}>
                                <Text style={styles.thumbCornerNumText}>E{ep.episode}</Text>
                              </View>
                              <View style={styles.vertPlayOverlay}>
                                {epLoading ? (
                                  <ActivityIndicator size="small" color="#FFF" />
                                ) : (
                                  <Play size={13} color="#FFF" fill="#FFF" style={{ marginLeft: 1.5 }} />
                                )}
                              </View>
                            </View>
                          ) : (
                            <View
                              style={[
                                styles.epNumTile,
                                {
                                  backgroundColor: isNextUp
                                    ? theme.accent
                                    : epWatched
                                      ? theme.emeraldSoft
                                      : theme.card,
                                  borderColor: isNextUp
                                    ? theme.accent
                                    : epWatched
                                      ? 'rgba(34,211,124,0.34)'
                                      : theme.cardBorderStrong,
                                },
                              ]}
                            >
                              {epLoading ? (
                                <ActivityIndicator
                                  size="small"
                                  color={isNextUp ? theme.accentFg : theme.text}
                                />
                              ) : (
                                <>
                                  <Text
                                    style={[
                                      styles.epNumTileNum,
                                      {
                                        color: isNextUp
                                          ? theme.accentFg
                                          : epWatched
                                            ? theme.emerald
                                            : theme.text,
                                      },
                                    ]}
                                  >
                                    {String(ep.episode).padStart(2, '0')}
                                  </Text>
                                  <Play
                                    size={9}
                                    color={
                                      isNextUp
                                        ? theme.accentFg
                                        : epWatched
                                          ? theme.emerald
                                          : theme.textMuted
                                    }
                                    fill={
                                      isNextUp
                                        ? theme.accentFg
                                        : epWatched
                                          ? theme.emerald
                                          : theme.textMuted
                                    }
                                    style={{ marginTop: 2 }}
                                  />
                                </>
                              )}
                            </View>
                          )}

                          <View style={{ flex: 1, gap: 3 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                              <Text
                                style={[styles.vertTitle, { color: theme.text, flexShrink: 1 }]}
                                numberOfLines={2}
                              >
                                {ep.title}
                              </Text>
                              {isNextUp ? (
                                <View style={[styles.nextUpChip, { backgroundColor: theme.accentSoft }]}>
                                  <Text style={[styles.nextUpText, { color: theme.accentBright }]}>
                                    NEXT
                                  </Text>
                                </View>
                              ) : null}
                            </View>
                            {ep.overview ? (
                              <Text style={[styles.vertDesc, { color: theme.textMuted }]} numberOfLines={2}>
                                {decodeHtml(ep.overview)}
                              </Text>
                            ) : (
                              <Text style={[styles.vertDesc, { color: theme.textSubtle }]} numberOfLines={1}>
                                {epLoading
                                  ? 'Starting best stream…'
                                  : epWatched
                                    ? 'Watched · Tap to replay'
                                    : `Episode ${ep.episode} · Tap to play`}
                              </Text>
                            )}
                          </View>

                          <View style={styles.epRowActions}>
                            <Pressable
                              hitSlop={6}
                              style={[
                                styles.epActionOrb,
                                {
                                  backgroundColor: theme.emeraldSoft,
                                  borderColor: 'rgba(34,211,124,0.36)',
                                },
                              ]}
                              onPress={(e) => {
                                e.stopPropagation?.();
                                openStreamResolver({
                                  label: epLabel,
                                  season: ep.season,
                                  episode: ep.episode,
                                  primaryLink: ep.link,
                                  forDownload: true,
                                });
                              }}
                              accessibilityLabel={`Download ${ep.title}`}
                            >
                              <Download size={14} color={theme.emerald} />
                            </Pressable>
                            <Pressable
                              hitSlop={8}
                              onPress={(e) => {
                                e.stopPropagation?.();
                                toggleWatchedKey(epKey);
                              }}
                              accessibilityLabel="Toggle watched"
                            >
                              <CircleCheck
                                size={19}
                                color={epWatched ? theme.emerald : 'rgba(255,255,255,0.28)'}
                              />
                            </Pressable>
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>
                ) : (
                  <FlatList
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.carouselRail}
                    data={chunkedEpisodes}
                    keyExtractor={(ep) => ep.key}
                    renderItem={({ item: ep }) => {
                      const epKey = `${watchKey}:s${ep.season}e${ep.episode}`;
                      const epWatched = Boolean(watchedKeys[epKey]);
                      const epLoading = instantLoadingKey === ep.key;
                      const epLabel = `S${String(ep.season).padStart(2, '0')}E${String(ep.episode).padStart(2, '0')} · ${ep.title}`;
                      return (
                        <Pressable
                          style={({ pressed }) => [
                            styles.horizCard,
                            pressed && { opacity: 0.85, transform: [{ scale: 0.97 }] },
                          ]}
                          onPress={() =>
                            instantPlay({
                              loadingKey: ep.key,
                              label: epLabel,
                              season: ep.season,
                              episode: ep.episode,
                              primaryLink: ep.link,
                            })
                          }
                        >
                          <View
                            style={[
                              styles.horizThumbFrame,
                              { backgroundColor: theme.card, borderColor: 'rgba(255,255,255,0.1)' },
                            ]}
                          >
                            {ep.thumbnail || backdropUri ? (
                              <SmartImage
                                uri={ep.thumbnail || backdropUri}
                                maxWidth={420}
                                style={styles.fillImg}
                                contentFit="cover"
                              />
                            ) : null}
                            <ScrimGradient
                              colors={['rgba(0,0,0,0.06)', 'rgba(0,0,0,0.12)', 'rgba(0,0,0,0.72)']}
                              offsets={[0, 0.5, 1]}
                            />
                            <View
                              style={[
                                styles.horizCornerBadge,
                                epWatched && { backgroundColor: 'rgba(52,211,153,0.9)' },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.horizCornerText,
                                  epWatched && { color: '#000' },
                                ]}
                              >
                                {epWatched ? 'WATCHED' : `EP ${ep.episode}`}
                              </Text>
                            </View>
                            <View style={styles.horizPlayCircle}>
                              {epLoading ? (
                                <ActivityIndicator size={11} color="#FFF" />
                              ) : (
                                <Play size={11} color="#FFF" fill="#FFF" style={{ marginLeft: 1 }} />
                              )}
                            </View>
                          </View>

                          <View style={styles.horizFooter}>
                            <Text style={[styles.horizTitle, { color: theme.text }]} numberOfLines={1}>
                              {ep.episode}. {ep.title}
                            </Text>
                            <Pressable
                              hitSlop={6}
                              style={[
                                styles.epActionOrbSmall,
                                { backgroundColor: theme.emeraldSoft, borderColor: 'rgba(34,211,124,0.36)' },
                              ]}
                              onPress={(e) => {
                                e.stopPropagation?.();
                                openStreamResolver({
                                  label: epLabel,
                                  season: ep.season,
                                  episode: ep.episode,
                                  primaryLink: ep.link,
                                  forDownload: true,
                                });
                              }}
                              accessibilityLabel={`Download ${ep.title}`}
                            >
                              <Download size={12} color={theme.emerald} />
                            </Pressable>
                            <Pressable
                              hitSlop={8}
                              onPress={(e) => {
                                e.stopPropagation?.();
                                toggleWatchedKey(epKey);
                              }}
                            >
                              <CircleCheck
                                size={16}
                                color={epWatched ? theme.emerald : 'rgba(255,255,255,0.34)'}
                              />
                            </Pressable>
                          </View>
                          {ep.overview ? (
                            <Text style={[styles.horizDesc, { color: theme.textMuted }]} numberOfLines={2}>
                              {decodeHtml(ep.overview)}
                            </Text>
                          ) : null}
                        </Pressable>
                      );
                    }}
                  />
                )}
              </View>
            ) : null}

            {/* Cast & Crew */}
            {castPeople.length > 0 ? (
              <View style={styles.sectionBlock}>
                <Text style={[styles.blockHeading, { color: theme.text }]}>Cast & Crew</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.castRail}
                >
                  {castPeople.map((person, i) => (
                    <View key={`${person.name}-${i}`} style={styles.castCard}>
                      <View
                        style={[
                          styles.castAvatar,
                          {
                            backgroundColor: tintFor(person.name),
                            borderColor: 'rgba(255,255,255,0.14)',
                            overflow: 'hidden',
                          },
                        ]}
                      >
                        {person.avatar ? (
                          <SmartImage
                            uri={person.avatar}
                            maxWidth={160}
                            style={styles.fillImg}
                            contentFit="cover"
                          />
                        ) : (
                          <Text style={styles.castInitials}>{initialsFor(person.name)}</Text>
                        )}
                      </View>
                      <Text style={styles.castName} numberOfLines={2}>
                        {person.name}
                      </Text>
                      {person.role ? (
                        <Text style={styles.castRole} numberOfLines={1}>
                          {person.role}
                        </Text>
                      ) : null}
                    </View>
                  ))}
                </ScrollView>
              </View>
            ) : null}

          </View>
        </ScrollView>
      )}

      {/* Floating Glass Top Bar (always show Back button even during loading so users are never stuck) */}
      {!error ? (
        <View
          pointerEvents="box-none"
          style={[
            styles.floatingTopBar,
            {
              paddingTop: Math.max(insets.top, 10) + 4,
              backgroundColor: headerSolid && !loading ? rgbaFromHex(theme.bg, 0.9) : 'transparent',
              borderBottomColor: headerSolid && !loading ? theme.cardBorder : 'transparent',
              borderBottomWidth: headerSolid && !loading ? 1 : 0,
            },
            headerSolid && !loading && Platform.OS === 'web'
              ? ({ backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)' } as any)
              : null,
          ]}
        >
          <Pressable style={styles.glassOrb} onPress={goBackSafe} accessibilityLabel="Go Back">
            <ArrowLeft size={19} color="#FFFFFF" />
          </Pressable>
          {headerSolid && !loading ? (
            <Text style={styles.stickyTitle} numberOfLines={1}>
              {title}
            </Text>
          ) : (
            <View style={{ flex: 1 }} />
          )}
          {!loading ? (
            <Pressable
              style={[
                styles.glassOrb,
                epSearchOpen && { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder },
              ]}
              onPress={() => {
                if (mediaType === 'series') setEpSearchOpen((v) => !v);
                else router.push('/search');
              }}
              accessibilityLabel={mediaType === 'series' ? 'Search episodes' : 'Search'}
            >
              <Search size={17} color={epSearchOpen ? theme.accentBright : '#FFFFFF'} />
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/* Transient Toast */}
      {toastMsg ? (
        <View pointerEvents="none" style={[styles.toastBanner, { bottom: Math.max(insets.bottom, 16) + 22 }]}>
          <Text style={styles.toastText}>{toastMsg}</Text>
        </View>
      ) : null}

      {/* Season Selector Sheet */}
      <Modal
        visible={seasonSheetOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setSeasonSheetOpen(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setSeasonSheetOpen(false)}>
          <Pressable
            style={[
              styles.modalSheet,
              {
                backgroundColor: theme.bgElevated,
                borderColor: theme.cardBorderStrong,
                paddingBottom: Math.max(insets.bottom, 16) + 12,
              },
            ]}
            onPress={(e) => e.stopPropagation?.()}
          >
            <View style={styles.grabHandle} />
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: theme.text }]}>Select Season</Text>
              <Pressable
                style={[styles.iconBtnSmall, { backgroundColor: theme.card }]}
                onPress={() => setSeasonSheetOpen(false)}
              >
                <X size={17} color="#FFF" />
              </Pressable>
            </View>
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {(meta?.linkList || []).map((grp, idx) => {
                const active = idx === groupIdx;
                return (
                  <Pressable
                    key={`${grp.title}-${idx}`}
                    style={[
                      styles.seasonSheetRow,
                      {
                        backgroundColor: active ? theme.accentSoft : theme.card,
                        borderColor: active ? theme.accentBorder : theme.cardBorder,
                      },
                    ]}
                    onPress={() => {
                      setGroupIdx(idx);
                      setChunkIdx(0);
                      setSeasonSheetOpen(false);
                    }}
                  >
                    <Text
                      style={[
                        styles.seasonSheetText,
                        { color: active ? theme.text : theme.textSecondary },
                      ]}
                    >
                      {grp.title}
                    </Text>
                    {active ? <Check size={18} color={theme.accentBright} /> : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Unified Multi-Plugin Vega Streams Picker Sheet */}
      <Modal
        visible={pickerVisible}
        transparent
        animationType="slide"
        onRequestClose={() => {
          resolveAbortRef.current?.abort();
          setPickerVisible(false);
        }}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => {
            resolveAbortRef.current?.abort();
            setPickerVisible(false);
          }}
        >
          <Pressable
            style={[
              styles.modalSheet,
              {
                backgroundColor: theme.bgElevated,
                borderColor: theme.cardBorderStrong,
                paddingBottom: Math.max(insets.bottom, 16) + 12,
              },
            ]}
            onPress={(e) => e.stopPropagation?.()}
          >
            <View style={styles.grabHandle} />

            {/* Sleek Streams / 1DM Hero Header */}
            <View style={styles.streamHeroHeader}>
              <View style={[styles.streamHeroThumb, { backgroundColor: theme.card }]}>
                {posterUri || backdropUri ? (
                  <SmartImage
                    uri={posterUri || backdropUri}
                    maxWidth={180}
                    style={styles.fillImg}
                    contentFit="cover"
                  />
                ) : (
                  <Film size={18} color={theme.textSubtle} />
                )}
              </View>
              <View style={{ flex: 1, gap: 3 }}>
                <View style={styles.streamHeroBadgeRow}>
                  <View
                    style={[
                      styles.streamModeBadge,
                      {
                        backgroundColor: downloadMode ? theme.emeraldSoft : theme.accentSoft,
                        borderColor: downloadMode
                          ? 'rgba(34,211,124,0.38)'
                          : theme.accentBorder,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.streamModeBadgeText,
                        { color: downloadMode ? theme.emerald : theme.accentBright },
                      ]}
                    >
                      {downloadMode ? 'DOWNLOAD' : 'AVAILABLE STREAMS'}
                    </Text>
                  </View>
                  <Text style={[styles.streamLiveMeta, { color: theme.textMuted }]}>
                    {resolving
                      ? 'Finding streams…'
                      : `${streams.length} ${streams.length === 1 ? 'stream' : 'streams'} · MovieBox`}
                  </Text>
                </View>
                <Text style={[styles.modalTitle, { color: theme.text, fontSize: 17 }]} numberOfLines={1}>
                  {title}
                </Text>
                <Text style={[styles.modalSub, { color: theme.textMuted }]} numberOfLines={1}>
                  {pickerLabel}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <Pressable
                  style={[styles.iconBtnSmall, { backgroundColor: theme.card, borderWidth: 1, borderColor: theme.cardBorder }]}
                  onPress={() =>
                    openStreamResolver({
                      label: pickerLabel,
                      season: pickerSeason,
                      episode: pickerEpisode,
                      primaryLink: pickerPrimaryLink,
                      extraMovieLinks: mediaType === 'movie' ? movieDirectLinks.slice(1) : undefined,
                      startPos: pickerStartPos,
                      forDownload: downloadMode,
                    })
                  }
                >
                  <RefreshCw size={14} color={theme.textSecondary} />
                </Pressable>
                <Pressable
                  style={[styles.iconBtnSmall, { backgroundColor: theme.card, borderWidth: 1, borderColor: theme.cardBorder }]}
                  onPress={() => {
                    resolveAbortRef.current?.abort();
                    setPickerVisible(false);
                  }}
                >
                  <X size={16} color="#FFF" />
                </Pressable>
              </View>
            </View>

            {/* Instant Segmented Mode Switcher: Stream | 1DM Download */}
            <View
              style={[
                styles.sheetModeSwitch,
                { backgroundColor: theme.card, borderColor: theme.cardBorder },
              ]}
            >
              <Pressable
                style={[
                  styles.sheetModeTab,
                  !downloadMode && { backgroundColor: '#FFFFFF' },
                ]}
                onPress={() => setDownloadMode(false)}
              >
                <Play
                  size={13}
                  color={!downloadMode ? '#0D0D0D' : theme.textMuted}
                  fill={!downloadMode ? '#0D0D0D' : 'transparent'}
                />
                <Text
                  style={[
                    styles.sheetModeTabText,
                    { color: !downloadMode ? '#0D0D0D' : theme.textMuted },
                  ]}
                >
                  Stream
                </Text>
              </Pressable>
              <Pressable
                style={[
                  styles.sheetModeTab,
                  downloadMode && { backgroundColor: theme.emerald },
                ]}
                onPress={() => setDownloadMode(true)}
              >
                <Download
                  size={13}
                  color={downloadMode ? '#051B11' : theme.textMuted}
                />
                <Text
                  style={[
                    styles.sheetModeTabText,
                    { color: downloadMode ? '#051B11' : theme.textMuted },
                  ]}
                >
                  Download
                </Text>
              </Pressable>
            </View>

            {/* Tappable Per-Plugin Status & Filter Strip (only shown if multiple sources exist) */}
            {pluginStatuses.length > 1 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.statusRail}
              >
                <Pressable
                  style={[
                    styles.pluginStatusPill,
                    {
                      backgroundColor:
                        providerFilter === 'all' ? theme.accent : theme.card,
                      borderColor:
                        providerFilter === 'all' ? theme.accent : theme.cardBorder,
                    },
                  ]}
                  onPress={() => setProviderFilter('all')}
                >
                  <Text
                    style={[
                      styles.pluginStatusText,
                      {
                        color:
                          providerFilter === 'all' ? theme.accentFg : theme.textSecondary,
                      },
                    ]}
                  >
                    All · {streams.length}
                  </Text>
                </Pressable>
                {pluginStatuses.map((ps) => {
                  const selected = providerFilter === ps.providerId;
                  const canTap = ps.count > 0;
                  return (
                    <Pressable
                      key={ps.providerId}
                      disabled={!canTap && !selected}
                      onPress={() =>
                        setProviderFilter(selected ? 'all' : ps.providerId)
                      }
                      style={[
                        styles.pluginStatusPill,
                        {
                          backgroundColor: selected
                            ? theme.accentSoft
                            : ps.state === 'found'
                              ? theme.emeraldSoft
                              : ps.state === 'error'
                                ? theme.dangerSoft
                                : theme.card,
                          borderColor: selected
                            ? theme.accentBorder
                            : ps.state === 'found'
                              ? 'rgba(52,211,153,0.34)'
                              : theme.cardBorder,
                        },
                      ]}
                    >
                      {ps.state === 'searching' ? (
                        <ActivityIndicator size={10} color={theme.accent} />
                      ) : ps.state === 'found' ? (
                        <View style={styles.statusDotOk} />
                      ) : null}
                      <Text
                        style={[
                          styles.pluginStatusText,
                          {
                            color: selected
                              ? theme.text
                              : ps.state === 'found'
                                ? theme.emerald
                                : ps.state === 'error'
                                  ? theme.danger
                                  : theme.textMuted,
                          },
                        ]}
                      >
                        {ps.providerName}
                        {ps.state === 'found'
                          ? ` · ${ps.count}`
                          : ps.state === 'empty'
                            ? ' · 0'
                            : ps.state === 'error'
                              ? ' · err'
                              : ''}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : null}

            {/* 1DM Threads Selector Strip (shown in Download mode) */}
            {downloadMode ? (
              <View style={styles.threadBar}>
                <View>
                  <Text style={[styles.threadLabel, { color: theme.emerald }]}>
                    Fast Multi-Thread
                  </Text>
                  <Text style={{ color: 'rgba(255,255,255,0.62)', fontSize: 10.5, fontWeight: '600' }}>
                    Resumable download · HLS merges to MP4
                  </Text>
                </View>
                <View style={styles.threadPills}>
                  {THREAD_OPTIONS.map((t) => {
                    const active = downloadThreads === t;
                    return (
                      <Pressable
                        key={t}
                        style={[
                          styles.threadPill,
                          {
                            backgroundColor: active ? theme.emerald : theme.card,
                            borderColor: active ? theme.emerald : theme.cardBorder,
                          },
                        ]}
                        onPress={() => setDownloadThreads(t)}
                      >
                        <Text
                          style={[
                            styles.threadPillText,
                            { color: active ? '#051B11' : theme.textSecondary },
                          ]}
                        >
                          {t}T
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : bestStream && streams.length > 1 ? (
              <Pressable
                style={[styles.playBestBtn, { backgroundColor: '#FFFFFF' }]}
                onPress={() => playStream(bestStream)}
              >
                <Sparkles size={14} color="#000" />
                <Text style={styles.playBestText}>
                  Play Best · {(bestStream.quality || 'AUTO').toUpperCase()}
                  {bestStream.tag ? ` · ${bestStream.tag}` : ''}
                </Text>
              </Pressable>
            ) : null}

            {/* Quality Filter Pills */}
            {streams.length > 1 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.filterChipsRow}
              >
                {availableFilters.map((f) => {
                  const active = streamFilter === f;
                  return (
                    <Pressable
                      key={f}
                      style={[
                        styles.sFilterChip,
                        {
                          backgroundColor: active ? theme.accent : theme.card,
                          borderColor: active ? theme.accent : theme.cardBorder,
                        },
                      ]}
                      onPress={() => setStreamFilter(f)}
                    >
                      <Text style={[styles.sFilterText, { color: active ? theme.accentFg : theme.textSecondary }]}>
                        {f === 'all' ? `All (${streams.length})` : f.toUpperCase()}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : null}

            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 9, paddingBottom: 8 }}>
              {resolving && streams.length === 0 ? (
                <View style={styles.emptyStreamsWrap}>
                  <ActivityIndicator size="small" color={theme.accent} />
                  <Text style={[styles.emptyStreams, { color: theme.textMuted }]}>
                    Finding MovieBox streams…
                  </Text>
                </View>
              ) : null}

              {!resolving && filteredStreams.length === 0 ? (
                <View style={styles.emptyStreamsWrap}>
                  <Film size={24} color={theme.textSubtle} />
                  <Text style={[styles.emptyStreams, { color: theme.textMuted }]}>
                    {streams.length > 0
                      ? 'No streams match the selected filter.'
                      : resolveErr || 'No playable MovieBox streams found. Try again.'}
                  </Text>
                  <Pressable
                    style={[styles.retryStreamBtn, { backgroundColor: theme.card, borderColor: theme.cardBorderStrong }]}
                    onPress={() => {
                      if (streams.length > 0) {
                        setStreamFilter('all');
                        setProviderFilter('all');
                      } else {
                        openStreamResolver({
                          label: pickerLabel,
                          season: pickerSeason,
                          episode: pickerEpisode,
                          primaryLink: pickerPrimaryLink,
                          extraMovieLinks: mediaType === 'movie' ? movieDirectLinks.slice(1) : undefined,
                          startPos: pickerStartPos,
                          forDownload: downloadMode,
                        });
                      }
                    }}
                  >
                    <RotateCcw size={14} color={theme.text} />
                    <Text style={[styles.retryStreamText, { color: theme.text }]}>
                      {streams.length > 0 ? 'Reset Filters' : 'Try Again'}
                    </Text>
                  </Pressable>
                </View>
              ) : null}

              {filteredStreams.map((s, idx) => {
                const qc = qualityColor(s.quality);
                const isBest = Boolean(bestStream && s.link === bestStream.link && streams.length > 1);
                return (
                  <Pressable
                    key={`${s.providerId}-${idx}-${s.link.slice(0, 20)}`}
                    style={({ pressed }) => [
                      styles.streamRow,
                      {
                        backgroundColor: isBest
                          ? downloadMode
                            ? 'rgba(34,211,124,0.07)'
                            : 'rgba(255,255,255,0.065)'
                          : 'rgba(255,255,255,0.03)',
                        borderColor: isBest
                          ? downloadMode
                            ? 'rgba(34,211,124,0.38)'
                            : 'rgba(255,255,255,0.22)'
                          : 'rgba(255,255,255,0.08)',
                      },
                      pressed && { opacity: 0.84, transform: [{ scale: 0.99 }] },
                    ]}
                    onPress={() => {
                      if (downloadMode) handleDownloadStream(s);
                      else playStream(s);
                    }}
                  >
                    <View style={[styles.qualityCol, { backgroundColor: qc.bg, borderColor: qc.border }]}>
                      <Text style={[styles.qualityText, { color: qc.fg }]} numberOfLines={1}>
                        {(s.quality || 'AUTO').toUpperCase()}
                      </Text>
                      <Text style={[styles.formatText, { color: qc.fg }]}>
                        {s.type === 'm3u8' ? 'HLS' : s.type.toUpperCase()}
                      </Text>
                    </View>

                    <View style={{ flex: 1, gap: 5 }}>
                      <Text style={[styles.streamName, { color: theme.text }]} numberOfLines={2}>
                        {s.server}
                      </Text>
                      <View style={styles.streamBadges}>
                        {isBest ? (
                          <View style={[styles.sMetaChip, { backgroundColor: theme.goldSoft }]}>
                            <Sparkles size={9.5} color={theme.gold} />
                            <Text style={[styles.sMetaText, { color: theme.gold }]}>BEST</Text>
                          </View>
                        ) : null}
                        {/hindi|hin\b/i.test(`${s.server} ${(s.tags || []).join(' ')}`) ? (
                          <View style={[styles.sMetaChip, { backgroundColor: 'rgba(251,146,60,0.16)' }]}>
                            <Text style={[styles.sMetaText, { color: '#FDBA74' }]}>HINDI</Text>
                          </View>
                        ) : null}
                        {s.subtitles.length > 0 ? (
                          <View style={styles.sMetaChip}>
                            <Captions size={10} color={theme.sky} />
                            <Text style={[styles.sMetaText, { color: theme.sky }]}>
                              {s.subtitles.length} SUB
                            </Text>
                          </View>
                        ) : null}
                        {s.skip && s.skip.length > 0 ? (
                          <View style={[styles.sMetaChip, { backgroundColor: theme.violetSoft }]}>
                            <FastForward size={10} color={theme.violet} />
                            <Text style={[styles.sMetaText, { color: theme.violet }]}>SKIP</Text>
                          </View>
                        ) : null}
                        {s.isPreview ? (
                          <View style={[styles.sMetaChip, { backgroundColor: theme.amberSoft }]}>
                            <Text style={[styles.sMetaText, { color: theme.amber }]}>
                              PREVIEW
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    </View>

                    <View style={styles.streamRowBtns}>
                      {!downloadMode ? (
                        <Pressable
                          hitSlop={6}
                          style={[
                            styles.dlIconPill,
                            {
                              backgroundColor: isDownloadSupported(s)
                                ? theme.emeraldSoft
                                : 'rgba(255,255,255,0.08)',
                              borderColor: isDownloadSupported(s)
                                ? 'rgba(52,211,153,0.34)'
                                : theme.cardBorder,
                            },
                          ]}
                          onPress={(e) => {
                            e.stopPropagation?.();
                            handleDownloadStream(s);
                          }}
                          accessibilityLabel={isHlsStream(s) ? 'Download HLS' : 'Download'}
                        >
                          {downloads.some((d) => d.url === s.link && d.status === 'completed') ? (
                            <Check size={14} color={theme.emerald} strokeWidth={2.8} />
                          ) : (
                            <Download
                              size={14}
                              color={isDownloadSupported(s) ? theme.emerald : theme.textSecondary}
                            />
                          )}
                        </Pressable>
                      ) : null}
                      <View
                        style={[
                          styles.playPill,
                          { backgroundColor: downloadMode ? theme.emerald : '#FFFFFF' },
                        ]}
                      >
                        {downloadMode ? (
                          <Download size={14} color="#051B11" />
                        ) : (
                          <Play size={14} color="#000" fill="#000" style={{ marginLeft: 1.5 }} />
                        )}
                      </View>
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  ambientWrap: { position: 'absolute', top: 0, left: 0, right: 0, height: 700, overflow: 'hidden' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  errIcon: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  errTitle: { fontSize: 18, fontWeight: '800' },
  err: { fontSize: 13, textAlign: 'center', maxWidth: 320 },
  errActions: { flexDirection: 'row', gap: 10, marginTop: 6 },
  errBackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 20,
    paddingVertical: 11,
    borderRadius: radius.pill,
  },
  floatingTopBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 14,
    paddingBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    zIndex: 20,
  },
  glassOrb: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(14, 17, 24, 0.58)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
    ...(Platform.OS === 'web'
      ? ({ backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)' } as any)
      : null),
  },
  stickyTitle: { flex: 1, color: '#FFFFFF', fontSize: 15.5, fontWeight: '700', textAlign: 'center' },
  banner: { width: '100%', overflow: 'hidden' },
  container: { width: '100%', maxWidth: 900, alignSelf: 'center', marginTop: -136 },
  heroEditorialRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: 18,
    gap: 16,
  },
  heroPosterCard: {
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    ...(Platform.OS === 'web'
      ? ({ boxShadow: '0 20px 44px rgba(0,0,0,0.78)' } as any)
      : {
          elevation: 14,
          shadowColor: '#000',
          shadowOpacity: 0.7,
          shadowRadius: 18,
          shadowOffset: { width: 0, height: 10 },
        }),
  },
  heroInfoCol: {
    flex: 1,
    gap: 8,
    paddingBottom: 4,
  },
  heroBadgesTop: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  pluginChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  pluginDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  pluginChipText: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  honorPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  honorText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.2 },
  title: {
    fontSize: 27,
    lineHeight: 32,
    fontWeight: '800',
    letterSpacing: -0.7,
    textAlign: 'left',
  },
  originalTitle: { fontSize: 12.5, fontWeight: '500', textAlign: 'left', marginTop: -4 },
  metaInlineRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  ratingPillHero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3.5,
    paddingHorizontal: 7.5,
    paddingVertical: 2.5,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  ratingPillHeroText: { color: '#FFD45C', fontSize: 11, fontWeight: '800' },
  metaInlineDot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: 'rgba(255,255,255,0.36)',
  },
  metaInlineText: { color: 'rgba(255,255,255,0.8)', fontSize: 12, fontWeight: '600' },
  actionBlock: {
    paddingHorizontal: 18,
    marginTop: 20,
    gap: 12,
  },
  primaryPlayBtn: {
    width: '100%',
    height: 50,
    borderRadius: radius.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  playShadow: {
    shadowColor: '#000',
    shadowOpacity: 0.5,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 7,
  },
  primaryPlayText: { fontSize: 15.5, fontWeight: '800', letterSpacing: -0.15 },
  utilityDock: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 18,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 6,
    ...(Platform.OS === 'web'
      ? ({ backdropFilter: 'blur(18px)', WebkitBackdropFilter: 'blur(18px)' } as any)
      : null),
  },
  utilityItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : null),
  },
  utilityIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  utilityLabel: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
  resumeInlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    gap: 9,
  },
  resumeThinTrack: { flex: 1, height: 2.5, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.14)', overflow: 'hidden' },
  resumeThinFill: { height: '100%', borderRadius: 2 },
  resumeTimeText: { fontSize: 11.5, fontWeight: '600' },
  morePillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    width: '100%',
  },
  morePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  morePillText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '700' },
  synopsisBlock: { paddingHorizontal: 18, marginTop: 18, alignItems: 'flex-start', gap: 5 },
  overview: { fontSize: 13.5, lineHeight: 22, textAlign: 'left' },
  readMore: { fontSize: 12.5, fontWeight: '700' },
  genreChipsRail: { paddingHorizontal: 18, paddingTop: 14, gap: 7 },
  genreTagChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill, borderWidth: 1 },
  genreTagText: { fontSize: 11.5, fontWeight: '600' },
  episodesSection: { marginTop: 26, gap: 12 },
  epLoadingWrap: { paddingVertical: 20, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', gap: 8 },
  epHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, gap: 10 },
  seasonTriggerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  seasonHeading: { fontSize: 16.5, lineHeight: 20, fontWeight: '800', letterSpacing: -0.25 },
  seasonCountBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  seasonCountBadgeText: { color: 'rgba(255,255,255,0.78)', fontSize: 11, fontWeight: '700' },
  epCountSub: { fontSize: 11.5, fontWeight: '500' },
  epHeaderControls: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  layoutToggleBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  seeAllText: { fontSize: 12.5, fontWeight: '700', paddingHorizontal: 4 },
  epSearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    paddingHorizontal: 14,
    height: 42,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  epSearchInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 13.5,
    fontWeight: '500',
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  chunkRail: { paddingHorizontal: 16, gap: 7 },
  chunkPill: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill, borderWidth: 1 },
  chunkText: { fontSize: 11.5, fontWeight: '700' },
  carouselRail: { paddingHorizontal: 16, gap: 12 },
  horizCard: { width: HORIZ_CARD_W, gap: 6 },
  horizThumbFrame: { width: HORIZ_CARD_W, height: HORIZ_THUMB_H, borderRadius: 12, overflow: 'hidden', borderWidth: 1 },
  fillImg: { width: '100%', height: '100%' },
  horizCornerBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    paddingHorizontal: 6.5,
    paddingVertical: 2.5,
    borderRadius: 6,
    backgroundColor: 'rgba(0,0,0,0.68)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  horizCornerText: { color: '#FFFFFF', fontSize: 9.5, fontWeight: '800', letterSpacing: 0.4 },
  horizPlayCircle: {
    position: 'absolute',
    right: 8,
    bottom: 8,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(0,0,0,0.64)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  horizFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 2 },
  horizTitle: { flex: 1, fontSize: 13.5, fontWeight: '700' },
  horizDesc: { fontSize: 11.5, lineHeight: 16, marginTop: -2 },
  vertList: { paddingHorizontal: 18, gap: 9 },
  vertListTablet: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  vertRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: 14,
    borderWidth: 1,
  },
  vertRowTablet: { flexBasis: '48.8%' as any, flexGrow: 1 },
  epNumTile: {
    width: 52,
    height: 52,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  epNumTileNum: {
    fontSize: 16,
    fontWeight: '900',
    letterSpacing: -0.4,
  },
  nextUpChip: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 5,
  },
  nextUpText: {
    fontSize: 8.5,
    fontWeight: '900',
    letterSpacing: 0.4,
  },
  vertThumbWrap: { width: 126, height: 72, borderRadius: 10, overflow: 'hidden', justifyContent: 'center', alignItems: 'center', flexShrink: 0 },
  vertPlayOverlay: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(0,0,0,0.6)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.32)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  epRowActions: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  epActionOrb: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  epActionOrbSmall: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbCornerNum: { position: 'absolute', top: 5, left: 5, paddingHorizontal: 5, paddingVertical: 1.5, borderRadius: 5, backgroundColor: 'rgba(0,0,0,0.74)' },
  thumbCornerNumText: { color: '#FFF', fontSize: 9.5, fontWeight: '800' },
  vertTitle: { fontSize: 13.5, fontWeight: '700', lineHeight: 18 },
  vertDesc: { fontSize: 11.5, lineHeight: 15.5 },
  sectionBlock: { marginTop: 28, gap: 12 },
  blockHeading: { fontSize: 19, fontWeight: '700', letterSpacing: -0.3, paddingHorizontal: 16 },
  castRail: { paddingHorizontal: 16, gap: 12 },
  castCard: { width: 82, alignItems: 'center', gap: 6 },
  castAvatar: { width: 64, height: 64, borderRadius: 32, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  castInitials: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  castName: { color: 'rgba(255,255,255,0.9)', fontSize: 11.5, fontWeight: '600', textAlign: 'center', lineHeight: 14.5 },
  castRole: { color: 'rgba(255,255,255,0.52)', fontSize: 10, fontWeight: '500', textAlign: 'center', marginTop: -3 },
  detailsTableSection: { marginTop: 28, paddingHorizontal: 18, gap: 11 },
  detailsCard: { borderRadius: 18, borderWidth: 1, overflow: 'hidden' },
  detailDivider: { height: 1, marginLeft: 14 },
  detailRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, paddingHorizontal: 14, paddingVertical: 11 },
  detailLabel: { fontSize: 12.5, fontWeight: '600', width: 92 },
  detailValue: { flex: 1, fontSize: 12.5, fontWeight: '600', textAlign: 'right', lineHeight: 18 },
  detailMono: { fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', fontSize: 12 },
  toastBanner: {
    position: 'absolute',
    alignSelf: 'center',
    backgroundColor: 'rgba(20, 22, 30, 0.92)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: radius.pill,
  },
  toastText: { color: '#FFF', fontSize: 12.5, fontWeight: '700' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.8)', justifyContent: 'flex-end', alignItems: 'center' },
  modalSheet: {
    width: '100%',
    maxWidth: 640,
    maxHeight: '88%',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    paddingHorizontal: 18,
    paddingTop: 10,
  },
  grabHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.24)', alignSelf: 'center', marginBottom: 14 },
  sheetModeSwitch: {
    flexDirection: 'row',
    borderRadius: 14,
    borderWidth: 1,
    padding: 3,
    marginBottom: 12,
    gap: 4,
  },
  sheetModeTab: {
    flex: 1,
    height: 36,
    borderRadius: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  sheetModeTabText: {
    fontSize: 12.5,
    fontWeight: '800',
    letterSpacing: -0.1,
  },
  streamHeroHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingBottom: 12,
    marginBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.08)',
  },
  streamHeroThumb: {
    width: 46,
    height: 64,
    borderRadius: 9,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    flexShrink: 0,
  },
  streamHeroBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  streamModeBadge: {
    paddingHorizontal: 6.5,
    paddingVertical: 2,
    borderRadius: 5,
    borderWidth: 1,
  },
  streamModeBadgeText: {
    fontSize: 9,
    fontWeight: '900',
    letterSpacing: 0.45,
  },
  streamLiveMeta: {
    fontSize: 10.5,
    fontWeight: '600',
  },
  statusDotOk: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#22D37C',
  },
  modalHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 12, gap: 8 },
  modalTitle: { fontSize: 19, fontWeight: '800', letterSpacing: -0.3 },
  modalSub: { fontSize: 12, marginTop: 2 },
  iconBtnSmall: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  seasonSheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: radius.lg,
    borderWidth: 1,
  },
  seasonSheetText: { fontSize: 15, fontWeight: '700' },
  statusRail: { gap: 6, paddingBottom: 12 },
  pluginStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  pluginStatusText: { fontSize: 11, fontWeight: '700' },
  playBestBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    height: 44,
    borderRadius: 13,
    marginBottom: 12,
  },
  playBestText: { color: '#000', fontSize: 13.5, fontWeight: '800' },
  threadBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.md,
    backgroundColor: 'rgba(34, 211, 124, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(34, 211, 124, 0.22)',
  },
  threadLabel: { fontSize: 12, fontWeight: '700' },
  threadPills: { flexDirection: 'row', gap: 6 },
  threadPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  threadPillText: { fontSize: 11, fontWeight: '800' },
  filterChipsRow: { gap: 7, paddingBottom: 12 },
  sFilterChip: { paddingHorizontal: 13, paddingVertical: 6.5, borderRadius: radius.pill, borderWidth: 1 },
  sFilterText: { fontSize: 12, fontWeight: '700' },
  emptyStreamsWrap: { paddingVertical: 28, alignItems: 'center', gap: 10 },
  emptyStreams: { fontSize: 13.5, textAlign: 'center', maxWidth: 320 },
  retryStreamBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  retryStreamText: { fontSize: 13, fontWeight: '700' },
  streamRow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 16, padding: 12 },
  qualityCol: { width: 66, paddingVertical: 10, paddingHorizontal: 5, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center', gap: 2, flexShrink: 0 },
  qualityText: { fontSize: 11, fontWeight: '800' },
  formatText: { fontSize: 9, fontWeight: '700', opacity: 0.85 },
  streamName: { fontSize: 13.5, fontWeight: '700', lineHeight: 18 },
  streamBadges: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 5 },
  sMetaChip: { flexDirection: 'row', alignItems: 'center', gap: 3.5, paddingHorizontal: 6.5, paddingVertical: 2.5, borderRadius: radius.xs, backgroundColor: 'rgba(56, 189, 248, 0.14)' },
  sMetaChipNeutral: { paddingHorizontal: 6.5, paddingVertical: 2.5, borderRadius: radius.xs, backgroundColor: 'rgba(255,255,255,0.08)' },
  sMetaText: { fontSize: 9.5, fontWeight: '800', letterSpacing: 0.3 },
  streamRowBtns: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  dlIconPill: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playPill: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
});
