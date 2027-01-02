import type { ProviderContext, Stream, TextTrack } from '../types';
import { formatBytes, mimeFromSubUrl, parseJsonSafe } from '../lib/http';
import { fetchPlayV2 } from './playCrypto';
import {
  BASE_URL,
  DEFAULT_UA,
  H5_API_BASE,
  H5_ORIGIN,
  baseMediaUrl,
  fetchTvBffFallback,
  isUsableMovieBoxStream,
  qRank,
  qualityLabel,
} from './shared';

interface StreamTarget {
  subjectId: string;
  detailPath: string;
  label: string;
  title: string;
}

async function fetchCaptionsFromBase(
  apiBase: string,
  subjectId: string,
  detailPath: string,
  streamObj: any,
  referer: string,
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<TextTrack[]> {
  if (!streamObj?.id || !streamObj?.format) return [];
  const qs = `format=${encodeURIComponent(streamObj.format)}&id=${encodeURIComponent(streamObj.id)}&subjectId=${encodeURIComponent(subjectId)}&detailPath=${encodeURIComponent(detailPath)}`;
  try {
    const res = await providerContext.fetch(`${apiBase}/wefeed-h5api-bff/subject/caption?${qs}`, {
      headers: {
        Cookie: 'token=',
        Accept: 'application/json',
        'User-Agent': DEFAULT_UA,
        'x-client-info': JSON.stringify({ timezone: 'Asia/Colombo' }),
        'x-source': '',
        Referer: referer,
      },
      timeoutMs: 7000,
      signal,
    });
    if (!res.ok) return [];
    const j = parseJsonSafe(await res.text());
    const caps = Array.isArray(j?.data?.captions) ? j.data.captions : [];
    return caps
      .filter((c: any) => c?.url)
      .slice(0, 8)
      .map((c: any) => ({
        uri: String(c.url),
        language: String(c.lan || 'en'),
        title: String(c.lanName || c.lan || 'Subtitle'),
        type: mimeFromSubUrl(String(c.url)),
      }));
  } catch {
    return [];
  }
}

async function fetchCaptions(
  subjectId: string,
  detailPath: string,
  streamObj: any,
  referer: string,
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<TextTrack[]> {
  const primary = await fetchCaptionsFromBase(
    BASE_URL,
    subjectId,
    detailPath,
    streamObj,
    referer,
    providerContext,
    signal
  );
  if (primary.length > 0) return primary;
  return fetchCaptionsFromBase(
    H5_API_BASE,
    subjectId,
    detailPath,
    streamObj,
    referer,
    providerContext,
    signal
  );
}

function labelRank(lbl: string): number {
  const l = lbl.toLowerCase();
  if (l.includes('hindi')) return 95;
  if (l.includes('original')) return 92;
  if (l.includes('english dub') || l === 'english') return 88;
  if (l.includes('english sub')) return 80;
  if (l.includes('tamil')) return 70;
  if (l.includes('telugu')) return 65;
  return 30;
}

async function resolveTargetStreams(
  target: StreamTarget,
  isMovie: boolean,
  se: number,
  ep: number,
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<(Stream & { _score: number })[]> {
  const isSeries = !isMovie;
  const watchQs = `id=${encodeURIComponent(target.subjectId)}&type=%2Fmovie%2Fdetail&detailSe=${isSeries ? se : ''}&detailEp=${isSeries ? ep : ''}&lang=en`;
  const params: [string, string][] = [
    ['subjectId', target.subjectId],
    ['detailPath', target.detailPath],
  ];
  if (isSeries) {
    params.push(['se', String(se)], ['ep', String(ep)]);
  }

  let sources: any[] = [];
  let workingReferer = `${BASE_URL}/movies/${target.detailPath}?${watchQs}`;
  for (const apiBase of [BASE_URL, H5_API_BASE]) {
    const origin = apiBase === BASE_URL ? BASE_URL : H5_ORIGIN;
    const hostReferer = `${origin}/movies/${target.detailPath}?${watchQs}`;
    const reqHeaders: Record<string, string> = {
      Cookie: 'token=',
      Accept: 'application/json',
      'User-Agent': DEFAULT_UA,
      'x-client-info': JSON.stringify({ timezone: 'Asia/Colombo' }),
      'x-source': '',
      Referer: hostReferer,
      Origin: origin,
      'X-Request-Lang': 'en',
    };
    try {
      const { status, data: json } = await fetchPlayV2(
        apiBase,
        params,
        reqHeaders,
        providerContext,
        signal
      );
      if (status < 200 || status >= 300 || json?.code !== 0 || !json?.data) continue;
      const raw = [
        ...(Array.isArray(json.data.streams) ? json.data.streams : []),
        ...(Array.isArray(json.data.hls) ? json.data.hls : []),
        ...(Array.isArray(json.data.dash) ? json.data.dash : []),
      ];
      const usable = raw.filter((s) => isUsableMovieBoxStream(s, isSeries));
      if (usable.length > 0) {
        sources = usable;
        workingReferer = hostReferer;
        break;
      }
    } catch {
      // Try next host
    }
  }

  const referer = workingReferer;

  if (sources.length === 0) {
    sources = await fetchTvBffFallback(
      target.subjectId,
      se,
      ep,
      isSeries,
      providerContext,
      signal
    );
  }
  if (sources.length === 0) return [];

  const subs = await fetchCaptions(
    target.subjectId,
    target.detailPath,
    sources[0],
    referer,
    providerContext,
    signal
  );

  const out: (Stream & { _score: number })[] = [];
  const seenBase = new Set<string>();
  for (const s of sources) {
    const rawUrl = String(s?.url || '').trim();
    const base = baseMediaUrl(rawUrl);
    if (!base || seenBase.has(base)) continue;
    seenBase.add(base);

    const fmt = String(s.format || '').toUpperCase();
    const isDash = fmt === 'DASH' || fmt === 'MPD' || /\.mpd(\?|$)/i.test(rawUrl);
    const isHls = fmt === 'HLS' || fmt === 'M3U8' || /\.m3u8(\?|$)/i.test(rawUrl);
    const type = isDash ? 'mpd' : isHls ? 'm3u8' : 'mp4';
    const q = s.isSameUrlMultiRes ? 'Auto' : qualityLabel(s.resolutions, rawUrl);
    const size = formatBytes(s.size);

    const hdrs: Record<string, string> = {
      Referer: `${BASE_URL}/`,
      Origin: BASE_URL,
      'User-Agent': DEFAULT_UA,
    };
    if (
      s.signHeaderKey &&
      s.signCookie &&
      /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(String(s.signHeaderKey))
    ) {
      hdrs[String(s.signHeaderKey)] = String(s.signCookie);
    }

    const tags = [target.label, q, type.toUpperCase()];
    if (size) tags.push(size);

    out.push({
      server: `MovieBox [${target.label}]${size ? ` (${size})` : ''}`,
      link: rawUrl,
      type,
      quality: q,
      tag: target.label,
      tags,
      headers: hdrs,
      subtitles: subs.length > 0 ? subs : undefined,
      _score: (type === 'mp4' ? 100 : 0) + qRank(q) * 20 + (/hindi/i.test(target.label) ? 15 : 0),
    });
  }
  return out;
}

export async function getStream({
  link,
  type,
  signal,
  providerContext,
}: {
  link: string;
  type: string;
  signal?: AbortSignal;
  providerContext: ProviderContext;
}): Promise<Stream[]> {
  try {
    const parsed = parseJsonSafe(link);
    if (!parsed) return [];
    const subjectId = String(parsed.subjectId || '').trim();
    const detailPath = String(parsed.detailPath || '').trim();
    const title = String(parsed.title || 'MovieBox');
    const isMovie = parsed.isMovie !== undefined ? Boolean(parsed.isMovie) : type !== 'series';
    const se = isMovie ? 0 : Math.max(1, Number(parsed.season || 1));
    const ep = isMovie ? 0 : Math.max(1, Number(parsed.episode || 1));

    const targets: StreamTarget[] = [];
    const seen = new Set<string>();
    const addTarget = (sid: any, dp: any, lbl: string) => {
      const id = String(sid || '').trim();
      const path = String(dp || '').trim();
      if (!id || !path || seen.has(id)) return;
      seen.add(id);
      targets.push({ subjectId: id, detailPath: path, label: lbl, title });
    };

    const dubs = Array.isArray(parsed.dubs) ? parsed.dubs : [];
    for (const d of dubs) {
      addTarget(d?.subjectId, d?.detailPath, String(d?.label || 'Dub'));
    }
    if (subjectId && detailPath) {
      addTarget(subjectId, detailPath, /hindi/i.test(title) ? 'Hindi' : 'Original');
    }

    targets.sort((a, b) => labelRank(b.label) - labelRank(a.label));

    const batches = await Promise.all(
      targets
        .slice(0, 4)
        .map((t) => resolveTargetStreams(t, isMovie, se, ep, providerContext, signal).catch(() => []))
    );

    const merged: (Stream & { _score: number })[] = [];
    const seenUrl = new Set<string>();
    for (const batch of batches) {
      for (const s of batch) {
        const key = baseMediaUrl(s.link);
        if (!key || seenUrl.has(key)) continue;
        seenUrl.add(key);
        merged.push(s);
      }
    }

    merged.sort((a, b) => b._score - a._score);
    return merged.map(({ _score, ...rest }) => rest);
  } catch {
    return [];
  }
}
