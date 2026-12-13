// The Daily pick rotation: a fixed shuffled order of hand-picked titles. No
// imports, so the stats Worker can use it too (worker/index.ts); titles no
// longer on the shelf are skipped by whoever reads it.
function shuffled<T>(list: T[], seed: number): T[] {
  const out = [...list];
  let s = seed >>> 0;
  const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Hand-picked: the biggest names on the shelf. Titles no longer on the shelf
// are skipped automatically.
const picks = [
  'slope', 'retro-bowl', 'run-3', 'bitlife', 'cookie-clicker', 'tunnel-rush', '2048', 'subway-surfers-nyc',
  'basketball-stars', 'basket-bros', 'basketball-legends', 'drive-mad', 'monkey-mart', 'tiny-fishing', 'cut-the-rope',
  'bloons-tower-defence-4', 'the-fancy-pants-adventure-2', 'duck-life-4', 'learn-to-fly-3', 'riddle-school', 'worlds-hardest',
  'papas-pizzeria', 'the-impossible-quiz', 'age-of-war', 'henry-stickmin-escaping-the-prison', 'super-mario-63', 'earn-to-die',
  'shopping-cart-hero-3', 'qwop', 'super-smash-flash', 'hobo', 'crush-the-castle-2', 'vex-6', 'pandemic-2', 'raze-2',
  'strike-force-heroes', 'the-last-stand', 'thing-thing-arena', 'electricman-2', 'boxhead-the-zombie-wars', 'gladihoppers',
  'rooftop-snipers', 'sonny-2', 'motherload', 'stick-rpg', 'bloxorz', 'sugar-sugar', 'portal-flash', 'exit-path',
  'strikeforce-kitty', 'achievement-unlocked', 'this-is-the-only-level', 'penguin-diner', 'cursed-treasure',
  'desktop-tower-defense', 'line-rider', 'cubefield', 'clicker-heroes', 'cluster-rush', 'alien-hominid',
  // Batch B and C (2026-12-13)
  'eaglercraft', 'drift-hunters', 'temple-run-2', 'five-nights-at-freddys', 'five-nights-at-freddys-2',
  'five-nights-at-freddys-3', 'five-nights-at-freddys-4', 'pizza-tower', 'baldis-basics', 'kingdom-rush',
  'hill-climb-racing-2', 'madalin-stunt-cars', 'burrito-bison', 'superhot', 'bad-time-simulator', 'townscaper',
];

export const dailyOrder: string[] = shuffled(picks, 20261212);
