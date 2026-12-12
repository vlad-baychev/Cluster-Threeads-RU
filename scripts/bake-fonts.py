#!/usr/bin/env python3
"""bake-fonts.py - the cluster theme font (threeads_cluster), 0.21.0: Noto Sans Medium (Latin, with diacritics) and
Noto Sans Thai Medium (SIL OFL 1.1, The Noto Project Authors, https://github.com/google/fonts/tree/main/ofl/notosans and
.../notosansthai), baked into glyph atlases written as a .js module (apps/threeads_cluster/noto.js): the build only
packages the .js files in the app folder. Replaces Barlow (bake-barlow.py, up to 0.20.x): the user wanted one font for
every language (Thai asked by a user in Thailand, 11.12.2026).

The format of one size is the same as in kit/runtime/fonts/*.json: {size, ascent, descent, atlasW, atlasH,
alpha: base64(zlib(8-bit alpha)), glyphs: {code: [x, y, w, h, ox, oy, advance]}} (ox / oy relative to the pen and the baseline).

Thai without a shaping engine: the combining vowels and tone marks have advance 0 and are drawn where the font puts them
(over the previous letter). Two kinds of extra glyphs, in the private use area, chosen by thai() in turn.js:
  - a tone mark with no upper vowel under it sits lower (U+F70A-F70E for U+0E48-0E4C, as in the old Windows Thai fonts;
    in Noto that is the font's own position, and U+0E48-0E4C are baked raised)
  - after a tall consonant (ป ฝ ฟ ฬ) the upper vowels and tone marks move left (U+F720-F734, see LEFT_* below)

Needs Pillow.   python scripts/bake-fonts.py NotoSans[wdth,wght].ttf NotoSansThai[wdth,wght].ttf
"""
import base64, os, sys, zlib
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'apps', 'threeads_cluster', 'noto.js')
WEIGHT, WIDTH = 500, 80   # Medium, a bit narrower than SemiCondensed (about as wide as Barlow: the texts keep their places)

ASCII = ''.join(chr(c) for c in range(32, 127))
LATIN = (''.join(chr(c) for c in range(0x400, 0x500)) + ASCII + ''.join(chr(c) for c in range(0xA0, 0x180)) + ''.join(chr(c) for c in range(0x218, 0x21C))
         + '–—‘’“”…•€')
THAI = ''.join(chr(c) for c in list(range(0x0E01, 0x0E3B)) + list(range(0x0E3F, 0x0E5C)))
TONES = [0x0E48, 0x0E49, 0x0E4A, 0x0E4B, 0x0E4C]
UPPER = [0x0E31, 0x0E34, 0x0E35, 0x0E36, 0x0E37, 0x0E47, 0x0E4D]
LOW_TONE = {0xF70A + i: t for i, t in enumerate(TONES)}                 # lower tone mark
LEFT_UPPER = {0xF720 + i: u for i, u in enumerate(UPPER)}               # upper vowel, moved left
LEFT_TONE = {0xF728 + i: t for i, t in enumerate(TONES)}                # tone mark, moved left
LEFT_LOW_TONE = {0xF730 + i: t for i, t in enumerate(TONES)}            # lower tone mark, moved left
DIGITS = '0123456789.-%'


def font(path, size):
    f = ImageFont.truetype(path, size)
    try:
        f.set_variation_by_axes([WEIGHT, WIDTH])
    except Exception:
        pass
    return f


def ink(f, ch, size):
    """(image L cropped to the ink or None, ox, oy, advance): drawn on a large canvas, pen at a known point."""
    S = size * 4
    ox0, oy0 = size, size * 3
    im = Image.new('L', (S, S), 0)
    ImageDraw.Draw(im).text((ox0, oy0), ch, font=f, fill=255, anchor='ls')
    adv = f.getlength(ch)
    bb = im.getbbox()
    if not bb:
        return None, 0, 0, adv
    return im.crop(bb), bb[0] - ox0, bb[1] - oy0, adv


def bake(latin_path, thai_path, size, charset, extra):
    fl, ft = font(latin_path, size), font(thai_path, size)
    ascent, descent = fl.getmetrics()
    imgs = []
    for ch in dict.fromkeys(charset):
        f = ft if 0x0E00 <= ord(ch) <= 0x0E7F else fl
        im, ox, oy, adv = ink(f, ch, size)
        imgs.append((ord(ch), im, ox, oy, adv))
    if extra:
        # Noto's own tone marks sit low (right over the consonant; the font raises them over an upper vowel through its
        # tables, which we don't run): U+0E48-0E4C are baked raised (their bottom a little above sara ii), the low
        # ones are the extra glyphs
        _, _, vtop, _ = ink(ft, 'ี', size)
        gap = max(1, round(size * 0.05))
        left = round(size * 0.2)
        def tone(t, dx, low):
            im, ox, oy, adv = ink(ft, chr(t), size)
            dy = 0 if low else (vtop - gap) - (oy + im.height)
            return im, ox - dx, oy + dy, 0
        imgs = [((e[0],) + tone(e[0], 0, False)) if e[0] in TONES else e for e in imgs]
        for code, t in LOW_TONE.items():
            imgs.append((code,) + tone(t, 0, True))
        for code, u in LEFT_UPPER.items():
            im, ox, oy, adv = ink(ft, chr(u), size)
            imgs.append((code, im, ox - left, oy, 0))
        for code, t in LEFT_TONE.items():
            imgs.append((code,) + tone(t, left, False))
        for code, t in LEFT_LOW_TONE.items():
            imgs.append((code,) + tone(t, left, True))
    W, x, y, rowh, place = 1024, 0, 0, 0, {}
    for code, im, ox, oy, adv in sorted(imgs, key=lambda e: -(e[1].height if e[1] else 0)):
        if im is None:
            place[code] = (0, 0, 0, 0)
            continue
        if x + im.width > W:
            x, y, rowh = 0, y + rowh + 1, 0
        place[code] = (x, y, im.width, im.height)
        x += im.width + 1
        rowh = max(rowh, im.height)
    H = y + rowh + 1
    atlas = Image.new('L', (W, H), 0)
    glyphs = {}
    for code, im, ox, oy, adv in imgs:
        px, py, pw, ph = place[code]
        if im is not None:
            atlas.paste(im, (px, py))
        glyphs[code] = [px, py, pw, ph, ox, oy, round(adv, 2)]
    return {'size': size, 'ascent': ascent, 'descent': descent, 'atlasW': W, 'atlasH': H,
            'alpha': base64.b64encode(zlib.compress(atlas.tobytes(), 9)).decode(), 'glyphs': glyphs}


def js(v):
    if isinstance(v, dict):
        return '{' + ','.join(('%s:%s' % (k, js(x)) if str(k).isidentifier() else "'%s':%s" % (k, js(x))) for k, x in v.items()) + '}'
    if isinstance(v, list):
        return '[' + ','.join(js(x) for x in v) + ']'
    if isinstance(v, str):
        return "'" + v + "'"
    return repr(v)


def main():
    lp, tp = sys.argv[1], sys.argv[2]
    sizes = [bake(lp, tp, 32, LATIN + THAI, True), bake(lp, tp, 64, ASCII + ''.join(chr(c) for c in range(0x400, 0x500)) + '°', False), bake(lp, tp, 110, DIGITS, False)]
    with open(OUT, 'w', encoding='utf-8', newline='\n') as f:
        f.write("'use strict';\n/* Noto Sans Medium and Noto Sans Thai Medium (SIL Open Font License 1.1, Copyright 2022 The Noto Project\n"
                " * Authors, https://github.com/notofonts; license in OFL-Noto.txt). Generated by scripts/bake-fonts.py - do not edit. */\n")
        f.write('module.exports = { family: \'noto\', sizes: [\n')
        for s in sizes:
            f.write('    ' + js(s) + ',\n')
        f.write('] };\n')
    print('%s: %s -> %d KiB' % (OUT, [s['size'] for s in sizes], os.path.getsize(OUT) // 1024))


if __name__ == '__main__':
    main()
