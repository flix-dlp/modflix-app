import type { ProviderContext, Stream, TextTrack } from '../types';
import { mimeFromSubUrl, parseJsonSafe } from '../lib/http';
import {
  DEFAULT_UA,
  getActiveVerifyBase,
  net77GetJson,
  net77MobileGetJson,
  net77MobileHeaders,
  net77Headers,
} from './shared';

/**
 * Detects NetMirror's known 10-minute ad/decoy placeholder video (`files/220884/`),
 * unverified `in=unknown::` redirects, and broken empty-host `https:///` URLs.
 */
function isValidVideoLine(urlLine: string): boolean {
  const s = String(urlLine || '').trim();
  if (!/^https?:\/\/[^/\s]+\/.+/i.test(s)) return false;
  if (/\/files\/220884\//i.test(s)) return false;
  if (/[?&]in=unknown::/i.test(s)) return false;
  return true;
}

function inspectMasterPlaylist(m3u8: string, baseUrl: string): {
  valid: boolean;
  subs: TextTrack[];
  audioBadge: string;
  quality: string;
} {
  const subs: TextTrack[] = [];
  const audios: string[] = [];
  const seenAudio = new Set<string>();
  let has1080 = false;
  let has720 = false;
  let validVideoCount = 0;

  if (!m3u8 || !m3u8.includes('#EXTM3U')) {
    return { valid: false, subs, audioBadge: '', quality: 'Auto' };
  }
  // Immediate reject for NetMirror ad/decoy master playlist
  if (/\/files\/220884\//i.test(m3u8) || /[?&]in=unknown::/i.test(m3u8)) {
    return { valid: false, subs, audioBadge: '', quality: 'Auto' };
  }

  const lines = m3u8.split(/\r?\n/);
  let expectStreamUrl = false;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (expectStreamUrl && !line.startsWith('#')) {
      expectStreamUrl = false;
      let abs = line;
      try {
        abs = new URL(line, baseUrl).toString();
      } catch {}
      if (isValidVideoLine(abs)) {
        validVideoCount++;
      }
      continue;
    }

    if (line.startsWith('#EXT-X-MEDIA:TYPE=AUDIO')) {
      const nameM = line.match(/NAME="([^"]+)"/);
      const langM = line.match(/LANGUAGE="([^"]+)"/);
      const code = (
        (langM && langM[1].length >= 2 && langM[1].length <= 3 ? langM[1] : '') ||
        (nameM ? nameM[1].replace(/^(?:\[\d+\]|\d+\.)\s*/, '').split(' ')[0].slice(0, 3) : '')
      )
        .trim()
        .toUpperCase();
      if (code && code !== 'UND' && code !== 'UNK' && !seenAudio.has(code)) {
        seenAudio.add(code);
        audios.push(code);
      }
    } else if (line.startsWith('#EXT-X-MEDIA:TYPE=SUBTITLES')) {
      const name = line.match(/NAME="([^"]+)"/)?.[1]?.replace(/^(?:\[\d+\]|\d+\.)\s*/, '') || 'Subtitle';
      const lang = line.match(/LANGUAGE="([^"]+)"/)?.[1] || 'en';
      const uri = line.match(/URI="([^"]+)"/)?.[1];
      if (!uri) continue;
      const raw = uri.replace(/\.m3u8(?=\?|$)/i, '.vtt');
      let abs = raw;
      try {
        abs = new URL(raw, baseUrl).toString();
      } catch {}
      subs.push({ title: name, language: lang, type: mimeFromSubUrl(abs), uri: abs });
    } else if (line.startsWith('#EXT-X-STREAM-INF:')) {
      if (/1920x1080/i.test(line)) has1080 = true;
      if (/1280x720/i.test(line)) has720 = true;
      expectStreamUrl = true;
    }
  }

  // Some playlists are direct media playlists with #EXTINF instead of #EXT-X-STREAM-INF
  const valid = validVideoCount > 0 || (m3u8.includes('#EXTINF:') && !/\/files\/220884\//i.test(baseUrl));
  const audioBadge =
    audios.length > 1
      ? `MULTI · ${audios.slice(0, 4).join('/')}`
      : audios[0] || '';
  const quality = has1080 ? '1080p' : has720 ? '720p' : 'Auto';
  return { valid, subs, audioBadge, quality };
}

function extractPlaylistTracks(rawTracks: any[]): TextTrack[] {
  const subs: TextTrack[] = [];
  if (!Array.isArray(rawTracks)) return subs;
  for (const t of rawTracks) {
    if (!t || t.kind !== 'captions' || !t.file) continue;
    let url = String(t.file).replace(/\\\//g, '/').trim();
    if (url.startsWith('//')) url = 'https:' + url;
    if (!/^https?:\/\//i.test(url)) continue;
    subs.push({
      title: String(t.label || 'Subtitle'),
      language: String(t.label || 'en').slice(0, 2).toLowerCase(),
      type: mimeFromSubUrl(url),
      uri: url,
    });
  }
  return subs;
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
    const playId = String(parsed?.playId || link);
    const ott = String(parsed?.ott || 'hs');
    const titleHint = String(parsed?.title || 'video');

    // 1) Try live net90.cc /mobile/{ott}/playlist.php first
    const mobilePl = await net77MobileGetJson(
      `/playlist.php?id=${encodeURIComponent(playId)}&t=${encodeURIComponent(titleHint)}`,
      ott,
      providerContext,
      signal
    );

    const mobileEntry = Array.isArray(mobilePl) ? mobilePl[0] : null;
    const mobileSources: any[] = Array.isArray(mobileEntry?.sources) ? mobileEntry.sources : [];
    const baseSubs = extractPlaylistTracks(mobileEntry?.tracks);
    const activeBase = getActiveVerifyBase();
    const mobHdrs = await net77MobileHeaders(providerContext, false);
    const mediaHeaders = {
      'User-Agent': DEFAULT_UA,
      Referer: `${activeBase}/`,
      ...(mobHdrs.Cookie ? { Cookie: mobHdrs.Cookie } : {}),
    };

    const candidates: Stream[] = [];
    if (mobileSources.length > 0) {
      // Pick best source (Auto / Mid HD) and validate against ad/decoy playlists
      const ordered = [...mobileSources].sort((a, b) => {
        const score = (s: any) => (/1080|full/i.test(s?.label || '') ? 3 : /auto/i.test(s?.label || '') ? 2 : 1);
        return score(b) - score(a);
      });

      for (const src of ordered.slice(0, 2)) {
        const rawFile = String(src?.file || '').trim();
        if (!rawFile) continue;
        const absUrl = /^https?:\/\//i.test(rawFile)
          ? rawFile
          : `${activeBase}${rawFile.startsWith('/') ? '' : '/'}${rawFile}`;

        try {
          const plRes = await providerContext.fetch(absUrl, {
            headers: mediaHeaders,
            timeoutMs: 8000,
            signal,
          });
          if (!plRes.ok) continue;
          const text = await plRes.text();
          const info = inspectMasterPlaylist(text, absUrl);
          if (!info.valid) {
            // Skip ad/decoy (`220884` / `in=unknown::`) and malformed URLs!
            continue;
          }
          const mergedSubs = info.subs.length > 0 ? info.subs : baseSubs;
          const tags = [ott.toUpperCase(), info.quality, 'HLS'];
          if (info.audioBadge) tags.push(info.audioBadge);
          candidates.push({
            server: `Net77 [${ott.toUpperCase()}]${info.audioBadge ? ` (${info.audioBadge})` : ''} - ${info.quality}`,
            link: absUrl,
            type: 'm3u8',
            quality: info.quality,
            tags,
            headers: mediaHeaders,
            subtitles: mergedSubs.length > 0 ? mergedSubs : undefined,
          });
          break; // Valid non-ad master playlist found
        } catch {}
      }
    }

    if (candidates.length > 0) return candidates;

    // 2) Fallback to NewTV API if online (with strict same ad/decoy validation!)
    const json = await net77GetJson(
      `/newtv/player.php?id=${encodeURIComponent(playId)}`,
      ott,
      providerContext,
      signal
    );
    const status = String(json?.status || '').toLowerCase();
    const usertoken = String(json?.usertoken || '').toLowerCase();
    const videoUrl = String(json?.video_link || '').trim();
    if (!videoUrl || status !== 'ok' || usertoken === 'none') return [];

    const ntHdrs = await net77Headers(ott, providerContext, false);
    const referer =
      json?.referer && /^https?:\/\//i.test(String(json.referer))
        ? String(json.referer).replace(/\/+$/, '') + '/'
        : `${getActiveVerifyBase()}/`;
    const ntMediaHeaders = {
      'User-Agent': DEFAULT_UA,
      Referer: referer,
      ...(ntHdrs.Cookie ? { Cookie: ntHdrs.Cookie } : {}),
    };

    const pl = await providerContext.fetch(videoUrl, {
      headers: ntMediaHeaders,
      timeoutMs: 7000,
      signal,
    });
    if (!pl.ok) return [];
    const text = await pl.text();
    const info = inspectMasterPlaylist(text, videoUrl);
    if (!info.valid) return [];

    const tags = [ott.toUpperCase(), info.quality, 'HLS'];
    if (info.audioBadge) tags.push(info.audioBadge);
    return [
      {
        server: `Net77 [${ott.toUpperCase()}]${info.audioBadge ? ` (${info.audioBadge})` : ''} - ${info.quality}`,
        link: videoUrl,
        type: 'm3u8',
        quality: info.quality,
        tags,
        headers: ntMediaHeaders,
        subtitles: info.subs.length > 0 ? info.subs : undefined,
      },
    ];
  } catch {
    return [];
  }
}
