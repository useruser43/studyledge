#!/usr/bin/env python3
"""Draws Drillion's tile icon and the wide picture at the top of the Break Room.
  python3 scripts/drillion/art.py    -> scripts/icon-art/drillion.png, public/icons/drillion.webp, public/icons/big/drillion.webp, public/features/drillion.webp
Needs Firefox (it turns the drawing into a picture) and Pillow."""
import math, pathlib, random, subprocess, tempfile
from PIL import Image
ROOT = pathlib.Path(__file__).resolve().parents[2] / 'public'

DEFS = '''<defs>
<radialGradient id="cave" cx=".5" cy=".5" r=".75"><stop offset="0" stop-color="#7a45d6"/><stop offset=".45" stop-color="#43208f"/><stop offset="1" stop-color="#1b1036"/></radialGradient>
<radialGradient id="glow"><stop offset="0" stop-color="#dff6ff" stop-opacity=".95"/><stop offset=".35" stop-color="#6fd3ff" stop-opacity=".55"/><stop offset="1" stop-color="#6fd3ff" stop-opacity="0"/></radialGradient>
<radialGradient id="hot"><stop offset="0" stop-color="#fffbe0"/><stop offset=".3" stop-color="#ffd23f" stop-opacity=".9"/><stop offset="1" stop-color="#ff8a1f" stop-opacity="0"/></radialGradient>
<linearGradient id="steel" x1="0" x2="1"><stop offset="0" stop-color="#5b6680"/><stop offset=".35" stop-color="#eef3fb"/><stop offset="1" stop-color="#4a5470"/></linearGradient>
<linearGradient id="gold" x1="0" x2="1"><stop offset="0" stop-color="#e08a12"/><stop offset=".35" stop-color="#ffe27a"/><stop offset="1" stop-color="#d47a0c"/></linearGradient>
<clipPath id="bit"><path d="M-74 0 H74 Q82 0 80 16 Q66 96 10 176 Q0 190 -10 176 Q-66 96 -80 16 Q-82 0 -74 0Z"/></clipPath></defs>'''

def poly(pts, fill, extra=''): return f'<polygon points="{" ".join(f"{x:.0f},{y:.0f}" for x, y in pts)}" fill="{fill}" stroke="{fill}" stroke-width="3" stroke-linejoin="round" {extra}/>'
def spark(x, y, r, c='#fff'):
    k = r * .16
    return f'<path d="M{x} {y-r} Q{x+k} {y-k} {x+r} {y} Q{x+k} {y+k} {x} {y+r} Q{x-k} {y+k} {x-r} {y} Q{x-k} {y-k} {x} {y-r}Z" fill="{c}"/>'

def diamond(cx, top, w):
    """A brilliant-cut stone, its flat top centred on (cx, top)."""
    p = lambda x, y: (cx + x * w, top + y * w)
    T = [p(-.30, 0), p(-.10, 0), p(.10, 0), p(.30, 0)]; G = [p(-.5, .24), p(-.2, .24), p(.2, .24), p(.5, .24)]; B = p(0, .84)
    hull = [T[0], T[3], G[3], B, G[0]]
    o = f'<polygon points="{" ".join(f"{x:.0f},{y:.0f}" for x, y in hull)}" fill="#e9faff" stroke="#e9faff" stroke-width="{w*.055:.0f}" stroke-linejoin="round"/>'
    o += poly([T[0], G[0], G[1]], '#a6e6ff') + poly([T[0], T[1], G[1]], '#dcf6ff') + poly([T[1], T[2], G[2], G[1]], '#b9ecff') + poly([T[2], T[3], G[2]], '#8fdcff') + poly([T[3], G[3], G[2]], '#5cbcf5')
    o += poly([G[0], G[1], B], '#6fd0ff') + poly([G[1], G[2], B], '#3fa9f0') + poly([G[2], G[3], B], '#2577c9')
    return o + poly([p(-.40, .29), p(-.31, .29), p(-.10, .62)], '#fff', 'opacity=".45"')

def drill(cx, tip, s):
    """Shaft, collar and spiral bit pointing down, the tip at (cx, tip)."""
    y = tip - 184 * s
    stripes = ''.join(f'<path d="M-110 {a} Q0 {a+58} 110 {a-26}" stroke="#39435e" stroke-width="17" fill="none" stroke-linecap="round"/>' for a in range(-8, 200, 40))
    joints = ''.join(f'<rect x="-37" y="{-150-i*130}" width="74" height="30" rx="13" fill="url(#steel)" stroke="#232a40" stroke-width="7"/>' for i in range(8))
    return f'''<g transform="translate({cx} {y}) scale({s})"><rect x="-24" y="-1300" width="48" height="1270" fill="url(#steel)" stroke="#232a40" stroke-width="7"/>{joints}
<path d="M-74 0 H74 Q82 0 80 16 Q66 96 10 176 Q0 190 -10 176 Q-66 96 -80 16 Q-82 0 -74 0Z" fill="url(#steel)"/><g clip-path="url(#bit)">{stripes}</g>
<path d="M-74 0 H74 Q82 0 80 16 Q66 96 10 176 Q0 190 -10 176 Q-66 96 -80 16 Q-82 0 -74 0Z" fill="none" stroke="#232a40" stroke-width="9" stroke-linejoin="round"/>
<rect x="-90" y="-58" width="180" height="66" rx="24" fill="url(#gold)" stroke="#5a2d05" stroke-width="9"/>{"".join(f'<circle cx="{x}" cy="-25" r="9" fill="#8a4a08"/>' for x in (-50, 0, 50))}</g>'''

def crystals(x, y, s, colours, seed, flip=1):
    r = random.Random(seed); o = ''
    for i, a in enumerate((-46, 40, -24, 20, -3)):
        h = s * (.55 + .12 * i) * r.uniform(.9, 1.1); w = s * .17; c = colours[i % len(colours)]
        o += f'<g transform="translate({x} {y}) scale(1 {flip}) rotate({a})"><path d="M{-w} 0 V{-h*.8} L0 {-h} L{w} {-h*.8} V0Z" fill="{c[0]}" stroke="{c[0]}" stroke-width="{s*.05}" stroke-linejoin="round"/><path d="M0 0 V{-h} L{w} {-h*.8} V0Z" fill="{c[1]}"/><path d="M{-w*.55} {-h*.12} V{-h*.72}" stroke="#fff" stroke-width="{w*.22}" stroke-linecap="round" opacity=".55"/></g>'
    return o
PINK, TEAL, VIO, GOLD = ('#ff8fd0', '#d94f9f'), ('#6ff0cf', '#25a98a'), ('#b795ff', '#7547d6'), ('#ffd86b', '#e0921c')

def scene(w, h, cx, tip, s):
    r = random.Random(7); o = f'<rect width="{w}" height="{h}" fill="#1b1036"/><circle cx="{cx}" cy="{tip}" r="{h*1.15}" fill="url(#cave)"/>'
    for i in range(18):  # light rays from the hit
        a = math.tau * i / 18 + .1; R = h * 1.5; b = .055 if i % 2 else .03
        o += f'<path d="M{cx} {tip} L{cx+R*math.cos(a-b):.0f} {tip+R*math.sin(a-b):.0f} L{cx+R*math.cos(a+b):.0f} {tip+R*math.sin(a+b):.0f}Z" fill="#b9e9ff" opacity=".10"/>'
    o += f'<circle cx="{cx}" cy="{tip+.2*s*400}" r="{430*s}" fill="url(#glow)"/>'
    return o, r

def chips(cx, tip, s, r):
    o = f'<circle cx="{cx}" cy="{tip}" r="{120*s}" fill="url(#hot)"/>'
    for i in range(22):
        a = math.pi * (1.03 + .94 * r.random()); d = s * r.uniform(110, 330); x, y = cx + d * math.cos(a) * 1.15, tip + d * math.sin(a) * .8; z = s * r.uniform(8, 22)
        if abs(x - cx) < 95 * s: continue
        c = r.choice(['#e9faff', '#8fdcff', '#ffd23f', '#5cbcf5', '#ffb02e'])
        o += f'<g transform="translate({x:.0f} {y:.0f}) rotate({r.uniform(0, 180):.0f})"><path d="M{-z} 0 L0 {-z*.8} L{z} 0 L0 {z*.9}Z" fill="{c}" stroke="{c}" stroke-width="{z*.5}" stroke-linejoin="round"/></g>'
    return o

def icon():
    o, r = scene(512, 512, 256, 232, 1.05)
    o += crystals(30, 540, 190, [PINK, VIO], 1) + crystals(484, 540, 190, [TEAL, VIO], 2) + diamond(256, 206, 350) + drill(256, 224, 1.02) + chips(256, 210, .9, r)
    return 512, 512, o + spark(92, 292, 40) + spark(432, 262, 28) + spark(352, 440, 20)

def wide():
    W, H, cx, tip = 1400, 560, 1010, 246
    o, r = scene(W, H, cx, tip, 1.1)
    o += f'<path d="M0 0 H1400 V46 Q1290 104 1190 60 T960 70 T720 52 T420 86 T150 54 T0 84Z" fill="#150b2b"/>'
    o += crystals(1300, 34, 170, [TEAL, VIO], 5, -1) + crystals(690, 40, 130, [PINK, VIO], 6, -1)
    o += crystals(690, 590, 190, [PINK, VIO], 1) + crystals(1330, 600, 270, [TEAL, VIO], 2) + crystals(1210, 600, 130, [GOLD, GOLD], 4) + crystals(560, 590, 110, [TEAL, VIO], 3)
    o += diamond(cx, tip - 26, 390) + drill(cx, tip - 6, 1.05) + chips(cx, tip - 20, 1.1, r)
    o += '<defs><linearGradient id="calm"><stop offset="0" stop-color="#1b1036"/><stop offset=".28" stop-color="#1b1036" stop-opacity=".92"/><stop offset=".52" stop-color="#1b1036" stop-opacity="0"/></linearGradient></defs><rect width="1400" height="560" fill="url(#calm)"/>'
    return W, H, o + spark(838, 300, 44) + spark(1206, 268, 30) + spark(1120, 470, 22) + spark(1290, 180, 18, '#ffe9a3')

def render(name, art):
    w, h, body = art
    with tempfile.TemporaryDirectory(dir=pathlib.Path.home() / '.cache') as d:
        d = pathlib.Path(d); (d / 'p').mkdir(); (d / 'a.html').write_text(f'<style>body{{margin:0;overflow:hidden}}svg{{display:block}}</style><svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">{DEFS}{body}</svg>')
        subprocess.run(['firefox', '--headless', '--no-remote', '--profile', str(d / 'p'), f'--window-size={w},{h}', '--screenshot', str(d / 'a.png'), f'file://{d}/a.html'], check=True, capture_output=True, timeout=60)
        return Image.open(d / 'a.png').convert('RGB').crop((0, 0, w, h))

if __name__ == '__main__':
    im = render('icon', icon()); im.save(ROOT.parent / 'scripts/icon-art/drillion.png')  # what make-icons.py starts from
    im.save(ROOT / 'icons/big/drillion.webp', quality=90); im.resize((256, 256), Image.LANCZOS).save(ROOT / 'icons/drillion.webp', quality=90)
    (ROOT / 'features').mkdir(exist_ok=True); render('wide', wide()).save(ROOT / 'features/drillion.webp', quality=93)
