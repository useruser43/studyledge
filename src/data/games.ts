// The Break Room shelf. Every entry gets a card on /<room>/ and its own
// page at /<room>/<slug>/ (see room.ts).
//
// Ways to add one:
//   1. Flash (.swf): see src/data/flash-games.ts (one row each).
//   2. HTML build: see src/data/html-titles.ts (files in public/apps/<slug>/).
//   3. External: set  embed  to the full URL of an embeddable page.
//
// Card pictures go in public/shots/<slug>.jpg (480x300, made by scripts/make-shot.py).
// If there is none, the card shows `emoji` on a `color` gradient instead.

export interface Game {
  slug: string;          // url-safe id, e.g. 'block-drop'
  name: string;          // display name
  description: string;   // one or two sentences
  category: Category;
  embed: string;         // '/apps/<slug>/', a Flash viewer link, or 'https://...'
  image?: string;        // '/thumbs/<slug>.jpg'
  color?: string;        // tile background, e.g. '#3b6fb5'
  emoji?: string;        // fallback art, e.g. '🧩'
  controls?: string;     // shown under the player
  search?: string;       // extra words the shelf search finds it by (not shown)
  added: string;         // 'YYYY-MM-DD', newest get a "New" badge
}

export const categories = [
  'Action',
  'Arcade',
  'Puzzle',
  'Strategy',
  'Board',
  'Sports',
  'Racing',
  'Driving',
  'Simulation',
  'Adventure',
  'Platformer',
  'Casual',
] as const;
export type Category = (typeof categories)[number];

// Shown first on the Break Room shelf, in this order. Everything else follows
// A–Z, and titles without a card image go last.
export const favorites = [
  'bloons-tower-defence-4',
  'the-fancy-pants-adventure-2',
  'duck-life-4',
  'learn-to-fly-3',
  'riddle-school',
  'worlds-hardest',
  'papas-pizzeria',
  'the-impossible-quiz',
  'age-of-war',
  'henry-stickmin-escaping-the-prison',
  'super-mario-63',
  'earn-to-die',
  'shopping-cart-hero-3',
  'qwop',
  'super-smash-flash',
  'hobo',
  'crush-the-castle-2',
  'interactive-buddy',
  'strike-force-heroes',
  'motherload',
  'line-rider',
];

import { flashGames } from './flash-games';
import { htmlTitles } from './html-titles';
import { hidden } from './hidden';

const allTitles: Game[] = [
  ...flashGames,  // Flash games: edit them in src/data/flash-games.ts
  ...htmlTitles,  // HTML5 titles: edit them in src/data/html-titles.ts

  // Example (copy, uncomment, and fill in):
  // {
  //   slug: 'block-drop',
  //   name: 'Block Drop',
  //   description: 'Stack falling blocks and clear lines before the board fills up.',
  //   category: 'Puzzle',
  //   embed: '/apps/block-drop/',
  //   image: '/thumbs/block-drop.jpg',
  //   color: '#3b6fb5',
  //   emoji: '🧱',
  //   controls: 'Arrow keys to move and rotate. Space to drop.',
  //   added: '2026-12-09',
  // },
];

// What's on the shelf: everything except the hidden list (src/data/hidden.ts).
export const games: Game[] = allTitles.filter((g) => !hidden.includes(g.slug));
