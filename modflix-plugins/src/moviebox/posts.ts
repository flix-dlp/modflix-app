import type { Post, ProviderContext } from '../types';
import {
  extractBackdrop,
  extractPoster,
  getHomeOperatingSectionsH5,
  getHomeSubjectsH5,
  searchSubjectsH5,
} from './shared';

function mapSubjects(items: any[]): Post[] {
  const out: Post[] = [];
  const seen = new Set<string>();
  for (const subj of items) {
    const subjectId = String(subj?.subjectId || '').trim();
    const detailPath = String(subj?.detailPath || '').trim();
    const title = String(subj?.title || '').trim();
    if (!subjectId || !detailPath || !title) continue;
    const sType = Number(subj?.subjectType || 0);
    if (sType > 2) continue;
    if (seen.has(subjectId)) continue;
    seen.add(subjectId);

    const image = extractPoster(subj);
    if (!image) continue;
    const yearStr = String(subj?.releaseDate || '').slice(0, 4);
    const year = /^\d{4}$/.test(yearStr) ? Number(yearStr) : undefined;
    const ratingVal = Number(subj?.imdbRatingValue || subj?.rating || 0);
    const isSeries = sType === 2;
    const hasHindi = /hindi/i.test(title);

    out.push({
      title,
      link: JSON.stringify({ subjectId, detailPath, subjectType: sType, title }),
      image,
      background: extractBackdrop(subj) || image,
      type: isSeries ? 'series' : 'movie',
      year,
      rating: ratingVal > 0 && ratingVal <= 10 ? Number(ratingVal.toFixed(1)) : undefined,
      description: subj?.description ? String(subj.description) : undefined,
      genres: subj?.genre
        ? String(subj.genre)
            .split(',')
            .map((g: string) => g.trim())
            .filter(Boolean)
            .slice(0, 4)
        : undefined,
      tag: hasHindi ? 'Hindi' : isSeries ? 'Series' : 'Movie',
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
  const items = await searchSubjectsH5(q, providerContext, {
    page,
    perPage: 24,
    subjectType: 0,
    signal,
    throwOnError: true,
  });
  return mapSubjects(items);
}

const CURRENT_YEAR = String(new Date().getFullYear());

const HOME_FALLBACK_QUERIES: Record<string, { q: string; type: number }> = {
  'trending-now': { q: CURRENT_YEAR, type: 0 },
  cinema: { q: CURRENT_YEAR, type: 1 },
  bollywood: { q: 'bollywood', type: 1 },
  'south-indian': { q: 'south', type: 1 },
  hollywood: { q: 'hollywood', type: 1 },
  'free-now': { q: 'hindi', type: 0 },
  'indian-drama': { q: 'drama', type: 2 },
  'top-anime': { q: 'anime', type: 0 },
  'original-k-dramas': { q: 'korean', type: 2 },
  'original-c-dramas': { q: 'chinese', type: 2 },
  'original-western-tv': { q: 'series', type: 2 },
};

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
  const raw = String(filter || 'home:trending-now');
  if (raw.startsWith('home:')) {
    const slug = raw.slice('home:'.length);
    const sections = await getHomeOperatingSectionsH5(providerContext, signal);
    const exact = sections.get(slug);
    if (exact && exact.length > 0) {
      return mapSubjects(exact);
    }
    if (slug === 'trending' || slug === 'trending-now') {
      const homeItems = await getHomeSubjectsH5(providerContext, signal);
      const mapped = mapSubjects(homeItems);
      if (mapped.length > 0) return mapped.slice(0, 28);
    }
    // Partial match if upstream slightly renames a row title
    for (const [k, list] of sections.entries()) {
      if ((k.includes(slug) || slug.includes(k)) && list.length > 0) {
        return mapSubjects(list);
      }
    }
    // Last fallback: search keyword for this category
    const fb = HOME_FALLBACK_QUERIES[slug];
    if (fb) {
      const fallbackItems = await searchSubjectsH5(fb.q, providerContext, {
        page,
        perPage: 24,
        subjectType: fb.type,
        signal,
      });
      return mapSubjects(fallbackItems);
    }
    return [];
  }

  const parts = raw.split(':');
  if (parts[0] === 'search') {
    const keyword = parts[1] || '2025';
    const subjectType = Number(parts[2] || 0);
    const items = await searchSubjectsH5(keyword, providerContext, {
      page,
      perPage: 24,
      subjectType: isNaN(subjectType) ? 0 : subjectType,
      signal,
    });
    return mapSubjects(items);
  }

  const items = await searchSubjectsH5(raw, providerContext, {
    page,
    perPage: 24,
    subjectType: 0,
    signal,
  });
  return mapSubjects(items);
}
