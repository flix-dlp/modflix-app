import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ArrowLeft,
  Captions,
  Check,
  FastForward,
  Gauge,
  Headphones,
  ListVideo,
  Lock,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Scan,
  Server,
  SkipForward,
  Unlock,
  Volume2,
  VolumeX,
} from 'lucide-react-native';
import { ScrimGradient } from '@/components/ScrimGradient';
import type { PluginStream } from '@/plugins/types';
import { qualityColor, radius, useTheme } from '@/theme';
import type { PlayerMediaInfo, PlayerTrack, VideoResizeMode } from './types';
import { formatTrackChipLabel, formatTrackDisplay } from './trackLabels';

function formatTime(sec: number): string {
  if (!isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export interface SkipSegment {
  title?: string;
  from: number;
  to: number;
}

interface PlayerControlsProps {
  visible: boolean;
  locked: boolean;
  title: string;
  subtitle?: string;
  isPlaying: boolean;
  isBuffering: boolean;
  position: number;
  duration: number;
  bufferedPosition: number;
  speed: number;
  volume?: number;
  muted: boolean;
  resizeMode: VideoResizeMode;
  subtitleDelay: number;
  isFullscreen?: boolean;
  hasEpisodes?: boolean;
  sourceCount?: number;
  availableStreams?: PluginStream[];
  activeStreamLink?: string;
  activeStreamTag?: string;
  nextEpisodeLabel?: string | null;
  showNextPrompt?: boolean;
  nextLoading?: boolean;
  activeSkip?: SkipSegment | null;
  toastMessage?: string | null;
  mediaInfo: PlayerMediaInfo | null;
  tracks: PlayerTrack[];
  onToggleVisible: () => void;
  onToggleLock: () => void;
  onUserActivity?: () => void;
  onModalVisibilityChange?: (open: boolean) => void;
  onBack: () => void;
  onTogglePlay: () => void;
  onSeekBy: (delta: number) => void;
  onSeekTo: (sec: number) => void;
  onSkipSegment?: (seg: SkipSegment) => void;
  onNextEpisode?: () => void;
  onOpenEpisodes?: () => void;
  onCycleResizeMode?: () => void;
  onSelectSpeed: (rate: number) => void;
  onChangeVolume?: (vol: number) => void;
  onToggleMute: () => void;
  onToggleFullscreen?: () => void;
  onOpenServers: () => void;
  onSwitchStream?: (stream: PluginStream) => void;
  onSelectAudioTrack: (id: number) => void;
  onSelectSubtitleTrack: (id: number | null) => void;
  onAdjustSubtitleDelay: (delta: number) => void;
  onResetSubtitleDelay?: () => void;
  onOpenTrackMenu: () => void;
}

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

const RESIZE_LABELS: Record<VideoResizeMode, string> = {
  contain: 'Fit',
  cover: 'Zoom',
  fill: 'Fill',
};

export function PlayerControls(props: PlayerControlsProps) {
  const {
    visible,
    locked,
    title,
    subtitle,
    isPlaying,
    isBuffering,
    position,
    duration,
    bufferedPosition,
    speed,
    volume = 100,
    muted,
    resizeMode,
    subtitleDelay,
    isFullscreen = false,
    hasEpisodes = false,
    sourceCount = 0,
    availableStreams = [],
    activeStreamLink,
    activeStreamTag,
    nextEpisodeLabel,
    showNextPrompt = false,
    nextLoading = false,
    activeSkip,
    toastMessage,
    mediaInfo,
    tracks,
    onToggleVisible,
    onToggleLock,
    onUserActivity,
    onModalVisibilityChange,
    onBack,
    onTogglePlay,
    onSeekBy,
    onSeekTo,
    onSkipSegment,
    onNextEpisode,
    onOpenEpisodes,
    onCycleResizeMode,
    onSelectSpeed,
    onChangeVolume,
    onToggleMute,
    onToggleFullscreen,
    onOpenServers,
    onSwitchStream,
    onSelectAudioTrack,
    onSelectSubtitleTrack,
    onAdjustSubtitleDelay,
    onResetSubtitleDelay,
    onOpenTrackMenu,
  } = props;

  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width: screenW } = useWindowDimensions();

  const [barWidth, setBarWidth] = useState(1);
  const [scrubbing, setScrubbing] = useState(false);
  const [scrubRatio, setScrubRatio] = useState<number | null>(null);
  const [showRemaining, setShowRemaining] = useState(false);
  const [showTracksModal, setShowTracksModal] = useState(false);
  const [tracksTab, setTracksTab] = useState<'audio' | 'sub'>('audio');
  const [showSpeedModal, setShowSpeedModal] = useState(false);
  const [lockReveal, setLockReveal] = useState(false);
  const [seekRipple, setSeekRipple] = useState<{ side: 'left' | 'right'; sec: number } | null>(null);

  const trackPageXRef = useRef(0);
  const lastTapRef = useRef<{ time: number; side: 'left' | 'center' | 'right' }>({
    time: 0,
    side: 'center',
  });
  const singleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rippleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
      if (rippleTimerRef.current) clearTimeout(rippleTimerRef.current);
      if (lockTimerRef.current) clearTimeout(lockTimerRef.current);
    };
  }, []);

  const effectivePosition =
    scrubbing && scrubRatio !== null && duration > 0 ? scrubRatio * duration : position;
  const progressRatio =
    scrubbing && scrubRatio !== null
      ? scrubRatio
      : duration > 0
        ? Math.max(0, Math.min(1, position / duration))
        : 0;
  const bufferedRatio =
    duration > 0 ? Math.max(0, Math.min(1, bufferedPosition / duration)) : 0;

  const audioTracks = useMemo(() => tracks.filter((t) => t.type === 'audio'), [tracks]);
  const subTracks = useMemo(() => tracks.filter((t) => t.type === 'sub'), [tracks]);
  const activeAudioTrack = useMemo(
    () => audioTracks.find((t) => t.selected) || audioTracks[0] || null,
    [audioTracks]
  );
  const activeSubTrack = useMemo(
    () => subTracks.find((t) => t.selected) || null,
    [subTracks]
  );

  const openTracksSheet = (tab: 'audio' | 'sub') => {
    setTracksTab(tab);
    onOpenTrackMenu();
    setTracksOpen(true);
  };

  const activeAudioLabel = activeAudioTrack
    ? formatTrackChipLabel(activeAudioTrack, 'Audio')
    : '';
  const isGenericAudioLabel =
    !activeAudioLabel || /^(audio\s*\d+|und|unk|unknown|default)$/i.test(activeAudioLabel);
  const audioChipLabel =
    audioTracks.length > 1 && !isGenericAudioLabel
      ? activeAudioLabel
      : activeStreamTag && activeStreamTag.trim()
        ? activeStreamTag.length > 12
          ? `${activeStreamTag.slice(0, 11)}…`
          : activeStreamTag
        : !isGenericAudioLabel
          ? activeAudioLabel
          : availableStreams.length > 1
            ? `Audio (${availableStreams.length})`
            : 'Audio';

  const setTracksOpen = (open: boolean) => {
    setShowTracksModal(open);
    onModalVisibilityChange?.(open || showSpeedModal);
  };

  const setSpeedOpen = (open: boolean) => {
    setShowSpeedModal(open);
    onModalVisibilityChange?.(open || showTracksModal);
  };

  const ratioFromTouch = (locationX: number, pageX?: number) => {
    const rawX =
      typeof pageX === 'number' && trackPageXRef.current > 0
        ? pageX - trackPageXRef.current
        : locationX;
    return Math.max(0, Math.min(1, rawX / Math.max(1, barWidth)));
  };

  const revealLockChip = () => {
    setLockReveal(true);
    if (lockTimerRef.current) clearTimeout(lockTimerRef.current);
    lockTimerRef.current = setTimeout(() => setLockReveal(false), 2600);
  };

  // Handles single-tap HUD toggle AND double-tap left/right ±10s seek!
  const handleSurfacePress = (e: any) => {
    if (locked) {
      revealLockChip();
      return;
    }

    const x = e.nativeEvent?.locationX ?? screenW / 2;
    const ratio = screenW > 0 ? x / screenW : 0.5;
    const side: 'left' | 'center' | 'right' =
      ratio < 0.36 ? 'left' : ratio > 0.64 ? 'right' : 'center';
    const now = Date.now();
    const prev = lastTapRef.current;

    if (side !== 'center' && prev.side === side && now - prev.time < 280) {
      if (singleTapTimerRef.current) {
        clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      lastTapRef.current = { time: now, side };
      const delta = side === 'left' ? -10 : 10;
      onSeekBy(delta);
      setSeekRipple((curr) => ({
        side,
        sec: curr && curr.side === side ? curr.sec + 10 : 10,
      }));
      if (rippleTimerRef.current) clearTimeout(rippleTimerRef.current);
      rippleTimerRef.current = setTimeout(() => setSeekRipple(null), 700);
      return;
    }

    lastTapRef.current = { time: now, side };
    if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
    singleTapTimerRef.current = setTimeout(() => {
      onToggleVisible();
      singleTapTimerRef.current = null;
    }, side === 'center' ? 0 : 210);
  };

  const rightTimeLabel =
    showRemaining && duration > 0
      ? `-${formatTime(Math.max(0, duration - effectivePosition))}`
      : formatTime(duration);

  const scrubBubbleLeft = Math.max(24, Math.min(barWidth - 24, progressRatio * barWidth));

  return (
    <Pressable style={styles.touchLayer} onPress={handleSurfacePress}>
      {/* Double-tap Seek Ripple Feedback */}
      {seekRipple ? (
        <View
          pointerEvents="none"
          style={[
            styles.rippleBadge,
            seekRipple.side === 'left' ? { left: '12%' } : { right: '12%' },
          ]}
        >
          {seekRipple.side === 'left' ? (
            <RotateCcw size={22} color="#FFF" />
          ) : (
            <RotateCw size={22} color="#FFF" />
          )}
          <Text style={styles.rippleText}>
            {seekRipple.side === 'left' ? `−${seekRipple.sec}s` : `+${seekRipple.sec}s`}
          </Text>
        </View>
      ) : null}

      {/* Minimal center buffering indicator when HUD is hidden */}
      {!visible && !locked && isBuffering ? (
        <View pointerEvents="none" style={styles.centerBuffer}>
          <View style={styles.bufferCircle}>
            <ActivityIndicator size="small" color="#FFF" />
          </View>
        </View>
      ) : null}

      {/* Locked Mode — only subtle Unlock pill on tap */}
      {locked ? (
        lockReveal ? (
          <View style={[styles.lockOverlay, { bottom: Math.max(insets.bottom, 20) + 16 }]}>
            <Pressable
              style={styles.unlockPill}
              onPress={() => {
                setLockReveal(false);
                onToggleLock();
              }}
            >
              <Unlock size={15} color="#000" />
              <Text style={styles.unlockText}>Tap to Unlock</Text>
            </Pressable>
          </View>
        ) : null
      ) : visible ? (
        <View
          style={[
            styles.overlay,
            {
              paddingTop: Math.max(insets.top, 12),
              paddingBottom: Math.max(insets.bottom, 12),
              paddingLeft: Math.max(insets.left, 18),
              paddingRight: Math.max(insets.right, 18),
            },
          ]}
        >
          {/* Top Gradient Scrim */}
          <View style={styles.topScrim} pointerEvents="none">
            <ScrimGradient
              colors={['rgba(0,0,0,0.88)', 'rgba(0,0,0,0.36)', 'rgba(0,0,0,0)']}
              offsets={[0, 0.56, 1]}
            />
          </View>

          {/* Bottom Gradient Scrim */}
          <View style={styles.bottomScrim} pointerEvents="none">
            <ScrimGradient
              colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.5)', 'rgba(0,0,0,0.92)']}
              offsets={[0, 0.42, 1]}
            />
          </View>

          {/* Top Bar */}
          <View style={styles.topBar}>
            <Pressable
              style={styles.glassIconBtn}
              onPress={onBack}
              accessibilityLabel="Back"
            >
              <ArrowLeft size={20} color="#FFF" />
            </Pressable>

            <View style={styles.titleWrap}>
              <Text style={styles.title} numberOfLines={1}>
                {title}
              </Text>
              {subtitle ? (
                <Text style={styles.subTitle} numberOfLines={1}>
                  {subtitle}
                </Text>
              ) : null}
            </View>

            {mediaInfo?.height || activeStreamTag ? (
              <View style={styles.metaBadge}>
                <Text style={styles.metaBadgeText}>
                  {[
                    mediaInfo?.height ? (mediaInfo.height >= 2160 ? '4K' : `${mediaInfo.height}p`) : null,
                    activeStreamTag ? activeStreamTag.toUpperCase() : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </View>
            ) : null}

            <Pressable
              style={styles.glassIconBtn}
              onPress={() => {
                onUserActivity?.();
                onToggleLock();
              }}
              accessibilityLabel="Lock controls"
            >
              <Lock size={16} color="#FFF" />
            </Pressable>

            <Pressable
              style={styles.glassIconBtn}
              onPress={() => {
                onUserActivity?.();
                onOpenServers();
              }}
              accessibilityLabel="Switch source"
            >
              <Server size={17} color="#FFF" />
              {sourceCount > 1 ? (
                <View style={styles.sourceCountBadge}>
                  <Text style={styles.sourceCountText}>
                    {sourceCount > 99 ? '99+' : sourceCount}
                  </Text>
                </View>
              ) : null}
            </Pressable>
          </View>

          {/* Center Minimal Controls */}
          <View style={styles.centerControls}>
            <Pressable
              style={({ pressed }) => [
                styles.seekBtn,
                pressed && { transform: [{ scale: 0.92 }], backgroundColor: 'rgba(255,255,255,0.16)' },
              ]}
              onPress={() => {
                onUserActivity?.();
                onSeekBy(-10);
              }}
              accessibilityLabel="Rewind 10 seconds"
            >
              <RotateCcw size={22} color="#FFF" />
              <Text style={styles.seekBtnLabel}>10</Text>
            </Pressable>

            <Pressable
              style={({ pressed }) => [
                styles.playBtn,
                pressed && { transform: [{ scale: 0.93 }], backgroundColor: 'rgba(255,255,255,0.2)' },
              ]}
              onPress={() => {
                onUserActivity?.();
                onTogglePlay();
              }}
              accessibilityLabel={isPlaying ? 'Pause' : 'Play'}
            >
              {isBuffering ? (
                <ActivityIndicator size="small" color="#FFF" />
              ) : isPlaying ? (
                <Pause size={30} color="#FFF" fill="#FFF" />
              ) : (
                <Play
                  size={30}
                  color="#FFF"
                  fill="#FFF"
                  style={{ marginLeft: 3 }}
                />
              )}
            </Pressable>

            <Pressable
              style={({ pressed }) => [
                styles.seekBtn,
                pressed && { transform: [{ scale: 0.92 }], backgroundColor: 'rgba(255,255,255,0.16)' },
              ]}
              onPress={() => {
                onUserActivity?.();
                onSeekBy(10);
              }}
              accessibilityLabel="Forward 10 seconds"
            >
              <RotateCw size={22} color="#FFF" />
              <Text style={styles.seekBtnLabel}>10</Text>
            </Pressable>
          </View>

          {/* Bottom Bar */}
          <View style={styles.bottomBar}>
            <View style={styles.timeRow}>
              <Text style={styles.timeText}>{formatTime(effectivePosition)}</Text>
              <Pressable onPress={() => setShowRemaining((v) => !v)} hitSlop={8}>
                <Text style={styles.timeMuted}>{rightTimeLabel}</Text>
              </Pressable>
            </View>

            {/* Draggable Scrub Seekbar + Floating Time Bubble */}
            <View
              style={styles.seekBarHit}
              onLayout={(e) => {
                setBarWidth(Math.max(1, e.nativeEvent.layout.width));
                const target = e.target as any;
                if (target?.measureInWindow) {
                  target.measureInWindow((x: number) => {
                    trackPageXRef.current = x;
                  });
                }
              }}
              onStartShouldSetResponder={() => duration > 0}
              onMoveShouldSetResponder={() => duration > 0}
              onResponderGrant={(e) => {
                onUserActivity?.();
                setScrubbing(true);
                setScrubRatio(ratioFromTouch(e.nativeEvent.locationX, e.nativeEvent.pageX));
              }}
              onResponderMove={(e) => {
                onUserActivity?.();
                setScrubRatio(ratioFromTouch(e.nativeEvent.locationX, e.nativeEvent.pageX));
              }}
              onResponderRelease={(e) => {
                const ratio = ratioFromTouch(e.nativeEvent.locationX, e.nativeEvent.pageX);
                setScrubbing(false);
                setScrubRatio(null);
                if (duration > 0) onSeekTo(ratio * duration);
                onUserActivity?.();
              }}
              onResponderTerminate={() => {
                setScrubbing(false);
                setScrubRatio(null);
              }}
            >
              {scrubbing && duration > 0 ? (
                <View style={[styles.scrubBubble, { left: scrubBubbleLeft }]}>
                  <Text style={styles.scrubBubbleText}>{formatTime(effectivePosition)}</Text>
                </View>
              ) : null}

              <View style={[styles.seekTrack, scrubbing && { height: 6 }]}>
                <View style={[styles.bufferedFill, { width: `${bufferedRatio * 100}%` }]} />
                <View
                  style={[
                    styles.progressFill,
                    { width: `${progressRatio * 100}%`, backgroundColor: theme.accent },
                  ]}
                />
                <View
                  style={[
                    styles.thumb,
                    {
                      left: `${progressRatio * 100}%`,
                      backgroundColor: theme.accent,
                      transform: [{ scale: scrubbing ? 1.35 : 1 }],
                    },
                  ]}
                />
              </View>
            </View>

            {/* Clean frosted bottom action dock */}
            <View
              style={[
                styles.nuvioBar,
                {
                  backgroundColor: 'rgba(12, 12, 18, 0.56)',
                  borderColor: 'rgba(255, 255, 255, 0.12)',
                },
              ]}
            >
              <Pressable
                style={({ pressed }) => [styles.nuvioAction, pressed && { opacity: 0.65 }]}
                onPress={() => {
                  onUserActivity?.();
                  openTracksSheet('audio');
                }}
              >
                <Headphones
                  size={18}
                  color={audioTracks.length > 1 ? theme.emerald : '#FFF'}
                />
                <Text
                  style={[
                    styles.nuvioActionLabel,
                    audioTracks.length > 1 && { color: theme.emerald },
                  ]}
                  numberOfLines={1}
                >
                  {audioChipLabel}
                </Text>
              </Pressable>

              <Pressable
                style={({ pressed }) => [styles.nuvioAction, pressed && { opacity: 0.65 }]}
                onPress={() => {
                  onUserActivity?.();
                  openTracksSheet('sub');
                }}
              >
                <Captions
                  size={19}
                  color={activeSubTrack ? theme.sky : '#FFF'}
                />
                <Text
                  style={[
                    styles.nuvioActionLabel,
                    activeSubTrack && { color: theme.sky },
                  ]}
                  numberOfLines={1}
                >
                  {activeSubTrack
                    ? formatTrackChipLabel(activeSubTrack, 'CC')
                    : subTracks.length > 0
                      ? `CC (${subTracks.length})`
                      : 'CC'}
                </Text>
              </Pressable>

              <Pressable
                style={({ pressed }) => [styles.nuvioAction, pressed && { opacity: 0.65 }]}
                onPress={() => {
                  onUserActivity?.();
                  setSpeedOpen(true);
                }}
              >
                <Gauge size={18} color={speed !== 1 ? theme.accentBright : '#FFF'} />
                <Text
                  style={[
                    styles.nuvioActionLabel,
                    speed !== 1 && { color: theme.accentBright },
                  ]}
                >
                  {speed}x
                </Text>
              </Pressable>

              {onCycleResizeMode ? (
                <Pressable
                  style={({ pressed }) => [styles.nuvioAction, pressed && { opacity: 0.65 }]}
                  onPress={() => {
                    onUserActivity?.();
                    onCycleResizeMode();
                  }}
                >
                  <Scan size={18} color="#FFF" />
                  <Text style={styles.nuvioActionLabel}>{RESIZE_LABELS[resizeMode]}</Text>
                </Pressable>
              ) : null}

              {hasEpisodes && onOpenEpisodes ? (
                <Pressable
                  style={({ pressed }) => [styles.nuvioAction, pressed && { opacity: 0.65 }]}
                  onPress={() => {
                    onUserActivity?.();
                    onOpenEpisodes();
                  }}
                >
                  <ListVideo size={18} color="#FFF" />
                  <Text style={styles.nuvioActionLabel}>Episodes</Text>
                </Pressable>
              ) : null}

              {nextEpisodeLabel && onNextEpisode ? (
                <Pressable
                  style={({ pressed }) => [styles.nuvioAction, pressed && { opacity: 0.65 }]}
                  onPress={() => {
                    onUserActivity?.();
                    onNextEpisode();
                  }}
                  disabled={nextLoading}
                >
                  <SkipForward size={18} color={theme.emerald} fill={theme.emerald} />
                  <Text style={[styles.nuvioActionLabel, { color: theme.emerald }]}>
                    {nextLoading ? 'Loading…' : 'Next'}
                  </Text>
                </Pressable>
              ) : null}

              <View style={styles.nuvioMuteWrap}>
                <Pressable
                  style={({ pressed }) => [styles.nuvioAction, pressed && { opacity: 0.65 }]}
                  onPress={() => {
                    onUserActivity?.();
                    onToggleMute();
                  }}
                >
                  {muted || volume <= 0 ? (
                    <VolumeX size={18} color={theme.danger} />
                  ) : (
                    <Volume2 size={18} color="#FFF" />
                  )}
                  <Text
                    style={[
                      styles.nuvioActionLabel,
                      (muted || volume <= 0) && { color: theme.danger },
                    ]}
                  >
                    {muted || volume <= 0 ? 'Muted' : 'Sound'}
                  </Text>
                </Pressable>
                {Platform.OS === 'web' && onChangeVolume ? (
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={muted ? 0 : volume}
                    onChange={(e: any) => {
                      onUserActivity?.();
                      onChangeVolume(Number(e.target.value));
                    }}
                    style={{
                      width: 64,
                      accentColor: '#FFFFFF',
                      cursor: 'pointer',
                      marginLeft: 2,
                    }}
                  />
                ) : null}
              </View>

              {Platform.OS === 'web' && onToggleFullscreen ? (
                <Pressable
                  style={({ pressed }) => [styles.nuvioAction, pressed && { opacity: 0.65 }]}
                  onPress={() => {
                    onUserActivity?.();
                    onToggleFullscreen();
                  }}
                  accessibilityLabel={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                >
                  {isFullscreen ? (
                    <Minimize2 size={18} color="#FFF" />
                  ) : (
                    <Maximize2 size={18} color="#FFF" />
                  )}
                  <Text style={styles.nuvioActionLabel}>
                    {isFullscreen ? 'Exit' : 'Full'}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        </View>
      ) : null}

      {/* Always-accessible Skip Intro / Outro Pill */}
      {!locked && activeSkip && onSkipSegment ? (
        <Pressable
          style={[
            styles.floatingActionPill,
            {
              right: Math.max(insets.right, 18),
              bottom: visible ? Math.max(insets.bottom, 12) + 116 : Math.max(insets.bottom, 20) + 16,
              backgroundColor: theme.accent,
            },
          ]}
          onPress={() => onSkipSegment(activeSkip)}
        >
          <FastForward size={14} color={theme.accentFg} fill={theme.accentFg} />
          <Text style={[styles.floatingActionText, { color: theme.accentFg }]}>
            Skip {activeSkip.title || 'Intro'}
          </Text>
        </Pressable>
      ) : null}

      {/* Smart Up-Next Episode Prompt near end of episode */}
      {!locked && !activeSkip && showNextPrompt && nextEpisodeLabel && onNextEpisode ? (
        <Pressable
          style={[
            styles.floatingActionPill,
            {
              right: Math.max(insets.right, 18),
              bottom: visible ? Math.max(insets.bottom, 12) + 116 : Math.max(insets.bottom, 20) + 16,
              backgroundColor: theme.accent,
            },
          ]}
          onPress={onNextEpisode}
          disabled={nextLoading}
        >
          {nextLoading ? (
            <ActivityIndicator size="small" color={theme.accentFg} />
          ) : (
            <SkipForward size={14} color={theme.accentFg} fill={theme.accentFg} />
          )}
          <Text style={[styles.floatingActionText, { color: theme.accentFg }]} numberOfLines={1}>
            Next: {nextEpisodeLabel}
          </Text>
        </Pressable>
      ) : null}

      {/* Transient Feedback Toast (Skip / Zoom / Next Ep) */}
      {toastMessage ? (
        <View
          pointerEvents="none"
          style={[styles.toastPill, { top: Math.max(insets.top, 14) + 52 }]}
        >
          <Text style={styles.toastText}>{toastMessage}</Text>
        </View>
      ) : null}

      {/* Speed Bottom Sheet */}
      <Modal
        visible={showSpeedModal}
        transparent
        animationType="slide"
        onRequestClose={() => setSpeedOpen(false)}
      >
        <Pressable style={styles.sheetBackdrop} onPress={() => setSpeedOpen(false)}>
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
            <Text style={[styles.sheetTitle, { color: theme.text }]}>Playback Speed</Text>
            <View style={styles.speedGrid}>
              {SPEEDS.map((r) => {
                const active = speed === r;
                return (
                  <Pressable
                    key={r}
                    style={[
                      styles.speedChip,
                      {
                        backgroundColor: active ? theme.accent : theme.card,
                        borderColor: active ? theme.accent : theme.cardBorder,
                      },
                    ]}
                    onPress={() => {
                      onSelectSpeed(r);
                      setSpeedOpen(false);
                    }}
                  >
                    <Text
                      style={[
                        styles.speedChipText,
                        { color: active ? theme.accentFg : theme.textSecondary },
                      ]}
                    >
                      {r}x
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Audio & Subtitles Bottom Sheet */}
      <Modal
        visible={showTracksModal}
        transparent
        animationType="slide"
        onRequestClose={() => setTracksOpen(false)}
      >
        <Pressable style={styles.sheetBackdrop} onPress={() => setTracksOpen(false)}>
          <Pressable
            style={[
              styles.sheetCard,
              {
                maxHeight: '78%',
                backgroundColor: theme.bgElevated,
                borderColor: theme.cardBorderStrong,
                paddingBottom: Math.max(insets.bottom, 16) + 12,
              },
            ]}
            onPress={(e) => e.stopPropagation?.()}
          >
            <View style={styles.grabHandle} />
            <Text style={[styles.sheetTitle, { color: theme.text }]}>
              {tracksTab === 'audio' ? 'Audio Tracks' : 'Subtitles'}
            </Text>

            {/* Sleek Audio / Subtitles Tab Switcher */}
            <View
              style={[
                styles.trackTabsBar,
                { backgroundColor: theme.card, borderColor: theme.cardBorder },
              ]}
            >
              <Pressable
                style={[
                  styles.trackTabBtn,
                  tracksTab === 'audio' && { backgroundColor: theme.accent },
                ]}
                onPress={() => setTracksTab('audio')}
              >
                <Headphones
                  size={14}
                  color={tracksTab === 'audio' ? theme.accentFg : theme.textMuted}
                />
                <Text
                  style={[
                    styles.trackTabText,
                    { color: tracksTab === 'audio' ? theme.accentFg : theme.textMuted },
                  ]}
                >
                  Audio {audioTracks.length > 0 ? `(${audioTracks.length})` : ''}
                </Text>
              </Pressable>
              <Pressable
                style={[
                  styles.trackTabBtn,
                  tracksTab === 'sub' && { backgroundColor: theme.accent },
                ]}
                onPress={() => setTracksTab('sub')}
              >
                <Captions
                  size={14}
                  color={tracksTab === 'sub' ? theme.accentFg : theme.textMuted}
                />
                <Text
                  style={[
                    styles.trackTabText,
                    { color: tracksTab === 'sub' ? theme.accentFg : theme.textMuted },
                  ]}
                >
                  Subtitles {subTracks.length > 0 ? `(${subTracks.length})` : ''}
                </Text>
              </Pressable>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              {tracksTab === 'audio' ? (
                <>
                  <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
                    EMBEDDED AUDIO
                  </Text>
                  {audioTracks.length === 0 ? (
                    <View
                      style={[
                        styles.infoNoteCard,
                        { backgroundColor: theme.card, borderColor: theme.cardBorder },
                      ]}
                    >
                      <Headphones size={16} color={theme.textMuted} />
                      <Text style={[styles.infoNoteText, { color: theme.textMuted }]}>
                        Is stream me single default audio track hai. Neeche se doosri language / audio stream switch kar sakte ho!
                      </Text>
                    </View>
                  ) : (
                    audioTracks.map((t, idx) => (
                      <Pressable
                        key={`a-${t.id}`}
                        style={[
                          styles.trackItem,
                          {
                            backgroundColor: t.selected ? theme.emeraldSoft : theme.card,
                            borderColor: t.selected
                              ? 'rgba(34,211,124,0.42)'
                              : theme.cardBorder,
                          },
                        ]}
                        onPress={() => {
                          onSelectAudioTrack(t.id);
                          setTracksOpen(false);
                        }}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.trackText, { color: theme.text }]}>
                            {formatTrackDisplay(t, idx)}
                          </Text>
                          <Text style={{ color: theme.textMuted, fontSize: 11, fontWeight: '600', marginTop: 1 }}>
                            {t.lang && !/^(und|unk)$/i.test(t.lang)
                              ? `${t.lang.toUpperCase()} · Embedded Audio`
                              : 'Embedded Audio Track'}
                          </Text>
                        </View>
                        {t.selected ? (
                          <Check size={17} color={theme.emerald} strokeWidth={2.8} />
                        ) : null}
                      </Pressable>
                    ))
                  )}

                  {availableStreams.length > 1 && onSwitchStream ? (
                    <>
                      <Text style={[styles.sectionLabel, { color: theme.textMuted, marginTop: 14 }]}>
                        SWITCH AUDIO / STREAM ({availableStreams.length})
                      </Text>
                      {availableStreams.map((s, idx) => {
                        const isActive = s.link === activeStreamLink;
                        const qc = qualityColor(s.quality);
                        return (
                          <Pressable
                            key={`st-${s.providerId}-${idx}`}
                            style={[
                              styles.trackItem,
                              {
                                backgroundColor: isActive ? theme.accentSoft : theme.card,
                                borderColor: isActive ? theme.accentBorder : theme.cardBorder,
                              },
                            ]}
                            onPress={() => {
                              onSwitchStream(s);
                              setTracksOpen(false);
                            }}
                          >
                            <View
                              style={[
                                styles.miniQualityBadge,
                                { backgroundColor: qc.bg, borderColor: qc.border },
                              ]}
                            >
                              <Text style={[styles.miniQualityText, { color: qc.fg }]}>
                                {(s.quality || 'AUTO').toUpperCase()}
                              </Text>
                            </View>
                            <View style={{ flex: 1, marginLeft: 10 }}>
                              <Text style={[styles.trackText, { color: theme.text }]} numberOfLines={1}>
                                {s.server}
                              </Text>
                              <Text style={{ color: theme.textMuted, fontSize: 11, fontWeight: '500' }}>
                                {[
                                  s.tag ? s.tag.toUpperCase() : null,
                                  s.type === 'm3u8' ? 'HLS' : s.type.toUpperCase(),
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </Text>
                            </View>
                            {isActive ? (
                              <Check size={16} color={theme.accentBright} strokeWidth={2.8} />
                            ) : null}
                          </Pressable>
                        );
                      })}
                    </>
                  ) : null}
                </>
              ) : (
                <>
                  <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>
                    SUBTITLE TRACKS
                  </Text>
                  <Pressable
                    style={[
                      styles.trackItem,
                      {
                        backgroundColor: !subTracks.some((t) => t.selected)
                          ? theme.accentSoft
                          : theme.card,
                        borderColor: !subTracks.some((t) => t.selected)
                          ? theme.accentBorder
                          : theme.cardBorder,
                      },
                    ]}
                    onPress={() => {
                      onSelectSubtitleTrack(null);
                      setTracksOpen(false);
                    }}
                  >
                    <Text style={[styles.trackText, { color: theme.text }]}>Off</Text>
                    {!subTracks.some((t) => t.selected) ? (
                      <Check size={16} color={theme.accentBright} />
                    ) : null}
                  </Pressable>
                  {subTracks.length === 0 ? (
                    <Text style={[styles.emptyText, { color: theme.textSubtle }]}>
                      No subtitles available for this stream.
                    </Text>
                  ) : (
                    subTracks.map((t, idx) => (
                      <Pressable
                        key={`s-${t.id}`}
                        style={[
                          styles.trackItem,
                          {
                            backgroundColor: t.selected ? theme.skySoft : theme.card,
                            borderColor: t.selected
                              ? 'rgba(56,189,248,0.42)'
                              : theme.cardBorder,
                          },
                        ]}
                        onPress={() => {
                          onSelectSubtitleTrack(t.id);
                          setTracksOpen(false);
                        }}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.trackText, { color: theme.text }]}>
                            {formatTrackDisplay(t, idx)}
                          </Text>
                          <Text style={{ color: theme.textMuted, fontSize: 11, fontWeight: '600', marginTop: 1 }}>
                            {t.external ? 'CC · External / Playlist' : 'CC · Embedded'}
                            {t.lang && !/^(und|unk)$/i.test(t.lang) ? ` · ${t.lang.toUpperCase()}` : ''}
                          </Text>
                        </View>
                        {t.selected ? <Check size={16} color={theme.sky} /> : null}
                      </Pressable>
                    ))
                  )}

                  <View style={[styles.delayRow, { borderTopColor: theme.cardBorder }]}>
                    <Text style={[styles.sectionLabel, { color: theme.textMuted, marginBottom: 0 }]}>
                      SYNC: {subtitleDelay.toFixed(1)}s
                    </Text>
                    <View style={styles.delayBtns}>
                      <Pressable
                        style={[
                          styles.delayBtn,
                          { backgroundColor: theme.card, borderColor: theme.cardBorderStrong },
                        ]}
                        onPress={() => onAdjustSubtitleDelay(-0.5)}
                      >
                        <Text style={[styles.delayBtnText, { color: theme.text }]}>−0.5s</Text>
                      </Pressable>
                      {onResetSubtitleDelay ? (
                        <Pressable
                          style={[
                            styles.delayBtn,
                            { backgroundColor: theme.card, borderColor: theme.cardBorderStrong },
                          ]}
                          onPress={onResetSubtitleDelay}
                        >
                          <Text style={[styles.delayBtnText, { color: theme.textMuted }]}>Reset</Text>
                        </Pressable>
                      ) : null}
                      <Pressable
                        style={[
                          styles.delayBtn,
                          { backgroundColor: theme.card, borderColor: theme.cardBorderStrong },
                        ]}
                        onPress={() => onAdjustSubtitleDelay(0.5)}
                      >
                        <Text style={[styles.delayBtnText, { color: theme.text }]}>+0.5s</Text>
                      </Pressable>
                    </View>
                  </View>
                </>
              )}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  touchLayer: { ...StyleSheet.absoluteFill },
  overlay: { flex: 1, justifyContent: 'space-between' },
  topScrim: { position: 'absolute', top: 0, left: 0, right: 0, height: 112 },
  bottomScrim: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 162 },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  glassIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(12,12,16,0.52)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    ...(Platform.OS === 'web'
      ? ({ backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)', cursor: 'pointer' } as any)
      : null),
  },
  sourceCountBadge: {
    position: 'absolute',
    top: -4,
    right: -5,
    minWidth: 17,
    height: 17,
    borderRadius: 8.5,
    backgroundColor: '#22D37C',
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#000',
  },
  sourceCountText: {
    color: '#051B11',
    fontSize: 9.5,
    fontWeight: '900',
  },
  titleWrap: { flex: 1, marginLeft: 2 },
  title: { color: '#FFF', fontSize: 16.5, fontWeight: '800', letterSpacing: -0.25 },
  subTitle: { color: 'rgba(255,255,255,0.72)', fontSize: 12, marginTop: 1, fontWeight: '500' },
  metaBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  metaBadgeText: { color: '#FFF', fontSize: 10.5, fontWeight: '800', letterSpacing: 0.4 },
  centerControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 44,
  },
  seekBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: 'rgba(12,12,16,0.44)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  seekBtnLabel: { color: '#FFF', fontSize: 9, fontWeight: '800', marginTop: 1 },
  playBtn: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: 'rgba(14,14,20,0.58)',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.42)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.48,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
    ...(Platform.OS === 'web'
      ? ({ backdropFilter: 'blur(18px)', WebkitBackdropFilter: 'blur(18px)', cursor: 'pointer' } as any)
      : null),
  },
  centerBuffer: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bufferCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: 'rgba(0,0,0,0.56)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rippleBadge: {
    position: 'absolute',
    top: '44%',
    width: 78,
    height: 78,
    borderRadius: 39,
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  rippleText: { color: '#FFF', fontSize: 12, fontWeight: '800' },
  lockOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  unlockPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: 'rgba(255,255,255,0.92)',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: radius.pill,
  },
  unlockText: { color: '#000', fontSize: 13, fontWeight: '800' },
  bottomBar: { gap: 5 },
  timeRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  timeText: { color: '#FFF', fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  timeMuted: {
    color: 'rgba(255,255,255,0.72)',
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  seekBarHit: { paddingVertical: 12, position: 'relative' },
  scrubBubble: {
    position: 'absolute',
    top: -22,
    marginLeft: -24,
    width: 48,
    alignItems: 'center',
    backgroundColor: '#FFF',
    borderRadius: 6,
    paddingVertical: 2,
  },
  scrubBubbleText: { color: '#000', fontSize: 10.5, fontWeight: '800' },
  seekTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.24)',
    justifyContent: 'center',
  },
  bufferedFill: {
    position: 'absolute',
    left: 0,
    height: '100%',
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.42)',
  },
  progressFill: {
    position: 'absolute',
    left: 0,
    height: '100%',
    borderRadius: 2,
  },
  thumb: {
    position: 'absolute',
    width: 14,
    height: 14,
    borderRadius: 7,
    marginLeft: -7,
  },
  nuvioBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: radius.pill,
    borderWidth: 1,
    gap: 4,
    ...(Platform.OS === 'web'
      ? ({ backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)' } as any)
      : null),
  },
  nuvioAction: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    minWidth: 52,
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  nuvioActionLabel: {
    color: 'rgba(255,255,255,0.88)',
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
  nuvioMuteWrap: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 2,
  },
  chipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    height: 36,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(18,18,24,0.68)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    ...(Platform.OS === 'web'
      ? ({ backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)', cursor: 'pointer' } as any)
      : null),
  },
  volumeGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 36,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(18,18,24,0.68)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    ...(Platform.OS === 'web'
      ? ({ backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)' } as any)
      : null),
  },
  volumeIconBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trackTabsBar: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: radius.pill,
    borderWidth: 1,
    gap: 4,
    marginBottom: 14,
  },
  trackTabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: radius.pill,
  },
  trackTabText: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  infoNoteCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: radius.lg,
    borderWidth: 1,
    marginBottom: 8,
  },
  infoNoteText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '500',
  },
  miniQualityBadge: {
    minWidth: 48,
    paddingHorizontal: 6,
    paddingVertical: 5,
    borderRadius: 7,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniQualityText: {
    fontSize: 9.5,
    fontWeight: '900',
  },
  chipBtnHighlight: {
    backgroundColor: '#FFFFFF',
    borderColor: '#FFFFFF',
  },
  chipText: { color: '#FFF', fontSize: 12, fontWeight: '700' },
  floatingActionPill: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    maxWidth: 240,
    paddingHorizontal: 17,
    paddingVertical: 10,
    borderRadius: radius.pill,
    shadowColor: '#000',
    shadowOpacity: 0.45,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 4 },
  },
  floatingActionText: { fontSize: 13, fontWeight: '800' },
  toastPill: {
    position: 'absolute',
    alignSelf: 'center',
    backgroundColor: 'rgba(18,18,24,0.84)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    paddingHorizontal: 14,
    paddingVertical: 6.5,
    borderRadius: radius.pill,
  },
  toastText: { color: '#FFF', fontSize: 12, fontWeight: '700' },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.72)',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  sheetCard: {
    width: '100%',
    maxWidth: 540,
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
  sheetTitle: { fontSize: 18, fontWeight: '800', marginBottom: 14, letterSpacing: -0.2 },
  sectionLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.7,
    marginBottom: 8,
  },
  emptyText: { fontSize: 13, marginBottom: 8 },
  speedGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  speedChip: {
    flexBasis: '30%' as any,
    flexGrow: 1,
    alignItems: 'center',
    paddingVertical: 12,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  speedChipText: { fontWeight: '800', fontSize: 13.5 },
  trackItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: radius.lg,
    borderWidth: 1,
    marginBottom: 7,
  },
  trackText: { fontSize: 13.5, fontWeight: '700', flex: 1 },
  delayRow: {
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  delayBtns: { flexDirection: 'row', gap: 6 },
  delayBtn: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: radius.sm,
    borderWidth: 1,
  },
  delayBtnText: { fontSize: 12, fontWeight: '700' },
});
