import type { Post, ProviderContext } from '../types';
import { extractBackdrop, extractPoster, getHomeSubjectsH5, searchSubjectsH5 } from './shared';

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
  });
  return mapSubjects(items);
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
  const raw = String(filter || 'home:trending');
  if (raw === 'home:trending') {
    const homeItems = await getHomeSubjectsH5(providerContext, signal);
    const mapped = mapSubjects(homeItems);
    if (mapped.length > 0) return mapped.slice(0, 28);
    // Fallback if home endpoint changes layout
    const fallback = await searchSubjectsH5('2025', providerContext, {
      page,
      perPage: 24,
      subjectType: 0,
      signal,
    });
    return mapSubjects(fallback);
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
