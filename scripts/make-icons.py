"""Square app-style icons for the Break Room shelf (public/icons/<slug>.webp, 256x256).

Sources, in order:
  1. a hand-chosen official icon (ICON_SOURCES below, scripts/icon-art/<slug>.*)
  2. otherwise: a square crop of the in-action picture (public/shots/<slug>.jpg)
     with the title's name set in heavy type across the bottom.

Usage: python3 scripts/make-icons.py [slug ...]   (no slugs = every title)
"""
import glob
import json
import os
import re
import sys

from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'icons')
FONT = '/usr/local/share/fonts/Inter/InterVariable.ttf'
SIZE = 256
R = 2  # render at 2x, then shrink, for clean edges

# Official square art found inside the title folders (checked by eye).
ICON_SOURCES = {
    'fireboy-and-watergirl-3': 'scripts/icon-art/fireboy-and-watergirl-3.png',
    'moto-x3m-spooky-land': 'scripts/icon-art/moto-x3m-spooky-land.png',
    'moto-x3m-winter': 'scripts/icon-art/moto-x3m-winter.jpeg',
    'moto-x3m-pool-party': 'scripts/icon-art/moto-x3m-pool-party.jpg',
    'drift-boss': 'scripts/icon-art/drift-boss.png',
    'time-shooter-3': 'scripts/icon-art/time-shooter-3.png',
    'retro-bowl': 'scripts/icon-art/retro-bowl.jpg',
    'bitlife': 'scripts/icon-art/bitlife.png',
    'vex-6': 'scripts/icon-art/vex-6.jpeg',
    'subway-surfers-nyc': 'scripts/icon-art/subway-surfers-nyc.png',
    'tiny-fishing': 'scripts/icon-art/tiny-fishing.png',
    'rooftop-snipers': 'scripts/icon-art/rooftop-snipers.png',
    'drive-mad': 'scripts/icon-art/drive-mad.jpg',
    'run-3': 'scripts/icon-art/run-3.png',
    'gladihoppers': 'scripts/icon-art/gladihoppers.png',
}


def titles():
    rows = {}
    for f in ('src/data/flash-games.ts', 'src/data/html-titles.ts'):
        for line in open(os.path.join(ROOT, f), encoding='utf8'):
            m = re.match(r"\s*\[\s*'([^']+)'\s*,\s*(['\"])(.*?)\2", line)
            if m:
                rows[m.group(1)] = m.group(3).replace("\\'", "'")
    return rows


def square(im):
    w, h = im.size
    s = min(w, h)
    return im.crop(((w - s) // 2, (h - s) // 2, (w - s) // 2 + s, (h - s) // 2 + s))


def font(px):
    f = ImageFont.truetype(FONT, px)
    try:
        f.set_variation_by_axes([32, 900])
    except Exception:
        pass
    return f


def generated(slug, name):
    shot = os.path.join(ROOT, 'public', 'shots', slug + '.jpg')
    S = SIZE * R
    if os.path.exists(shot):
        base = square(Image.open(shot).convert('RGB')).resize((S, S), Image.LANCZOS)
        base = ImageEnhance.Color(base).enhance(1.25)
        base = ImageEnhance.Contrast(base).enhance(1.08)
    else:
        base = Image.new('RGB', (S, S), (30, 48, 80))
    # Dark fade at the bottom so the name always reads.
    fade = Image.new('L', (1, S))
    for y in range(S):
        t = max(0.0, (y - S * 0.38) / (S * 0.62))
        fade.putpixel((0, y), int(235 * t ** 1.3))
    shade = Image.new('RGB', (S, S), (6, 8, 14))
    base = Image.composite(shade, base, fade.resize((S, S)))

    # Name: up to 3 lines, whole words only, as big as fits.
    words = name.upper().split()
    pad = 16 * R
    d = ImageDraw.Draw(base)

    def layout(f):
        lines, cur = [], ''
        for w in words:
            trial = (cur + ' ' + w).strip()
            if d.textlength(trial, font=f) <= S - 2 * pad or not cur:
                cur = trial
            else:
                lines.append(cur)
                cur = w
        lines.append(cur)
        return lines

    for px in range(34 * R, 14 * R, -R):
        f = font(px)
        lines = layout(f)
        if len(lines) <= 3 and max(d.textlength(l, font=f) for l in lines) <= S - 2 * pad:
            break
    lh = int(px * 0.98)
    y = S - pad - lh * len(lines) + int(px * 0.12)
    layer = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    ld = ImageDraw.Draw(layer)
    for i, l in enumerate(lines):
        ld.text((pad, y + i * lh), l, font=f, fill=(0, 0, 0, 200), stroke_width=4 * R, stroke_fill=(0, 0, 0, 200))
    layer = layer.filter(ImageFilter.GaussianBlur(3 * R))
    ld = ImageDraw.Draw(layer)
    for i, l in enumerate(lines):
        ld.text((pad, y + i * lh), l, font=f, fill=(255, 255, 255, 255), stroke_width=3 * R, stroke_fill=(10, 12, 20, 255))
    base = Image.alpha_composite(base.convert('RGBA'), layer).convert('RGB')
    return base.resize((SIZE, SIZE), Image.LANCZOS)


def official_source(slug):
    p = ICON_SOURCES.get(slug)
    if not p:
        art = glob.glob(os.path.join(ROOT, 'scripts', 'icon-art', slug + '.*'))
        p = art[0] if art else None
    return p


def official(slug):
    p = official_source(slug)
    if not p:
        return None
    im = Image.open(os.path.join(ROOT, p) if not os.path.isabs(p) else p)
    if im.mode in ('RGBA', 'LA', 'P'):
        im = im.convert('RGBA')
        bg = Image.new('RGBA', im.size, (255, 255, 255, 255))
        im = Image.alpha_composite(bg, im)
    return square(im.convert('RGB')).resize((SIZE, SIZE), Image.LANCZOS)


def main():
    os.makedirs(OUT, exist_ok=True)
    rows = titles()
    slugs = sys.argv[1:] or sorted(rows)
    for slug in slugs:
        im = official(slug) or generated(slug, rows[slug])
        im.save(os.path.join(OUT, slug + '.webp'), 'WEBP', quality=86, method=6)
    # Titles with real (official) icons, so the shelf can list them first.
    real = sorted(s for s in rows if official_source(s))
    with open(os.path.join(ROOT, 'src', 'data', 'official-icons.json'), 'w') as f:
        json.dump(real, f, indent=1)
        f.write('\n')
    print(f'{len(slugs)} icons -> public/icons/')


if __name__ == '__main__':
    os.chdir(ROOT)
    main()
