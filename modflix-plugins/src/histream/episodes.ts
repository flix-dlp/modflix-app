import type { EpisodeLink, ProviderContext } from '../types';
import { parseJsonSafe } from '../lib/http';
import { hiStreamJson } from './shared';

export async function getEpisodes({
  url,
  providerContext,
}: {
  url: string;
  providerContext: ProviderContext;
}): Promise<EpisodeLink[]> {
  const parsed = parseJsonSafe(url);
  const groupKey = parsed?.groupKey || url;
  if (!groupKey) return [];
  const json = await hiStreamJson(`/sapi/g?k=${encodeURIComponent(String(groupKey))}`, providerContext);
  const items: any[] = Array.isArray(json?.items) ? json.items : [];

  return items.map((it, idx) => {
    const epNum = parseInt(String(it.ep || idx + 1).replace(/\D+/g, ''), 10) || idx + 1;
    return {
      episodeNumber: epNum,
      title: `Episode ${epNum}${it.title ? ` - ${it.title}` : ''}`,
      link: JSON.stringify({ hosts: it.hosts || [], label: parsed?.label || '' }),
    };
  });
}
