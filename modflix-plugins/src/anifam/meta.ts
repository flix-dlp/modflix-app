import type { Info, Link, ProviderContext } from '../types';
import { aniFamApi, fullImg } from './shared';

export async function getMeta({
  link,
  providerContext,
}: {
  link: string;
  providerContext: ProviderContext;
}): Promise<Info> {
  const animeId = String(link || '').trim();
  const [detail, epResp] = await Promise.all([
    aniFamApi('GET', `api/v1/app/anime/${encodeURIComponent(animeId)}`, providerContext),
    aniFamApi('GET', `api/v1/app/anime/${encodeURIComponent(animeId)}/episodes`, providerContext).catch(() => null),
  ]);

  const title = String(detail?.title || detail?.title_romaji || 'Anime');
  const isMovie = String(detail?.type || '').toLowerCase() === 'movie';
  const epList: any[] = Array.isArray(epResp?.data) ? epResp.data : [];
  const tags = Array.isArray(detail?.genres)
    ? detail.genres.map((g: any) => String(g?.name || g || '').trim()).filter(Boolean)
    : [];

  const linkList: Link[] = [];
  if (isMovie && epList[0]) {
    const ep = epList[0];
    linkList.push({
      title: 'Movie',
      directLinks: [
        {
          title,
          type: 'movie',
          link: JSON.stringify({
            episodeId: ep.id,
            hasSub: Boolean(ep.is_sub_available ?? ep.isSubAvailable ?? true),
            hasDub: Boolean(ep.is_dub_available ?? ep.isDubAvailable ?? false),
          }),
        },
      ],
    });
  } else if (epList.length > 0) {
    linkList.push({
      seasonNumber: 1,
      title: 'Episodes',
      directLinks: epList.map((ep: any) => ({
        seasonNumber: 1,
        episodeNumber: Number(ep.episode_number ?? ep.episodeNumber ?? 1),
        title: `Episode ${ep.episode_number ?? ep.episodeNumber ?? 1}${ep.title ? ` - ${ep.title}` : ''}`,
        type: 'series' as const,
        link: JSON.stringify({
          episodeId: ep.id,
          hasSub: Boolean(ep.is_sub_available ?? ep.isSubAvailable ?? true),
          hasDub: Boolean(ep.is_dub_available ?? ep.isDubAvailable ?? false),
        }),
      })),
    });
  } else {
    linkList.push({
      seasonNumber: 1,
      title: 'Episodes',
      episodesLink: animeId,
    });
  }

  const originalTitle =
    detail?.title_romaji && String(detail.title_romaji).trim() !== title
      ? String(detail.title_romaji).trim()
      : detail?.title_japanese
        ? String(detail.title_japanese).trim()
        : undefined;
  const languages: string[] = [];
  if (epList.some((ep: any) => ep?.is_sub_available ?? ep?.isSubAvailable)) languages.push('SUB');
  if (epList.some((ep: any) => ep?.is_dub_available ?? ep?.isDubAvailable)) languages.push('DUB');

  return {
    title,
    originalTitle,
    synopsis: String(detail?.synopsis || ''),
    poster: fullImg(detail?.poster),
    image: fullImg(detail?.banner || detail?.poster),
    imdbId: '',
    isAnime: true,
    type: isMovie ? 'movie' : 'series',
    tags,
    rating: detail?.score != null ? Number(detail.score).toFixed(1) : undefined,
    year: detail?.year ? String(detail.year) : detail?.type ? String(detail.type) : undefined,
    runtime: detail?.duration ? String(detail.duration).trim() : undefined,
    status: detail?.status ? String(detail.status).trim() : undefined,
    studio: detail?.studio ? String(typeof detail.studio === 'string' ? detail.studio : detail.studio?.name || '').trim() : undefined,
    ageRating: detail?.rating ? String(detail.rating).trim() : undefined,
    languages: languages.length ? languages : undefined,
    linkList,
  };
}
