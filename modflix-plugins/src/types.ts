export interface Catalog {
  title: string;
  filter: string;
  hero?: boolean;
}

export interface Post {
  title: string;
  link: string;
  image: string;
  tag?: string;
  cornerTag?: string;
  type?: 'movie' | 'series';
  year?: number;
  rating?: number;
  background?: string;
  description?: string;
  genres?: string[];
  isAnime?: boolean;
}

export interface TextTrack {
  title: string;
  language: string;
  type: 'application/x-subrip' | 'application/ttml+xml' | 'text/vtt';
  uri: string;
}

export interface SkipInterval {
  title?: string;
  from: number;
  to: number;
}

export interface Stream {
  server: string;
  link: string;
  type: string; // 'm3u8' | 'mp4' | 'mkv' | 'mpd'
  quality?: string;
  tag?: string;
  tags?: string[];
  subtitles?: TextTrack[];
  headers?: Record<string, string>;
  isPreview?: boolean;
  skip?: SkipInterval[];
}

export interface EpisodeLink {
  seasonNumber?: number;
  episodeNumber?: number;
  title: string;
  link: string;
  description?: string;
  image?: string;
}

export interface DirectLink {
  seasonNumber?: number;
  episodeNumber?: number;
  title: string;
  link: string;
  type?: 'movie' | 'series';
}

export interface Link {
  seasonNumber?: number;
  title: string;
  quality?: string;
  episodesLink?: string;
  directLinks?: DirectLink[];
}

export interface CastMember {
  name: string;
  role?: string;
  avatar?: string;
}

export interface Info {
  title: string;
  originalTitle?: string;
  image: string;
  poster?: string;
  synopsis: string;
  isAnime?: boolean;
  imdbId: string;
  type: 'movie' | 'series';
  tags?: string[];
  cast?: string[];
  castDetails?: CastMember[];
  directors?: CastMember[];
  writers?: string[];
  rating?: string;
  ratingCount?: string;
  match?: string;
  year?: string;
  releaseDate?: string;
  runtime?: string;
  ageRating?: string;
  quality?: string;
  status?: string;
  countries?: string[];
  languages?: string[];
  subtitles?: string[];
  watchCount?: string;
  honorTag?: string;
  studio?: string;
  linkList: Link[];
}

export interface ProviderKvStore {
  get: <T = unknown>(key: string) => Promise<T | undefined>;
  set: (key: string, value: unknown) => Promise<void>;
  delete: (key: string) => Promise<boolean>;
}

export interface ProviderHttpResponse {
  status: number;
  ok: boolean;
  url: string;
  headers: Record<string, string>;
  data: any;
  text: () => Promise<string>;
  json: () => Promise<any>;
}

export interface ProviderContext {
  fetch: (url: string, options?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    redirect?: 'follow' | 'manual';
    timeoutMs?: number;
    signal?: AbortSignal;
  }) => Promise<ProviderHttpResponse>;
  kvStore: ProviderKvStore;
  commonHeaders: Record<string, string>;
}

export interface PluginManifestEntry {
  display_name: string;
  value: string;
  version: string;
  icon?: string;
  type: 'global' | 'india' | 'anime';
  disabled?: boolean;
  description?: string;
}
