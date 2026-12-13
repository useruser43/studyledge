// Titles whose files live in Cloudflare R2 instead of public/ (too big for the
// git repo). The bucket "studyledge-files" is served at filesHost, and mirrors
// public/'s layout: apps/<slug>/... and flash/<slug>.swf.
// Upload with scripts/r2-upload.sh, then add the slug here.

export const filesHost = 'https://files.studyledge.com';

export const inStorage = new Set<string>([
  // Batch B, 2026-12-12
  'drift-hunters',
  'madalin-stunt-cars',
  'hill-climb-racing-2',
  'temple-run-2',
  'burrito-bison',
  'superhot',
  'five-nights-at-freddys',
  'kingdom-rush',
  'the-fancy-pants-adventure-3',
  // Batch C, 2026-12-13
  'eaglercraft',
  'adventure-capitalist',
  'bad-time-simulator',
  'baldis-basics',
  'bob-the-robber-2',
  'dadish',
  'dadish-2',
  'dadish-3',
  'five-nights-at-freddys-2',
  'five-nights-at-freddys-3',
  'five-nights-at-freddys-4',
  'pizza-tower',
  'stickman-boost',
  'stickman-climb',
  'stickman-golf',
  'basket-random',
  'soccer-random',
  'townscaper',
  'tube-jumpers',
  'watermelon-drop',
  'bad-piggies',
  'meat-boy',
  'pandemic',
]);
