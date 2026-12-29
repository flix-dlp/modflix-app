import type { PluginSubtitle } from '@/plugins/types';

export type PlaybackStateName =
  | 'idle'
  | 'loading'
  | 'playing'
  | 'paused'
  | 'buffering'
  | 'ended';

export interface PlayerTrack {
  id: number;
  type: 'audio' | 'sub' | 'video';
  title: string;
  lang?: string;
  selected?: boolean;
  external?: boolean;
}

export interface PlayerMediaInfo {
  videoCodec?: string;
  width?: number;
  height?: number;
  fps?: number;
  hwdecCurrent?: string;
  engine: 'exoplayer' | 'hls.js' | 'html5';
}

export interface PlayerProgressEvent {
  position: number;
  duration: number;
  bufferedPosition: number;
}

export type VideoResizeMode = 'contain' | 'cover' | 'fill';

export interface UnifiedPlayerRef {
  play: () => void;
  pause: () => void;
  togglePlay: () => void;
  seekTo: (seconds: number) => void;
  seekBy: (deltaSeconds: number) => void;
  setSpeed: (rate: number) => void;
  setVolume: (vol0to100: number) => void;
  setMuted: (muted: boolean) => void;
  setResizeMode?: (mode: VideoResizeMode) => void;
  setAudioTrack: (trackId: number) => void;
  setSubtitleTrack: (trackId: number | null) => void;
  addSubtitle: (url: string, title?: string) => void;
  setSubtitleDelay: (seconds: number) => void;
  getTrackList: () => Promise<PlayerTrack[]>;
  getMediaInfo: () => Promise<PlayerMediaInfo>;
  prepareForExit: () => Promise<void>;
}

export interface UnifiedPlayerProps {
  url: string;
  streamType?: string;
  headers?: Record<string, string>;
  subtitles?: PluginSubtitle[];
  startPosition?: number;
  paused?: boolean;
  speed?: number;
  volume?: number;
  muted?: boolean;
  resizeMode?: VideoResizeMode;
  hwdec?: 'auto' | 'mediacodec' | 'no';
  title?: string;
  artist?: string;
  artwork?: string;
  onStateChange?: (state: PlaybackStateName, isPlaying: boolean) => void;
  onProgress?: (event: PlayerProgressEvent) => void;
  onLoad?: (duration: number, width?: number, height?: number) => void;
  onTracksChange?: (tracks: PlayerTrack[]) => void;
  onError?: (message: string) => void;
  onEnd?: () => void;
}
