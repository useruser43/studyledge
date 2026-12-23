"""Strip other sites' trackers and ads from an HTML5 title before adding it.

Usage:
  python3 scripts/clean-html-title.py public/apps/<slug> "<Name>"
  python3 scripts/clean-html-title.py ~/Documents/studyledge-files/apps/<slug> "<Name>" --storage

--storage is for titles served from R2 (files.studyledge.com), where public/_headers
doesn't apply: it puts the same tracker-blocking CSP into index.html as a <meta> tag.

In every .html file in the folder it removes <script> tags that load or set up
Google Analytics/Tag Manager, AdSense, OneSignal push, arc.io, AdinPlay, Baidu
and similar, plus leftover mirror-site scripts (/js/main.js, /js/all.js, /cloak.js), and
sets the page <title> to <Name>. It also adds our small helper (SHIM below, first thing in
<head>; see add_shim). Then check the title in a browser: anything
it still loads from another host shows up in the Network tab.
"""
import html, json, pathlib, re, sys

BAD = (r'googletagmanager|googlesyndication|google-analytics|onesignal|arc\.io|adinplay|igroutka|'
       r'goatcounter|gz-associates|hm\.baidu|wgplayer|statcounter|histats|mc\.yandex|adsbygoogle|'
       r'gtag\(|dataLayer|OneSignal|aiptag|_hmt|GoogleAnalyticsObject')
SCRIPT = re.compile(r'<script\b[^>]*>.*?</script\s*>', re.S | re.I)
ADSLOT = re.compile(r'<ins\b[^>]*adsbygoogle[^>]*>.*?</ins>', re.S | re.I)
MIRROR = re.compile(r'<script\b[^>]*src=["\']/(js/main\.js|js/all\.js|cloak\.js)["\'][^>]*>\s*</script>', re.I)


def clean(folder: pathlib.Path, name: str) -> int:
    removed = 0
    for f in folder.rglob('*.htm*'):
        t = f.read_text(errors='surrogateescape')
        before = len(SCRIPT.findall(t)) + len(ADSLOT.findall(t)) + len(MIRROR.findall(t))
        def drop(m):
            if not re.search(BAD, m.group(0)):
                return m.group(0)
            # A long inline script may set up the title as well as a tracker
            # (Slope's start-up code shared one with a proxy hack): keep it
            # and flag it for a person to trim by hand.
            inner = re.sub(r'^<script\b[^>]*>|</script\s*>$', '', m.group(0), flags=re.I)
            if len(inner.strip()) > 800:
                print(f'CHECK BY HAND: {f}: long script mentions a tracker: {" ".join(inner.split())[:120]}')
                return m.group(0)
            return ''
        t2 = SCRIPT.sub(drop, t)
        t2 = MIRROR.sub('', ADSLOT.sub('', t2))
        if f.name == 'index.html' and f.parent == folder:
            title = f'<title>{html.escape(name)}</title>'
            t2, n = re.subn(r'<title[^>]*>.*?</title>', title, t2, count=1, flags=re.S | re.I)
            if not n:
                t2 = re.sub(r'(<head[^>]*>)', r'\1' + title, t2, count=1, flags=re.I)
        removed += before - (len(SCRIPT.findall(t2)) + len(ADSLOT.findall(t2)) + len(MIRROR.findall(t2)))
        if t2 != t:
            f.write_text(t2, errors='surrogateescape')
    for junk in [*folder.rglob('ahrefs_*'), *folder.rglob('@source.txt'), *folder.rglob('webcopy-origin.txt')]:
        junk.unlink()
    return removed


# Our helper, first in every title's <head> (added 2026-12-15 for lag and fullscreen bugs):
#  1. Lag: on slower devices (4 cores or less, or 4 GB or less; most school
#     Chromebooks) with a sharp screen, titles are told the screen is normal
#     resolution, so Unity/Construct/Godot draw 1.5-4x fewer pixels.
#  2. Fullscreen: after the frame changes size, it checks whether the title's
#     drawing area followed. If not (the title only sizes itself once, at load),
#     it tells the title page, which then zooms the whole frame to fill the
#     screen instead (see "Fullscreen" in src/pages/[room]/[slug].astro).
# Bump SHIM_VERSION when changing it: add_shim replaces older versions.
SHIM_VERSION = '2'  # 2 (2026-12-22): 98% instead of 90%, which let a title sit in a corner of a slightly bigger screen
SHIM = (
    f'<script data-sl-shim="{SHIM_VERSION}">(function(){{'
    'try{var n=navigator,low=(n.hardwareConcurrency||8)<=4||(n.deviceMemory||8)<=4;'
    'if(low&&window.devicePixelRatio>1)Object.defineProperty(window,"devicePixelRatio",{get:function(){return 1},configurable:true})}catch(e){}'
    'var t;addEventListener("resize",function(){clearTimeout(t);t=setTimeout(function(){'
    'var b=null,a=0;[].forEach.call(document.querySelectorAll("canvas"),function(c){var r=c.getBoundingClientRect(),s=r.width*r.height;if(s>a){a=s;b=r}});'
    'if(!b||a<20000)return;'
    'var ok=b.width>=innerWidth*0.98||b.height>=innerHeight*0.98;'
    'try{parent.postMessage({slFit:ok?"ok":"scale",w:innerWidth,h:innerHeight},"*")}catch(e){}'
    '},700)})})();</script>'
)
SHIM_RE = re.compile(r'<script data-sl-shim="[^"]*">.*?</script>', re.S)


def add_shim(folder: pathlib.Path) -> bool:
    """Put SHIM first in index.html's <head> (or replace an older one). True if changed."""
    f = folder / 'index.html'
    t = f.read_text(errors='surrogateescape')
    if SHIM in t:
        return False
    t = SHIM_RE.sub('', t)
    t, n = re.subn(r'(<head[^>]*>)', lambda m: m.group(1) + SHIM, t, count=1, flags=re.I)
    if not n:
        t = SHIM + t
    f.write_text(t, errors='surrogateescape')
    return True


# Fit helper, only for titles built as a plain page of fixed size (no canvas
# that follows the frame): 2048, Chess, Wordle (2026-12-22). It scales one
# element to the largest size that fits the frame, windowed and in fullscreen,
# and again whenever its content changes size. "widths" lists layout widths to
# choose from (the one that ends up biggest wins); empty = the element's own.
# Pages much taller than the frame stop shrinking at 0.4 and scroll instead.
FIT_JS = (
    '(function(){var W=%(widths)s,S=%(target)s,el;function fit(){'
    'el=el||document.querySelector(S);var w=innerWidth,h=innerHeight,b=null;if(!el||!w||!h)return;'
    '(W.length?W:[0]).forEach(function(c){if(c)el.style.width=c+"px";'
    'var x=Math.max(el.offsetWidth,el.scrollWidth),y=Math.max(el.offsetHeight,el.scrollHeight),k=Math.min(w/x,h/y)*.997;'
    'if(x&&y&&(!b||k>b.k))b={c:c,x:x,y:y,k:k}});if(!b)return;'
    'if(b.c)el.style.width=b.c+"px";var k=Math.max(b.k,Math.min(.4,w/b.x));'
    'el.style.transform="scale("+k+")";el.style.left=Math.max(0,(w-b.x*k)/2)+"px";el.style.top=Math.max(0,(h-b.y*k)/2)+"px"}'
    'function start(){fit();if(el&&window.ResizeObserver)new ResizeObserver(fit).observe(el)}'
    'addEventListener("resize",fit);addEventListener("load",fit);'
    'if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start);else start()})();'
)
FIT_CSS = 'html{overflow:auto}body{margin:0!important;padding:0!important}%s{position:absolute;left:0;top:0;margin:0;transform-origin:0 0}'
FIT = {  # slug: (element, layout widths, extra CSS)
    '2048': ('.container', [], '.container{padding:12px 16px}.game-container{margin-top:16px}.game-explanation{display:none}'),
    'chess': ('#slFit', [1180, 580], '#slFit{padding:4px 0 8px}#slFit p{margin:10px 0;line-height:2}#chessToolBar{margin:8px auto}'
                                    '#chessDesk{margin:12px 0}#chessSizeHandle{display:none}'),
    'wordle': ('#root', [], '#root{width:max-content;min-width:520px;padding:10px}.App-footer{margin:0}'),
    # Batch D's cut-off titles (their pages also needed small patches: see "Adding to the Break Room" in the notes)
    'uno': ('#slFit', [], 'body{width:auto;background-size:100% 100%;font-family:"Avenir Next",Arial,sans-serif}#slFit{width:1200px;padding:24px 0 8px}'
            '.score{color:#cfe6f5}.cpu-box{margin-bottom:60px}.player-box{margin-top:60px}.color-picker{width:720px}button{height:34px;width:120px}#draw-card{right:228px}'
            '.play-card,.cpu-draw{--y:-214px}.cpu-play-card,.player-draw{--y:214px}.play-card,.cpu-play-card{transform:translateY(var(--y))}'
            '.player-draw,.cpu-draw{transform:translateY(var(--y)) translateX(-100px)}.player-animation{left:900px;top:430px}.cpu-animation{left:900px;top:100px}'
            '.end-of-round,.end-of-game{top:230px;left:360px;width:480px}.end-of-game button{margin-left:174px}'),
    'monopoly': ('#slFit', [], 'body{min-width:0}#slFit{width:1200px;min-height:560px;overflow:hidden}#board{margin:34px}#setup{width:max-content;margin:20px auto;font-size:22px}'
                 '#setup :is(input,select){font-size:20px}#control{left:192px;top:190px;transform:scale(1.4);transform-origin:0 0}'
                 '#moneybarwrap{transform:scale(1.5);transform-origin:100% 0}.enlarge,#deed{position:absolute;transform:scale(1.4);transform-origin:0 0}'
                 '#popup{zoom:1.4}#stats{zoom:1.2}#popupbackground,#statsbackground{box-shadow:0 0 0 4000px #000}'),
    'battleship': ('#slFit', [1300, 900], 'html,body{min-width:0}#slFit{container-type:inline-size}#slFit{padding:6px 0 10px}#slFit>h1,.tagline,.tagline+p{display:none}'
                   '.instructions{display:flex;flex-wrap:wrap;justify-content:center;gap:4px 34px;margin:4px 0 0;padding:0 20px;font-size:15px}#slFit>p{margin:6px 0 0;font-size:13px}#slFit>p+p{margin:0}'
                   '.game-container{display:flex;flex-wrap:wrap;justify-content:center;align-items:flex-start;gap:0 12px}.grid-container{order:1}.grid-container:last-child{margin:0}.grid-container h2{margin:12px 0}'
                   '#roster-sidebar,#stats-sidebar,#restart-sidebar{position:relative;left:0;right:0;top:0;margin-top:58px}#stats-sidebar{order:2}'
                   '#roster-sidebar.hidden{display:block;visibility:hidden}#restart-sidebar.highlight~#roster-sidebar{display:none}.highlight:before{top:-68px;height:60px;font-size:50px}@container (max-width:1000px){#slFit .game-container>[id$=sidebar]{order:3;margin-top:12px}}'),
    'ludo': ('#slFit', [], 'html,body,#app{min-height:0}body{font-family:"Open Sans",Arial,sans-serif;height:100vh;background:#87ceeb url(img/bg-mountains.be44764c.png) bottom/auto 48vh no-repeat}#app{background:none}'
             '#slFit{width:600px}#slFit .wrapper[data-v-4e8fd796]{height:auto}'),
    'backgammon': ('#slFit', [], 'body{display:block;min-height:0}#slFit{width:860px}header h1{font-size:1.3rem}header{padding:6px 20px}.help-button{top:5px}.container{margin:0 auto}'
                   '.controls,#diceContainer,.turn-indicator{display:inline-block;margin:8px 10px}.board-wrapper{flex-wrap:nowrap}.point{width:50px;height:232px}.bar{width:50px;height:484px;margin:4px}'
                   '.checker{width:32px;height:32px;margin:1px 0}.checker.black{border-color:#aaa}#resultMessage{height:38px;line-height:38px}.pick-die{margin:0 5px;padding:5px 16px;font-size:1rem;font-weight:700;color:#fff;background:#007bff;border:0;border-radius:5px;cursor:pointer}'
                   'footer{margin:0;padding:3px;font-size:.75rem}.modal{position:absolute}.modal-content{margin:10px auto;padding:14px 20px;width:90%;max-width:none;font-size:.9rem}'),
    'idle-breakout': ('#gm4html5', [], '#gm4html5{width:max-content}canvas{display:block}'),
}
FIT_RE = re.compile(r'<style data-sl-fit>.*?</style><script data-sl-fit>.*?</script>', re.S)


def add_fit(folder: pathlib.Path) -> bool:
    """Add (or refresh) the fit helper at the end of <head> for titles in FIT. True if changed."""
    if folder.name not in FIT:
        return False
    target, widths, css = FIT[folder.name]
    tag = (f'<style data-sl-fit>{FIT_CSS % target}{css}</style>'
           f'<script data-sl-fit>{FIT_JS % {"widths": json.dumps(widths), "target": json.dumps(target)}}</script>')
    f = folder / 'index.html'
    t = f.read_text(errors='surrogateescape')
    t2 = FIT_RE.sub('', t).replace('</head>', tag + '</head>', 1)
    if t2 != t:
        f.write_text(t2, errors='surrogateescape')
    return t2 != t


# Color Switch (2026-12-22): its canvas stayed at 540x720 whatever the frame, so it
# was small on big screens and cut off on small ones. It also ignores touch input,
# so on touch screens nothing could be tapped: TAP_JS turns the first finger into
# the mouse presses it does understand.
CANVAS_FIT = {'color-switch': (3, 4)}  # slug: canvas width : height

TAP_JS = (
    '(function(){var id=null;function on(e){var c=document.getElementById("canvas");if(!c||e.target!==c)return;'
    'e.preventDefault();e.stopImmediatePropagation();'
    '[].forEach.call(e.changedTouches,function(t){var k=e.type;'
    'if(k==="touchstart"){if(id!==null)return;id=t.identifier}else if(t.identifier!==id)return;'
    'function send(n,b){c.dispatchEvent(new MouseEvent(n,{bubbles:true,cancelable:true,view:window,button:0,buttons:b,clientX:t.clientX,clientY:t.clientY}))}'
    'if(k==="touchstart"){send("mousemove",0);send("mousedown",1)}else if(k==="touchmove")send("mousemove",1);else{id=null;send("mouseup",0)}})}'
    '["touchstart","touchmove","touchend","touchcancel"].forEach(function(n){addEventListener(n,on,{capture:true,passive:false})})})();'
)


def add_canvas_fit(folder: pathlib.Path) -> bool:
    """Size the canvas to its frame and make taps work, for CANVAS_FIT titles. True if changed."""
    if folder.name not in CANVAS_FIT:
        return False
    w, h = CANVAS_FIT[folder.name]
    tag = ('<style data-sl-canvas-fit>html,body{height:100%;overflow:hidden}'
           '.canvas-container{height:100%;max-height:none;display:flex;align-items:center;justify-content:center}'
           '.canvas-container:after{display:none}'
           f'#canvas{{display:block;flex:none;width:min(100vw,100vh*{w}/{h})!important;height:min(100vh,100vw*{h}/{w})!important}}</style>'
           f'<script data-sl-canvas-fit>{TAP_JS}</script>')
    f = folder / 'index.html'
    t = f.read_text(errors='surrogateescape')
    t2 = re.sub(r'<(style|script) data-sl-canvas-fit>.*?</\1>', '', t, flags=re.S).replace('</head>', tag + '</head>', 1)
    if t2 != t:
        f.write_text(t2, errors='surrogateescape')
    return t2 != t


def storage_csp() -> str:
    """The /apps/* CSP from public/_headers, minus what a <meta> tag can't carry."""
    headers = (pathlib.Path(__file__).resolve().parent.parent / 'public' / '_headers').read_text()
    block = headers.split('/apps/*', 1)[1]
    csp = re.search(r'Content-Security-Policy:\s*(.+)', block).group(1).strip()
    return '; '.join(p for p in csp.split('; ') if not p.startswith(('frame-ancestors', 'report-')))


def add_meta_csp(folder: pathlib.Path) -> None:
    f = folder / 'index.html'
    t = f.read_text(errors='surrogateescape')
    if 'data-storage-csp' in t:
        return
    tag = f'<meta http-equiv="Content-Security-Policy" data-storage-csp content="{html.escape(storage_csp())}">'
    t, n = re.subn(r'(<head[^>]*>)', lambda m: m.group(1) + tag, t, count=1, flags=re.I)
    if not n:
        t = tag + t
    f.write_text(t, errors='surrogateescape')
    print('added the tracker-blocking CSP as a <meta> tag')


if __name__ == '__main__':
    folder, name = pathlib.Path(sys.argv[1]), sys.argv[2]
    storage = '--storage' in sys.argv[3:]
    if not (folder / 'index.html').exists():
        sys.exit(f'{folder} has no index.html')
    print(f'removed {clean(folder, name)} tracker/ad tags')
    if add_shim(folder):
        print('added the StudyLedge helper (lag + fullscreen)')
    if add_fit(folder):
        print('added the fit helper (scales the page to its frame)')
    if add_canvas_fit(folder):
        print('fitted the canvas to its frame and made taps work')
    if storage:
        add_meta_csp(folder)
        sys.exit(0)
    big = [p for p in folder.rglob('*') if p.is_file() and p.stat().st_size > 25 * 1024 * 1024]
    if big:
        sys.exit('over 25 MiB (Cloudflare will refuse these): ' + ', '.join(map(str, big)))
