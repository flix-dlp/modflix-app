import {
  fetchPluginEpisodes,
  fetchPluginMeta,
  fetchPluginStreams,
  loadManifest,
  searchPluginPosts,
} from './vegaEngine';
import type { PluginManifestEntry, PluginPost, PluginStream } from './types';

export interface StreamResolveTarget {
  title: string;
  year?: string;
  imdbId?: string;
  type: 'movie' | 'series';
  season?: number;
  episode?: number;
  preferredProviderId?: string;
}

export interface PrimaryStreamSource {
  entry: PluginManifestEntry;
  link: string;
}

export interface PluginResolveStatus {
  providerId: string;
  providerName: string;
  state: 'searching' | 'found' | 'empty' | 'error';
  count: number;
  error?: string;
}

function normTitle(s: string): string {
  return String(s || '')
    .toLowerCase()
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function pickBestPost(hits: PluginPost[], target: StreamResolveTarget): PluginPost | null {
  if (!hits.length) return null;
  const want = normTitle(target.title);
  if (!want) return hits[0];
  const wantYear = target.year ? Number(target.year) : 0;

  let best: PluginPost | null = null;
  let bestScore = -1;

  for (const h of hits) {
    const got = normTitle(h.title);
    let score = 0;
    if (got === want) score += 100;
    else if (got.startsWith(want) || want.startsWith(got)) score += 65;
    else if (got.includes(want) || want.includes(got)) score += 45;
    else {
      const wTokens = want.split(' ').filter(Boolean);
      const gSet = new Set(got.split(' ').filter(Boolean));
      const overlap = wTokens.filter((t) => gSet.has(t)).length;
      if (wTokens.length > 0 && overlap / wTokens.length >= 0.7) score += 35;
      else continue;
    }

    if (target.type && h.type) {
      if (h.type === target.type) score += 20;
      else score -= 30;
    }
    if (wantYear && h.year) {
      const diff = Math.abs(Number(h.year) - wantYear);
      if (diff === 0) score += 25;
      else if (diff === 1) score += 12;
      else if (diff >= 3) score -= 25;
    }

    if (score > bestScore) {
      bestScore = score;
      best = h;
    }
  }

  return bestScore >= 40 ? best : null;
}

export function scorePluginStream(stream: PluginStream): number {
  const q = (stream.quality || '').toUpperCase();
  let score = 0;
  if (q.includes('4K') || q.includes('2160')) score += 400;
  else if (q.includes('1440')) score += 300;
  else if (q.includes('1080')) score += 200;
  else if (q.includes('720')) score += 120;
  else if (q.includes('480')) score += 60;
  if (stream.subtitles.length > 0) score += 20;
  if (stream.skip && stream.skip.length > 0) score += 10;
  if (stream.isPreview) score -= 500;
  return score;
}

async function resolveFromOnePlugin(
  manifestUrl: string,
  plugin: PluginManifestEntry,
  target: StreamResolveTarget,
  signal?: AbortSignal
): Promise<PluginStream[]> {
  // HiStream supports direct IMDb tt* lookup when provided by a Vega plugin
  let candidateLink = '';
  if (plugin.value === 'histream' && target.imdbId && /^tt\d+/i.test(target.imdbId)) {
    candidateLink = target.imdbId;
  } else {
    const hits = await searchPluginPosts(manifestUrl, plugin, target.title, 1, signal);
    const best = pickBestPost(hits, target);
    if (!best) return [];
    candidateLink = best.link;
  }

  const meta = await fetchPluginMeta(manifestUrl, plugin, candidateLink);
  if (!meta?.linkList?.length) return [];

  if (target.type === 'movie') {
    const grp = meta.linkList[0];
    const direct = grp?.directLinks || [];
    if (direct.length > 0) {
      const settled = await Promise.allSettled(
        direct.slice(0, 3).map((d) =>
          fetchPluginStreams(manifestUrl, plugin, d.link, 'movie', signal)
        )
      );
      return settled.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
    }
    return await fetchPluginStreams(manifestUrl, plugin, candidateLink, 'movie', signal);
  }

  // Series episode matching
  const wantSe = target.season ?? 1;
  const wantEp = target.episode ?? 1;
  const seasonGrp =
    meta.linkList.find((g) => Number(g.seasonNumber) === wantSe) ||
    meta.linkList.find((g) => new RegExp(`(?:season|s)\\s*0*${wantSe}\\b`, 'i').test(g.title)) ||
    meta.linkList[Math.max(0, wantSe - 1)] ||
    meta.linkList[0];

  if (!seasonGrp) return [];
  const eps = seasonGrp.directLinks?.length
    ? seasonGrp.directLinks
    : seasonGrp.episodesLink
      ? await fetchPluginEpisodes(manifestUrl, plugin, seasonGrp.episodesLink)
      : [];

  if (!eps.length) return [];
  const ep =
    eps.find((e) => Number(e.episodeNumber) === wantEp) ||
    eps.find((e) => new RegExp(`\\b(?:ep|episode|e)\\s*0*${wantEp}\\b`, 'i').test(e.title)) ||
    eps[wantEp - 1];

  if (!ep?.link) return [];
  return await fetchPluginStreams(manifestUrl, plugin, ep.link, 'series', signal);
}

/**
 * Vega Stream Resolver.
 * - When `onlyPrimary` is true and `primary` is supplied, queries ONLY the selected plugin
 *   (no other providers appear in Streams or Downloads).
 * - Otherwise queries `primary` first and other enabled plugins in parallel.
 */
export async function resolveStreamsAcrossPlugins(
  manifestUrl: string,
  disabledProviderIds: string[],
  target: StreamResolveTarget,
  onUpdate: (streams: PluginStream[], statuses: PluginResolveStatus[]) => void,
  signal?: AbortSignal,
  primary?: PrimaryStreamSource,
  onlyPrimary = false
): Promise<{ streams: PluginStream[]; statuses: PluginResolveStatus[] }> {
  const manifest = await loadManifest(manifestUrl);
  type TaskItem = { plugin: PluginManifestEntry; directLink?: string };
  let tasks: TaskItem[];

  if (onlyPrimary) {
    if (primary) {
      tasks = [{ plugin: primary.entry, directLink: primary.link }];
    } else if (target.preferredProviderId) {
      const picked = manifest.find((p) => p.value === target.preferredProviderId);
      tasks = picked ? [{ plugin: picked }] : [];
    } else {
      tasks = [];
    }
  } else {
    const others = manifest.filter(
      (p) =>
        !disabledProviderIds.includes(p.value) &&
        (!primary || p.value !== primary.entry.value)
    );
    tasks = [
      ...(primary ? [{ plugin: primary.entry, directLink: primary.link }] : []),
      ...others.map((plugin) => ({ plugin })),
    ];
  }

  if (tasks.length === 0) {
    onUpdate([], []);
    return { streams: [], statuses: [] };
  }

  const statuses: PluginResolveStatus[] = tasks.map((t) => ({
    providerId: t.plugin.value,
    providerName: t.plugin.display_name,
    state: 'searching',
    count: 0,
  }));

  const seenLinks = new Set<string>();
  const collected: PluginStream[] = [];
  onUpdate([], [...statuses]);

  const sortAndEmit = () => {
    const sorted = [...collected].sort((a, b) => scorePluginStream(b) - scorePluginStream(a));
    onUpdate(sorted, [...statuses]);
  };

  await Promise.allSettled(
    tasks.map(async (task, idx) => {
      try {
        const res = task.directLink
          ? await fetchPluginStreams(manifestUrl, task.plugin, task.directLink, target.type, signal)
          : await resolveFromOnePlugin(manifestUrl, task.plugin, target, signal);
        if (signal?.aborted) return;
        let added = 0;
        for (const s of res) {
          if (!s?.link || seenLinks.has(s.link)) continue;
          seenLinks.add(s.link);
          collected.push(s);
          added++;
        }
        statuses[idx] = {
          ...statuses[idx],
          state: added > 0 ? 'found' : 'empty',
          count: added,
        };
      } catch (e: any) {
        if (signal?.aborted) return;
        statuses[idx] = {
          ...statuses[idx],
          state: 'error',
          count: 0,
          error: e?.message || 'Failed',
        };
      }
      sortAndEmit();
    })
  );

  const finalSorted = [...collected].sort((a, b) => scorePluginStream(b) - scorePluginStream(a));
  return { streams: finalSorted, statuses };
}
