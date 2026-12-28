import type { EpisodeLink, ProviderContext } from '../types';
import { aniFamApi } from './shared';

export async function getEpisodes({
  url,
  providerContext,
}: {
  url: string;
  providerContext: ProviderContext;
}): Promise<EpisodeLink[]> {
  const animeId = String(url || '').trim();
  const res = await aniFamApi('GET', `api/v1/app/anime/${encodeURIComponent(animeId)}/episodes`, providerContext);
  const list: any[] = Array.isArray(res?.data) ? res.data : [];
  return list.map((ep: any) => {
    const num = Number(ep.episode_number ?? ep.episodeNumber ?? 1);
    return {
      episodeNumber: num,
      title: `Episode ${num}${ep.title ? ` - ${ep.title}` : ''}`,
      link: JSON.stringify({
        episodeId: ep.id,
        hasSub: Boolean(ep.is_sub_available ?? ep.isSubAvailable ?? true),
        hasDub: Boolean(ep.is_dub_available ?? ep.isDubAvailable ?? false),
      }),
    };
  });
}
