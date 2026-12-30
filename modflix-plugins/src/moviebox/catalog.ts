import type { Catalog } from '../types';

export const catalog: Catalog[] = [
  { title: 'Trending Now', filter: 'home:trending-now', hero: true },
  { title: 'Cinema', filter: 'home:cinema' },
  { title: 'Bollywood', filter: 'home:bollywood' },
  { title: 'South Indian', filter: 'home:south-indian' },
  { title: 'Hollywood', filter: 'home:hollywood' },
  { title: 'Free Now', filter: 'home:free-now' },
  { title: 'Indian Drama', filter: 'home:indian-drama' },
  { title: 'Top Anime', filter: 'home:top-anime' },
  { title: 'Original K-Dramas', filter: 'home:original-k-dramas' },
  { title: 'Original C-Dramas', filter: 'home:original-c-dramas' },
  { title: 'Original Western TV', filter: 'home:original-western-tv' },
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
