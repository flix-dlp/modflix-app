import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  ArrowDownAZ,
  Bookmark,
  Clock,
  Compass,
  Download,
  Film,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  X,
  Zap,
} from 'lucide-react-native';
import { ContinueCard } from '@/components/ContinueCard';
import { MediaCard } from '@/components/MediaCard';
import { SmartImage } from '@/components/SmartImage';
import {
  cancelAndDeleteDownload,
  createDownloadRecord,
  formatBytes,
  formatEta,
  formatSpeed,
  getWebJobFileUrl,
  pauseDownload,
  pollWebDownloads,
  resumeDownload,
  startStreamDownload,
  THREAD_OPTIONS,
  triggerWebFileSave,
  type DownloadItem,
} from '@/downloads/downloadManager';
import { useAppStore } from '@/store/useAppStore';
import { qualityColor, radius, rgbaFromHex, useTheme } from '@/theme';

type TypeFilter = 'all' | 'movie' | 'series';
type LibraryTab = 'watchlist' | 'history' | 'downloads';

/**
 * ModFlix Library & 1DM Download Manager:
 * - Saved (Watchlist grid + Edit mode)
 * - Continue Watching (16:9 progress cards)
 * - 1DM Downloads (multi-connection HLS + Direct MP4/MKV downloader with
 *   speed, ETA, segment count, Pause/Resume, URL Grabber, ffmpeg MP4 remux & offline libmpv playback)
 */
export default function LibraryScreen() {
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const maxW = 920;
  const innerW = Math.min(width, maxW);
  const padX = 16;

  const [tab, setTab] = useState<LibraryTab>('watchlist');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [sortAZ, setSortAZ] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  // 1DM URL Grabber state
  const [grabberOpen, setGrabberOpen] = useState(false);
  const [grabUrl, setGrabUrl] = useState('');
  const [grabTitle, setGrabTitle] = useState('');
  const [grabReferer, setGrabReferer] = useState('');
  const [grabError, setGrabError] = useState<string | null>(null);

  const watchlist = useAppStore((s) => s.watchlist);
  const continueWatching = useAppStore((s) => s.continueWatching);
  const downloads = useAppStore((s) => s.downloads);
  const downloadThreads = useAppStore((s) => s.downloadThreads);
  const watchedCount = useAppStore((s) => Object.keys(s.watchedKeys || {}).length);

  const removeWatchlist = useAppStore((s) => s.removeWatchlist);
  const removeProgress = useAppStore((s) => s.removeProgress);
  const clearHistory = useAppStore((s) => s.clearHistory);
  const upsertDownload = useAppStore((s) => s.upsertDownload);
  const patchDownload = useAppStore((s) => s.patchDownload);
  const removeDownload = useAppStore((s) => s.removeDownload);
  const setDownloadThreads = useAppStore((s) => s.setDownloadThreads);
  const setActiveStreamPayload = useAppStore((s) => s.setActiveStreamPayload);

  const downloadsRef = useRef(downloads);
  downloadsRef.current = downloads;

  // Live 1DM polling on Web (1s while any job is downloading/remuxing)
  const hasActiveWebJob = useMemo(
    () =>
      Platform.OS === 'web' &&
      downloads.some((d) => d.status === 'downloading' || d.status === 'remuxing'),
    [downloads]
  );

  useEffect(() => {
    if (Platform.OS !== 'web' || downloads.length === 0) return;
    pollWebDownloads(
      downloads.map((d) => d.id),
      patchDownload
    );
  }, [tab]);

  useEffect(() => {
    if (!hasActiveWebJob) return;
    const t = setInterval(() => {
      const ids = downloadsRef.current.map((d) => d.id);
      if (ids.length) pollWebDownloads(ids, patchDownload);
    }, 1000);
    return () => clearInterval(t);
  }, [hasActiveWebJob, patchDownload]);

  const activeJobsCount = useMemo(
    () => downloads.filter((d) => d.status === 'downloading' || d.status === 'remuxing').length,
    [downloads]
  );
  const totalSpeedBps = useMemo(
    () =>
      downloads.reduce(
        (sum, d) => sum + (d.status === 'downloading' ? Number(d.speedBps || 0) : 0),
        0
      ),
    [downloads]
  );

  const movieCount = useMemo(
    () => watchlist.filter((w) => w.type === 'movie').length,
    [watchlist]
  );
  const seriesCount = useMemo(
    () => watchlist.filter((w) => w.type === 'series').length,
    [watchlist]
  );

  const filteredWatchlist = useMemo(() => {
    const base =
      typeFilter === 'all' ? watchlist : watchlist.filter((w) => w.type === typeFilter);
    if (!sortAZ) return base;
    return [...base].sort((a, b) => a.title.localeCompare(b.title));
  }, [watchlist, typeFilter, sortAZ]);

  const sortedHistory = useMemo(() => {
    if (!sortAZ) return continueWatching;
    return [...continueWatching].sort((a, b) => a.title.localeCompare(b.title));
  }, [continueWatching, sortAZ]);

  const posterCols = innerW >= 780 ? 5 : innerW >= 580 ? 4 : 3;
  const posterGap = 10;
  const posterWidth = Math.floor(
    (innerW - padX * 2 - (posterCols - 1) * posterGap - 1) / posterCols
  );

  const cwCols = innerW >= 620 ? 2 : 1;
  const cwGap = 12;
  const cwWidth = Math.floor(
    (innerW - padX * 2 - (cwCols - 1) * cwGap - 1) / cwCols
  );

  const handlePlayDownload = (item: DownloadItem) => {
    const isCompleted = item.status === 'completed';
    const playUrl = isCompleted
      ? Platform.OS === 'web'
        ? getWebJobFileUrl(item.id, false)
        : item.localUri || item.url
      : item.url;
    const playType = isCompleted
      ? item.outputExt || (Platform.OS === 'web' ? 'mp4' : item.mode === 'hls' ? 'm3u8' : item.streamType)
      : item.streamType;

    setActiveStreamPayload({
      provider: item.providerId,
      providerName: item.providerName,
      metaProvider: item.providerId,
      metaLink: item.id,
      mediaType: item.episodeTitle ? 'series' : 'movie',
      stream: {
        providerId: item.providerId,
        providerName: item.providerName,
        server: isCompleted ? 'Offline File (1DM)' : `${item.providerName} ${item.quality}`,
        link: playUrl,
        type: playType,
        quality: item.quality,
        headers: isCompleted ? {} : item.headers,
        subtitles: [],
      },
      allStreams: [],
      title: item.title,
      image: item.image,
      episodeTitle: item.episodeTitle,
      startPosition: 0,
    });
    router.push('/player');
  };

  const handlePause = async (item: DownloadItem) => {
    await pauseDownload(item, patchDownload);
  };

  const handleResume = async (item: DownloadItem) => {
    await resumeDownload(item, downloadThreads, patchDownload);
  };

  const handleDeleteDownload = async (item: DownloadItem) => {
    await cancelAndDeleteDownload(item);
    removeDownload(item.id);
  };

  const handleStartGrabUrl = async () => {
    const url = grabUrl.trim();
    if (!/^https?:\/\//i.test(url)) {
      setGrabError('Enter a valid http:// or https:// .m3u8 / .mp4 / .mkv link');
      return;
    }
    const isHls = /\.m3u8(?:$|[?#])/i.test(url);
    const hdrs: Record<string, string> = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    };
    if (grabReferer.trim()) {
      hdrs.Referer = grabReferer.trim();
      try {
        hdrs.Origin = new URL(grabReferer.trim()).origin;
      } catch {}
    }
    const cleanTitle = grabTitle.trim() || (isHls ? 'Custom HLS Video' : 'Custom Video');
    const record = createDownloadRecord(
      cleanTitle,
      {
        providerId: 'custom',
        providerName: '1DM Grabber',
        server: 'Direct URL',
        link: url,
        type: isHls ? 'm3u8' : url.match(/\.(mp4|mkv|webm)(?:$|[?#])/i)?.[1]?.toLowerCase() || 'mp4',
        quality: 'Auto',
        headers: hdrs,
        subtitles: [],
      },
      { threads: downloadThreads }
    );
    upsertDownload(record);
    setGrabberOpen(false);
    setGrabUrl('');
    setGrabTitle('');
    setGrabReferer('');
    setGrabError(null);
    setTab('downloads');
    await startStreamDownload({ record, onUpdate: patchDownload });
  };

  return (
    <View style={[styles.root, { backgroundColor: theme.bg }]}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        stickyHeaderIndices={[0]}
        onScroll={(e) => {
          const past = e.nativeEvent.contentOffset.y > 16;
          if (past !== scrolled) setScrolled(past);
        }}
        scrollEventThrottle={16}
        contentContainerStyle={{
          paddingBottom: Math.max(insets.bottom, 16) + 104,
          flexGrow: 1,
        }}
      >
        <View
          style={[
            styles.stickyHeader,
            {
              paddingTop: Math.max(insets.top, 12) + 8,
              backgroundColor: rgbaFromHex(theme.bg, 0.94),
              borderBottomColor: scrolled ? theme.cardBorder : 'transparent',
            },
            Platform.OS === 'web'
              ? ({ backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)' } as any)
              : null,
          ]}
        >
          <View style={[styles.inner, styles.header, { maxWidth: maxW, marginBottom: 0 }]}>
            <Text style={[styles.heading, { color: theme.text }]}>Library</Text>

            <View style={styles.headerActions}>
              {tab === 'downloads' ? (
                <Pressable
                  style={[
                    styles.iconPill,
                    { backgroundColor: theme.emerald, borderColor: theme.emerald },
                  ]}
                  onPress={() => {
                    setGrabError(null);
                    setGrabberOpen(true);
                  }}
                >
                  <Plus size={14} color="#051B11" strokeWidth={2.8} />
                  <Text style={[styles.iconPillText, { color: '#051B11' }]}>Grab URL</Text>
                </Pressable>
              ) : (
                <Pressable
                  style={[
                    styles.iconPill,
                    {
                      backgroundColor: sortAZ ? theme.accentSoft : theme.card,
                      borderColor: sortAZ ? theme.accentBorder : theme.cardBorder,
                    },
                  ]}
                  onPress={() => setSortAZ((v) => !v)}
                >
                  <ArrowDownAZ size={14} color={sortAZ ? theme.accentBright : theme.textSecondary} />
                  <Text
                    style={[
                      styles.iconPillText,
                      { color: sortAZ ? theme.accentBright : theme.textSecondary },
                    ]}
                  >
                    {sortAZ ? 'A–Z' : 'New'}
                  </Text>
                </Pressable>
              )}

              {tab === 'watchlist' && watchlist.length > 0 ? (
                <Pressable
                  style={[
                    styles.iconPill,
                    {
                      backgroundColor: editMode ? theme.accent : theme.card,
                      borderColor: editMode ? theme.accent : theme.cardBorder,
                    },
                  ]}
                  onPress={() => setEditMode((v) => !v)}
                >
                  <Text
                    style={[
                      styles.iconPillText,
                      { color: editMode ? theme.accentFg : theme.textSecondary },
                    ]}
                  >
                    {editMode ? 'Done' : 'Edit'}
                  </Text>
                </Pressable>
              ) : null}

              {tab === 'history' && continueWatching.length > 0 ? (
                <Pressable
                  style={[
                    styles.iconPill,
                    { backgroundColor: theme.dangerSoft, borderColor: 'rgba(244,63,94,0.32)' },
                  ]}
                  onPress={() => setConfirmClearOpen(true)}
                >
                  <Trash2 size={13} color={theme.danger} />
                </Pressable>
              ) : null}
            </View>
          </View>
        </View>

        <View style={[styles.inner, { maxWidth: maxW, paddingTop: 12 }]}>
          {watchlist.length > 0 || continueWatching.length > 0 || downloads.length > 0 || watchedCount > 0 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.statsRail}>
              {[
                { label: 'Saved', value: watchlist.length },
                { label: 'Movies', value: movieCount },
                { label: 'Series', value: seriesCount },
                { label: 'Downloads', value: downloads.length },
                { label: 'Watched', value: watchedCount },
              ].map((st) => (
                <View
                  key={st.label}
                  style={[
                    styles.statChip,
                    { backgroundColor: theme.bgElevated, borderColor: theme.cardBorder },
                  ]}
                >
                  <Text style={[styles.statValue, { color: theme.text }]}>{st.value}</Text>
                  <Text style={[styles.statLabel, { color: theme.textMuted }]}>{st.label}</Text>
                </View>
              ))}
            </ScrollView>
          ) : null}

          {/* 3-Tab Segmented Switcher */}
          <View style={styles.tabsWrap}>
            <View
              style={[
                styles.tabsTrack,
                { backgroundColor: theme.bgElevated, borderColor: theme.cardBorder },
              ]}
            >
              {(
                [
                  { id: 'watchlist' as const, label: 'Saved' },
                  { id: 'history' as const, label: 'Continue' },
                  { id: 'downloads' as const, label: activeJobsCount > 0 ? `1DM (${activeJobsCount})` : 'Downloads' },
                ] as const
              ).map((t) => {
                const active = tab === t.id;
                return (
                  <Pressable
                    key={t.id}
                    style={[styles.tabBtn, active && { backgroundColor: theme.accent }]}
                    onPress={() => {
                      setTab(t.id);
                      setEditMode(false);
                    }}
                  >
                    {t.id === 'watchlist' ? (
                      <Bookmark size={13} color={active ? theme.accentFg : theme.textMuted} fill={active ? theme.accentFg : 'none'} />
                    ) : t.id === 'history' ? (
                      <Clock size={13} color={active ? theme.accentFg : theme.textMuted} />
                    ) : (
                      <Download size={13} color={active ? theme.accentFg : theme.textMuted} />
                    )}
                    <Text
                      style={[styles.tabText, { color: active ? theme.accentFg : theme.textMuted }]}
                      numberOfLines={1}
                    >
                      {t.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {tab === 'watchlist' && watchlist.length > 0 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'movie', label: 'Movies' },
                  { id: 'series', label: 'Series' },
                ] as { id: TypeFilter; label: string }[]
              ).map((f) => {
                const active = typeFilter === f.id;
                return (
                  <Pressable
                    key={f.id}
                    style={[
                      styles.filterChip,
                      {
                        backgroundColor: active ? 'rgba(255,255,255,0.16)' : 'transparent',
                        borderColor: active ? 'rgba(255,255,255,0.28)' : theme.cardBorder,
                      },
                    ]}
                    onPress={() => setTypeFilter(f.id)}
                  >
                    <Text style={[styles.filterText, { color: active ? '#FFF' : theme.textMuted }]}>
                      {f.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}

          {tab === 'watchlist' ? (
            filteredWatchlist.length === 0 ? (
              <View style={[styles.emptyCard, { backgroundColor: theme.bgElevated, borderColor: theme.cardBorder }]}>
                <View style={[styles.emptyIcon, { backgroundColor: theme.card }]}>
                  <Bookmark size={22} color={theme.textSecondary} />
                </View>
                <Text style={[styles.emptyTitle, { color: theme.text }]}>
                  {watchlist.length === 0 ? 'Your watchlist is empty' : 'No matching items'}
                </Text>
                <Text style={[styles.emptyDesc, { color: theme.textMuted }]}>
                  {watchlist.length === 0
                    ? 'Tap bookmark on any title to keep it saved here.'
                    : 'Switch filter back to All to see everything saved.'}
                </Text>
                {watchlist.length === 0 ? (
                  <Pressable style={[styles.ctaBtn, { backgroundColor: theme.accent }]} onPress={() => router.push('/')}>
                    <Compass size={15} color={theme.accentFg} />
                    <Text style={[styles.ctaText, { color: theme.accentFg }]}>Explore Home</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : (
              <View style={[styles.gridWrap, { columnGap: posterGap }]}>
                {filteredWatchlist.map((item) => (
                  <View key={item.key} style={styles.posterSlot}>
                    <MediaCard
                      item={{
                        title: item.title,
                        link: item.link,
                        image: item.image,
                        type: item.type,
                        tag: item.tag || item.provider,
                      }}
                      width={posterWidth}
                      gap={0}
                      providerLabel={item.tag || item.provider}
                      onPress={() =>
                        router.push({
                          pathname: '/details',
                          params: { provider: item.provider, link: item.link, title: item.title },
                        })
                      }
                    />
                    {editMode ? (
                      <Pressable
                        style={[styles.editRemoveBtn, { backgroundColor: theme.danger }]}
                        onPress={() => removeWatchlist(item.key)}
                      >
                        <X size={13} color="#FFF" strokeWidth={2.8} />
                      </Pressable>
                    ) : null}
                  </View>
                ))}
              </View>
            )
          ) : tab === 'history' ? (
            sortedHistory.length === 0 ? (
              <View style={[styles.emptyCard, { backgroundColor: theme.bgElevated, borderColor: theme.cardBorder }]}>
                <View style={[styles.emptyIcon, { backgroundColor: theme.card }]}>
                  <Clock size={22} color={theme.textSecondary} />
                </View>
                <Text style={[styles.emptyTitle, { color: theme.text }]}>Nothing watched yet</Text>
                <Text style={[styles.emptyDesc, { color: theme.textMuted }]}>
                  Your playback progress appears here automatically.
                </Text>
                <Pressable style={[styles.ctaBtn, { backgroundColor: theme.accent }]} onPress={() => router.push('/')}>
                  <Play size={14} color={theme.accentFg} fill={theme.accentFg} />
                  <Text style={[styles.ctaText, { color: theme.accentFg }]}>Start Watching</Text>
                </Pressable>
              </View>
            ) : (
              <View style={[styles.cwGrid, { columnGap: cwGap, rowGap: 12 }]}>
                {sortedHistory.map((item) => (
                  <ContinueCard
                    key={item.key}
                    item={item}
                    width={cwWidth}
                    marginRight={0}
                    onPress={(it) =>
                      router.push({
                        pathname: '/details',
                        params: { provider: it.provider, link: it.link, title: it.title },
                      })
                    }
                    onRemove={removeProgress}
                  />
                ))}
              </View>
            )
          ) : (
            <View style={{ gap: 12 }}>
              {/* 1DM Engine Header Control Strip */}
              <View
                style={[
                  styles.engineBar,
                  { backgroundColor: theme.bgElevated, borderColor: theme.cardBorderStrong },
                ]}
              >
                <View style={styles.engineTopRow}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                    <View style={[styles.zapBadge, { backgroundColor: theme.emeraldSoft }]}>
                      <Zap size={13} color={theme.emerald} fill={theme.emerald} />
                    </View>
                    <View>
                      <Text style={[styles.engineTitle, { color: theme.text }]}>
                        1DM Multi-Thread Engine
                      </Text>
                      <Text style={[styles.dlSub, { color: theme.textMuted }]}>
                        {activeJobsCount > 0
                          ? `${activeJobsCount} active · ${formatSpeed(totalSpeedBps) || 'Starting…'}`
                          : 'HLS (.m3u8) + Direct MP4/MKV supported'}
                      </Text>
                    </View>
                  </View>
                </View>

                <View style={styles.threadsRow}>
                  <Text style={[styles.threadsLabel, { color: theme.textMuted }]}>
                    Threads:
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {THREAD_OPTIONS.map((t) => {
                      const active = downloadThreads === t;
                      return (
                        <Pressable
                          key={t}
                          style={[
                            styles.threadChip,
                            {
                              backgroundColor: active ? theme.emerald : theme.card,
                              borderColor: active ? theme.emerald : theme.cardBorder,
                            },
                          ]}
                          onPress={() => setDownloadThreads(t)}
                        >
                          <Text
                            style={[
                              styles.threadChipText,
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
              </View>

              {downloads.length === 0 ? (
                <View style={[styles.emptyCard, { backgroundColor: theme.bgElevated, borderColor: theme.cardBorder }]}>
                  <View style={[styles.emptyIcon, { backgroundColor: theme.emeraldSoft }]}>
                    <Download size={22} color={theme.emerald} />
                  </View>
                  <Text style={[styles.emptyTitle, { color: theme.text }]}>No 1DM downloads yet</Text>
                  <Text style={[styles.emptyDesc, { color: theme.textMuted }]}>
                    Now AniFam, Castle & Net77 HLS streams download in parallel threads with pause/resume — tap Download on any stream or use Grab URL above.
                  </Text>
                  <Pressable style={[styles.ctaBtn, { backgroundColor: theme.accent }]} onPress={() => router.push('/search')}>
                    <Compass size={15} color={theme.accentFg} />
                    <Text style={[styles.ctaText, { color: theme.accentFg }]}>Find Titles</Text>
                  </Pressable>
                </View>
              ) : (
                <View style={{ gap: 10 }}>
                  {downloads.map((dl) => {
                    const qc = qualityColor(dl.quality);
                    const pct = Math.round((dl.progress || 0) * 100);
                    const speed = formatSpeed(dl.speedBps);
                    const eta = formatEta(dl.etaSec);
                    const barColor =
                      dl.status === 'completed'
                        ? theme.emerald
                        : dl.status === 'remuxing'
                          ? theme.gold
                          : dl.status === 'failed'
                            ? theme.danger
                            : dl.status === 'paused'
                              ? theme.textMuted
                              : theme.accent;

                    return (
                      <View
                        key={dl.id}
                        style={[
                          styles.dlCard,
                          { backgroundColor: theme.bgElevated, borderColor: theme.cardBorder },
                        ]}
                      >
                        <View style={[styles.dlThumb, { backgroundColor: theme.card }]}>
                          {dl.image ? (
                            <SmartImage uri={dl.image} style={styles.fillImg} contentFit="cover" />
                          ) : (
                            <Film size={20} color={theme.textSubtle} />
                          )}
                        </View>

                        <View style={{ flex: 1, gap: 4 }}>
                          <Text style={[styles.dlTitle, { color: theme.text }]} numberOfLines={1}>
                            {dl.title}
                          </Text>
                          {dl.episodeTitle ? (
                            <Text style={[styles.dlSub, { color: theme.textMuted }]} numberOfLines={1}>
                              {dl.episodeTitle}
                            </Text>
                          ) : null}
                          <View style={styles.dlMetaRow}>
                            <View style={[styles.dlBadge, { backgroundColor: qc.bg, borderColor: qc.border }]}>
                              <Text style={[styles.dlBadgeText, { color: qc.fg }]}>{dl.quality.toUpperCase()}</Text>
                            </View>
                            <View style={[styles.dlBadge, { backgroundColor: theme.emeraldSoft, borderColor: 'rgba(34,211,124,0.28)' }]}>
                              <Text style={[styles.dlBadgeText, { color: theme.emerald }]}>
                                {dl.mode === 'hls' ? 'HLS' : dl.streamType.toUpperCase()} · {dl.threads || 8}T
                              </Text>
                            </View>
                            <Text style={[styles.dlSub, { color: theme.textMuted }]} numberOfLines={1}>
                              {dl.providerName}
                            </Text>
                          </View>

                          {/* Crisp 1DM Progress Bar */}
                          <View style={styles.dlProgRow}>
                            <View style={styles.dlProgTrack}>
                              <View
                                style={[
                                  styles.dlProgFill,
                                  {
                                    width: `${dl.status === 'completed' ? 100 : Math.max(3, pct)}%`,
                                    backgroundColor: barColor,
                                  },
                                ]}
                              />
                            </View>
                            <Text style={[styles.dlPct, { color: barColor }]}>
                              {dl.status === 'completed' ? '100%' : `${pct}%`}
                            </Text>
                          </View>

                          {/* Live 1DM Telemetry Line */}
                          {dl.status === 'downloading' ? (
                            <Text style={[styles.dlTelemetry, { color: theme.textSecondary }]} numberOfLines={1}>
                              {dl.mode === 'hls' && dl.segTotal && (dl.segDone || 0) >= dl.segTotal
                                ? 'Finalizing offline playlist…'
                                : [
                                    speed || 'Connecting…',
                                    dl.mode === 'hls' && dl.segTotal
                                      ? `${dl.segDone || 0}/${dl.segTotal} segs`
                                      : dl.totalBytes
                                        ? `${formatBytes(dl.bytesWritten)} / ${formatBytes(dl.totalBytes)}`
                                        : formatBytes(dl.bytesWritten),
                                    eta ? `ETA ${eta}` : '',
                                  ]
                                    .filter(Boolean)
                                    .join('  ·  ')}
                            </Text>
                          ) : dl.status === 'remuxing' ? (
                            <Text style={[styles.dlSub, { color: theme.gold }]}>
                              Merging &amp; remuxing lossless MP4 (ffmpeg)…
                            </Text>
                          ) : dl.status === 'paused' ? (
                            <Text style={[styles.dlSub, { color: theme.textMuted }]}>
                              Paused
                              {dl.mode === 'hls' && dl.segTotal ? ` · ${dl.segDone || 0}/${dl.segTotal} segs` : ''}
                              {dl.bytesWritten ? ` · ${formatBytes(dl.bytesWritten)}` : ''}
                            </Text>
                          ) : dl.status === 'failed' ? (
                            <Text style={[styles.dlSub, { color: theme.danger }]} numberOfLines={2}>
                              {dl.error || 'Download failed'}
                            </Text>
                          ) : (
                            <Text style={[styles.dlSub, { color: theme.emerald }]}>
                              Ready Offline
                              {dl.bytesWritten ? ` · ${formatBytes(dl.bytesWritten)}` : ''}
                              {dl.outputExt ? ` · ${dl.outputExt.toUpperCase()}` : ''}
                            </Text>
                          )}
                        </View>

                        <View style={styles.dlActions}>
                          {dl.status === 'downloading' ? (
                            <Pressable
                              style={[styles.dlActionBtn, { backgroundColor: theme.card, borderWidth: 1, borderColor: theme.cardBorderStrong }]}
                              onPress={() => handlePause(dl)}
                              accessibilityLabel="Pause download"
                            >
                              <Pause size={13} color={theme.text} fill={theme.text} />
                            </Pressable>
                          ) : null}

                          {dl.status === 'paused' || dl.status === 'failed' ? (
                            <Pressable
                              style={[styles.dlActionBtn, { backgroundColor: theme.accent }]}
                              onPress={() => handleResume(dl)}
                              accessibilityLabel={dl.status === 'paused' ? 'Resume download' : 'Retry download'}
                            >
                              {dl.status === 'paused' ? (
                                <Play size={13} color={theme.accentFg} fill={theme.accentFg} style={{ marginLeft: 1 }} />
                              ) : (
                                <RotateCcw size={13} color={theme.accentFg} />
                              )}
                            </Pressable>
                          ) : null}

                          {dl.status === 'completed' ? (
                            <>
                              <Pressable
                                style={[styles.dlActionBtn, { backgroundColor: theme.accent }]}
                                onPress={() => handlePlayDownload(dl)}
                                accessibilityLabel="Play offline"
                              >
                                <Play size={13} color={theme.accentFg} fill={theme.accentFg} style={{ marginLeft: 1 }} />
                              </Pressable>
                              {Platform.OS === 'web' ? (
                                <Pressable
                                  style={[styles.dlActionBtn, { backgroundColor: theme.emeraldSoft, borderWidth: 1, borderColor: 'rgba(34,211,124,0.35)' }]}
                                  onPress={() => triggerWebFileSave(dl)}
                                  accessibilityLabel="Save MP4 file"
                                >
                                  <Download size={13} color={theme.emerald} />
                                </Pressable>
                              ) : null}
                            </>
                          ) : null}

                          <Pressable
                            style={[styles.dlActionBtn, { backgroundColor: theme.dangerSoft }]}
                            onPress={() => handleDeleteDownload(dl)}
                            accessibilityLabel="Delete download"
                          >
                            <Trash2 size={13} color={theme.danger} />
                          </Pressable>
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}
            </View>
          )}
        </View>
      </ScrollView>

      {/* 1DM URL Grabber Modal */}
      <Modal
        visible={grabberOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setGrabberOpen(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setGrabberOpen(false)}>
          <Pressable
            style={[styles.confirmCard, { maxWidth: 420, backgroundColor: theme.bgElevated, borderColor: theme.cardBorderStrong }]}
            onPress={(e) => e.stopPropagation?.()}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={[styles.confirmTitle, { color: theme.text }]}>1DM URL Grabber</Text>
              <Pressable onPress={() => setGrabberOpen(false)}>
                <X size={18} color={theme.textMuted} />
              </Pressable>
            </View>
            <Text style={[styles.confirmDesc, { color: theme.textMuted }]}>
              Paste any direct `.m3u8` (HLS), `.mp4`, or `.mkv` stream URL.
            </Text>
            <TextInput
              style={[styles.grabInput, { backgroundColor: theme.card, borderColor: theme.cardBorderStrong, color: theme.text }]}
              value={grabUrl}
              onChangeText={(v) => {
                setGrabUrl(v);
                setGrabError(null);
              }}
              placeholder="https://.../master.m3u8 or video.mp4"
              placeholderTextColor={theme.textSubtle}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <TextInput
              style={[styles.grabInput, { backgroundColor: theme.card, borderColor: theme.cardBorder, color: theme.text }]}
              value={grabTitle}
              onChangeText={setGrabTitle}
              placeholder="File Title (optional)"
              placeholderTextColor={theme.textSubtle}
            />
            <TextInput
              style={[styles.grabInput, { backgroundColor: theme.card, borderColor: theme.cardBorder, color: theme.text }]}
              value={grabReferer}
              onChangeText={setGrabReferer}
              placeholder="Referer header (optional, e.g. https://megaplay.buzz/)"
              placeholderTextColor={theme.textSubtle}
              autoCapitalize="none"
              autoCorrect={false}
            />
            {grabError ? (
              <Text style={{ color: theme.danger, fontSize: 12, fontWeight: '600' }}>{grabError}</Text>
            ) : null}
            <View style={styles.confirmBtns}>
              <Pressable
                style={[styles.confirmCancel, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}
                onPress={() => setGrabberOpen(false)}
              >
                <Text style={[styles.confirmCancelText, { color: theme.text }]}>Cancel</Text>
              </Pressable>
              <Pressable
                style={[styles.confirmDelete, { backgroundColor: theme.emerald }]}
                onPress={handleStartGrabUrl}
              >
                <Text style={[styles.confirmDeleteText, { color: '#051B11' }]}>
                  Start ({downloadThreads}T)
                </Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={confirmClearOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setConfirmClearOpen(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setConfirmClearOpen(false)}>
          <Pressable
            style={[styles.confirmCard, { backgroundColor: theme.bgElevated, borderColor: theme.cardBorderStrong }]}
            onPress={(e) => e.stopPropagation?.()}
          >
            <Text style={[styles.confirmTitle, { color: theme.text }]}>Clear watch history?</Text>
            <Text style={[styles.confirmDesc, { color: theme.textMuted }]}>
              Removes all {continueWatching.length} Continue Watching entries. Your Watchlist &amp; Downloads stay safe.
            </Text>
            <View style={styles.confirmBtns}>
              <Pressable
                style={[styles.confirmCancel, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}
                onPress={() => setConfirmClearOpen(false)}
              >
                <Text style={[styles.confirmCancelText, { color: theme.text }]}>Cancel</Text>
              </Pressable>
              <Pressable
                style={[styles.confirmDelete, { backgroundColor: theme.danger }]}
                onPress={() => {
                  clearHistory();
                  setConfirmClearOpen(false);
                }}
              >
                <Text style={styles.confirmDeleteText}>Clear All</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  inner: { width: '100%', alignSelf: 'center', paddingHorizontal: 16 },
  stickyHeader: { paddingBottom: 12, borderBottomWidth: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heading: { fontSize: 30, fontWeight: '800', letterSpacing: -0.7 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  iconPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    height: 34,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  iconPillText: { fontSize: 12, fontWeight: '700' },
  statsRail: { gap: 8, paddingBottom: 14 },
  statChip: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  statValue: { fontSize: 15, fontWeight: '800' },
  statLabel: { fontSize: 11.5, fontWeight: '600' },
  tabsWrap: { marginBottom: 14 },
  tabsTrack: {
    flexDirection: 'row',
    borderRadius: radius.pill,
    borderWidth: 1,
    padding: 4,
    gap: 3,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    borderRadius: radius.pill,
  },
  tabText: { fontSize: 12.5, fontWeight: '700' },
  filterRow: { gap: 7, paddingBottom: 16 },
  filterChip: { paddingHorizontal: 13, paddingVertical: 6.5, borderRadius: radius.pill, borderWidth: 1 },
  filterText: { fontSize: 12, fontWeight: '700' },
  gridWrap: { flexDirection: 'row', flexWrap: 'wrap' },
  cwGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  posterSlot: { position: 'relative', marginBottom: 18 },
  editRemoveBtn: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#000',
  },
  emptyCard: {
    marginTop: 10,
    padding: 32,
    borderRadius: radius.xl,
    borderWidth: 1,
    alignItems: 'center',
    gap: 10,
  },
  emptyIcon: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { fontSize: 17, fontWeight: '800' },
  emptyDesc: { fontSize: 13, textAlign: 'center', maxWidth: 340, lineHeight: 19 },
  ctaBtn: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderRadius: radius.pill,
  },
  ctaText: { fontSize: 13.5, fontWeight: '800' },
  engineBar: {
    padding: 13,
    borderRadius: 16,
    borderWidth: 1,
    gap: 10,
  },
  engineTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  zapBadge: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  engineTitle: { fontSize: 14, fontWeight: '800' },
  threadsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  threadsLabel: { fontSize: 12, fontWeight: '700' },
  threadChip: {
    paddingHorizontal: 11,
    paddingVertical: 4.5,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  threadChipText: { fontSize: 11.5, fontWeight: '800' },
  dlCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 11,
    borderRadius: 16,
    borderWidth: 1,
  },
  dlThumb: {
    width: 56,
    height: 82,
    borderRadius: 9,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  fillImg: { width: '100%', height: '100%' },
  dlTitle: { fontSize: 14, fontWeight: '700' },
  dlSub: { fontSize: 11.5, fontWeight: '500' },
  dlTelemetry: { fontSize: 11, fontWeight: '700' },
  dlMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 1 },
  dlBadge: { paddingHorizontal: 6, paddingVertical: 1.5, borderRadius: 5, borderWidth: 1 },
  dlBadgeText: { fontSize: 9.5, fontWeight: '800' },
  dlProgRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 },
  dlProgTrack: { flex: 1, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.12)', overflow: 'hidden' },
  dlProgFill: { height: '100%', borderRadius: 2 },
  dlPct: { fontSize: 10.5, fontWeight: '800', width: 34, textAlign: 'right' },
  dlActions: { flexDirection: 'column', gap: 6 },
  dlActionBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grabInput: {
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 12.5,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.74)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  confirmCard: {
    width: '100%',
    maxWidth: 360,
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: 20,
    gap: 10,
  },
  confirmTitle: { fontSize: 17.5, fontWeight: '800' },
  confirmDesc: { fontSize: 13, lineHeight: 19 },
  confirmBtns: { flexDirection: 'row', justifyContent: 'flex-end', gap: 9, marginTop: 8 },
  confirmCancel: { paddingHorizontal: 18, paddingVertical: 10, borderRadius: radius.pill, borderWidth: 1 },
  confirmCancelText: { fontSize: 13, fontWeight: '700' },
  confirmDelete: { paddingHorizontal: 18, paddingVertical: 10, borderRadius: radius.pill },
  confirmDeleteText: { color: '#FFF', fontSize: 13, fontWeight: '800' },
});
