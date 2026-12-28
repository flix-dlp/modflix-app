import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { StyleSheet, View } from 'react-native';
import { ExpoMpvView } from 'expo-mpv';
import type { ExpoMpvViewRef } from 'expo-mpv';
import type {
  PlayerMediaInfo,
  PlayerTrack,
  UnifiedPlayerProps,
  UnifiedPlayerRef,
  VideoResizeMode,
} from './types';

function splitMpvHeaders(headers?: Record<string, string>) {
  let userAgent = '';
  let referrer = '';
  const extra: string[] = [];

  if (headers) {
    for (const [rawKey, rawVal] of Object.entries(headers)) {
      if (rawVal === undefined || rawVal === null) continue;
      const key = rawKey.trim();
      const val = String(rawVal).replace(/[\r\n]+/g, ' ').trim();
      const lower = key.toLowerCase();
      if (lower === 'user-agent') userAgent = val;
      else if (lower === 'referer' || lower === 'referrer') referrer = val;
      else if (key && val) {
        // libmpv splits `http-header-fields` on commas; replace inner commas with semicolons or spaces only where safe
        extra.push(`${key}: ${val.replace(/,/g, ';')}`);
      }
    }
  }

  return { userAgent, referrer, extra };
}

/**
 * Native Android / iOS player backed by `libmpv` (`expo-mpv`).
 * Supports MKV, MP4, HLS, DASH, multi-audio tracks, ASS/SRT/VTT subtitles,
 * hardware decode (`mediacodec`), and custom HTTP headers via mpv properties.
 */
export const VideoPlayer = forwardRef<UnifiedPlayerRef, UnifiedPlayerProps>(
  function VideoPlayerNative(props, ref) {
    const {
      url,
      headers,
      subtitles = [],
      startPosition = 0,
      paused = false,
      speed = 1,
      volume = 100,
      muted = false,
      resizeMode = 'contain',
      hwdec = 'auto',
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

    const mpvRef = useRef<ExpoMpvViewRef>(null);
    const [configuredSource, setConfiguredSource] = useState<string | undefined>(undefined);
    const addedSubsForRef = useRef<string>('');

    // Apply HTTP headers & cache options to libmpv BEFORE assigning `source`
    // so the very first manifest/video request includes required headers (e.g., Castle okhttp/4.9.0).
    const headersKey = JSON.stringify(headers || {});
    useEffect(() => {
      let cancelled = false;
      setConfiguredSource(undefined);

      (async () => {
        const player = mpvRef.current;
        if (player) {
          const { userAgent, referrer, extra } = splitMpvHeaders(headers);
          if (userAgent) {
            await player.setPropertyString('user-agent', userAgent).catch(() => {});
          }
          await player.setPropertyString('referrer', referrer).catch(() => {});
          await player
            .setPropertyString('http-header-fields', extra.join(','))
            .catch(() => {});
          // Production libmpv streaming & buffering defaults (smooth 4K/MKV/HLS + instant back-seek)
          await player.setPropertyString('ytdl', 'no').catch(() => {});
          await player.setPropertyString('network-timeout', '30').catch(() => {});
          await player.setPropertyString('cache', 'yes').catch(() => {});
          await player.setPropertyString('cache-secs', '60').catch(() => {});
          await player.setPropertyString('demuxer-max-bytes', '134217728').catch(() => {});
          await player.setPropertyString('demuxer-max-back-bytes', '33554432').catch(() => {});
          await player.setPropertyString('demuxer-readahead-secs', '30').catch(() => {});
          await player.setPropertyString('hr-seek', 'yes').catch(() => {});
          await player.setPropertyString('ad-lavc-downmix', 'yes').catch(() => {});
          await player.setPropertyString('sub-auto', 'no').catch(() => {});
          await player.setPropertyString('audio-file-auto', 'no').catch(() => {});
        }
        if (!cancelled) {
          addedSubsForRef.current = '';
          setConfiguredSource(url);
        }
      })();

      return () => {
        cancelled = true;
      };
    }, [url, headersKey]);

    useEffect(() => {
      const player = mpvRef.current;
      if (!player) return;
      if (resizeMode === 'cover') {
        player.setPropertyString('keepaspect', 'yes').catch(() => {});
        player.setPropertyString('panscan', '1').catch(() => {});
      } else if (resizeMode === 'fill') {
        player.setPropertyString('panscan', '0').catch(() => {});
        player.setPropertyString('keepaspect', 'no').catch(() => {});
      } else {
        player.setPropertyString('panscan', '0').catch(() => {});
        player.setPropertyString('keepaspect', 'yes').catch(() => {});
      }
    }, [resizeMode]);

    useImperativeHandle(ref, () => ({
      play: () => {
        mpvRef.current?.play().catch(() => {});
      },
      pause: () => {
        mpvRef.current?.pause().catch(() => {});
      },
      togglePlay: () => {
        mpvRef.current?.togglePlay().catch(() => {});
      },
      seekTo: (seconds) => {
        mpvRef.current?.seekTo(Math.max(0, seconds)).catch(() => {});
      },
      seekBy: (delta) => {
        mpvRef.current?.seekBy(delta).catch(() => {});
      },
      setSpeed: (rate) => {
        mpvRef.current?.setSpeed(rate).catch(() => {});
      },
      setVolume: (vol) => {
        mpvRef.current?.setVolume(Math.max(0, Math.min(100, vol))).catch(() => {});
      },
      setMuted: (m) => {
        mpvRef.current?.setMuted(m).catch(() => {});
      },
      setResizeMode: (mode: VideoResizeMode) => {
        const player = mpvRef.current;
        if (!player) return;
        if (mode === 'cover') {
          player.setPropertyString('keepaspect', 'yes').catch(() => {});
          player.setPropertyString('panscan', '1').catch(() => {});
        } else if (mode === 'fill') {
          player.setPropertyString('panscan', '0').catch(() => {});
          player.setPropertyString('keepaspect', 'no').catch(() => {});
        } else {
          player.setPropertyString('panscan', '0').catch(() => {});
          player.setPropertyString('keepaspect', 'yes').catch(() => {});
        }
      },
      setAudioTrack: (id) => {
        mpvRef.current?.setAudioTrack(id).catch(() => {});
      },
      setSubtitleTrack: (id) => {
        // Passing 0 disables subtitle rendering in mpv.
        mpvRef.current?.setSubtitleTrack(id === null ? 0 : id).catch(() => {});
      },
      addSubtitle: (subUrl, subTitle) => {
        mpvRef.current?.addSubtitle(subUrl, 'select', subTitle).catch(() => {});
      },
      setSubtitleDelay: (seconds) => {
        mpvRef.current?.setSubtitleDelay(seconds).catch(() => {});
      },
      getTrackList: async (): Promise<PlayerTrack[]> => {
        const list = (await mpvRef.current?.getTrackList().catch(() => [])) || [];
        return list.map((t) => ({
          id: t.id,
          type: t.type === 'audio' ? 'audio' : t.type === 'sub' ? 'sub' : 'video',
          title: t.title || `${t.type.toUpperCase()} #${t.id}`,
          lang: t.lang || undefined,
          selected: t.selected,
          external: t.isExternal,
        }));
      },
      getMediaInfo: async (): Promise<PlayerMediaInfo> => {
        const info = await mpvRef.current?.getMediaInfo().catch(() => null);
        return {
          engine: 'libmpv',
          videoCodec: info?.videoCodec || undefined,
          width: info?.width || undefined,
          height: info?.height || undefined,
          fps: info?.fps || undefined,
          hwdecCurrent: info?.hwdecCurrent || 'sw',
        };
      },
      prepareForExit: async () => {
        await mpvRef.current?.prepareForExit().catch(() => {});
      },
    }));

    return (
      <View style={styles.root}>
        <ExpoMpvView
          ref={mpvRef}
          style={styles.video}
          source={configuredSource}
          startPosition={startPosition}
          paused={paused}
          speed={speed}
          volume={volume}
          muted={muted}
          hwdec={hwdec}
          pictureInPictureEnabled
          showNotificationControls={Boolean(title)}
          metadata={title ? { title, artist, artwork } : undefined}
          onPlaybackStateChange={({ nativeEvent }) => {
            onStateChange?.(nativeEvent.state, nativeEvent.isPlaying);
          }}
          onProgress={({ nativeEvent }) => {
            onProgress?.({
              position: nativeEvent.position,
              duration: nativeEvent.duration,
              bufferedPosition: nativeEvent.bufferedPosition,
            });
          }}
          onLoad={({ nativeEvent }) => {
            onLoad?.(nativeEvent.duration, nativeEvent.width, nativeEvent.height);
            // Attach external provider subtitles once media is ready (non-blocking)
            if (configuredSource && addedSubsForRef.current !== configuredSource) {
              addedSubsForRef.current = configuredSource;
              for (const s of subtitles.slice(0, 12)) {
                mpvRef.current
                  ?.addSubtitle(s.url, 'auto', s.name || s.language, s.language)
                  .catch(() => {});
              }
            }
            setTimeout(() => {
              mpvRef.current
                ?.getTrackList()
                .then((list) => {
                  onTracksChange?.(
                    list.map((t) => ({
                      id: t.id,
                      type: t.type === 'audio' ? 'audio' : t.type === 'sub' ? 'sub' : 'video',
                      title: t.title || `${t.type.toUpperCase()} #${t.id}`,
                      lang: t.lang || undefined,
                      selected: t.selected,
                      external: t.isExternal,
                    }))
                  );
                })
                .catch(() => {});
            }, 350);
          }}
          onError={({ nativeEvent }) => {
            onError?.(nativeEvent.error || 'libmpv playback error');
          }}
          onEnd={() => {
            onEnd?.();
          }}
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
