import type { Post, ProviderContext } from '../types';
import { aniFamApi, fullImg } from './shared';

function mapItems(list: any[]): Post[] {
  const seen = new Set<string>();
  const out: Post[] = [];
  for (const item of list) {
    if (!item || !item.id) continue;
    const id = String(item.id);
    if (seen.has(id)) continue;
    seen.add(id);
    const title = String(item.title || item.title_romaji || item.title_jp || 'Anime');
    const score = item.score != null && Number(item.score) > 0 ? Number(item.score) : undefined;
    out.push({
      title,
      link: id,
      image: fullImg(item.poster),
      background: fullImg(item.banner || item.poster),
      type: String(item.type || '').toLowerCase() === 'movie' ? 'movie' : 'series',
      isAnime: true,
      rating: score ? Number(score.toFixed(1)) : undefined,
      cornerTag: score ? `★ ${score.toFixed(1)}` : undefined,
      tag: item.dub ? 'SUB/DUB' : 'SUB',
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
  const res = await aniFamApi(
    'GET',
    `api/v1/app/search?q=${encodeURIComponent(q)}&page=${page}`,
    providerContext,
    undefined,
    signal
  );
  return mapItems(Array.isArray(res?.data) ? res.data : []);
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
  const q = f.startsWith('search:') ? f.slice(7) : f || 'naruto';
  return getSearchPosts({ searchQuery: q, page, signal, providerContext });
}
