// Shared Flash viewer: loads flash/files/<name>.swf into Ruffle.
// Kept as a file (not inline) so the page's Content-Security-Policy can
// forbid inline scripts.
(function () {
  var host = document.getElementById('viewer');

  function fail(text, link) {
    host.className = 'error';
    host.textContent = text;
    if (link) {
      var a = document.createElement('a');
      a.href = link; a.target = '_top'; a.rel = 'noopener';
      a.textContent = 'Open StudyLedge';
      host.appendChild(document.createElement('br'));
      host.appendChild(a);
    }
  }

  // Only StudyLedge's own pages (or a direct visit via "New tab") may show the
  // viewer. Other websites embedding it would be using our bandwidth.
  if (window.top !== window.self) {
    var sameSite = false;
    try { sameSite = window.top.location.origin === location.origin; } catch (e) {}
    if (!sameSite) return fail('This viewer only runs on StudyLedge.', new URL('../', location.href).href);
  }

  var swf = new URLSearchParams(location.search).get('swf') || '';
  // Only plain file names from flash/files/ are allowed.
  if (!/^[a-z0-9][a-z0-9._-]*\.swf$/i.test(swf)) return fail('Not found.');

  // These files pin themselves to their original size and would sit small in
  // the middle of the frame and Fullscreen. Ruffle scales them up instead.
  var FORCE_SCALE = [
    'free-rider-2',
    'red-ball-4-volume-1',
    'red-ball-4-volume-2',
    'red-ball-4-volume-3',
    'super-mario-flash-4',
  ];

  // This file's loading bar waits for an answer from a server that no longer
  // exists. Answer it here; nothing leaves the browser.
  var REWRITE = [];
  if (swf === 'henry-stickmin-stealing-the-diamond.swf') {
    REWRITE.push([/^https?:\/\/www\.ngads\.com\/gateway_v2\.php.*/, 'data:text/plain,{"command_id":"connectMovie","success":1}']);
  }

  window.RufflePlayer = window.RufflePlayer || {};
  window.RufflePlayer.config = {
    autoplay: 'on',
    unmuteOverlay: 'hidden',
    letterbox: 'on',
    scale: 'showAll',
    forceScale: FORCE_SCALE.indexOf(swf.replace(/\.swf$/i, '')) !== -1,
    splashScreen: true,
    contextMenu: 'rightClickOnly',
    showSwfDownload: false,
    warnOnUnsupportedContent: false,
    allowScriptAccess: false,   // the file can't call into the page
    openUrlMode: 'deny',        // the file can't open other websites
    allowNetworking: 'internal',
    urlRewriteRules: REWRITE,
  };

  var s = document.createElement('script');
  s.src = 'ruffle/ruffle.js';
  s.onload = function () {
    var el = window.RufflePlayer.newest().createPlayer();
    host.appendChild(el);
    // Big files live in R2 storage instead of flash/files/ (src/data/storage.ts).
    var fromStorage = new URLSearchParams(location.search).get('from') === 'files';
    el.load({ url: fromStorage ? 'https://files.studyledge.com/flash/' + swf : 'files/' + swf });
  };
  s.onerror = function () { fail('The viewer could not load. Try Reload.'); };
  document.head.appendChild(s);
})();
