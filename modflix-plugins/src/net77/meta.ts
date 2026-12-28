import type { Info, Link, ProviderContext } from '../types';
import { parseJsonSafe } from '../lib/http';
import { net77GetJson, net77MobileGetJson, posterFor } from './shared';

export async function getMeta({
  link,
  providerContext,
}: {
  link: string;
  providerContext: ProviderContext;
}): Promise<Info> {
  const parsed = parseJsonSafe(link);
  const id = String(parsed?.id || link);
  const ott = String(parsed?.ott || 'hs');

  let json = await net77MobileGetJson(`/post.php?id=${encodeURIComponent(id)}`, ott, providerContext);
  if (!json || (!json.title && !json.season)) {
    json = await net77GetJson(`/newtv/post.php?id=${encodeURIComponent(id)}`, ott, providerContext);
  }

  const title = String(json?.title || parsed?.title || 'Untitled');
  const seasons: any[] = Array.isArray(json?.season) ? json.season : [];
  const episodesInline: any[] = Array.isArray(json?.episodes) ? json.episodes : [];
  const isSeries = seasons.length > 0 || episodesInline.length > 0 || json?.type === 't';
  const poster = posterFor(id, ott);

  const linkList: Link[] =
    seasons.length > 0
      ? seasons.map((s, idx) => ({
          seasonNumber: parseInt(String(s.s || idx + 1).replace(/\D+/g, ''), 10) || idx + 1,
          title: /^season/i.test(String(s.s || '')) ? String(s.s) : `Season ${s.s || idx + 1}`,
          episodesLink: JSON.stringify({
            seasonId: String(s.id || id),
            seriesId: id,
            ott,
          }),
        }))
      : isSeries && episodesInline.length > 0
        ? [
            {
              seasonNumber: 1,
              title: 'Season 1',
              directLinks: episodesInline
                .filter((ep) => ep?.id)
                .map((ep, idx) => {
                  const num = parseInt(String(ep.ep || '').replace(/\D+/g, ''), 10) || idx + 1;
                  return {
                    seasonNumber: 1,
                    episodeNumber: num,
                    title: `Episode ${num}${ep.t ? ` - ${ep.t}` : ''}`,
                    type: 'series' as const,
                    link: JSON.stringify({ playId: String(ep.id), ott, title: String(ep.t || title) }),
                  };
                }),
            },
          ]
        : [
            {
              title: 'Movie',
              directLinks: [
                { title, type: 'movie', link: JSON.stringify({ playId: id, ott, title }) },
              ],
            },
          ];

  const ratingMatch = String(json?.match || '').match(/IMDb\s*([0-9.]+)/i);
  const matchStr = json?.match && /%/.test(String(json.match)) ? String(json.match).trim() : undefined;
  const languages: string[] = Array.isArray(json?.lang)
    ? Array.from(
        new Set<string>(
          json.lang.map((l: any) => String(l?.l || l || '').trim()).filter(Boolean)
        )
      )
    : [];
  const directors = json?.director
    ? String(json.director)
        .split(',')
        .map((x: string) => x.trim())
        .filter(Boolean)
        .map((name) => ({ name }))
    : [];
  const writers = json?.writer
    ? String(json.writer)
        .split(',')
        .map((x: string) => x.trim())
        .filter(Boolean)
    : [];
  const castArr = json?.cast
    ? String(json.cast)
        .split(',')
        .map((x: string) => x.trim())
        .filter(Boolean)
        .slice(0, 16)
    : [];
  const genres = json?.genre
    ? String(json.genre)
        .split(',')
        .map((x: string) => x.trim())
        .filter(Boolean)
    : [];

  return {
    title,
    synopsis: String(json?.desc || json?.d || json?.m_desc || ''),
    poster,
    image: poster,
    imdbId: json?.imdb_id ? String(json.imdb_id) : '',
    type: isSeries ? 'series' : 'movie',
    year: json?.year || json?.y ? String(json.year || json.y) : undefined,
    rating: ratingMatch ? ratingMatch[1] : undefined,
    match: matchStr,
    runtime: json?.runtime ? String(json.runtime).trim() : undefined,
    ageRating: json?.ua ? String(json.ua).trim() : undefined,
    quality: json?.hdsd ? String(json.hdsd).trim() : undefined,
    tags: genres,
    cast: castArr,
    castDetails: castArr.map((name) => ({ name })),
    directors: directors.length ? directors : undefined,
    writers: writers.length ? writers : undefined,
    languages: languages.length ? languages : undefined,
    linkList,
  };
}
