import type { Catalog } from '../types';

export const catalog: Catalog[] = [
  { title: 'Popular Shonen', filter: 'search:naruto', hero: true },
  { title: 'Action Anime', filter: 'search:demon' },
  { title: 'Solo Leveling & Hits', filter: 'search:solo' },
  { title: 'One Piece & Pirates', filter: 'search:one piece' },
  { title: 'Jujutsu & Dark Fantasy', filter: 'search:jujutsu' },
  { title: 'Attack on Titan', filter: 'search:attack' },
  { title: 'Movies', filter: 'search:movie' },
];

export const genres: Catalog[] = [
  { title: 'Action', filter: 'search:action' },
  { title: 'Isekai', filter: 'search:reincarnated' },
  { title: 'Romance', filter: 'search:love' },
  { title: 'Dragon', filter: 'search:dragon' },
  { title: 'Spy', filter: 'search:spy' },
  { title: 'Hero', filter: 'search:hero' },
];
