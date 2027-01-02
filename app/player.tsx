import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  FlatList,
  Linking,
  Modal,
  NativeModules,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as ScreenOrientation from 'expo-screen-orientation';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { Captions, Copy, ExternalLink, FastForward, Play, Server, X } from 'lucide-react-native';
import { PlayerControls, type SkipSegment } from '@/components/player/PlayerControls';
import { formatTrackDisplay } from '@/components/player/trackLabels';
import { VideoPlayer } from '@/components/player/VideoPlayer';
import type {
  PlayerMediaInfo,
  PlayerTrack,
  UnifiedPlayerRef,
  VideoResizeMode,
} from '@/components/player/types';
import { fetchPluginStreams, loadManifest } from '@/plugins/vegaEngine';
import type { PluginEpisodeLink, PluginStream } from '@/plugins/types';
import { useAppStore } from '@/store/useAppStore';
import { qualityColor, radius, useTheme } from '@/theme';

const AUTO_HIDE_MS = 3500;
const RESIZE_ORDER: VideoResizeMode[] = ['contain', 'cover', 'fill'];
const RESIZE_TOAST: Record<VideoResizeMode, string> = {
  contain: 'Aspect: Fit',
  cover: 'Aspect: Zoom to Fill',
  fill: 'Aspect: Stretch',
};

function streamRank(s: PluginStream): number {
  const q = (s.quality || '').toUpperCase();
  let score = 0;
  if (q.includes('4K') || q.includes('2160')) score += 400;
  else if (q.includes('1080')) score += 200;
  else if (q.includes('720')) score += 120;
  if (s.subtitles.length > 0) score += 20;
  if (s.isPreview) score -= 500;
  return score;
}

export default function PlayerScreen() {
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const playerRef = useRef<UnifiedPlayerRef>(null);

  const payload = useAppStore((s) => s.activeStreamPayload);
  const playerPrefs = useAppStore((s) => s.playerPrefs);
  const upsertProgress = useAppStore((s) => s.upsertProgress);
  const getEffectiveManifestUrl = useAppStore((s) => s.getEffectiveManifestUrl);

  const [activeStream, setActiveStream] = useState<PluginStream | null>(payload?.stream || null);
  const [availableStreams, setAvailableStreams] = useState<PluginStream[]>(payload?.allStreams || []);
  const [currentEpIdx, setCurrentEpIdx] = useState<number>(
    typeof payload?.currentEpisodeIndex === 'number' ? payload.currentEpisodeIndex : -1
  );
  const [currentEpLabel, setCurrentEpLabel] = useState<string | undefined>(payload?.episodeTitle);

  // Sync cleanly when Player route is re-opened with a new stream (fixes 2nd-play stale state)
  const payloadKeyRef = useRef<string>(
    `${payload?.metaLink || ''}|${payload?.stream?.link || ''}|${payload?.episodeTitle || ''}`
  );
  useEffect(() => {
    const nextKey = `${payload?.metaLink || ''}|${payload?.stream?.link || ''}|${payload?.episodeTitle || ''}`;
    if (payload && nextKey !== payloadKeyRef.current) {
      payloadKeyRef.current = nextKey;
      setActiveStream(payload.stream);
      setAvailableStreams(payload.allStreams || []);
      setCurrentEpIdx(typeof payload.currentEpisodeIndex === 'number' ? payload.currentEpisodeIndex : -1);
      setCurrentEpLabel(payload.episodeTitle);
      setStartPos(payload.startPosition || 0);
      setPosition(payload.startPosition || 0);
      setDuration(0);
      setBufferedPosition(0);
      setEnded(false);
      setIsBuffering(true);
      setErrorMsg(null);
      setTracks([]);
      setControlsVisible(true);
      setActivityTick((n) => n + 1);
    } else if (
      payload?.allStreams &&
      payload.allStreams.length > availableStreams.length &&
      payload.episodeTitle === currentEpLabel
    ) {
      setAvailableStreams(payload.allStreams);
    }
  }, [payload, currentEpLabel, availableStreams.length]);
  const [startPos, setStartPos] = useState<number>(payload?.startPosition || 0);

  const [controlsVisible, setControlsVisible] = useState(true);
  const [locked, setLocked] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isBuffering, setIsBuffering] = useState(true);
  const [ended, setEnded] = useState(false);
  const [position, setPosition] = useState(payload?.startPosition || 0);
  const [duration, setDuration] = useState(0);
  const [bufferedPosition, setBufferedPosition] = useState(0);
  const [speed, setSpeed] = useState(playerPrefs.defaultSpeed || 1);
  const [volume, setVolume] = useState(100);
  const [muted, setMuted] = useState(false);
  const [resizeMode, setResizeMode] = useState<VideoResizeMode>('contain');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [subtitleDelay, setSubtitleDelay] = useState(playerPrefs.subtitleDelay || 0);
  const [tracks, setTracks] = useState<PlayerTrack[]>([]);
  const [mediaInfo, setMediaInfo] = useState<PlayerMediaInfo | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [serverModal, setServerModal] = useState(false);
  const [sourcePluginFilter, setSourcePluginFilter] = useState<string>('all');
  const [episodesModal, setEpisodesModal] = useState(false);
  const [nextLoading, setNextLoading] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [activityTick, setActivityTick] = useState(0);

  const lastSavedRef = useRef(0);
  const autoSkippedRef = useRef<Set<string>>(new Set());
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const episodesList = payload?.episodes || [];
  const nextEpisode: PluginEpisodeLink | null =
    currentEpIdx >= 0 && currentEpIdx + 1 < episodesList.length
      ? episodesList[currentEpIdx + 1]
      : null;

  const showToast = useCallback((text: string) => {
    setToastMessage(text);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMessage(null), 2200);
  }, []);

  const bumpActivity = useCallback(() => {
    setActivityTick((n) => n + 1);
  }, []);

  // Auto-hide controls while playing and no sheet/modal open
  useEffect(() => {
    if (
      !controlsVisible ||
      !isPlaying ||
      isBuffering ||
      modalOpen ||
      serverModal ||
      episodesModal ||
      locked
    ) {
      return;
    }
    const t = setTimeout(() => setControlsVisible(false), AUTO_HIDE_MS);
    return () => clearTimeout(t);
  }, [controlsVisible, isPlaying, isBuffering, modalOpen, serverModal, episodesModal, locked, activityTick]);

  // Native orientation, keep-awake & sticky immersive fullscreen (hide status + nav bars)
  useEffect(() => {
    const applyImmersive = (enabled: boolean) => {
      if (Platform.OS === 'android') {
        try {
          NativeModules.ExternalPlayerModule?.setImmersiveMode?.(enabled)?.catch?.(() => {});
        } catch {}
      }
    };

    if (Platform.OS !== 'web') {
      activateKeepAwakeAsync('modflix-player').catch(() => {});
      ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE).catch(() => {});
      applyImmersive(true);
    }

    const appSub =
      Platform.OS === 'android'
        ? AppState.addEventListener('change', (state) => {
            if (state === 'active') applyImmersive(true);
          })
        : null;

    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      appSub?.remove();
      if (Platform.OS !== 'web') {
        applyImmersive(false);
        deactivateKeepAwake('modflix-player').catch(() => {});
        ScreenOrientation.unlockAsync().catch(() => {});
      }
      playerRef.current?.prepareForExit().catch(() => {});
    };
  }, []);

  // Re-assert immersive fullscreen whenever controls auto-hide on Android
  useEffect(() => {
    if (Platform.OS !== 'android' || controlsVisible) return;
    try {
      NativeModules.ExternalPlayerModule?.setImmersiveMode?.(true)?.catch?.(() => {});
    } catch {}
  }, [controlsVisible]);

  const toggleFullscreen = useCallback(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    try {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      } else {
        document.exitFullscreen?.().catch(() => {});
      }
    } catch {}
  }, []);

  // Web keyboard shortcuts
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined' || typeof window === 'undefined') {
      return;
    }
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    const onKey = (e: KeyboardEvent) => {
      if (e.target && (e.target as HTMLElement).tagName === 'INPUT') return;
      if (e.key === 'Escape') {
        if (serverModal) setServerModal(false);
        if (episodesModal) setEpisodesModal(false);
        return;
      }
      if (locked) return;
      if (e.key === ' ' || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        playerRef.current?.togglePlay();
        setControlsVisible(true);
        bumpActivity();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        playerRef.current?.seekBy(-10);
        setControlsVisible(true);
        bumpActivity();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        playerRef.current?.seekBy(10);
        setControlsVisible(true);
        bumpActivity();
      } else if (e.key.toLowerCase() === 'm') {
        setMuted((v) => !v);
        setControlsVisible(true);
        bumpActivity();
      } else if (e.key.toLowerCase() === 'f') {
        toggleFullscreen();
      }
    };
    document.addEventListener('fullscreenchange', onFs);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('fullscreenchange', onFs);
      window.removeEventListener('keydown', onKey);
    };
  }, [serverModal, episodesModal, locked, bumpActivity, toggleFullscreen]);

  // Reset per-stream auto-skip set on source change
  useEffect(() => {
    autoSkippedRef.current.clear();
  }, [activeStream?.link]);

  // Active Skip Intro/Outro segment
  const activeSkip = useMemo<SkipSegment | null>(() => {
    const list = activeStream?.skip;
    if (!Array.isArray(list) || list.length === 0) return null;
    return (
      list.find(
        (seg) =>
          typeof seg.from === 'number' &&
          typeof seg.to === 'number' &&
          seg.to > seg.from &&
          position >= seg.from &&
          position < seg.to - 1
      ) || null
    );
  }, [activeStream?.skip, position]);

  const handleSkipSegment = useCallback(
    (seg: SkipSegment, isAuto = false) => {
      playerRef.current?.seekTo(seg.to);
      setPosition(seg.to);
      showToast(isAuto ? `Auto-skipped ${seg.title || 'Intro'}` : `Skipped ${seg.title || 'Intro'}`);
      bumpActivity();
    },
    [showToast, bumpActivity]
  );

  useEffect(() => {
    if (!playerPrefs.autoSkipIntro || !activeSkip) return;
    const key = `${activeSkip.from}:${activeSkip.to}`;
    if (autoSkippedRef.current.has(key)) return;
    autoSkippedRef.current.add(key);
    handleSkipSegment(activeSkip, true);
  }, [playerPrefs.autoSkipIntro, activeSkip, handleSkipSegment]);

  // Show floating Up Next prompt near end of episode
  const showNextPrompt = Boolean(
    nextEpisode && (ended || (duration > 90 && (duration - position <= 35 || position / duration >= 0.93)))
  );

  const playEpisodeAtIndex = useCallback(
    async (idx: number) => {
      if (!payload || !episodesList[idx]) return;
      const targetEp = episodesList[idx];
      setEpisodesModal(false);
      setNextLoading(true);
      setErrorMsg(null);
      showToast(`Loading ${targetEp.title}…`);
      try {
        const mUrl = getEffectiveManifestUrl();
        const manifest = await loadManifest(mUrl);
        const ownerProvider = payload.metaProvider || payload.provider;
        const found = manifest.find((p) => p.value === ownerProvider);
        if (!found) throw new Error('Built-in server not found');
        const list = await fetchPluginStreams(mUrl, found, targetEp.link, 'series');
        if (!list.length) {
          setErrorMsg(`No playable streams found for ${targetEp.title}`);
          return;
        }
        const best = [...list].sort((a, b) => streamRank(b) - streamRank(a))[0];
        setAvailableStreams(list);
        setActiveStream(best);
        setCurrentEpIdx(idx);
        setCurrentEpLabel(targetEp.title);
        setStartPos(0);
        setPosition(0);
        setDuration(0);
        setEnded(false);
        setIsBuffering(true);
        setControlsVisible(true);
        bumpActivity();
        showToast(`Playing ${targetEp.title}`);
      } catch (e: any) {
        setErrorMsg(e?.message || `Failed to load ${targetEp.title}`);
      } finally {
        setNextLoading(false);
      }
    },
    [payload, episodesList, getEffectiveManifestUrl, showToast, bumpActivity]
  );

  const handleCycleResizeMode = useCallback(() => {
    setResizeMode((prev) => {
      const next = RESIZE_ORDER[(RESIZE_ORDER.indexOf(prev) + 1) % RESIZE_ORDER.length];
      playerRef.current?.setResizeMode?.(next);
      showToast(RESIZE_TOAST[next]);
      return next;
    });
  }, [showToast]);

  const refreshTracksAndInfo = useCallback(async () => {
    try {
      const [t, m] = await Promise.all([
        playerRef.current?.getTrackList() || Promise.resolve([]),
        playerRef.current?.getMediaInfo() || Promise.resolve(null),
      ]);
      setTracks(t);
      if (m) setMediaInfo(m);
    } catch {}
  }, []);

  const sourcePluginOptions = useMemo(() => {
    const map = new Map<string, { id: string; name: string; count: number }>();
    for (const s of availableStreams) {
      const prev = map.get(s.providerId);
      if (prev) prev.count++;
      else map.set(s.providerId, { id: s.providerId, name: s.providerName, count: 1 });
    }
    return Array.from(map.values());
  }, [availableStreams]);

  const visibleSources = useMemo(
    () =>
      sourcePluginFilter === 'all'
        ? availableStreams
        : availableStreams.filter((s) => s.providerId === sourcePluginFilter),
    [availableStreams, sourcePluginFilter]
  );

  const openInExternalMpv = useCallback(async () => {
    if (!activeStream?.link) return;
    const rawUrl = activeStream.link;
    try {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(rawUrl).catch(() => {});
      }
      if (Platform.OS === 'android') {
        const extMod = NativeModules.ExternalPlayerModule;
        if (extMod && typeof extMod.openVideo === 'function') {
          await extMod.openVideo(
            rawUrl,
            'video/*',
            currentEpLabel ? `${payload?.title || 'ModFlix'} - ${currentEpLabel}` : payload?.title || 'ModFlix',
            activeStream.headers && Object.keys(activeStream.headers).length > 0
              ? activeStream.headers
              : null
          );
          return;
        }
        showToast('No video player found — install VLC, MX Player, or mpv');
      } else {
        await Linking.openURL(`mpv://${rawUrl}`).catch(() => {});
        showToast('Opening in mpv (URL copied)');
      }
    } catch (e: any) {
      showToast(e?.message || 'No video player app found — install VLC, MX Player, or mpv');
    }
  }, [activeStream?.link, activeStream?.headers, currentEpLabel, payload?.title, showToast]);

  const copyStreamUrl = useCallback(async () => {
    if (!activeStream?.link) return;
    try {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(activeStream.link);
        showToast('Direct stream URL copied');
      } else {
        await Share.share({ message: activeStream.link, title: payload?.title || 'Stream URL' });
      }
    } catch {
      showToast('Could not share stream URL');
    }
  }, [activeStream?.link, payload?.title, showToast]);

  const handleBack = async () => {
    await playerRef.current?.prepareForExit().catch(() => {});
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  if (!payload || !activeStream) {
    return (
      <View style={[styles.emptyRoot, { backgroundColor: theme.bg }]}>
        <Text style={[styles.emptyText, { color: theme.textMuted }]}>
          No active stream selected.
        </Text>
        <Pressable
          style={[styles.backPill, { backgroundColor: theme.accent }]}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
        >
          <Text style={[styles.backPillText, { color: theme.accentFg }]}>Back</Text>
        </Pressable>
      </View>
    );
  }

  const label = currentEpLabel || activeStream.server;

  return (
    <View style={styles.root}>
      <StatusBar hidden animated />
      <VideoPlayer
        ref={playerRef}
        url={activeStream.link}
        streamType={activeStream.type}
        headers={activeStream.headers}
        subtitles={activeStream.subtitles}
        startPosition={startPos}
        speed={speed}
        volume={volume}
        muted={muted}
        resizeMode={resizeMode}
        hwdec={playerPrefs.hwdec}
        title={payload.title}
        artist={label}
        artwork={payload.image}
        onLoad={(dur) => {
          setDuration(dur);
          setErrorMsg(null);
          setEnded(false);
          if (playerPrefs.subtitleDelay) {
            playerRef.current?.setSubtitleDelay(playerPrefs.subtitleDelay);
          }
          refreshTracksAndInfo();
          setTimeout(refreshTracksAndInfo, 700);
          setTimeout(refreshTracksAndInfo, 1800);
        }}
        onTracksChange={(nextTracks) => {
          setTracks(nextTracks);
        }}
        onStateChange={(state, playing) => {
          setIsPlaying(playing);
          setIsBuffering(state === 'buffering' || state === 'loading');
          if (state === 'playing') setEnded(false);
        }}
        onEnd={() => {
          setEnded(true);
          setControlsVisible(true);
        }}
        onProgress={(ev) => {
          setPosition(ev.position);
          if (ev.duration > 0) setDuration(ev.duration);
          setBufferedPosition(ev.bufferedPosition);

          const now = Date.now();
          if (ev.position > 5 && now - lastSavedRef.current > 5000) {
            lastSavedRef.current = now;
            const ownerProvider = payload.metaProvider || payload.provider;
            upsertProgress({
              key: `${ownerProvider}:${payload.metaLink}`,
              provider: ownerProvider,
              link: payload.metaLink,
              title: payload.title,
              image: payload.image,
              episodeTitle: currentEpLabel,
              position: ev.position,
              duration: ev.duration || duration,
              updatedAt: now,
            });
          }
        }}
        onError={(msg) => setErrorMsg(msg)}
      />

      <PlayerControls
        visible={controlsVisible}
        locked={locked}
        title={payload.title}
        subtitle={label}
        isPlaying={isPlaying}
        isBuffering={isBuffering}
        position={position}
        duration={duration}
        bufferedPosition={bufferedPosition}
        speed={speed}
        volume={volume}
        muted={muted}
        resizeMode={resizeMode}
        subtitleDelay={subtitleDelay}
        isFullscreen={isFullscreen}
        hasEpisodes={episodesList.length > 1}
        sourceCount={availableStreams.length}
        availableStreams={availableStreams}
        activeStreamLink={activeStream.link}
        activeStreamTag={activeStream.tag}
        nextEpisodeLabel={nextEpisode?.title || null}
        showNextPrompt={showNextPrompt}
        nextLoading={nextLoading}
        activeSkip={activeSkip}
        toastMessage={toastMessage}
        mediaInfo={mediaInfo}
        tracks={tracks}
        onToggleVisible={() => {
          setControlsVisible((v) => !v);
          bumpActivity();
        }}
        onToggleLock={() => {
          setLocked((prev) => {
            const next = !prev;
            showToast(next ? 'Screen Locked' : 'Screen Unlocked');
            if (!next) setControlsVisible(true);
            return next;
          });
        }}
        onUserActivity={bumpActivity}
        onModalVisibilityChange={(open) => setModalOpen(open)}
        onBack={handleBack}
        onTogglePlay={() => playerRef.current?.togglePlay()}
        onSeekBy={(d) => playerRef.current?.seekBy(d)}
        onSeekTo={(sec) => {
          setEnded(false);
          playerRef.current?.seekTo(sec);
        }}
        onSkipSegment={(seg) => handleSkipSegment(seg, false)}
        onNextEpisode={() => {
          if (currentEpIdx >= 0 && currentEpIdx + 1 < episodesList.length) {
            playEpisodeAtIndex(currentEpIdx + 1);
          }
        }}
        onOpenEpisodes={() => setEpisodesModal(true)}
        onCycleResizeMode={handleCycleResizeMode}
        onSelectSpeed={(rate) => {
          setSpeed(rate);
          playerRef.current?.setSpeed(rate);
          showToast(`Speed: ${rate}x`);
        }}
        onChangeVolume={(vol) => {
          const clamped = Math.max(0, Math.min(100, vol));
          const shouldMute = clamped === 0;
          setVolume(clamped);
          setMuted(shouldMute);
          playerRef.current?.setVolume(clamped);
          playerRef.current?.setMuted(shouldMute);
        }}
        onToggleMute={() => {
          setMuted((prev) => {
            const next = !prev;
            playerRef.current?.setMuted(next);
            showToast(next ? 'Muted' : 'Sound On');
            return next;
          });
        }}
        onToggleFullscreen={toggleFullscreen}
        onOpenServers={() => setServerModal(true)}
        onSwitchStream={(s) => {
          const resumeAt = position > 3 ? position : 0;
          setErrorMsg(null);
          setTracks([]);
          setStartPos(resumeAt);
          setIsBuffering(true);
          setActiveStream(s);
          bumpActivity();
          showToast(`Switched: ${s.tag || s.quality || 'Stream'}`);
        }}
        onSelectAudioTrack={(id) => {
          playerRef.current?.setAudioTrack(id);
          const picked = tracks.find((t) => t.type === 'audio' && t.id === id);
          showToast(`Audio: ${picked ? formatTrackDisplay(picked, id - 1) : `#${id}`}`);
          setTimeout(refreshTracksAndInfo, 300);
        }}
        onSelectSubtitleTrack={(id) => {
          playerRef.current?.setSubtitleTrack(id);
          setTimeout(refreshTracksAndInfo, 300);
        }}
        onAdjustSubtitleDelay={(delta) => {
          const next = Number((subtitleDelay + delta).toFixed(1));
          setSubtitleDelay(next);
          playerRef.current?.setSubtitleDelay(next);
        }}
        onResetSubtitleDelay={() => {
          setSubtitleDelay(0);
          playerRef.current?.setSubtitleDelay(0);
        }}
        onOpenTrackMenu={refreshTracksAndInfo}
      />

      {/* Inline error toast with 1-tap Switch Source & Open in mpv */}
      {errorMsg ? (
        <View style={[styles.errToast, { bottom: Math.max(insets.bottom, 16) + 92 }]}>
          <Text style={styles.errText} numberOfLines={2}>
            {errorMsg}
          </Text>
          <Pressable style={styles.errActionBtn} onPress={openInExternalMpv}>
            <ExternalLink size={12} color="#000" />
            <Text style={styles.errActionText}>Player</Text>
          </Pressable>
          {availableStreams.length > 1 ? (
            <Pressable style={styles.errActionBtn} onPress={() => setServerModal(true)}>
              <Server size={12} color="#000" />
              <Text style={styles.errActionText}>Switch</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/* Sources Bottom Sheet */}
      <Modal
        visible={serverModal}
        transparent
        animationType="slide"
        onRequestClose={() => setServerModal(false)}
      >
        <Pressable style={styles.sheetBackdrop} onPress={() => setServerModal(false)}>
          <Pressable
            style={[
              styles.sheetCard,
              {
                backgroundColor: theme.bgElevated,
                borderColor: theme.cardBorderStrong,
                paddingBottom: Math.max(insets.bottom, 16) + 12,
              },
            ]}
            onPress={(e) => e.stopPropagation?.()}
          >
            <View style={styles.grabHandle} />
            <View style={styles.sheetHeader}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.sheetTitle, { color: theme.text }]}>
                  Sources ({availableStreams.length})
                </Text>
                <Text style={[styles.serverMeta, { color: theme.textMuted }]}>
                  {Platform.OS === 'web'
                    ? 'Web preview uses HLS.js · Android APK uses built-in ExoPlayer'
                    : 'Built-in Engine: ExoPlayer (Media3)'}
                </Text>
              </View>
              <Pressable
                style={[styles.closeBtn, { backgroundColor: theme.card }]}
                onPress={() => setServerModal(false)}
              >
                <X size={17} color="#FFF" />
              </Pressable>
            </View>

            {/* Quick External mpv & Copy Stream URL actions */}
            <View style={styles.mpvBar}>
              <Pressable
                style={[
                  styles.mpvBtn,
                  { backgroundColor: theme.accent, flex: 1 },
                ]}
                onPress={() => {
                  setServerModal(false);
                  openInExternalMpv();
                }}
              >
                <ExternalLink size={14} color={theme.accentFg} />
                <Text style={[styles.mpvBtnText, { color: theme.accentFg }]}>
                  External Player
                </Text>
              </Pressable>
              <Pressable
                style={[
                  styles.mpvBtn,
                  {
                    backgroundColor: theme.card,
                    borderWidth: 1,
                    borderColor: theme.cardBorderStrong,
                    paddingHorizontal: 14,
                  },
                ]}
                onPress={copyStreamUrl}
              >
                <Copy size={14} color={theme.text} />
                <Text style={[styles.mpvBtnText, { color: theme.text }]}>Copy URL</Text>
              </Pressable>
            </View>
            {/* Per-Plugin Source Filter Pills */}
            {sourcePluginOptions.length > 1 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 6, paddingBottom: 12 }}
              >
                <Pressable
                  style={[
                    styles.sourceFilterPill,
                    {
                      backgroundColor:
                        sourcePluginFilter === 'all' ? theme.accent : theme.card,
                      borderColor:
                        sourcePluginFilter === 'all' ? theme.accent : theme.cardBorder,
                    },
                  ]}
                  onPress={() => setSourcePluginFilter('all')}
                >
                  <Text
                    style={[
                      styles.sourceFilterText,
                      {
                        color:
                          sourcePluginFilter === 'all'
                            ? theme.accentFg
                            : theme.textSecondary,
                      },
                    ]}
                  >
                    All ({availableStreams.length})
                  </Text>
                </Pressable>
                {sourcePluginOptions.map((opt) => {
                  const selected = sourcePluginFilter === opt.id;
                  return (
                    <Pressable
                      key={opt.id}
                      style={[
                        styles.sourceFilterPill,
                        {
                          backgroundColor: selected ? theme.accentSoft : theme.card,
                          borderColor: selected ? theme.accentBorder : theme.cardBorder,
                        },
                      ]}
                      onPress={() => setSourcePluginFilter(selected ? 'all' : opt.id)}
                    >
                      <Text
                        style={[
                          styles.sourceFilterText,
                          { color: selected ? theme.text : theme.textSecondary },
                        ]}
                      >
                        {opt.name} · {opt.count}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : null}

            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {visibleSources.map((s, idx) => {
                const qc = qualityColor(s.quality);
                const active = s.link === activeStream.link;
                return (
                  <Pressable
                    key={`${s.providerId}-${idx}-${s.link.slice(0, 16)}`}
                    style={[
                      styles.serverItem,
                      {
                        backgroundColor: active ? theme.accentSoft : theme.card,
                        borderColor: active ? theme.accentBorder : theme.cardBorder,
                      },
                    ]}
                    onPress={() => {
                      const resumeAt = position > 3 ? position : 0;
                      setErrorMsg(null);
                      setTracks([]);
                      setStartPos(resumeAt);
                      setIsBuffering(true);
                      setActiveStream(s);
                      setServerModal(false);
                      bumpActivity();
                      showToast(`Switched: ${s.tag || s.quality || 'stream'}`);
                    }}
                  >
                    <View
                      style={[
                        styles.qualityCol,
                        { backgroundColor: qc.bg, borderColor: qc.border },
                      ]}
                    >
                      <Text style={[styles.qText, { color: qc.fg }]}>
                        {(s.quality || 'AUTO').toUpperCase()}
                      </Text>
                      <Text style={[styles.fText, { color: qc.fg }]}>
                        {s.type === 'm3u8' ? 'HLS' : s.type.toUpperCase()}
                      </Text>
                    </View>

                    <View style={{ flex: 1, gap: 5 }}>
                      <Text style={[styles.serverName, { color: theme.text }]} numberOfLines={2}>
                        {s.server}
                      </Text>
                      <View style={styles.serverBadges}>
                        {s.tag ? (
                          <Text style={[styles.serverMeta, { color: theme.textMuted }]}>
                            {s.tag}
                          </Text>
                        ) : null}
                        {/hindi|hin\b/i.test(`${s.server} ${(s.tags || []).join(' ')}`) ? (
                          <View style={[styles.miniChip, { backgroundColor: 'rgba(251,146,60,0.16)' }]}>
                            <Text style={[styles.miniChipText, { color: '#FDBA74' }]}>HINDI</Text>
                          </View>
                        ) : null}
                        {s.subtitles.length > 0 ? (
                          <View style={styles.miniChip}>
                            <Captions size={9.5} color={theme.sky} />
                            <Text style={[styles.miniChipText, { color: theme.sky }]}>
                              {s.subtitles.length} SUB
                            </Text>
                          </View>
                        ) : null}
                        {s.skip && s.skip.length > 0 ? (
                          <View style={[styles.miniChip, { backgroundColor: theme.violetSoft }]}>
                            <FastForward size={9.5} color={theme.violet} />
                            <Text style={[styles.miniChipText, { color: theme.violet }]}>
                              SKIP
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    </View>

                    {active ? (
                      <View style={styles.nowPlayingPill}>
                        <Play size={9.5} color="#051B11" fill="#051B11" />
                        <Text style={styles.nowPlayingPillText}>PLAYING</Text>
                      </View>
                    ) : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {/* In-Player Episodes Drawer Bottom Sheet */}
      <Modal
        visible={episodesModal}
        transparent
        animationType="slide"
        onRequestClose={() => setEpisodesModal(false)}
      >
        <Pressable style={styles.sheetBackdrop} onPress={() => setEpisodesModal(false)}>
          <Pressable
            style={[
              styles.sheetCard,
              {
                backgroundColor: theme.bgElevated,
                borderColor: theme.cardBorderStrong,
                paddingBottom: Math.max(insets.bottom, 16) + 12,
              },
            ]}
            onPress={(e) => e.stopPropagation?.()}
          >
            <View style={styles.grabHandle} />
            <View style={styles.sheetHeader}>
              <Text style={[styles.sheetTitle, { color: theme.text }]}>
                Episodes ({episodesList.length})
              </Text>
              <Pressable
                style={[styles.closeBtn, { backgroundColor: theme.card }]}
                onPress={() => setEpisodesModal(false)}
              >
                <X size={17} color="#FFF" />
              </Pressable>
            </View>
            <FlatList
              data={episodesList}
              keyExtractor={(ep, idx) => `${idx}-${ep.episodeNumber || idx}-${ep.link.slice(0, 12)}`}
              showsVerticalScrollIndicator={false}
              initialNumToRender={16}
              maxToRenderPerBatch={20}
              windowSize={7}
              contentContainerStyle={{ gap: 8, paddingBottom: 8 }}
              renderItem={({ item: ep, index: idx }) => {
                const isCurrent = idx === currentEpIdx;
                return (
                  <Pressable
                    style={[
                      styles.epDrawerRow,
                      {
                        backgroundColor: isCurrent ? theme.accentSoft : theme.card,
                        borderColor: isCurrent ? theme.accentBorder : theme.cardBorder,
                      },
                    ]}
                    onPress={() => playEpisodeAtIndex(idx)}
                  >
                    <View
                      style={[
                        styles.epNumBadge,
                        { backgroundColor: isCurrent ? theme.accent : 'rgba(255,255,255,0.08)' },
                      ]}
                    >
                      <Text
                        style={[
                          styles.epNumText,
                          { color: isCurrent ? theme.accentFg : theme.textSecondary },
                        ]}
                      >
                        {String(ep.episodeNumber || idx + 1).padStart(2, '0')}
                      </Text>
                    </View>
                    <Text style={[styles.epDrawerTitle, { color: theme.text }]} numberOfLines={2}>
                      {ep.title}
                    </Text>
                    {nextLoading && idx === currentEpIdx + 1 ? (
                      <ActivityIndicator size="small" color={theme.accent} />
                    ) : isCurrent ? (
                      <Text style={[styles.nowPlayingTag, { color: theme.accentBright }]}>
                        NOW
                      </Text>
                    ) : null}
                  </Pressable>
                );
              }}
            />
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  emptyRoot: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14 },
  emptyText: { fontSize: 15, fontWeight: '500' },
  backPill: { paddingHorizontal: 22, paddingVertical: 10, borderRadius: radius.pill },
  backPillText: { fontWeight: '800' },
  errToast: {
    position: 'absolute',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(20, 20, 26, 0.94)',
    borderWidth: 1,
    borderColor: 'rgba(244, 63, 94, 0.5)',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: radius.pill,
    maxWidth: '90%',
  },
  errText: { color: '#FDA4AF', fontSize: 12, fontWeight: '700', flexShrink: 1 },
  errActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFF',
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  errActionText: { color: '#000', fontSize: 11.5, fontWeight: '800' },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.72)',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  sheetCard: {
    width: '100%',
    maxWidth: 560,
    maxHeight: '78%',
    borderTopLeftRadius: radius.xxl,
    borderTopRightRadius: radius.xxl,
    borderWidth: 1,
    paddingHorizontal: 18,
    paddingTop: 10,
  },
  grabHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.22)',
    alignSelf: 'center',
    marginBottom: 14,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  sheetTitle: { fontSize: 18, fontWeight: '800', letterSpacing: -0.2 },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  serverItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: radius.lg,
    borderWidth: 1,
  },
  qualityCol: {
    width: 62,
    paddingVertical: 7,
    paddingHorizontal: 4,
    borderRadius: radius.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qText: { fontSize: 10.5, fontWeight: '800' },
  fText: { fontSize: 9, fontWeight: '700', opacity: 0.85 },
  serverName: { fontSize: 13.5, fontWeight: '700' },
  serverBadges: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  serverMeta: { fontSize: 11.5, fontWeight: '500' },
  miniChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: radius.xs,
    backgroundColor: 'rgba(56,189,248,0.14)',
  },
  miniChipText: { fontSize: 9, fontWeight: '800' },
  activeDot: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  epDrawerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 11,
    borderRadius: radius.lg,
    borderWidth: 1,
  },
  epNumBadge: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  epNumText: { fontSize: 12, fontWeight: '800' },
  epDrawerTitle: { flex: 1, fontSize: 13.5, fontWeight: '700' },
  nowPlayingTag: { fontSize: 10, fontWeight: '800', letterSpacing: 0.6 },
  mpvBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  mpvBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    height: 40,
    borderRadius: 12,
  },
  mpvBtnText: { fontSize: 13, fontWeight: '800' },
  sourceFilterPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  sourceFilterText: { fontSize: 11.5, fontWeight: '700' },
  nowPlayingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#22D37C',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  nowPlayingPillText: { color: '#051B11', fontSize: 10, fontWeight: '900', letterSpacing: 0.3 },
});
