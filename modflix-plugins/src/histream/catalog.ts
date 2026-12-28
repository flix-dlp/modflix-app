import type { Catalog } from '../types';

export const catalog: Catalog[] = [
  { title: 'Hindi & Bollywood', filter: 'search:hindi', hero: true },
  { title: 'Latest Movies', filter: 'search:2025' },
  { title: 'Popular Web Series', filter: 'search:season' },
  { title: 'Indian Reality Shows', filter: 'search:bigg boss' },
  { title: 'Hollywood Dual Audio', filter: 'search:dual audio' },
  { title: 'South Indian Hits', filter: 'search:telugu' },
];

export const genres: Catalog[] = [
  { title: 'Hindi', filter: 'search:hindi' },
  { title: 'Action', filter: 'search:action' },
  { title: 'Thriller', filter: 'search:thriller' },
  { title: 'Comedy', filter: 'search:comedy' },
  { title: 'Horror', filter: 'search:horror' },
  { title: 'Anime', filter: 'search:anime' },
];
