import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import type {
  AudioTrack,
  ContentType,
  SubtitleTrack,
  VideoSource,
} from 'expo-video';
import { modflixFetch } from '@/plugins/http';
import type { PluginSubtitle } from '@/plugins/types';
import {
  findActiveCueText,
  parseSubtitleText,
  type SubtitleCue,
} from './subtitleParser';
import {
  formatLanguageName,
  parseHlsMasterTracks,
} from './trackLabels';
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

const EXTERNAL_SUB_OFFSET = 2001;

/**
 * Native Android / iOS player backed by `expo-video` (AndroidX Media3 / ExoPlayer
 * on Android, AVPlayer on iOS). Uses system MediaCodec hardware decoders for a
 * small APK footprint and smooth HLS/DASH/MP4 playback, plus a synced SRT/VTT
 * overlay for external provider subtitles.
 */
export const VideoPlayer = forwardRef<UnifiedPlayerRef, UnifiedPlayerProps>(
  function VideoPlayerNative(props, ref) {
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
    const [extraSubs, setExtraSubs] = useState<PluginSubtitle[]>([]);
    const [activeCueText, setActiveCueText] = useState('');

    const headersKey = useMemo(() => JSON.stringify(headers || {}), [headers]);
    const sourceKey = `${url}|${streamType || ''}|${headersKey}|${title || ''}|${artist || ''}|${artwork || ''}`;

    const mergedSubtitles = useMemo(() => {
      const seen = new Set<string>();
      const out: PluginSubtitle[] = [];
      for (const s of [...subtitles, ...extraSubs]) {
        if (!s?.url || seen.has(s.url)) continue;
        seen.add(s.url);
        out.push(s);
      }
      return out;
    }, [subtitles, extraSubs]);
    const mergedSubtitlesRef = useRef<PluginSubtitle[]>(mergedSubtitles);
    mergedSubtitlesRef.current = mergedSubtitles;

    const headersRef = useRef<Record<string, string> | undefined>(headers);
    headersRef.current = headers;

    const initialSourceRef = useRef<VideoSource>(
      buildVideoSource(url, streamType, headers, title, artist, artwork)
    );
    const loadedSourceKeyRef = useRef<string>(sourceKey);
    const appliedStartPosKeyRef = useRef<string>('');
    const audioMapRef = useRef<Map<number, AudioTrack>>(new Map());
    const subMapRef = useRef<Map<number, SubtitleTrack>>(new Map());
    const extSubMapRef = useRef<Map<number, PluginSubtitle>>(new Map());
    const hlsAudioHintsRef = useRef<{ name: string; lang?: string }[]>([]);
    const extSubCacheRef = useRef<Map<string, SubtitleCue[]>>(new Map());
    const activeExtSubIdRef = useRef<number | null>(null);
    const activeExtCuesRef = useRef<SubtitleCue[]>([]);
    const subtitleDelayRef = useRef<number>(0);
    const lastCueRef = useRef<string>('');
    const subLoadSeqRef = useRef<number>(0);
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
      speed,
      volume,
      muted,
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
      speed,
      volume,
      muted,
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
        const availAudio = player.availableAudioTracks || [];
        let matchedAudio = false;
        availAudio.forEach((t, idx) => {
          const id = idx + 1;
          audioMap.set(id, t);
          const isMatch = Boolean(
            currentAudio &&
              ((t.id && currentAudio.id && t.id === currentAudio.id) ||
                (!t.id &&
                  t.language === currentAudio.language &&
                  t.label === currentAudio.label))
          );
          if (isMatch) matchedAudio = true;
          const hint = hlsAudioHintsRef.current[idx];
          const prettyTitle =
            formatLanguageName(t.name) ||
            formatLanguageName(t.label) ||
            formatLanguageName(t.language) ||
            hint?.name ||
            `Audio ${id}`;
          const cleanLang =
            t.language && !/^(und|unk)$/i.test(t.language.trim())
              ? t.language.trim()
              : hint?.lang || undefined;
          out.push({
            id,
            type: 'audio',
            title: prettyTitle,
            lang: cleanLang,
            selected: isMatch,
          });
        });
        if (!matchedAudio && availAudio.length > 0) {
          const firstAudio = out.find((x) => x.type === 'audio');
          if (firstAudio) firstAudio.selected = true;
        }

        const currentSub = activeExtSubIdRef.current === null ? player.subtitleTrack : null;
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
          const prettySub =
            formatLanguageName(t.name) ||
            formatLanguageName(t.label) ||
            formatLanguageName(t.language) ||
            `Subtitle ${idx + 1}`;
          out.push({
            id,
            type: 'sub',
            title: prettySub,
            lang:
              t.language && !/^(und|unk)$/i.test(t.language.trim())
                ? t.language.trim()
                : undefined,
            selected,
            external: false,
          });
        });

        const extSubMap = new Map<number, PluginSubtitle>();
        mergedSubtitlesRef.current.forEach((s, idx) => {
          const id = EXTERNAL_SUB_OFFSET + idx;
          extSubMap.set(id, s);
          out.push({
            id,
            type: 'sub',
            title: s.name || s.language || `External #${idx + 1}`,
            lang: s.language || undefined,
            selected: activeExtSubIdRef.current === id,
            external: true,
          });
        });

        audioMapRef.current = audioMap;
        subMapRef.current = subMap;
        extSubMapRef.current = extSubMap;
        return out;
      };
    }, [player]);

    const updateCueAtTime = useMemo(() => {
      return (timeSec: number) => {
        if (activeExtSubIdRef.current === null || activeExtCuesRef.current.length === 0) {
          if (lastCueRef.current !== '') {
            lastCueRef.current = '';
            setActiveCueText('');
          }
          return;
        }
        const cue = findActiveCueText(
          activeExtCuesRef.current,
          timeSec - subtitleDelayRef.current
        );
        if (cue !== lastCueRef.current) {
          lastCueRef.current = cue;
          setActiveCueText(cue);
        }
      };
    }, []);

    const loadExternalSubtitle = useMemo(() => {
      return async (id: number, sub: PluginSubtitle) => {
        const seq = ++subLoadSeqRef.current;
        try {
          let cues = extSubCacheRef.current.get(sub.url);
          if (!cues) {
            const res = await modflixFetch(sub.url, { headers: headersRef.current });
            if (!res.ok) throw new Error(`Subtitle HTTP ${res.status}`);
            const text = await res.text();
            cues = parseSubtitleText(text);
            extSubCacheRef.current.set(sub.url, cues);
          }
          if (seq !== subLoadSeqRef.current || activeExtSubIdRef.current !== id) return;
          activeExtCuesRef.current = cues;
          updateCueAtTime(player.currentTime || 0);
        } catch {
          if (seq !== subLoadSeqRef.current) return;
          activeExtCuesRef.current = [];
          lastCueRef.current = '';
          setActiveCueText('');
        }
      };
    }, [player, updateCueAtTime]);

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
          const pos = currentTime || 0;
          updateCueAtTime(pos);
          cbRef.current.onProgress?.({
            position: pos,
            duration: Number.isFinite(player.duration) ? player.duration : 0,
            bufferedPosition: bufferedPosition >= 0 ? bufferedPosition : 0,
          });
        }),
        player.addListener('sourceLoad', ({ duration, availableVideoTracks }) => {
          const size = player.videoTrack?.size || availableVideoTracks?.[0]?.size;
          const dur = Number.isFinite(duration) ? duration : 0;
          // Re-apply audio & speed state after source replace so sound never drops/resets
          player.playbackRate = cbRef.current.speed;
          player.volume = Math.max(0, Math.min(1, cbRef.current.volume / 100));
          player.muted = cbRef.current.muted;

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
    }, [player, collectTracks, updateCueAtTime]);

    // Refresh exposed track list whenever external subtitles change
    useEffect(() => {
      cbRef.current.onTracksChange?.(collectTracks());
    }, [mergedSubtitles, collectTracks]);

    // Parse provider HLS master playlist for friendly Audio names & CC subtitle tracks (Nuvio-style)
    useEffect(() => {
      let cancelled = false;
      hlsAudioHintsRef.current = [];
      if (!url || detectContentType(url, streamType) !== 'hls') return;
      (async () => {
        try {
          const res = await modflixFetch(url, { headers: headersRef.current });
          if (!res.ok || cancelled) return;
          const text = await res.text();
          if (cancelled || !text.includes('#EXTM3U')) return;
          const parsed = parseHlsMasterTracks(text, url);
          hlsAudioHintsRef.current = parsed.audios;
          if (parsed.subtitles.length > 0) {
            setExtraSubs((prev) => {
              const seen = new Set(prev.map((x) => x.url));
              const add = parsed.subtitles.filter((x) => !seen.has(x.url));
              return add.length > 0 ? [...prev, ...add] : prev;
            });
          }
          cbRef.current.onTracksChange?.(collectTracks());
        } catch {}
      })();
      return () => {
        cancelled = true;
      };
    }, [url, streamType, headersKey, collectTracks]);

    // Replace source smoothly when URL / headers / metadata change
    useEffect(() => {
      if (loadedSourceKeyRef.current === sourceKey) return;
      loadedSourceKeyRef.current = sourceKey;
      appliedStartPosKeyRef.current = '';
      subLoadSeqRef.current++;
      activeExtSubIdRef.current = null;
      activeExtCuesRef.current = [];
      lastCueRef.current = '';
      setActiveCueText('');
      setExtraSubs([]);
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
        try {
          player.play();
        } catch {}
      },
      pause: () => {
        try {
          player.pause();
        } catch {}
      },
      togglePlay: () => {
        try {
          if (player.playing) player.pause();
          else player.play();
        } catch {}
      },
      seekTo: (seconds) => {
        try {
          player.currentTime = Math.max(0, seconds);
        } catch {}
      },
      seekBy: (delta) => {
        try {
          player.seekBy(delta);
        } catch {}
      },
      setSpeed: (rate) => {
        try {
          player.playbackRate = rate;
        } catch {}
      },
      setVolume: (vol) => {
        try {
          player.volume = Math.max(0, Math.min(1, vol / 100));
        } catch {}
      },
      setMuted: (m) => {
        try {
          player.muted = m;
        } catch {}
      },
      setResizeMode: (mode: VideoResizeMode) => {
        setActiveResizeMode(mode);
      },
      setAudioTrack: (id) => {
        const track = audioMapRef.current.get(id) || null;
        if (track) {
          player.audioTrack = track;
          // Keep audio active & ensure track list reflects change immediately
          player.muted = cbRef.current.muted;
          player.volume = Math.max(0, Math.min(1, cbRef.current.volume / 100));
          cbRef.current.onTracksChange?.(collectTracks());
        }
      },
      setSubtitleTrack: (id) => {
        subLoadSeqRef.current++;
        if (id === null) {
          activeExtSubIdRef.current = null;
          activeExtCuesRef.current = [];
          lastCueRef.current = '';
          setActiveCueText('');
          player.subtitleTrack = null;
          cbRef.current.onTracksChange?.(collectTracks());
          return;
        }
        const extSub = extSubMapRef.current.get(id);
        if (extSub) {
          player.subtitleTrack = null;
          activeExtSubIdRef.current = id;
          activeExtCuesRef.current = [];
          lastCueRef.current = '';
          setActiveCueText('');
          loadExternalSubtitle(id, extSub);
          cbRef.current.onTracksChange?.(collectTracks());
          return;
        }
        activeExtSubIdRef.current = null;
        activeExtCuesRef.current = [];
        lastCueRef.current = '';
        setActiveCueText('');
        const track = subMapRef.current.get(id) || null;
        player.subtitleTrack = track;
        cbRef.current.onTracksChange?.(collectTracks());
      },
      addSubtitle: (subUrl, subTitle) => {
        if (!subUrl || !/^https?:\/\//i.test(subUrl)) return;
        const added: PluginSubtitle = {
          url: subUrl,
          language: 'en',
          name: subTitle || 'External Subtitle',
        };
        setExtraSubs((prev) =>
          prev.some((x) => x.url === subUrl) ? prev : [...prev, added]
        );
      },
      setSubtitleDelay: (seconds) => {
        subtitleDelayRef.current = Number.isFinite(seconds) ? seconds : 0;
        updateCueAtTime(player.currentTime || 0);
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
          surfaceType="textureView"
          allowsPictureInPicture
          startsPictureInPictureAutomatically={false}
          useExoShutter={false}
        />
        {activeCueText ? (
          <View pointerEvents="none" style={styles.subtitleContainer}>
            <View style={styles.subtitleBox}>
              <Text style={styles.subtitleText}>{activeCueText}</Text>
            </View>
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
  video: {
    flex: 1,
  },
  subtitleContainer: {
    position: 'absolute',
    left: 24,
    right: 24,
    bottom: 42,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  subtitleBox: {
    backgroundColor: 'rgba(0,0,0,0.68)',
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    maxWidth: '90%',
  },
  subtitleText: {
    color: '#FFFFFF',
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600',
    textAlign: 'center',
    textShadowColor: 'rgba(0,0,0,0.9)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
});
