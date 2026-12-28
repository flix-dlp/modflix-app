import type { EpisodeLink, ProviderContext } from '../types';
import { parseJsonSafe } from '../lib/http';
import { net77GetJson, net77MobileGetJson } from './shared';

export async function getEpisodes({
  url,
  providerContext,
}: {
  url: string;
  providerContext: ProviderContext;
}): Promise<EpisodeLink[]> {
  const parsed = parseJsonSafe(url);
  const seasonId = String(parsed?.seasonId || url);
  const seriesId = String(parsed?.seriesId || seasonId);
  const ott = String(parsed?.ott || 'hs');
  const out: EpisodeLink[] = [];
  const seen = new Set<string>();

  for (let page = 1; page <= 6; page++) {
    let json = await net77MobileGetJson(
      `/episodes.php?s=${encodeURIComponent(seasonId)}&series=${encodeURIComponent(seriesId)}&page=${page}`,
      ott,
      providerContext
    );
    if (!json || !Array.isArray(json.episodes) || json.episodes.length === 0) {
      if (page === 1) {
        json = await net77GetJson(
          `/newtv/episodes.php?id=${encodeURIComponent(seasonId)}&page=${page}`,
          ott,
          providerContext
        );
      } else {
        break;
      }
    }
    const list: any[] = Array.isArray(json?.episodes) ? json.episodes : [];
    if (list.length === 0) break;
    for (const ep of list) {
      if (!ep?.id) continue;
      const epId = String(ep.id);
      if (seen.has(epId)) continue;
      seen.add(epId);
      const num = parseInt(String(ep.ep || '').replace(/\D+/g, ''), 10) || out.length + 1;
      out.push({
        episodeNumber: num,
        title: `Episode ${num}${ep.t ? ` - ${ep.t}` : ''}`,
        description: ep.time ? `Duration: ${ep.time}` : undefined,
        link: JSON.stringify({ playId: epId, ott, title: String(ep.t || `Episode ${num}`) }),
      });
    }
    if (json?.nextPageShow === 0 || list.length < 10) break;
  }
  return out;
}
