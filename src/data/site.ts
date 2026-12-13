// Site-wide settings. Edit here, not in the pages.

export const site = {
  name: 'StudyLedge',
  tagline: 'Search the web or jump straight to the best study sites.',
  description:
    'StudyLedge is a study start page: one search bar and a ledge of the best free study sites.',
  supportEmail: 'support@studyledge.com',
};

// Adsterra units, all for studyledge.com (native 2026-12-10, banners 2026-12-11).
// No Social Bar: removed 2026-12-12 after it showed a full-screen scam/adult ad. A boxed version was
// tried the same day but never showed inside a frame, so it's gone for good. No pop formats either.
// Every unit runs inside a sandboxed frame (storage/ad/frame.html, served from R2 as ads.frame below; used by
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
  skipTimeZones: ['Europe/'],
  banner728: {
    key: 'be0c5558d7aaa6cddaf782f99deafee8',
    width: 728,
    height: 90,
    src: 'https://bauval.org/22/be0c5558d7aaa6cddaf782f99deafee8',
  },
  banner320: {
    key: '2051b7d3b4bfd96d6d664dbb4a68ec38',
    width: 320,
    height: 50,
    src: 'https://bauval.org/22/2051b7d3b4bfd96d6d664dbb4a68ec38',
  },
  // Side bars on Break Room pages, screens 1280px+ (same unit on both sides). AdRails.astro.
  rail160: {
    key: 'e1e073d04fcc732654839158b85324d9',
    width: 160,
    height: 600,
  },
  native: {
    src: 'https://bauval.org/21/3c343823404d9e83a87c7c149d72b8b4',
    container: 'container-3c343823404d9e83a87c7c149d72b8b4',
  },
};
