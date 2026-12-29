import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { StyleSheet, View } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import type {
  AudioTrack,
  ContentType,
  SubtitleTrack,
  VideoSource,
} from 'expo-video';
import type {
  PlayerMediaInfo,
  PlayerTrack,
  UnifiedPlayerProps,
  UnifiedPlayerRef,
  VideoResizeMode,
} from './types';

function detectContentType(url: string, streamType?: string): ContentType {
  const t = String(streamType || '').toLowerCase();
  const u = String(url || '').toLowerCase();
  if (t.includes('hls') || t.includes('m3u8') || u.includes('.m3u8')) return 'hls';
  if (t.includes('dash') || t.includes('mpd') || u.includes('.mpd')) return 'dash';
  if (t.includes('smooth') || u.includes('.ism')) return 'smoothStreaming';
  return 'auto';
}

function buildVideoSource(
  url: string,
  streamType?: string,
  headers?: Record<string, string>,
  title?: string,
  artist?: string,
  artwork?: string
): VideoSource {
  if (!url) return null;
  const cleanHeaders: Record<string, string> = {};
  if (headers) {
    for (const [k, v] of Object.entries(headers)) {
      if (k && v !== undefined && v !== null) {
        cleanHeaders[k.trim()] = String(v).replace(/[\r\n]+/g, ' ').trim();
      }
    }
  }
  return {
    uri: url,
    contentType: detectContentType(url, streamType),
    headers: Object.keys(cleanHeaders).length > 0 ? cleanHeaders : undefined,
    useCaching: false,
    metadata: title ? { title, artist, artwork } : undefined,
  };
}

/**
 * Native Android / iOS player backed by `expo-video` (AndroidX Media3 / ExoPlayer
 * on Android, AVPlayer on iOS). Uses system MediaCodec hardware decoders for a
 * small APK footprint and smooth HLS/DASH/MP4 playback.
 */
export const VideoPlayer = forwardRef<UnifiedPlayerRef, UnifiedPlayerProps>(
  function VideoPlayerNative(props, ref) {
    const {
      url,
      streamType,
      headers,
      startPosition = 0,
      paused = false,
      speed = 1,
      volume = 100,
      muted = false,
      resizeMode = 'contain',
      title,
      artist,
      artwork,
      onStateChange,
      onProgress,
      onLoad,
      onTracksChange,
      onError,
      onEnd,
    } = props;

    const [activeResizeMode, setActiveResizeMode] = useState<VideoResizeMode>(resizeMode);

    const headersKey = useMemo(() => JSON.stringify(headers || {}), [headers]);
    const sourceKey = `${url}|${streamType || ''}|${headersKey}|${title || ''}|${artist || ''}|${artwork || ''}`;

    const initialSourceRef = useRef<VideoSource>(
      buildVideoSource(url, streamType, headers, title, artist, artwork)
    );
    const loadedSourceKeyRef = useRef<string>(sourceKey);
    const appliedStartPosKeyRef = useRef<string>('');
    const audioMapRef = useRef<Map<number, AudioTrack>>(new Map());
    const subMapRef = useRef<Map<number, SubtitleTrack>>(new Map());
    const prevPausedPropRef = useRef<boolean>(paused);

    // Latest callback refs so event listeners never read stale closures
    const cbRef = useRef({
      onStateChange,
      onProgress,
      onLoad,
      onTracksChange,
      onError,
      onEnd,
      startPosition,
      paused,
    });
    cbRef.current = {
      onStateChange,
      onProgress,
      onLoad,
      onTracksChange,
      onError,
      onEnd,
      startPosition,
      paused,
    };

    const player = useVideoPlayer(initialSourceRef.current, (p) => {
      p.loop = false;
      p.preservesPitch = true;
      p.keepScreenOnWhilePlaying = true;
      p.timeUpdateEventInterval = 0.25;
      p.bufferOptions = {
        preferredForwardBufferDuration: 30,
        minBufferForPlayback: 2,
      };
      p.playbackRate = speed;
      p.volume = Math.max(0, Math.min(1, volume / 100));
      p.muted = muted;
      p.showNowPlayingNotification = Boolean(title);
      if (!paused && url) {
        p.play();
      }
    });

    const collectTracks = useMemo(() => {
      return (): PlayerTrack[] => {
        const audioMap = new Map<number, AudioTrack>();
        const subMap = new Map<number, SubtitleTrack>();
        const out: PlayerTrack[] = [];

        const currentAudio = player.audioTrack;
        (player.availableAudioTracks || []).forEach((t, idx) => {
          const id = idx + 1;
          audioMap.set(id, t);
          const selected = Boolean(
            currentAudio &&
              ((t.id && currentAudio.id && t.id === currentAudio.id) ||
                (!t.id &&
                  t.language === currentAudio.language &&
                  t.label === currentAudio.label))
          );
          out.push({
            id,
            type: 'audio',
            title: t.name || t.label || t.language || `Audio #${id}`,
            lang: t.language || undefined,
            selected,
          });
        });

        const currentSub = player.subtitleTrack;
        (player.availableSubtitleTracks || []).forEach((t, idx) => {
          const id = 1001 + idx;
          subMap.set(id, t);
          const selected = Boolean(
            currentSub &&
              ((t.id && currentSub.id && t.id === currentSub.id) ||
                (!t.id &&
                  t.language === currentSub.language &&
                  t.label === currentSub.label))
          );
          out.push({
            id,
            type: 'sub',
            title: t.name || t.label || t.language || `Subtitle #${idx + 1}`,
            lang: t.language || undefined,
            selected,
          });
        });

        audioMapRef.current = audioMap;
        subMapRef.current = subMap;
        return out;
      };
    }, [player]);

    // Subscribe to Media3 / ExoPlayer events
    useEffect(() => {
      const subs = [
        player.addListener('statusChange', ({ status, error }) => {
          if (status === 'loading') {
            cbRef.current.onStateChange?.('buffering', player.playing);
          } else if (status === 'readyToPlay') {
            cbRef.current.onStateChange?.(
              player.playing ? 'playing' : 'paused',
              player.playing
            );
          } else if (status === 'error') {
            cbRef.current.onError?.(error?.message || 'ExoPlayer playback error');
          } else {
            cbRef.current.onStateChange?.('idle', false);
          }
        }),
        player.addListener('playingChange', ({ isPlaying }) => {
          if (player.status === 'loading') {
            cbRef.current.onStateChange?.('buffering', isPlaying);
          } else {
            cbRef.current.onStateChange?.(isPlaying ? 'playing' : 'paused', isPlaying);
          }
        }),
        player.addListener('timeUpdate', ({ currentTime, bufferedPosition }) => {
          cbRef.current.onProgress?.({
            position: currentTime || 0,
            duration: Number.isFinite(player.duration) ? player.duration : 0,
            bufferedPosition: bufferedPosition >= 0 ? bufferedPosition : 0,
          });
        }),
        player.addListener('sourceLoad', ({ duration, availableVideoTracks }) => {
          const size = player.videoTrack?.size || availableVideoTracks?.[0]?.size;
          const dur = Number.isFinite(duration) ? duration : 0;
          cbRef.current.onLoad?.(dur, size?.width || undefined, size?.height || undefined);
          cbRef.current.onTracksChange?.(collectTracks());

          if (
            appliedStartPosKeyRef.current !== loadedSourceKeyRef.current &&
            cbRef.current.startPosition > 1 &&
            (dur === 0 || cbRef.current.startPosition < dur - 2)
          ) {
            appliedStartPosKeyRef.current = loadedSourceKeyRef.current;
            player.currentTime = cbRef.current.startPosition;
          }
          if (!cbRef.current.paused) {
            player.play();
          }
        }),
        player.addListener('availableAudioTracksChange', () => {
          cbRef.current.onTracksChange?.(collectTracks());
        }),
        player.addListener('availableSubtitleTracksChange', () => {
          cbRef.current.onTracksChange?.(collectTracks());
        }),
        player.addListener('audioTrackChange', () => {
          cbRef.current.onTracksChange?.(collectTracks());
        }),
        player.addListener('subtitleTrackChange', () => {
          cbRef.current.onTracksChange?.(collectTracks());
        }),
        player.addListener('playToEnd', () => {
          cbRef.current.onEnd?.();
        }),
      ];

      return () => {
        for (const sub of subs) sub.remove();
      };
    }, [player, collectTracks]);

    // Replace source smoothly when URL / headers / metadata change
    useEffect(() => {
      if (loadedSourceKeyRef.current === sourceKey) return;
      loadedSourceKeyRef.current = sourceKey;
      appliedStartPosKeyRef.current = '';
      const next = buildVideoSource(url, streamType, headers, title, artist, artwork);
      player.showNowPlayingNotification = Boolean(title);
      cbRef.current.onStateChange?.('loading', false);
      player.replaceAsync(next).catch((err) => {
        cbRef.current.onError?.(err?.message || 'Failed to load stream in ExoPlayer');
      });
    }, [sourceKey, url, streamType, headers, title, artist, artwork, player]);

    useEffect(() => {
      setActiveResizeMode(resizeMode);
    }, [resizeMode]);

    useEffect(() => {
      if (prevPausedPropRef.current === paused) return;
      prevPausedPropRef.current = paused;
      if (paused) player.pause();
      else player.play();
    }, [paused, player]);

    useEffect(() => {
      player.playbackRate = speed;
    }, [speed, player]);

    useEffect(() => {
      player.volume = Math.max(0, Math.min(1, volume / 100));
    }, [volume, player]);

    useEffect(() => {
      player.muted = muted;
    }, [muted, player]);

    useImperativeHandle(ref, () => ({
      play: () => {
        player.play();
      },
      pause: () => {
        player.pause();
      },
      togglePlay: () => {
        if (player.playing) player.pause();
        else player.play();
      },
      seekTo: (seconds) => {
        player.currentTime = Math.max(0, seconds);
      },
      seekBy: (delta) => {
        player.seekBy(delta);
      },
      setSpeed: (rate) => {
        player.playbackRate = rate;
      },
      setVolume: (vol) => {
        player.volume = Math.max(0, Math.min(1, vol / 100));
      },
      setMuted: (m) => {
        player.muted = m;
      },
      setResizeMode: (mode: VideoResizeMode) => {
        setActiveResizeMode(mode);
      },
      setAudioTrack: (id) => {
        const track = audioMapRef.current.get(id) || null;
        if (track) player.audioTrack = track;
      },
      setSubtitleTrack: (id) => {
        if (id === null) {
          player.subtitleTrack = null;
          return;
        }
        const track = subMapRef.current.get(id) || null;
        player.subtitleTrack = track;
      },
      addSubtitle: () => {
        // expo-video (Media3) plays embedded / manifest subtitle tracks;
        // standalone external sideloading is not supported by this engine.
      },
      setSubtitleDelay: () => {
        // Subtitle delay offset is not supported by expo-video (Media3).
      },
      getTrackList: async (): Promise<PlayerTrack[]> => collectTracks(),
      getMediaInfo: async (): Promise<PlayerMediaInfo> => {
        const vt = player.videoTrack;
        return {
          engine: 'exoplayer',
          videoCodec: vt?.mimeType || undefined,
          width: vt?.size?.width || undefined,
          height: vt?.size?.height || undefined,
          fps: vt?.frameRate || undefined,
          hwdecCurrent: 'Media3',
        };
      },
      prepareForExit: async () => {
        try {
          player.pause();
        } catch {}
      },
    }));

    return (
      <View style={styles.root}>
        <VideoView
          style={styles.video}
          player={player}
          nativeControls={false}
          contentFit={activeResizeMode}
          surfaceType="surfaceView"
          allowsPictureInPicture
          startsPictureInPictureAutomatically={false}
          useExoShutter={false}
        />
      </View>
    );
  }
);

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000',
  },
  video: {
    flex: 1,
  },
});
