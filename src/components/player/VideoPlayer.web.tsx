import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Hls from 'hls.js';
import { getStreamPlaybackUrl } from '@/plugins/http';
import { colors } from '@/theme';
import type {
  PlayerMediaInfo,
  PlayerTrack,
  UnifiedPlayerProps,
  UnifiedPlayerRef,
} from './types';

function srtToVtt(srt: string): string {
  const normalized = srt.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (/^WEBVTT/i.test(normalized)) return normalized;
  return (
    'WEBVTT\n\n' +
    normalized.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2')
  );
}

const HLS_SUB_OFFSET = 1000;

/**
 * Localhost Web Player adapter (HTML5 <video> + hls.js).
 * Supports embedded HLS multi-audio tracks (`hls.audioTracks`), embedded HLS subtitles,
 * external SRT/VTT subtitles via dev-proxy, and clean HTML5 playback.
 * Android builds use VideoPlayer.tsx (`expo-video` / Media3 ExoPlayer) instead.
 */
export const VideoPlayer = forwardRef<UnifiedPlayerRef, UnifiedPlayerProps>(
  function VideoPlayerWeb(props, ref) {
    const {
      url,
      streamType,
      headers,
      subtitles = [],
      startPosition = 0,
      paused = false,
      speed = 1,
      volume = 100,
      muted = false,
      resizeMode = 'contain',
      onStateChange,
      onProgress,
      onLoad,
      onTracksChange,
      onError,
      onEnd,
    } = props;

    const videoRef = useRef<HTMLVideoElement | null>(null);
    const hlsRef = useRef<Hls | null>(null);
    const [webSubTracks, setWebSubTracks] = useState<
      { id: number; label: string; lang: string; src: string }[]
    >([]);
    const webSubTracksRef = useRef(webSubTracks);
    webSubTracksRef.current = webSubTracks;
    const [activeSubId, setActiveSubId] = useState<number | null>(null);
    const activeSubIdRef = useRef<number | null>(null);
    activeSubIdRef.current = activeSubId;
    const [unsupportedNotice, setUnsupportedNotice] = useState<string | null>(null);
    const blobUrlsRef = useRef<string[]>([]);

    const isMkv = streamType === 'mkv' || /\.mkv(?:$|[?#])/i.test(url);
    const isHls = streamType === 'm3u8' || /\.m3u8(?:$|[?#])/i.test(url);
    const proxiedUrl = getStreamPlaybackUrl(url, headers, true);

    const buildTrackList = useCallback((): PlayerTrack[] => {
      const out: PlayerTrack[] = [];
      const hls = hlsRef.current;

      // 1. Embedded HLS audio tracks (Net77, Castle, AniFam multi-audio masters)
      if (hls && Array.isArray(hls.audioTracks) && hls.audioTracks.length > 0) {
        const curAudio = hls.audioTrack;
        hls.audioTracks.forEach((t: any, idx: number) => {
          const lang = t.lang ? String(t.lang) : undefined;
          const name = String(t.name || t.lang || `Audio #${idx + 1}`);
          out.push({
            id: idx,
            type: 'audio',
            title: name,
            lang,
            selected: idx === curAudio || (curAudio < 0 && idx === 0),
            external: false,
          });
        });
      } else {
        // Check native HTML5 video.audioTracks (Safari / Chromium experimental flag)
        const v: any = videoRef.current;
        const nativeAudio = v?.audioTracks;
        if (nativeAudio && typeof nativeAudio.length === 'number' && nativeAudio.length > 0) {
          for (let i = 0; i < nativeAudio.length; i++) {
            const tr = nativeAudio[i];
            out.push({
              id: i,
              type: 'audio',
              title: String(tr.label || tr.language || `Audio #${i + 1}`),
              lang: tr.language ? String(tr.language) : undefined,
              selected: Boolean(tr.enabled),
              external: false,
            });
          }
        }
      }

      // 2. Embedded HLS subtitle tracks
      if (hls && Array.isArray(hls.subtitleTracks) && hls.subtitleTracks.length > 0) {
        const curSub = hls.subtitleTrack;
        hls.subtitleTracks.forEach((t: any, idx: number) => {
          out.push({
            id: HLS_SUB_OFFSET + idx,
            type: 'sub',
            title: String(t.name || t.lang || `Subtitle #${idx + 1}`),
            lang: t.lang ? String(t.lang) : undefined,
            selected: activeSubIdRef.current === HLS_SUB_OFFSET + idx || (activeSubIdRef.current === null && curSub === idx),
            external: false,
          });
        });
      }

      // 3. External provider SRT/VTT subtitles
      for (const t of webSubTracksRef.current) {
        out.push({
          id: t.id,
          type: 'sub',
          title: t.label,
          lang: t.lang,
          selected: t.id === activeSubIdRef.current,
          external: true,
        });
      }

      return out;
    }, []);

    const emitTracks = useCallback(() => {
      onTracksChange?.(buildTrackList());
    }, [buildTrackList, onTracksChange]);

    // Load external subtitles via dev-proxy and convert SRT -> VTT blob URLs
    useEffect(() => {
      let cancelled = false;
      blobUrlsRef.current.forEach((b) => {
        try {
          URL.revokeObjectURL(b);
        } catch {}
      });
      blobUrlsRef.current = [];
      setWebSubTracks([]);
      setActiveSubId(null);

      if (!subtitles.length) return;

      (async () => {
        const built: { id: number; label: string; lang: string; src: string }[] = [];
        for (let i = 0; i < Math.min(subtitles.length, 10); i++) {
          const s = subtitles[i];
          try {
            const subProxyUrl = getStreamPlaybackUrl(s.url, headers, true);
            const r = await fetch(subProxyUrl);
            if (!r.ok) continue;
            const txt = await r.text();
            const vtt = srtToVtt(txt);
            const blob = new Blob([vtt], { type: 'text/vtt' });
            const objUrl = URL.createObjectURL(blob);
            blobUrlsRef.current.push(objUrl);
            built.push({
              id: i + 1,
              label: s.name || s.language || `Sub ${i + 1}`,
              lang: s.language || 'en',
              src: objUrl,
            });
          } catch {}
        }
        if (!cancelled) {
          setWebSubTracks(built);
          setTimeout(() => onTracksChange?.(buildTrackList()), 50);
        }
      })();

      return () => {
        cancelled = true;
      };
    }, [subtitles, headers]);

    useEffect(() => {
      const video = videoRef.current;
      if (!video || !url) return;

      setUnsupportedNotice(
        isMkv
          ? 'MKV files may have limited codec support in browsers; test on the Android ExoPlayer APK.'
          : null
      );
      onStateChange?.('loading', false);

      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }

      const applyInitial = () => {
        if (startPosition > 1 && isFinite(video.duration)) {
          video.currentTime = Math.min(startPosition, Math.max(0, video.duration - 2));
        }
        video.playbackRate = speed;
        video.volume = Math.max(0, Math.min(1, volume / 100));
        video.muted = muted;
        if (!paused) {
          video.play().catch(() => {});
        }
        emitTracks();
      };

      if (isHls && Hls.isSupported()) {
        const hls = new Hls({
          enableWorker: true,
          lowLatencyMode: false,
          maxBufferLength: 30,
        });
        hlsRef.current = hls;
        hls.loadSource(proxiedUrl);
        hls.attachMedia(video);
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          applyInitial();
          setTimeout(emitTracks, 250);
        });
        hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => {
          emitTracks();
        });
        hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, () => {
          emitTracks();
        });
        hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, () => {
          emitTracks();
        });
        hls.on(Hls.Events.ERROR, (_, data) => {
          if (data.fatal) {
            if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
              hls.startLoad();
            } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
              hls.recoverMediaError();
            } else {
              onError?.(`HLS error: ${data.details || 'Playback failed'}`);
              hls.destroy();
            }
          }
        });
      } else {
        video.src = proxiedUrl;
        video.addEventListener('loadedmetadata', applyInitial, { once: true });
      }

      return () => {
        if (hlsRef.current) {
          hlsRef.current.destroy();
          hlsRef.current = null;
        }
      };
    }, [proxiedUrl, isHls, isMkv]);

    useEffect(() => {
      const v = videoRef.current;
      if (!v) return;
      if (paused) v.pause();
      else v.play().catch(() => {});
    }, [paused]);

    useEffect(() => {
      const v = videoRef.current;
      if (v) v.playbackRate = speed;
    }, [speed]);

    useEffect(() => {
      const v = videoRef.current;
      if (!v) return;
      v.volume = Math.max(0, Math.min(1, volume / 100));
      v.muted = muted;
    }, [volume, muted]);

    useEffect(() => {
      const v = videoRef.current;
      if (!v) return;
      const tracks = v.textTracks;
      for (let i = 0; i < tracks.length; i++) {
        const t = webSubTracks[i];
        tracks[i].mode = t && t.id === activeSubId ? 'showing' : 'disabled';
      }
      if (hlsRef.current) {
        if (activeSubId !== null && activeSubId >= HLS_SUB_OFFSET) {
          hlsRef.current.subtitleTrack = activeSubId - HLS_SUB_OFFSET;
          hlsRef.current.subtitleDisplay = true;
        } else {
          hlsRef.current.subtitleTrack = -1;
          hlsRef.current.subtitleDisplay = false;
        }
      }
      emitTracks();
    }, [activeSubId, webSubTracks]);

    useImperativeHandle(ref, () => ({
      play: () => {
        videoRef.current?.play().catch(() => {});
      },
      pause: () => {
        videoRef.current?.pause();
      },
      togglePlay: () => {
        const v = videoRef.current;
        if (!v) return;
        if (v.paused) v.play().catch(() => {});
        else v.pause();
      },
      seekTo: (seconds) => {
        const v = videoRef.current;
        if (v && isFinite(seconds)) v.currentTime = Math.max(0, seconds);
      },
      seekBy: (delta) => {
        const v = videoRef.current;
        if (v) v.currentTime = Math.max(0, (v.currentTime || 0) + delta);
      },
      setSpeed: (rate) => {
        if (videoRef.current) videoRef.current.playbackRate = rate;
      },
      setVolume: (vol) => {
        if (videoRef.current) videoRef.current.volume = Math.max(0, Math.min(1, vol / 100));
      },
      setMuted: (m) => {
        if (videoRef.current) videoRef.current.muted = m;
      },
      setResizeMode: (mode) => {
        if (videoRef.current) videoRef.current.style.objectFit = mode;
      },
      setAudioTrack: (id) => {
        const hls = hlsRef.current;
        if (hls && Array.isArray(hls.audioTracks) && id >= 0 && id < hls.audioTracks.length) {
          hls.audioTrack = id;
          emitTracks();
          return;
        }
        const v: any = videoRef.current;
        const nativeAudio = v?.audioTracks;
        if (nativeAudio && typeof nativeAudio.length === 'number') {
          for (let i = 0; i < nativeAudio.length; i++) {
            nativeAudio[i].enabled = i === id;
          }
          emitTracks();
        }
      },
      setSubtitleTrack: (id) => {
        setActiveSubId(id);
      },
      addSubtitle: async (subUrl, subTitle) => {
        try {
          const r = await fetch(getStreamPlaybackUrl(subUrl, headers, true));
          if (!r.ok) return;
          const vtt = srtToVtt(await r.text());
          const objUrl = URL.createObjectURL(new Blob([vtt], { type: 'text/vtt' }));
          blobUrlsRef.current.push(objUrl);
          setWebSubTracks((prev) => {
            const nextId = prev.length + 1;
            setActiveSubId(nextId);
            return [...prev, { id: nextId, label: subTitle || `Sub ${nextId}`, lang: 'en', src: objUrl }];
          });
        } catch {}
      },
      setSubtitleDelay: () => {},
      getTrackList: async (): Promise<PlayerTrack[]> => buildTrackList(),
      getMediaInfo: async (): Promise<PlayerMediaInfo> => ({
        engine: isHls && Hls.isSupported() ? 'hls.js' : 'html5',
        width: videoRef.current?.videoWidth || undefined,
        height: videoRef.current?.videoHeight || undefined,
        videoCodec: isHls ? 'HLS' : streamType?.toUpperCase(),
      }),
      prepareForExit: async () => {
        if (hlsRef.current) {
          hlsRef.current.destroy();
          hlsRef.current = null;
        }
        videoRef.current?.pause();
      },
    }));

    return (
      <View style={styles.root}>
        <video
          ref={videoRef}
          playsInline
          crossOrigin="anonymous"
          style={{ width: '100%', height: '100%', backgroundColor: '#000', objectFit: resizeMode }}
          onLoadedMetadata={(e: any) => {
            const v = e.currentTarget as HTMLVideoElement;
            onLoad?.(v.duration || 0, v.videoWidth || undefined, v.videoHeight || undefined);
            emitTracks();
          }}
          onPlay={() => onStateChange?.('playing', true)}
          onPause={() => onStateChange?.('paused', false)}
          onWaiting={() => onStateChange?.('buffering', false)}
          onPlaying={() => onStateChange?.('playing', true)}
          onEnded={() => {
            onStateChange?.('ended', false);
            onEnd?.();
          }}
          onTimeUpdate={(e: any) => {
            const v = e.currentTarget as HTMLVideoElement;
            const buf =
              v.buffered && v.buffered.length > 0
                ? v.buffered.end(v.buffered.length - 1)
                : v.currentTime || 0;
            onProgress?.({
              position: v.currentTime || 0,
              duration: isFinite(v.duration) ? v.duration : 0,
              bufferedPosition: buf,
            });
          }}
          onError={() => {
            onError?.(
              isMkv
                ? 'Browser cannot decode this MKV codec. Play it on Android (ExoPlayer) or an external player.'
                : 'Stream failed to load in browser. Ensure dev-proxy.js is running on :3002.'
            );
          }}
        >
          {webSubTracks.map((t) => (
            <track key={t.id} kind="subtitles" label={t.label} srcLang={t.lang} src={t.src} />
          ))}
        </video>

        {unsupportedNotice ? (
          <View style={styles.banner}>
            <Text style={styles.bannerText}>{unsupportedNotice}</Text>
          </View>
        ) : null}
      </View>
    );
  }
);

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000',
  },
  banner: {
    position: 'absolute',
    top: 64,
    alignSelf: 'center',
    backgroundColor: 'rgba(245, 158, 11, 0.92)',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
  },
  bannerText: {
    color: colors.bg,
    fontSize: 12,
    fontWeight: '700',
  },
});
