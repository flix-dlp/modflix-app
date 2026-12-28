import type { Catalog } from '../types';

export const catalog: Catalog[] = [
  { title: 'Hotstar Specials', filter: 'ott:hs:special', hero: true },
  { title: 'Hotstar Marvel & Action', filter: 'ott:hs:iron' },
  { title: 'Hotstar Hindi Hits', filter: 'ott:hs:hindi' },
  { title: 'Netflix Trending', filter: 'ott:nf:stranger' },
  { title: 'Prime Video Originals', filter: 'ott:pv:mirzapur' },
  { title: 'Prime Action', filter: 'ott:pv:boys' },
];

export const genres: Catalog[] = [
  { title: 'Hotstar', filter: 'ott:hs:special' },
  { title: 'Netflix', filter: 'ott:nf:hindi' },
  { title: 'Prime Video', filter: 'ott:pv:hindi' },
  { title: 'Marvel', filter: 'ott:hs:marvel' },
  { title: 'Action', filter: 'ott:hs:action' },
  { title: 'Comedy', filter: 'ott:hs:comedy' },
];
