// Site-wide settings. Edit here, not in the pages.

export const site = {
  name: 'StudyLedge',
  tagline: 'Search the web or jump straight to the best study sites.',
  description:
    'StudyLedge is a study start page: one search bar and a ledge of the best free study sites.',
  supportEmail: 'support@studyledge.com',
};

// Adsterra units, all for studyledge.com (native 2026-12-10, banners 2026-12-11).
// Every unit except the Social Bar and nativeDirect runs inside a sandboxed frame (storage/ad/frame.html, served from R2 as ads.frame below; used by
// AdBanner, NativeAd and AdRails) so an ad can
// never cover, redirect or pop up over the page; only a click opens a new tab.
// Ads only load on these hostnames, so local dev and preview URLs never show ads
// (prevents accidental invalid traffic on your Adsterra account).
export const ads = {
  // The ad frame lives on the files address (not studyledge.com) so it can have real storage safely.
  frame: 'https://files.studyledge.com/ad/frame.html',
  frameOrigin: 'https://files.studyledge.com',
  enabledHosts: ['studyledge.com', 'www.studyledge.com'],
  // No ads for visitors whose device clock is set to a European time zone:
  // EU/UK law would need a cookie-consent banner for them, and nearly all
  // visitors are in the US. Remove the entry to show ads there too.
  // The rest are EU/EEA places whose zones aren't named Europe/.
  skipTimeZones: ['Europe/', 'Atlantic/Canary', 'Atlantic/Madeira', 'Atlantic/Azores', 'Atlantic/Reykjavik', 'Asia/Nicosia', 'Asia/Famagusta'],
  banner728: {
    key: 'eac337d2713c1a530b389856cbc7c102',
    width: 728,
    height: 90,
    src: 'https://bauval.org/22/eac337d2713c1a530b389856cbc7c102',
  },
  // Side bars on Break Room pages, screens 1280px+ (same unit on both sides). AdRails.astro.
  rail160: {
    key: 'ec975cc95bd2c4e1f14b40a97e82c719',
    width: 160,
    height: 600,
  },
  // Social Bar, loose on Break Room pages (back 2026-12-18, owner's decision; see SocialBar.astro for the risk).
  // It runs on studyledge.com itself, so it's that site's unit. Set to '' to switch it off.
  socialBar: 'https://bauval.org/14/5d21f979ca00dc3efa61e544b885bf26',
  native: {
    src: 'https://bauval.org/21/e97044606f36f5ee610236a00d883942',
    container: 'container-e97044606f36f5ee610236a00d883942',
  },
  // Test since 2026-12-21 (owner's go-ahead): title pages load this studyledge.com native unit straight on the
  // page, to see if the frame is why CPM is near $0. Same risk as the Social Bar: if that is ever switched off
  // for safety, set this to '' too (title pages then use the framed `native` unit above).
  nativeDirect: '3c343823404d9e83a87c7c149d72b8b4',
};
