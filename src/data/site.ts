// Site-wide settings. Edit here, not in the pages.

export const site = {
  name: 'StudyLedge',
  tagline: 'Search the web or jump straight to the best study sites.',
  description:
    'StudyLedge is a study start page: one search bar and a ledge of the best free study sites.',
  supportEmail: 'support@studyledge.com',
};

// Monetag units for studyledge.com (2026-12-31). Break Room pages only: public pages carry no ads.
// Set a unit to '' to switch it off, then push.
export const ads = {
  // Ads only load on these hostnames, so local tests and previews never create fake traffic.
  enabledHosts: ['studyledge.com', 'www.studyledge.com'],
  // No ads for European time zones: they would need a cookie-consent banner.
  // The rest are EU/EEA places whose zones aren't named Europe/.
  skipTimeZones: ['Europe/', 'Atlantic/Canary', 'Atlantic/Madeira', 'Atlantic/Azores', 'Atlantic/Reykjavik', 'Asia/Nicosia', 'Asia/Famagusta'],
  // gapMinutes: after a unit loads, this browser doesn't load it again for that long, on any page.
  // Vignette: an ad card over the middle of the page. Shelf only, never over a running title.
  vignette: { zone: '12614536', src: 'https://n6wxm.com/vignette.min.js', gapMinutes: 10 },
  // In-page push: a small notification-style box. Shelf and title pages.
  inPagePush: { zone: '12614537', src: 'https://nap5k.com/tag.min.js', gapMinutes: 5 },
  // Direct link behind our own banners (AdBanner.astro and the sticky one). Pays when tapped.
  directLink: 'https://uplcm.com/4/12614538',
};
