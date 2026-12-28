import type { EpisodeLink, ProviderContext } from '../types';
import { CHANNEL, CLIENT, LANG, PKG, castleGet, extractDataBlock } from './shared';

export async function getEpisodes({
  url,
  providerContext,
}: {
  url: string;
  providerContext: ProviderContext;
}): Promise<EpisodeLink[]> {
  const movieId = String(url || '').trim();
  const path =
    `/film-api/v1.9.9/movie?channel=${CHANNEL}&clientType=${CLIENT}` +
    `&lang=${LANG}&movieId=${encodeURIComponent(movieId)}&packageName=${PKG}`;
  const det = extractDataBlock(await castleGet(path, providerContext));
  const episodes = Array.isArray(det.episodes) ? det.episodes : [];

  return episodes
    .filter((ep: any) => ep && ep.id)
    .map((ep: any) => {
      const tracks = Array.isArray(ep.tracks)
        ? ep.tracks
            .filter((t: any) => t && t.existIndividualVideo && t.languageId)
            .map((t: any) => ({
              id: String(t.languageId),
              name: String(t.languageName || t.abbreviate || 'Audio'),
            }))
        : [];
      const epNum = Number(ep.number || 1);
      const extra = ep.title && String(ep.title) !== String(epNum) ? ` - ${ep.title}` : '';
      return {
        episodeNumber: epNum,
        title: `Episode ${epNum}${extra}`.trim(),
        image: ep.coverImage || undefined,
        link: JSON.stringify({ movieId, episodeId: String(ep.id), tracks }),
      };
    });
}
