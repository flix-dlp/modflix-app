import type { ProviderContext, Stream, TextTrack } from '../types';
import { mimeFromSubUrl, parseJsonSafe } from '../lib/http';
import { aniFamApi, buildMediaHeaders } from './shared';

function isPlayable(src: any): boolean {
  if (!src?.url) return false;
  const kind = String(src.kind || '').toLowerCase();
  if (kind === 'iframe') return false;
  return /\.m3u8|\.mp4/i.test(String(src.url)) || kind === 'hls' || kind === 'mp4';
}

function mapSubs(raw: any[]): TextTrack[] {
  const seen = new Set<string>();
  const out: TextTrack[] = [];
  for (const s of raw || []) {
    const u = String(s?.url || '').trim();
    if (!u || seen.has(u)) continue;
    seen.add(u);
    out.push({
      title: String(s.label || s.lang || 'Subtitle'),
      language: String(s.lang || 'en'),
      type: mimeFromSubUrl(u),
      uri: u,
    });
  }
  return out;
}

async function fetchTrack(
  episodeId: number | string,
  track: 'sub' | 'dub',
  ctx: ProviderContext,
  signal?: AbortSignal
): Promise<Stream[]> {
  try {
    const resp = await aniFamApi('POST', `api/v1/app/episodes/${encodeURIComponent(String(episodeId))}/play`, ctx, { track }, signal);
    const sources: any[] = Array.isArray(resp?.sources) ? resp.sources : [];
    const direct = sources.filter(isPlayable);
    const unresolved = sources.filter((s) => !isPlayable(s) && s?.server_id != null).slice(0, 2);

    const resolved: any[] = [];
    for (const src of unresolved) {
      const r = await aniFamApi(
        'POST',
        `api/v1/app/episodes/${encodeURIComponent(String(episodeId))}/resolve`,
        ctx,
        { server_id: src.server_id, track },
        signal
      ).catch(() => null);
      if (isPlayable(r)) resolved.push(r);
    }

    const all = [...direct, ...resolved];
    const seen = new Set<string>();
    const out: Stream[] = [];

    for (const src of all) {
      const url = String(src.url);
      const key = url.split('?')[0];
      if (seen.has(key)) continue;
      seen.add(key);

      const isMp4 = String(src.kind || '').toLowerCase() === 'mp4' || /\.mp4(?:$|[?#])/i.test(url);
      const maxH = Array.isArray(src.qualities)
        ? src.qualities.reduce((m: number, q: any) => Math.max(m, Number(q?.height || 0)), 0)
        : 0;
      const quality = maxH >= 2160 ? '4K' : maxH > 0 ? `${maxH}p` : '1080p';
      const label = track === 'dub' ? 'DUB' : 'SUB';
      const serverName = String(src.server || 'Direct');
      const skip =
        Array.isArray(src.skip?.intro) && src.skip.intro.length === 2
          ? [{ title: 'Intro', from: Number(src.skip.intro[0]), to: Number(src.skip.intro[1]) }]
          : undefined;

      const cleanServer = /^anifam\b/i.test(serverName) ? serverName : `AniFam ${serverName}`;
      out.push({
        server: `${cleanServer} [${label}]`,
        link: url,
        type: isMp4 ? 'mp4' : 'm3u8',
        quality,
        tag: label,
        tags: [label, quality, isMp4 ? 'MP4' : 'HLS'],
        headers: buildMediaHeaders(url, src.media_headers),
        subtitles: mapSubs(src.subtitles),
        skip,
      });
    }
    return out;
  } catch {
    return [];
  }
}

export async function getStream({
  link,
  signal,
  providerContext,
}: {
  link: string;
  type: string;
  signal?: AbortSignal;
  providerContext: ProviderContext;
}): Promise<Stream[]> {
  const parsed = parseJsonSafe(link);
  const episodeId = parsed?.episodeId ?? link;
  if (!episodeId) return [];

  const tasks: Promise<Stream[]>[] = [fetchTrack(episodeId, 'sub', providerContext, signal)];
  if (!parsed || parsed.hasDub !== false) {
    tasks.push(fetchTrack(episodeId, 'dub', providerContext, signal));
  }
  const lists = await Promise.all(tasks);
  return lists.flat();
}
