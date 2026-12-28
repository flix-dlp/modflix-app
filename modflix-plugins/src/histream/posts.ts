import type { Post, ProviderContext } from '../types';
import { hiStreamJson } from './shared';

function mapItems(items: any[]): Post[] {
  const seen = new Set<string>();
  const out: Post[] = [];
  for (const it of items) {
    if (!it || !it.id) continue;
    const id = String(it.id);
    if (seen.has(id)) continue;
    seen.add(id);
    const title = String(it.title || it.full || 'Untitled');
    const kind = String(it.kind || '').toLowerCase();
    out.push({
      title,
      link: id,
      image: String(it.poster || it.image || it.cover || ''),
      year: it.year ? Number(it.year) : undefined,
      type: kind === 'series' || kind === 'tv' ? 'series' : 'movie',
      tag: it.quality || (it.season ? `S${it.season}` : undefined),
    });
  }
  return out;
}

export async function getSearchPosts({
  searchQuery,
  page = 1,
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
  const json = await hiStreamJson(
    `/sapi/search?q=${encodeURIComponent(q)}&page=${page}`,
    providerContext,
    signal
  );
  return mapItems(Array.isArray(json?.items) ? json.items : []);
}

export async function getPosts({
  filter,
  page = 1,
  signal,
  providerContext,
}: {
  filter: string;
  page?: number;
  signal?: AbortSignal;
  providerContext: ProviderContext;
}): Promise<Post[]> {
  const f = String(filter || '');
  const q = f.startsWith('search:') ? f.slice(7) : f || 'hindi';
  return getSearchPosts({ searchQuery: q, page, signal, providerContext });
}
