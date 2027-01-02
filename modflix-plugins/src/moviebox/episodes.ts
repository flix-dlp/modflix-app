import type { EpisodeLink } from '../types';
import { parseJsonSafe } from '../lib/http';

export async function getEpisodes({
  url,
}: {
  url: string;
}): Promise<EpisodeLink[]> {
  const parsed = parseJsonSafe(url);
  if (!parsed) return [];
  const subjectId = String(parsed.subjectId || '').trim();
  const detailPath = String(parsed.detailPath || '').trim();
  const title = String(parsed.title || 'Episode');
  const season = Number(parsed.season || 1);
  const maxEp = Math.max(1, Math.min(2500, Number(parsed.maxEp || 1)));
  const dubs = Array.isArray(parsed.dubs) ? parsed.dubs : [];

  const out: EpisodeLink[] = [];
  for (let ep = 1; ep <= maxEp; ep++) {
    const sStr = String(season).padStart(2, '0');
    const eStr = String(ep).padStart(2, '0');
    out.push({
      seasonNumber: season,
      episodeNumber: ep,
      title: `Episode ${ep} (S${sStr}E${eStr})`,
      link: JSON.stringify({
        subjectId,
        detailPath,
        title,
        isMovie: false,
        season,
        episode: ep,
        dubs,
      }),
    });
  }
  return out;
}
