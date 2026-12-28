export interface PluginManifestEntry {
  display_name: string;
  value: string;
  version: string;
  icon?: string;
  type: 'global' | 'india' | 'anime';
  disabled?: boolean;
  description?: string;
}

export interface PluginCatalog {
  title: string;
  filter: string;
  hero?: boolean;
}

export interface PluginPost {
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

export interface PluginSubtitle {
  url: string;
  language: string;
  name: string;
}

export interface PluginStream {
  providerId: string;
  providerName: string;
  server: string;
  link: string;
  type: string; // 'm3u8' | 'mp4' | 'mkv' | 'mpd'
  quality: string;
  tag?: string;
  tags?: string[];
  headers: Record<string, string>;
  subtitles: PluginSubtitle[];
  isPreview?: boolean;
  skip?: { title?: string; from: number; to: number }[];
}

export interface PluginEpisodeLink {
  seasonNumber?: number;
  episodeNumber?: number;
  title: string;
  link: string;
  description?: string;
  image?: string;
}

export interface PluginDirectLink {
  seasonNumber?: number;
  episodeNumber?: number;
  title: string;
  link: string;
  type?: 'movie' | 'series';
}

export interface PluginLinkGroup {
  seasonNumber?: number;
  title: string;
  quality?: string;
  episodesLink?: string;
  directLinks?: PluginDirectLink[];
}

export interface PluginCastMember {
  name: string;
  role?: string;
  avatar?: string;
}

export interface PluginInfo {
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
  castDetails?: PluginCastMember[];
  directors?: PluginCastMember[];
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
  linkList: PluginLinkGroup[];
}

export interface WatchlistEntry {
  key: string; // `${provider}:${link}`
  provider: string;
  link: string;
  title: string;
  image: string;
  type?: 'movie' | 'series';
  tag?: string;
}

export interface WatchProgressItem {
  key: string; // `${provider}:${link}`
  provider: string;
  link: string;
  title: string;
  image?: string;
  episodeTitle?: string;
  position: number;
  duration: number;
  updatedAt: number;
}
