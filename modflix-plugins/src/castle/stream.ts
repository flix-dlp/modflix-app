import type { ProviderContext, Stream, TextTrack } from '../types';
import { formatBytes, mimeFromSubUrl, normalizeQualityLabel, parseJsonSafe, qualitySortValue } from '../lib/http';
import {
  APK_SIGN_KEY,
  CHANNEL,
  CLIENT,
  LANG,
  PKG,
  PLAYBACK_HEADERS,
  castleGet,
  castlePost,
  extractDataBlock,
} from './shared';

function isSignedUrl(u: string): boolean {
  return /(?:Signature|KeyName|Expires)=/i.test(String(u || ''));
}

function detectQuality(u: string, fallback: string): string {
  if (/\/(?:2160|4k)\//i.test(u)) return '4K';
  if (/\/1080\//i.test(u)) return '1080p';
  if (/\/720\//i.test(u)) return '720p';
  if (/\/480\//i.test(u)) return '480p';
  if (/\/360\//i.test(u)) return '360p';
  return fallback;
}

function resToQuality(code: number): string {
  return code === 1 ? '480p' : code === 2 ? '720p' : code === 3 ? '1080p' : code === 4 ? '4K' : '720p';
}

function langPriority(name: string): number {
  const l = name.toLowerCase();
  if (l.includes('hindi')) return 100;
  if (l.includes('dual') || l.includes('multi')) return 90;
  if (l.includes('english')) return 80;
  if (l.includes('tamil')) return 60;
  if (l.includes('telugu')) return 55;
  return 20;
}

function extractSubs(block: any): TextTrack[] {
  if (!Array.isArray(block?.subtitles)) return [];
  return block.subtitles
    .filter((s: any) => s && s.url)
    .map((s: any) => ({
      title: String(s.title || s.abbreviate || 'Subtitle'),
      language: String(s.abbreviate || 'en'),
      type: mimeFromSubUrl(String(s.url)),
      uri: String(s.url),
    }));
}

function findSize(videos: any[], qualityLabel: string, fallback?: any): string {
  const match = videos.find((v: any) => v && normalizeQualityLabel(v.resolutionDescription || resToQuality(Number(v.resolution))) === qualityLabel);
  return formatBytes(match?.size ?? fallback);
}

function buildStream(url: string, quality: string, size: string, isPreview: boolean, lang: string, subs: TextTrack[]): Stream {
  const isHls = /\.m3u8(?:$|[?#])/i.test(url);
  // Don't show misleading full-movie byte size on server-side 20m preview clips
  const displaySize = isPreview ? '' : size;
  const tags = [lang, quality, isHls ? 'HLS' : 'MP4'];
  if (isPreview) tags.push('20m Preview');
  if (displaySize) tags.push(displaySize);
  return {
    server: `Castle [${lang}]${isPreview ? ' [20m Preview]' : ''}${displaySize ? ` (${displaySize})` : ''}`,
    link: url,
    type: isHls ? 'm3u8' : 'mp4',
    quality,
    tag: lang,
    tags,
    headers: PLAYBACK_HEADERS,
    subtitles: subs.length > 0 ? subs : undefined,
    isPreview: isPreview || undefined,
  };
}

async function fetchVideo(
  movieId: string,
  episodeId: string,
  languageId: string | undefined,
  resolution: number,
  ctx: ProviderContext,
  signal?: AbortSignal
): Promise<any> {
  const path = `/film-api/v2.0.1/movie/getVideo2?clientType=${CLIENT}&packageName=${PKG}&channel=${CHANNEL}&lang=${LANG}`;
  const body: Record<string, string> = {
    mode: '1',
    appMarket: 'GuanWang',
    clientType: CLIENT,
    woolUser: 'false',
    apkSignKey: APK_SIGN_KEY,
    androidVersion: '13',
    movieId: String(movieId),
    episodeId: String(episodeId),
    isNewUser: 'true',
    resolution: String(resolution),
    packageName: PKG,
  };
  if (languageId) body.languageId = String(languageId);
  return extractDataBlock(await castlePost(path, body, ctx, signal));
}

async function resolveTrack(
  movieId: string,
  episodeId: string,
  languageId: string | undefined,
  langLabel: string,
  ctx: ProviderContext,
  signal?: AbortSignal
): Promise<Stream[]> {
  const baseBlock = await fetchVideo(movieId, episodeId, languageId, 2, ctx, signal);
  if (!baseBlock || baseBlock.permissionDenied || !baseBlock.videoUrl) return [];
  const baseUrl = String(baseBlock.videoUrl);
  if (/\/(?:01_)?erotic\//i.test(baseUrl)) return [];

  const subs = extractSubs(baseBlock);
  const isPreview = Boolean(baseBlock.isPreview || /index_preview|\/preview/i.test(baseUrl));
  const videos = Array.isArray(baseBlock.videos) ? baseBlock.videos : [];
  const out: Stream[] = [];

  if (videos.some((v: any) => v && v.url)) {
    for (const v of videos) {
      if (!v?.url || /\/(?:01_)?erotic\//i.test(String(v.url))) continue;
      const q = normalizeQualityLabel(v.resolutionDescription || resToQuality(Number(v.resolution)));
      out.push(buildStream(String(v.url), q, formatBytes(v.size ?? baseBlock.size), isPreview, langLabel, subs));
    }
    return out;
  }

  const baseQ = detectQuality(baseUrl, '720p');
  out.push(buildStream(baseUrl, baseQ, findSize(videos, baseQ, baseBlock.size), isPreview, langLabel, subs));
  const have = new Set([baseQ]);

  // Fetch genuine signed 480p (res=1) and free 1080p (res=3) URLs — never duplicate 720p
  const extra: Promise<void>[] = [];
  if (videos.some((v: any) => v && Number(v.resolution) === 1 && !v.premiumProPermission) && !have.has('480p')) {
    extra.push(
      fetchVideo(movieId, episodeId, languageId, 1, ctx, signal)
        .then((b) => {
          if (b && !b.permissionDenied && b.videoUrl) {
            const u = String(b.videoUrl);
            const q = detectQuality(u, '480p');
            const prev = Boolean(b.isPreview || /index_preview|\/preview/i.test(u));
            out.push(buildStream(u, q, findSize(videos, q, b.size), prev, langLabel, subs));
            have.add(q);
          }
        })
        .catch(() => {})
    );
  }
  if (videos.some((v: any) => v && Number(v.resolution) === 3 && !v.premiumProPermission) && !have.has('1080p')) {
    extra.push(
      fetchVideo(movieId, episodeId, languageId, 3, ctx, signal)
        .then((b) => {
          if (b && !b.permissionDenied && b.videoUrl) {
            const u = String(b.videoUrl);
            const q = detectQuality(u, '1080p');
            const prev = Boolean(b.isPreview || /index_preview|\/preview/i.test(u));
            out.push(buildStream(u, q, findSize(videos, q, b.size), prev, langLabel, subs));
            have.add(q);
          }
        })
        .catch(() => {})
    );
  }
  await Promise.all(extra);

  // AnyFilm signed-URL guard: never rewrite path segments on signed CDN URLs (403 Error 98)
  if (!isSignedUrl(baseUrl) && baseUrl.includes('/720/')) {
    if (!have.has('1080p')) {
      const u1080 = baseUrl.replace('/720/', '/1080/');
      const probe = await ctx.fetch(u1080, { method: 'HEAD', headers: { 'User-Agent': PLAYBACK_HEADERS['User-Agent'] }, timeoutMs: 3500, signal }).catch(() => null);
      if (probe?.ok) out.push(buildStream(u1080, '1080p', findSize(videos, '1080p'), isPreview, langLabel, subs));
    }
    if (!have.has('480p')) {
      out.push(buildStream(baseUrl.replace('/720/', '/480/'), '480p', findSize(videos, '480p'), isPreview, langLabel, subs));
    }
  }
  return out;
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
  try {
    const parsed = parseJsonSafe(link);
    const movieId = parsed?.movieId ? String(parsed.movieId) : String(link || '').trim();
    let episodeId = parsed?.episodeId ? String(parsed.episodeId) : '';
    let tracks: { id: string; name: string }[] = Array.isArray(parsed?.tracks) ? parsed.tracks : [];

    if (!episodeId && movieId) {
      const det = extractDataBlock(
        await castleGet(`/film-api/v1.9.9/movie?channel=${CHANNEL}&clientType=${CLIENT}&lang=${LANG}&movieId=${encodeURIComponent(movieId)}&packageName=${PKG}`, providerContext, signal)
      );
      const ep = det?.episodes?.[0];
      if (!ep?.id) return [];
      episodeId = String(ep.id);
      tracks = Array.isArray(ep.tracks)
        ? ep.tracks.filter((t: any) => t?.existIndividualVideo && t?.languageId).map((t: any) => ({
            id: String(t.languageId),
            name: String(t.languageName || t.abbreviate || 'Audio'),
          }))
        : [];
    }

    let streams: Stream[] = [];
    if (tracks.length > 0) {
      const top = tracks.slice().sort((a, b) => langPriority(b.name) - langPriority(a.name)).slice(0, 4);
      const lists = await Promise.all(top.map((t) => resolveTrack(movieId, episodeId, t.id, t.name, providerContext, signal).catch(() => [])));
      for (const l of lists) streams.push(...l);
    }
    if (streams.length === 0) {
      streams = await resolveTrack(movieId, episodeId, undefined, 'Multi', providerContext, signal);
    }

    // Merge identical CDN playlist paths across language tracks deterministically
    const byBase = new Map<string, Stream>();
    const out: Stream[] = [];
    for (const s of streams) {
      const key = `${s.link.split('?')[0]}|${s.quality || ''}`;
      const existing = byBase.get(key);
      if (!existing) {
        byBase.set(key, s);
        out.push(s);
      } else if (s.tag && existing.tag && !existing.tag.includes(s.tag)) {
        const merged = `${existing.tag} / ${s.tag}`;
        existing.server = existing.server.replace(`Castle [${existing.tag}]`, `Castle [${merged}]`);
        existing.tag = merged;
      }
    }

  // Sort full non-preview streams ABOVE any 20m preview clip, then by quality descending
  out.sort((a, b) => {
    const pDiff = Number(Boolean(a.isPreview)) - Number(Boolean(b.isPreview));
    if (pDiff !== 0) return pDiff;
    return qualitySortValue(b.quality) - qualitySortValue(a.quality);
  });
    return out;
  } catch (err) {
    console.error('[ModFlix Castle] getStream failed:', err);
    return [];
  }
}
