import type { Info, Link, ProviderContext } from '../types';
import { hiStreamJson } from './shared';

export async function getMeta({
  link,
  providerContext,
}: {
  link: string;
  providerContext: ProviderContext;
}): Promise<Info> {
  const id = String(link || '').trim();
  const data = await hiStreamJson(`/sapi/t?c=${encodeURIComponent(id)}`, providerContext);
  const metaObj = data?.meta && typeof data.meta === 'object' ? data.meta : {};
  const groups: any[] = Array.isArray(data?.groups) ? data.groups : [];
  const title = String(metaObj.name || data?.title || data?.name || 'Untitled');
  const isSeries =
    String(data?.kind || '').toLowerCase() === 'series' ||
    String(data?.kind || '').toLowerCase() === 'tv' ||
    groups.some((g) => g?.season != null || /\bSeason\s*\d+/i.test(String(g?.head || '')));

  const linkList: Link[] = [];
  if (!isSeries && groups.length > 0) {
    linkList.push({
      title: 'Movie Qualities',
      directLinks: groups.slice(0, 8).map((g) => ({
        title: String(g.head || g.quality || title),
        type: 'movie' as const,
        link: JSON.stringify({ groupKey: g.k, isMovie: true, label: g.head || '' }),
      })),
    });
  } else {
    for (const g of groups.slice(0, 10)) {
      linkList.push({
        title: String(g.head || `Season ${g.season ?? ''}`).trim(),
        quality: g.quality ? String(g.quality) : undefined,
        episodesLink: JSON.stringify({ groupKey: g.k, label: g.head || '' }),
      });
    }
  }

  const poster = String(metaObj.poster || data?.poster || data?.image || '');
  const background = String(metaObj.background || data?.backdrop || poster || '');
  const genres = Array.isArray(metaObj.genres)
    ? metaObj.genres.map(String).filter(Boolean)
    : Array.isArray(data?.genres)
      ? data.genres.map(String).filter(Boolean)
      : undefined;
  const castArr: string[] | undefined = Array.isArray(metaObj.cast)
    ? metaObj.cast.map(String).filter(Boolean).slice(0, 14)
    : undefined;
  const directors = Array.isArray(metaObj.director)
    ? metaObj.director.map((n: any) => ({ name: String(n).trim() })).filter((d: any) => d.name)
    : undefined;

  return {
    title,
    synopsis: String(metaObj.description || data?.plot || data?.overview || data?.description || ''),
    poster,
    image: background || poster,
    imdbId: String(data?.imdb || ''),
    type: isSeries ? 'series' : 'movie',
    year: metaObj.year || data?.year ? String(metaObj.year || data?.year) : undefined,
    rating: metaObj.rating || data?.rating ? String(metaObj.rating || data?.rating) : undefined,
    runtime: metaObj.runtime || data?.runtime ? String(metaObj.runtime || data?.runtime) : undefined,
    quality: linkList[0]?.quality || undefined,
    tags: genres && genres.length > 0 ? genres : undefined,
    cast: castArr && castArr.length > 0 ? castArr : undefined,
    castDetails: castArr && castArr.length > 0 ? castArr.map((name) => ({ name })) : undefined,
    directors: directors && directors.length > 0 ? directors : undefined,
    linkList,
  };
}
