import type { CastMember, Info, Link, ProviderContext } from '../types';
import { CHANNEL, CLIENT, LANG, PKG, castleGet, extractDataBlock, pickImage } from './shared';

function buildTrackMeta(ep: any): { id: string; name: string }[] {
  return Array.isArray(ep?.tracks)
    ? ep.tracks
        .filter((t: any) => t && t.existIndividualVideo && t.languageId)
        .map((t: any) => ({
          id: String(t.languageId),
          name: String(t.languageName || t.abbreviate || 'Audio'),
        }))
    : [];
}

function formatDurationSec(sec: any): string | undefined {
  const n = Number(sec);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  const totalMins = Math.round(n / 60);
  if (totalMins < 60) return `${totalMins}m`;
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function formatCompactCount(val: any): string | undefined {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(Math.round(n));
}

function mapPersonList(list: any, limit: number): CastMember[] {
  if (!Array.isArray(list)) return [];
  return list
    .map((p: any) => ({
      name: String(p?.name || p || '').trim(),
      role: p?.role || p?.character ? String(p.role || p.character).trim() : undefined,
      avatar: p?.avatar || p?.headImg ? String(p.avatar || p.headImg).trim() : undefined,
    }))
    .filter((p) => p.name.length > 0)
    .slice(0, limit);
}

export async function getMeta({
  link,
  providerContext,
}: {
  link: string;
  providerContext: ProviderContext;
}): Promise<Info> {
  const movieId = String(link || '').trim();
  const path =
    `/film-api/v1.9.9/movie?channel=${CHANNEL}&clientType=${CLIENT}` +
    `&lang=${LANG}&movieId=${encodeURIComponent(movieId)}&packageName=${PKG}`;
  const det = extractDataBlock(await castleGet(path, providerContext));
  const title = String(det.title || det.originalTitle || 'Unknown');
  const originalTitle =
    det.originalTitle && String(det.originalTitle).trim() !== title
      ? String(det.originalTitle).trim()
      : undefined;
  const poster = pickImage(det);
  const image = String(det.coverHorizontalImage || poster);
  const tags = Array.isArray(det.tags)
    ? det.tags.map((t: any) => String(typeof t === 'string' ? t : t?.name || '').trim()).filter(Boolean)
    : [];
  const castDetails = mapPersonList(det.actors, 18);
  const cast = castDetails.map((a) => a.name).slice(0, 14);
  const directors = mapPersonList(det.directors, 6);
  const countries = Array.isArray(det.countries)
    ? det.countries.map((c: any) => String(typeof c === 'string' ? c : c?.name || '').trim()).filter(Boolean)
    : [];
  const languagesRaw = Array.isArray(det.languages) && det.languages.length > 0
    ? det.languages
    : Array.isArray(det.audioTags)
      ? det.audioTags
      : [];
  const languages = languagesRaw.map((l: any) => String(l || '').trim()).filter(Boolean);
  const seasons = Array.isArray(det.seasons) ? det.seasons : [];
  const episodes = Array.isArray(det.episodes) ? det.episodes : [];
  const firstEp = episodes[0];
  const epTracksLangs = Array.isArray(firstEp?.tracks)
    ? firstEp.tracks.map((t: any) => String(t?.languageName || '').trim()).filter(Boolean)
    : [];
  const mergedLanguages: string[] = Array.from(new Set([...languages, ...epTracksLangs]));
  const subtitles: string[] = Array.isArray(firstEp?.subtitles)
    ? Array.from(
        new Set<string>(
          firstEp.subtitles
            .map((s: any) => String(s?.title || s?.abbreviate || '').trim())
            .filter(Boolean)
        )
      )
    : [];
  const isAnime =
    det.movieType === 5 ||
    String(det.movieTypeName || '').toLowerCase() === 'anime' ||
    tags.some((t: string) => /anime/i.test(t));
  const isSeries = det.movieType === 1 || det.movieType === 3 || seasons.length > 0 || episodes.length > 1;
  const pubDate = det.publishTime ? new Date(Number(det.publishTime)) : null;
  const year = pubDate && !isNaN(pubDate.getTime()) ? String(pubDate.getUTCFullYear()) : undefined;
  const releaseDate =
    pubDate && !isNaN(pubDate.getTime())
      ? pubDate.toISOString().slice(0, 10)
      : undefined;
  const runtime = !isSeries ? formatDurationSec(firstEp?.duration || det.duration) : undefined;
  const quality = det.indiaResolutionLabel ? String(det.indiaResolutionLabel).trim() : undefined;
  const watchCount = formatCompactCount(det.watchCount);
  const honorTag = det.honorTag?.tagRankDescription || det.honorTag?.name
    ? String(det.honorTag.tagRankDescription || det.honorTag.name).trim()
    : undefined;

  const linkList: Link[] = [];
  if (!isSeries) {
    const ep = episodes[0];
    linkList.push({
      title: 'Movie',
      quality: quality || '720p',
      directLinks: [
        {
          title,
          type: 'movie',
          link: JSON.stringify({
            movieId,
            episodeId: ep?.id ? String(ep.id) : '',
            tracks: buildTrackMeta(ep),
          }),
        },
      ],
    });
  } else if (seasons.length > 0) {
    for (const s of seasons) {
      linkList.push({
        seasonNumber: Number(s.number || 1),
        title: `Season ${s.number ?? 1}`,
        episodesLink: String(s.movieId || movieId),
      });
    }
  } else if (episodes.length > 0) {
    linkList.push({
      seasonNumber: 1,
      title: 'Season 1',
      directLinks: episodes.map((ep: any) => ({
        seasonNumber: 1,
        episodeNumber: Number(ep.number || 1),
        title: `Episode ${ep.number ?? ''}${ep.title && String(ep.title) !== String(ep.number) ? ` - ${ep.title}` : ''}`.trim(),
        type: 'series' as const,
        link: JSON.stringify({
          movieId,
          episodeId: String(ep.id),
          tracks: buildTrackMeta(ep),
        }),
      })),
    });
  }

  return {
    title,
    originalTitle,
    synopsis: String(det.briefIntroduction || ''),
    image,
    poster,
    imdbId: '',
    isAnime: isAnime || undefined,
    type: isSeries ? 'series' : 'movie',
    tags,
    cast,
    castDetails,
    directors: directors.length ? directors : undefined,
    rating: det.score != null && Number(det.score) > 0 ? Number(det.score).toFixed(1) : undefined,
    year,
    releaseDate,
    runtime,
    quality,
    countries: countries.length ? countries : undefined,
    languages: mergedLanguages.length ? mergedLanguages : undefined,
    subtitles: subtitles.length ? subtitles : undefined,
    watchCount,
    honorTag,
    linkList,
  };
}
