import type { Post, ProviderContext } from '../types';
import {
  CHANNEL,
  CLIENT,
  LANG,
  PKG,
  castleGet,
  extractDataBlock,
  isAdultCastleItem,
  pickImage,
} from './shared';

function mapRows(rows: any[]): Post[] {
  const seen = new Set<string>();
  const out: Post[] = [];
  for (const item of rows) {
    if (!item || isAdultCastleItem(item)) continue;
    const id = String(item.redirectId || item.id || item.redirectIdStr || '').trim();
    const title = String(item.title || item.name || '').trim();
    if (!id || !title || seen.has(id)) continue;
    if (item.movieType === undefined && item.redirectType === 6) continue;
    seen.add(id);
    const score = item.score != null && Number(item.score) > 0 ? Number(item.score) : undefined;
    out.push({
      title,
      link: id,
      image: pickImage(item),
      background: item.coverHorizontalImage || undefined,
      rating: score ? Number(score.toFixed(1)) : undefined,
      cornerTag: score ? `★ ${score.toFixed(1)}` : undefined,
      tag: item.indiaResolutionLabel ? String(item.indiaResolutionLabel) : undefined,
      type: item.movieType === 1 || item.movieType === 3 ? 'series' : 'movie',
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
  const path =
    `/film-api/v1.1.0/movie/searchByKeyword?channel=${CHANNEL}&clientType=${CLIENT}` +
    `&keyword=${encodeURIComponent(q)}&lang=${LANG}&mode=1&packageName=${PKG}&page=${page}&size=30`;
  const dec = await castleGet(path, providerContext, signal);
  return mapRows(extractDataBlock(dec).rows || []);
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
  if (f.startsWith('search:')) {
    return getSearchPosts({ searchQuery: f.slice(7), page, signal, providerContext });
  }

  const wanted = (f.startsWith('row:') ? f.slice(4) : f).toLowerCase().trim();
  const path = `/film-api/v0.1/category/home?channel=${CHANNEL}&clientType=${CLIENT}&lang=${LANG}&packageName=${PKG}&mode=1&locationId=1001&page=1&size=25`;
  const dec = await castleGet(path, providerContext, signal);
  const rows: any[] = extractDataBlock(dec).rows || [];
  const valid = rows.filter(
    (r) => r && !isAdultCastleItem(r) && Array.isArray(r.contents) && r.contents.length > 0 && r.type !== 6 && r.type !== 8
  );
  const match =
    valid.find((r) => String(r.name || '').toLowerCase().trim() === wanted) ||
    valid.find((r) => wanted && String(r.name || '').toLowerCase().includes(wanted)) ||
    valid[0];
  if (!match) return [];
  const posts = mapRows(match.contents);
  const pageSize = 24;
  const start = (Math.max(1, page) - 1) * pageSize;
  return posts.slice(start, start + pageSize);
}
