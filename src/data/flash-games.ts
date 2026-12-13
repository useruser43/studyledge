// Flash games, played through the self-hosted Ruffle emulator (public/flash/).
// Each SWF lives at public/flash/games/<slug>.swf.
// Imported from github.com/AmmarSAA/flash-games-directory on 2026-12-09.
//
// To add one: drop <slug>.swf into public/flash/games/ and add a row below.

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Category, Game } from './games';
import { inStorage } from './storage';

type Row = [slug: string, name: string, category: Category, description: string];

const rows: Row[] = [
  ['achievement-unlocked', 'Achievement Unlocked', 'Platformer', 'Earn 100 silly achievements as a little blue elephant in one small level.'],
  ['achievement-unlocked-2', 'Achievement Unlocked 2', 'Platformer', 'More levels, more ridiculous achievements to hunt down.'],
  ['achievement-unlocked-3', 'Achievement Unlocked 3', 'Platformer', 'The elephant returns for a final round of achievement hunting.'],
  ['age-of-war', 'Age of War', 'Strategy', 'Train units and evolve from cavemen to future soldiers to destroy the enemy base.'],
  ['alien-hominid', 'Alien Hominid', 'Action', 'Run and gun as a tiny alien blasting through FBI agents.'],
  ['animator', 'Animator', 'Action', 'Stick-figure action from the Flash era.'],
  ['animator-2', 'Animator 2', 'Action', 'More stick-figure action from the Flash era.'],
  ['bad-piggies', 'Bad Piggies', 'Puzzle', 'Build a contraption and get the pig to the finish.'],
  ['bloons', 'Bloons', 'Puzzle', 'Throw darts to pop every balloon using as few darts as possible.'],
  ['bloons-super-monkey', 'Bloons Super Monkey', 'Action', 'Fly Super Monkey through waves of bloons and upgrade your powers.'],
  ['bloons-tower-defence', 'Bloons Tower Defense', 'Strategy', 'Place monkey towers to pop every bloon before it gets through.'],
  ['bloons-tower-defence-2', 'Bloons Tower Defense 2', 'Strategy', 'More towers, upgrades, and tougher bloons.'],
  ['bloons-tower-defence-3', 'Bloons Tower Defense 3', 'Strategy', 'New tracks and upgradeable monkey towers.'],
  ['bloons-tower-defence-4', 'Bloons Tower Defense 4', 'Strategy', 'Two upgrade paths per tower, and the first MOAB.'],
  ['bloons-tower-defence-5', 'Bloons Tower Defense 5', 'Strategy', 'Place monkeys and upgrades to pop every bloon.'],
  ['bloxorz', 'Bloxorz', 'Puzzle', 'Roll a rectangular block across floating tiles and drop it into the hole.'],
  ['boxhead-the-zombie-wars', 'Boxhead Zombie Wars', 'Action', 'Survive endless zombie waves with a growing arsenal.'],
  ['checkers', 'Checkers', 'Board', 'Jump pieces and get crowned in the classic board matchup.'],
  ['crush-the-castle', 'Crush the Castle', 'Puzzle', 'Launch boulders from a trebuchet to bring down castles and their royals.'],
  ['crush-the-castle-2', 'Crush the Castle 2', 'Puzzle', 'New ammo, new castles, same satisfying collapse.'],
  ['cursed-treasure', 'Cursed Treasure', 'Strategy', "Build evil towers to keep heroes away from your gems."],
  ['desktop-tower-defense', 'Desktop Tower Defense', 'Strategy', 'Build a maze of towers on your desk to stop the creeps.'],
  ['doom', 'Doom', 'Action', 'The 1993 shooter, ported to Flash.'],
  ['duck-life-1', 'Duck Life', 'Simulation', 'Train your duck in running, swimming, and flying to win races.'],
  ['duck-life-2-world-champion', 'Duck Life 2', 'Simulation', 'Train your duck to become world champion.'],
  ['duck-life-3-evolution', 'Duck Life 3', 'Simulation', 'Breed and train evolved ducks for the races.'],
  ['duck-life-4', 'Duck Life 4', 'Simulation', 'Train, race, and climb the duck-racing ranks.'],
  ['duck-life-5', 'Duck Life 5', 'Adventure', 'Train your duck and race through a treasure hunt.'],
  ['earn-to-die', 'Earn to Die', 'Driving', 'Upgrade your car and plow through zombies to reach the evacuation point.'],
  ['electricman-2', 'Electricman 2', 'Action', 'Slow-motion stick-figure fighting tournament.'],
  ['exit-path', 'Exit Path', 'Platformer', 'Fast parkour through deadly obstacle courses.'],
  ['factory-balls', 'Factory Balls', 'Puzzle', 'Use tools to paint and dress balls to match the order.'],
  ['fragger', 'Fragger', 'Puzzle', 'Lob grenades to blast every enemy off the level.'],
  ['gemcraft', 'GemCraft', 'Strategy', 'Tower defense where you combine magic gems for power.'],
  ['gun-mayhem', 'Gun Mayhem', 'Action', 'Knock opponents off the platforms with wild weapons.'],
  ['gun-mayhem-2', 'Gun Mayhem 2', 'Action', 'More weapons, maps and knockback chaos.'],
  ['happy-wheels', 'Happy Wheels', 'Action', 'Ragdoll obstacle courses with very fragile riders.'],
  ['henry-stickmin-breaking-the-bank', 'Breaking the Bank', 'Adventure', 'Pick a plan and see how badly Henry robs the bank.'],
  ['henry-stickmin-escaping-the-prison', 'Escaping the Prison', 'Adventure', 'Choose how Henry breaks out of prison.'],
  ['henry-stickmin-stealing-the-diamond', 'Stealing the Diamond', 'Adventure', 'Choose how Henry steals a giant diamond from a museum.'],
  ['hobo', 'Hobo', 'Action', 'Brawl through town as a very cranky hobo.'],
  ['hobo-2', 'Hobo 2', 'Action', 'The hobo takes his brawling to prison.'],
  ['hobo-3', 'Hobo 3', 'Action', 'More hobo brawling, now against the army.'],
  ['interactive-buddy', 'Interactive Buddy', 'Casual', 'Poke, pet, and test tons of items on your little buddy.'],
  ['kingdom-rush', 'Kingdom Rush', 'Strategy', 'Build towers and hold the road against waves of monsters.'],
  ['learn-2-fly', 'Learn to Fly 2', 'Simulation', 'The penguin tries again with better gear and bigger goals.'],
  ['learn-to-fly', 'Learn to Fly', 'Simulation', 'Help a penguin fly by upgrading ramps, gliders, and rockets.'],
  ['learn-to-fly-3', 'Learn to Fly 3', 'Simulation', 'Build your own rocket and send the penguin to space.'],
  ['line-rider', 'Line Rider', 'Casual', 'Draw a track and watch the sledder ride it.'],
  ['meat-boy', 'Meat Boy', 'Platformer', 'The tough-as-nails original: wall-jump past saws to save Bandage Girl.'],
  ['minesweeper', 'Minesweeper', 'Puzzle', 'Clear the board without hitting a mine.'],
  ['motherload', 'Motherload', 'Adventure', 'Mine deep into Mars, sell minerals, and upgrade your drill.'],
  ['n', 'N', 'Platformer', 'Be a physics-powered ninja in a tough platformer.'],
  ['pacman', 'Pac-Man', 'Arcade', 'Eat the dots and dodge the ghosts.'],
  ['pandemic', 'Pandemic', 'Strategy', 'The original: evolve a disease and spread it around the world.'],
  ['pandemic-2', 'Pandemic 2', 'Strategy', 'Evolve a disease and infect the entire world.'],
  ['papa-louie-when-pizzas-attack', 'Papa Louie', 'Platformer', 'Rescue customers from pizza monsters as Papa Louie.'],
  ['papas-burgeria', 'Papa\'s Burgeria', 'Simulation', 'Grill and stack burgers just the way customers want.'],
  ['papas-freezeria', 'Papa\'s Freezeria', 'Simulation', 'Blend and top sundaes on a busy island.'],
  ['papas-pizzeria', "Papa's Pizzeria", 'Simulation', 'Take orders, then top, bake, and cut pizzas for customers.'],
  ['penguin-diner', 'Penguin Diner', 'Simulation', 'Help a penguin run a diner and keep customers happy.'],
  ['penguin-diner-2', 'Penguin Diner 2', 'Simulation', 'Run a bigger, busier penguin diner.'],
  ['pool', 'Pool', 'Board', 'Eight-ball pool on a classic table.'],
  ['portal-flash', 'Portal', 'Puzzle', 'Portal in 2D: place portals to solve test chambers.'],
  ['qwop', 'QWOP', 'Sports', "Control a sprinter's legs with Q, W, O, and P. Good luck."],
  ['raze', 'Raze', 'Action', 'Side-scrolling sci-fi shooter.'],
  ['raze-2', 'Raze 2', 'Action', 'More sci-fi shooting, with new classes and weapons.'],
  ['riddle-school', 'Riddle School', 'Adventure', 'Point-and-click: help Phil escape school.'],
  ['riddle-school-2', 'Riddle School 2', 'Adventure', 'Phil is stuck in school again. Get him out.'],
  ['riddle-school-3', 'Riddle School 3', 'Adventure', 'Escape from a new place in the third Riddle School.'],
  ['riddle-school-4', 'Riddle School 4', 'Adventure', 'Phil and friends need to escape again.'],
  ['riddle-school-5', 'Riddle School 5', 'Adventure', 'The last Riddle School adventure.'],
  ['riddle-school-transfer', 'Riddle Transfer', 'Adventure', 'Phil escapes his new school.'],
  ['riddle-school-transfer-2', 'Riddle Transfer 2', 'Adventure', 'One more escape in the Riddle series.'],
  ['rubiks-cube', "Rubik's Cube", 'Puzzle', 'Solve the classic cube.'],
  ['run', 'Run', 'Platformer', 'Run and jump through tunnels in space. The first one.'],
  ['run-2', 'Run 2', 'Platformer', 'More gravity-flipping tunnels in space.'],
  ['shift', 'Shift', 'Puzzle', 'Flip the world between black and white to reach the exit.'],
  ['shift-2', 'Shift 2', 'Puzzle', 'More world-flipping puzzle platforming.'],
  ['shift-3', 'Shift 3', 'Puzzle', 'The third round of black-and-white puzzles.'],
  ['shift-4', 'Shift 4', 'Puzzle', 'The final Shift puzzles.'],
  ['shopping-cart-hero', 'Shopping Cart Hero', 'Sports', 'Launch a shopping cart off a ramp and pull off stunts.'],
  ['shopping-cart-hero-3', 'Shopping Cart Hero 3', 'Sports', 'Bigger ramps, crazier cart stunts.'],
  ['snail-bob', 'Snail Bob', 'Puzzle', 'Press buttons and move platforms to guide Bob safely home.'],
  ['solitaire', 'Solitaire', 'Board', 'Classic Klondike solitaire.'],
  ['sonny', 'Sonny', 'Adventure', 'Turn-based RPG: you wake up as a zombie with no memory.'],
  ['sonny-2', 'Sonny 2', 'Adventure', "Sonny's story continues with new abilities and enemies."],
  ['stick-rpg', 'Stick RPG', 'Adventure', 'Live a stick-figure life: work, study, fight, and get rich.'],
  ['strike-force-heroes', 'Strike Force Heroes', 'Action', 'Pick a class and battle through fast shooter matches.'],
  ['strikeforce-kitty', 'StrikeForce Kitty', 'Platformer', 'Lead a team of cats on a quest to take back the kingdom.'],
  ['strikeforce-kitty-2', 'StrikeForce Kitty 2', 'Platformer', 'The cats are back for another adventure.'],
  ['strikeforce-kitty-last-stand', 'StrikeForce Kitty Last Stand', 'Platformer', 'The cats make their last stand.'],
  ['strikeforce-kitty-league', 'StrikeForce Kitty League', 'Platformer', 'Cats compete in the StrikeForce league.'],
  ['sugar-sugar', 'Sugar Sugar', 'Puzzle', 'Draw lines to guide falling sugar into the cups.'],
  ['sugar-sugar-2', 'Sugar Sugar 2', 'Puzzle', 'More sugar-pouring puzzles.'],
  ['sugar-sugar-3', 'Sugar Sugar 3', 'Puzzle', 'The third box of sugar-pouring puzzles.'],
  ['super-mario-63', 'Super Mario 63', 'Platformer', 'Fan-made Mario adventure with the FLUDD water pack.'],
  ['super-mario-flash', 'Super Mario Flash', 'Platformer', 'Fan-made Mario in Flash.'],
  ['super-mario-flash-2', 'Super Mario Flash 2', 'Platformer', 'Fan-made Mario platforming in Flash.'],
  ['super-mario-flash-4', 'Super Mario Flash 4', 'Platformer', 'More fan-made Mario platforming.'],
  ['super-smash-flash', 'Super Smash Flash', 'Action', 'Fan-made Super Smash Bros. fighting.'],
  ['tetris', 'Tetris', 'Puzzle', 'Stack falling blocks and clear lines.'],
  ['the-fancy-pants-adventure-1', 'Fancy Pants', 'Platformer', 'Slide, wall-jump, and run as stylish stick figure Fancy Pants Man.'],
  ['the-fancy-pants-adventure-2', 'Fancy Pants 2', 'Platformer', 'Fancy Pants Man runs and jumps through new worlds.'],
  ['the-fancy-pants-adventure-3', 'Fancy Pants 3', 'Platformer', 'The third world of slick stick-figure running and jumping.'],
  ['the-impossible-quiz', 'The Impossible Quiz', 'Puzzle', 'Trick questions that make no sense until they do.'],
  ['the-impossible-quiz-2', 'The Impossible Quiz 2', 'Puzzle', 'Even more impossible questions.'],
  ['the-last-stand', 'The Last Stand', 'Action', 'Hold your barricade against the zombie horde.'],
  ['thing-thing', 'Thing-Thing', 'Action', 'Side-scrolling stick-figure shooter.'],
  ['thing-thing-2', 'Thing-Thing 2', 'Action', 'More side-scrolling shooting, more weapons.'],
  ['thing-thing-arena', 'Thing-Thing Arena', 'Action', 'Survive waves of enemies in the arena.'],
  ['this-is-the-only-level', 'This Is the Only Level', 'Platformer', 'Guide an elephant through the same level, with new rules every time.'],
  ['this-is-the-only-level-2', 'This Is the Only Level 2', 'Platformer', 'The same level returns, with new tricks.'],
  ['this-is-the-only-level-3', 'This Is the Only Level 3', 'Platformer', 'One more time through the only level.'],
  ['vex', 'Vex', 'Platformer', 'Stick-figure parkour through traps and spikes.'],
  ['worlds-hardest', "World's Hardest", 'Arcade', 'Move the red square past the blue dots. It really is hard.'],
  ['worlds-hardest-2', "World's Hardest 2", 'Arcade', 'Even harder.'],
];

export const emojiFor: Record<Category, string> = {
  Action: '💥', Arcade: '👾', Puzzle: '🧩', Strategy: '🏰', Board: '♟️', Sports: '🏆',
  Racing: '🏁', Driving: '🚗', Simulation: '🛠️', Adventure: '🗺️', Casual: '🎈', Platformer: '🏃',
};

const palette = ['#3b6fb5', '#5a4fb0', '#2f8a83', '#b0603a', '#8a3f78', '#4c7d36', '#a2832d', '#335c99'];
export const colorFor = (slug: string) =>
  palette[[...slug].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % palette.length];

// Card picture, checked at build time (builds run from the project root):
// public/shots/<slug>.jpg (the title in action) first, then the older logo card
// in public/thumbs/, else the emoji tile.
const has = (dir: string, slug: string) => existsSync(join(process.cwd(), 'public', dir, `${slug}.jpg`));
export const imageFor = (slug: string) =>
  has('shots', slug) ? `/shots/${slug}.jpg` : has('thumbs', slug) ? `/thumbs/${slug}.jpg` : undefined;

export const flashGames: Game[] = rows.map(([slug, name, category, description]) => ({
  slug,
  name,
  description,
  category,
  embed: `/flash/index.html?swf=${slug}.swf${inStorage.has(slug) ? '&from=files' : ''}`,
  image: imageFor(slug),
  color: colorFor(slug),
  emoji: emojiFor[category],
  controls: 'Click inside first so it gets your keyboard. Most use the mouse, arrow keys, or WASD.',
  added: '2026-12-09',
}));
