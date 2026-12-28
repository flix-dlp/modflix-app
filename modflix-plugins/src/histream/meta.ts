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
  const groups: any[] = Array.isArray(data?.groups) ? data.groups : [];
  const title = String(data?.title || data?.name || 'Untitled');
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

  return {
    title,
    synopsis: String(data?.overview || data?.description || ''),
    poster: String(data?.poster || data?.image || ''),
    image: String(data?.backdrop || data?.poster || data?.image || ''),
    imdbId: String(data?.imdb || ''),
    type: isSeries ? 'series' : 'movie',
    year: data?.year ? String(data.year) : undefined,
    rating: data?.rating ? String(data.rating) : undefined,
    runtime: data?.runtime ? String(data.runtime) : undefined,
    quality: linkList[0]?.quality || undefined,
    tags: Array.isArray(data?.genres) ? data.genres.map(String).filter(Boolean) : undefined,
    linkList,
  };
}
