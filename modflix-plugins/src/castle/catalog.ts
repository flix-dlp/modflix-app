import type { Catalog } from '../types';

export const catalog: Catalog[] = [
  { title: 'Trending Now', filter: 'row:Most Watching Trending Now', hero: true },
  { title: 'Popular Movies', filter: 'row:Watch Popular Movies' },
  { title: 'Popular WebSeries', filter: 'row:Popular WebSeries' },
  { title: 'Bollywood Movie', filter: 'row:Bollywood Movie' },
  { title: 'Tollywood Movies', filter: 'row:Tollywood Movies' },
  { title: 'Marvel Universe', filter: 'row:Marvel Universe' },
  { title: 'Hottest International', filter: 'row:Hottest International Film' },
  { title: 'Fantasy & Adventure', filter: 'row:Fantasy and Adventure' },
  { title: 'Horror & Thriller', filter: 'row:Horror, Supernatural & Thriller' },
  { title: 'Reality Shows', filter: 'row:Reality Shows' },
];

export const genres: Catalog[] = [
  { title: 'Action', filter: 'search:action' },
  { title: 'Hindi', filter: 'search:hindi' },
  { title: 'Comedy', filter: 'search:comedy' },
  { title: 'Drama', filter: 'search:drama' },
  { title: 'Horror', filter: 'search:horror' },
  { title: 'Sci-Fi', filter: 'search:sci-fi' },
  { title: 'Anime', filter: 'search:anime' },
];
