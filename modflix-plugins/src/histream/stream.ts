import type { ProviderContext, Stream } from '../types';
import { normalizeQualityLabel, parseJsonSafe, qualitySortValue } from '../lib/http';
import { DEFAULT_UA, hiStreamJson } from './shared';

const PREFERRED = ['fsl2', 'fsl', 'server1', 'gdirect', 'pixel'];
const BLOCKED = new Set(['ten']);

function normalizeDirectUrl(rawUrl: string): string {
  const s = String(rawUrl || '').trim();
  const pd = s.match(/^(https?:\/\/(?:www\.)?pixeldrain\.(?:dev|com|net))\/u\/([a-zA-Z0-9_-]+)/i);
  if (pd) return `${pd[1]}/api/file/${pd[2]}`;
  return s;
}

async function probeDirectUrl(
  url: string,
  ctx: ProviderContext,
  signal?: AbortSignal
): Promise<{ ok: boolean; ext: 'mkv' | 'mp4' }> {
  const fallbackExt: 'mkv' | 'mp4' = /\.mkv(?:$|[?#])/i.test(url) ? 'mkv' : 'mp4';
  try {
    const res = await ctx.fetch(url, {
      method: 'GET',
      headers: {
        'User-Agent': DEFAULT_UA,
        'Accept-Encoding': 'identity',
        Range: 'bytes=0-63',
      },
      timeoutMs: 6000,
      signal,
    });
    if (!res || (res.status !== 200 && res.status !== 206)) {
      return { ok: false, ext: fallbackExt };
    }
    const ct = String(res.headers['content-type'] || res.headers['Content-Type'] || '').toLowerCase();
    if (
      ct.includes('text/html') ||
      ct.includes('application/json') ||
      ct.includes('text/plain') ||
      ct.includes('application/xml')
    ) {
      return { ok: false, ext: fallbackExt };
    }
    const ext: 'mkv' | 'mp4' =
      ct.includes('matroska') || /\.mkv(?:$|[?#])/i.test(url) ? 'mkv' : 'mp4';
    return { ok: true, ext };
  } catch {
    return { ok: false, ext: fallbackExt };
  }
}

async function resolveHosts(hosts: any[], label: string, ctx: ProviderContext, signal?: AbortSignal): Promise<Stream[]> {
  const ordered = hosts
    .filter((h) => h && h.k)
    .sort((a, b) => {
      const s = (h: any) => (String(h.id || '').toLowerCase() === 'vcloud' ? 100 : 50);
      return s(b) - s(a);
    });

  const out: Stream[] = [];
  for (const host of ordered.slice(0, 3)) {
    const dl = await hiStreamJson(`/sapi/dl?k=${encodeURIComponent(String(host.k))}`, ctx, signal);
    const opts: any[] = Array.isArray(dl?.options) ? dl.options : [];
    const sortedOpts = opts
      .filter((o) => o && (o.ks || o.k) && !BLOCKED.has(String(o.id || '').toLowerCase()))
      .sort((a, b) => {
        const ai = PREFERRED.indexOf(String(a.id || '').toLowerCase());
        const bi = PREFERRED.indexOf(String(b.id || '').toLowerCase());
        return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
      });

    for (const opt of sortedOpts.slice(0, 5)) {
      const optKey = opt.ks || opt.k;
      const go = await hiStreamJson(`/sapi/go?k=${encodeURIComponent(String(optKey))}&m=u`, ctx, signal);
      const rawUrl = String(go?.url || go?.link || '').trim();
      if (!/^https?:\/\//i.test(rawUrl)) continue;
      const mediaUrl = normalizeDirectUrl(rawUrl);
      const probed = await probeDirectUrl(mediaUrl, ctx, signal);
      if (!probed.ok) continue;
      const isPixel = /pixeldrain\./i.test(mediaUrl);
      const hostLabel = isPixel ? 'Pixeldrain' : String(opt.id || host.id || 'Direct');
      const quality = normalizeQualityLabel(label || dl?.file || mediaUrl);
      out.push({
        server: `HiStream ${hostLabel} [${quality}]`,
        link: mediaUrl,
        type: probed.ext,
        quality,
        tags: [quality, probed.ext.toUpperCase()],
        headers: { 'User-Agent': DEFAULT_UA },
      });
      if (out.length >= 2) break;
    }
    if (out.length >= 4) break;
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
    let hosts: any[] = Array.isArray(parsed?.hosts) ? parsed.hosts : [];
    const label = String(parsed?.label || '');

    if (hosts.length === 0 && parsed?.groupKey) {
      const g = await hiStreamJson(`/sapi/g?k=${encodeURIComponent(String(parsed.groupKey))}`, providerContext, signal);
      hosts = Array.isArray(g?.items?.[0]?.hosts) ? g.items[0].hosts : [];
    }
    const streams = await resolveHosts(hosts, label, providerContext, signal);
    const seen = new Set<string>();
    const deduped = streams.filter((s) => {
      if (seen.has(s.link)) return false;
      seen.add(s.link);
      return true;
    });
    deduped.sort((a, b) => qualitySortValue(b.quality) - qualitySortValue(a.quality));
    return deduped;
  } catch {
    return [];
  }
}
