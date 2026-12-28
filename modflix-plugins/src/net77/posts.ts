import type { Post, ProviderContext } from '../types';
import { OTT_PLATFORMS, net77GetJson, net77MobileGetJson, posterFor } from './shared';

function mapRows(rows: any[], ott: string, ottName: string): Post[] {
  const out: Post[] = [];
  for (const r of rows) {
    if (!r?.id || !r?.t) continue;
    const id = String(r.id);
    const yr = r.y ? parseInt(String(r.y), 10) : undefined;
    out.push({
      title: String(r.t),
      link: JSON.stringify({ id, ott, title: String(r.t) }),
      image: posterFor(id, ott),
      tag: ottName,
      year: yr && yr >= 1900 && yr <= 2100 ? yr : undefined,
      type: r.r && /season|series/i.test(String(r.r)) ? 'series' : undefined,
    });
  }
  return out;
}

async function searchSingleOtt(
  ott: { id: string; name: string },
  query: string,
  ctx: ProviderContext,
  signal?: AbortSignal
): Promise<Post[]> {
  const qPath = `/search.php?s=${encodeURIComponent(query)}`;
  // Prefer live fast net90.cc /mobile endpoints; fall back to NewTV API if needed
  let json = await net77MobileGetJson(qPath, ott.id, ctx, signal);
  if (!json || !Array.isArray(json.searchResult) || json.searchResult.length === 0) {
    json = await net77GetJson(`/newtv${qPath}`, ott.id, ctx, signal);
  }
  return mapRows(Array.isArray(json?.searchResult) ? json.searchResult : [], ott.id, ott.name);
}

export async function getSearchPosts({
  searchQuery,
  signal,
  providerContext,
}: {
  searchQuery: string;
  page?: number;
  signal?: AbortSignal;
  providerContext: ProviderContext;
}): Promise<Post[]> {
  const q = String(searchQuery || '').trim();
  if (!q) return [];
  const results = await Promise.all(
    OTT_PLATFORMS.map((ott) => searchSingleOtt(ott, q, providerContext, signal))
  );
  return results.flat();
}

export async function getPosts({
  filter,
  signal,
  providerContext,
}: {
  filter: string;
  page?: number;
  signal?: AbortSignal;
  providerContext: ProviderContext;
}): Promise<Post[]> {
  const parts = String(filter || '').split(':');
  const ottId = parts[0] === 'ott' && parts[1] ? parts[1] : 'hs';
  const query = parts[0] === 'ott' && parts[2] ? parts.slice(2).join(':') : filter || 'special';
  const ott = OTT_PLATFORMS.find((p) => p.id === ottId) || OTT_PLATFORMS[0];
  return searchSingleOtt(ott, query, providerContext, signal);
}
