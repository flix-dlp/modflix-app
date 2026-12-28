import type { Catalog } from '../types';

export const catalog: Catalog[] = [
  { title: 'Trending on MovieBox', filter: 'home:trending', hero: true },
  { title: 'Popular Movies', filter: 'search:2025:1' },
  { title: 'Popular Series', filter: 'search:2025:2' },
  { title: 'Hindi Dubbed', filter: 'search:hindi:0' },
  { title: 'Bollywood Hits', filter: 'search:bollywood:1' },
  { title: 'Anime & Animation', filter: 'search:anime:0' },
];

export const genres: Catalog[] = [
  { title: 'Action', filter: 'search:action:0' },
  { title: 'Thriller', filter: 'search:thriller:0' },
  { title: 'Sci-Fi', filter: 'search:sci fi:0' },
  { title: 'Comedy', filter: 'search:comedy:0' },
  { title: 'Horror', filter: 'search:horror:0' },
  { title: 'Romance', filter: 'search:romance:0' },
  { title: 'Drama', filter: 'search:drama:0' },
  { title: 'Adventure', filter: 'search:adventure:0' },
];
