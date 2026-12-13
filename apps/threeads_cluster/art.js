'use strict';
/**
 * art.js - pixels sent ONLY ONCE: the digit atlas (r8, Noto Sans Medium, OFL, from noto.js) and
 * the small labels ("km/h", "x1000 rpm") as RGBA images. Drawn with the kit's canvas.js, so identical on the unit
 * and in the preview.
 *
 * Node 8.
 */
let canvasMod;
try { canvasMod = require('./kit/canvas'); } catch (e) { canvasMod = require('../../kit/runtime/canvas'); }
const Canvas = canvasMod.Canvas;
const { CHARS } = require('./shaders');
const zlib = require('zlib');
const BARLOW = require('./noto');   // 0.21.0: Noto Sans + Noto Sans Thai (the name kept below)

/*
 * Theme font: Barlow Medium up to 0.20.x (chosen by the user 07.12.2026); 0.21.0: Noto Sans Medium + Noto Sans Thai
 * (OFL, one font for every language, the user 11.12.2026), baked by scripts/bake-fonts.py into noto.js. The kit only has Ubuntu; we draw our glyphs with the kit canvas's _blit.
 */
/** The smallest baked size >= size (downscaling looks better), else the largest; only sizes with all the characters. */
function bfont(size, chars) {
    const ok = BARLOW.sizes.filter((f) => !chars || Array.from(chars).every((ch) => f.glyphs[ch.codePointAt(0)]));
    if (!ok.length) return null;
    const up = ok.filter((f) => f.size >= size);
    const best = up.length ? up.reduce((a, f) => (f.size < a.size ? f : a)) : ok.reduce((a, f) => (f.size > a.size ? f : a));
    if (!best.alpha) best.alpha = zlib.inflateSync(Buffer.from(best.alpha0, 'base64'));
    return best;
}
BARLOW.sizes.forEach((f) => { if (typeof f.alpha === 'string') { f.alpha0 = f.alpha; f.alpha = null; } });

/** Text s in Barlow on the canvas (y = baseline, align left / center / right, color '#rrggbb'). */
function drawText(cv, s, x, y, size, color, align) {
    const str = String(s), f = bfont(size, str);
    const k = size / f.size, c = canvasMod.rgba(color);
    let w = 0;
    for (const ch of str) { const g = f.glyphs[ch.codePointAt(0)]; if (g) w += g[6] * k; }
    let pen = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
    for (const ch of str) {
        const g = f.glyphs[ch.codePointAt(0)];
        if (!g) continue;
        if (g[2] && g[3]) cv._blit(f, g[0], g[1], g[2], g[3], pen + g[4] * k, y + g[5] * k, k, c);
        pen += g[6] * k;
    }
    return w;
}

/** Atlas cell height and width/height ratio (u_fmt.z). */
const CELL_H = 96;
const CELL_ASPECT = 0.58;   // 0.21.0: Noto Sans (width 80) digits, 55 px advance at 110 px (Barlow: 0.66)

/** { w, h, d (r8), aspect }: CHARS in equal cells, white on transparent, centred. */
function digitAtlas(cellH) {
    // 0.8.34: cell width a multiple of 4 px, so the atlas width (r8, 1 byte / pixel) is a multiple of 4: the cluster's
    // GL reads rows aligned to 4 bytes (UNPACK_ALIGNMENT), and at 819 px every row shifted
    // by one pixel = slanted, broken digits in the car ("--" came out "_(_(", 122 skewed). Not visible on the PC
    const ch = cellH || CELL_H, cw = Math.round(ch * CELL_ASPECT / 4) * 4, n = CHARS.length;
    const cv = new Canvas(cw * n, ch);
    cv.clear([0, 0, 0, 0]);
    for (let i = 0; i < n; i++) {
        drawText(cv, CHARS[i], i * cw + cw / 2, Math.round(ch * 0.92), ch * 1.15, '#ffffff', 'center');
    }
    const d = new Uint8Array(cv.w * cv.h);
    for (let p = 0; p < d.length; p++) d[p] = cv.d[p * 4 + 3];
    return { w: cv.w, h: cv.h, d: d, aspect: cw / ch };
}

/** RGBA (Buffer) w x h with the text centred, grey. (canvas.text's y is the baseline.) */
function label(text, w, h, color, align) {
    const cv = new Canvas(w, h);
    cv.clear([0, 0, 0, 0]);
    // align 'right': flush with the box's right edge (the label under a right-aligned number)
    if (align === 'right') drawText(cv, text, w - 1, Math.round(h * 0.82), Math.round(h * 0.95), color || '#8a96a8', 'right');
    else drawText(cv, text, w / 2, Math.round(h * 0.82), Math.round(h * 0.95), color || '#8a96a8', 'center');
    return Buffer.from(cv.d.buffer, cv.d.byteOffset, cv.d.length);
}

/** Car outline in the tyre pressure circle (Figma 37:62): rounded rectangle (radius 26), 3 px line, 70% white. RGBA. */
function carOutline(w, h) {
    const cv = new Canvas(w, h);
    cv.clear([0, 0, 0, 0]);
    cv.strokeRoundRect(1.5, 1.5, w - 3, h - 3, 24.5, 3, '#ffffffb3');
    return Buffer.from(cv.d.buffer, cv.d.byteOffset, cv.d.length);
}

/* Which characters each text font of the turn card has (PROTOCOL.md "Text": an r8 atlas + the glyph table). */
// 0.21.0: + Latin-1, Latin Extended-A, the Romanian commas, a few quotes, Thai and its extra marks (bake-fonts.py, turn.thai)
const ASCII_CHARS = (() => {
    let s = '';
    const add = (a, b) => { for (let c = a; c <= b; c++) s += String.fromCharCode(c); };
    add(32, 126); add(0xA0, 0x17F); add(0x218, 0x21B); s += '\u2013\u2014\u2018\u2019\u201c\u201d\u2026\u2022\u20ac';
    add(0x0E01, 0x0E3A); add(0x0E3F, 0x0E5B); add(0xF70A, 0xF70E); add(0xF720, 0xF726); add(0xF728, 0xF72C); add(0xF730, 0xF734);
    return s;
})();
/** Distance, arrival time, consumption ("7.2") and gear ("D4"): digits, units (km, m, mi, yd, ft) and P R N D S M, so a small atlas at a large size. */
const DIST_CHARS = '0123456789.,: kmiydft/-PRNDSM';

/**
 * A font for cluster-render's text layer, from the Barlow atlases (bfont; `family` is kept for compatibility), with only
 * the characters `chars`, repacked on shelves into the smallest possible r8 atlas.
 * Returns { w, h, pixels (Buffer r8), line, glyphs ('code:x,y,w,h,left,top,advance ...'), size (font size),
 *   width(str, em) (width in px at size em), px(em) (line height at em: the text layer's `size`) }.
 * Glyphs without pixels (space) get a 1x1 box on an empty pixel (0, 0).
 */
function textFont(family, size, chars) {
    const f = bfont(size, chars);
    if (!f) return null;
    const W = 512, list = [];
    for (const ch of chars) { const code = ch.codePointAt(0), g = f.glyphs[code]; if (g) list.push({ code: code, g: g }); }
    list.sort((a, b) => b.g[3] - a.g[3]);
    let x = 2, y = 0, rowH = 0;
    list.forEach((e) => {
        const gw = e.g[2], gh = e.g[3];
        if (!gw || !gh) { e.x = 0; e.y = 0; e.w = 1; e.h = 1; return; }
        if (x + gw + 1 > W) { x = 2; y += rowH + 1; rowH = 0; }
        e.x = x; e.y = y; e.w = gw; e.h = gh;
        x += gw + 1; rowH = Math.max(rowH, gh);
    });
    const H = Math.max(2, y + rowH);
    const px = Buffer.alloc(W * H);
    list.forEach((e) => {
        const g = e.g;
        if (!g[2] || !g[3]) return;
        for (let r = 0; r < g[3]; r++) {
            const src = (g[1] + r) * f.atlasW + g[0];
            f.alpha.copy(px, (e.y + r) * W + e.x, src, src + g[2]);
        }
    });
    const line = f.ascent + f.descent, adv = {};
    const glyphs = list.map((e) => {
        adv[e.code] = Math.round(e.g[6]);
        return e.code + ':' + [e.x, e.y, e.w, e.h, Math.round(e.g[4]), f.ascent + e.g[5], adv[e.code]].join(',');
    }).join(' ');
    const space = adv[32] || Math.round(size / 4);
    return {
        w: W, h: H, pixels: px, line: line, glyphs: glyphs, size: f.size,
        width(str, em) { let w = 0; for (const ch of String(str)) { const a = adv[ch.codePointAt(0)]; w += a != null ? a : space; } return w * em / f.size; },
        px(em) { return Math.round(em * line / f.size); },
    };
}

/** Card fonts: `big` (distance, arrival time) and `small` (street, remaining time and km). */
function turnFonts(lang) {
    // One active language: Cyrillic replaces Thai in Russian atlases, within the original upload budget.
    const small = lang === 'ru' ? ASCII_CHARS.replace(/[\u0e00-\u0e7f\uf700-\uf7ff]/g, '') + 'Ёё' + Array.from({ length: 64 }, function (_, i) { return String.fromCharCode(0x410 + i); }).join('') : ASCII_CHARS;
    return { big: textFont('bold', 64, DIST_CHARS + (lang === 'ru' ? 'км' : '')), small: textFont('label', 32, small) };
}

/** Speed limit sign (0.8.7): white disc with a red rim (like the road sign), d x d, RGBA; the number is a text layer on top. */
function limitSign(d) {
    const cv = new Canvas(d, d), r = d / 2;
    cv.clear([0, 0, 0, 0]);
    cv.circle(r, r, r - 0.5, '#ffffff');
    cv.arc(r, r, r * 0.8, r - 0.5, 0, 360, '#e3201b');
    return Buffer.from(cv.d.buffer, cv.d.byteOffset, cv.d.length);
}

/** A single supersampled image so the number and circle change together. */
function cameraSign(value, ru, source) {
    const cv = new Canvas(240, 260);
    cv.clear([0, 0, 0, 0]);
    cv.circle(120, 100, 98, '#ffffff');
    cv.arc(120, 100, 80, 98, 0, 360, '#db231e');
    cv.text(String(value), 120, value < 100 ? 135 : 127, value < 100 ? 98 : 74,
        '#101318', { font: 'bold', literal: true, align: 'center' });
    const tag = source === 'sli' || source === 'dass' ? 'BMW' : (ru ? 'КАМЕРА' : 'CAMERA');
    cv.text(tag, 122, 245, 40, '#101318', { font: 'bold', literal: true, align: 'center' });
    cv.text(tag, 120, 242, 40, '#ffffff', { font: 'bold', literal: true, align: 'center' });
    return Buffer.from(cv.d.buffer, cv.d.byteOffset, cv.d.length);
}

/** 0.8.16: the "no overtaking" sign (Figma 68:67): white disc, red rim, two cars from behind (red left, black right). */
function noPassSign(d) {
    const cv = new Canvas(d, d), r = d / 2, k = d / 100;
    cv.clear([0, 0, 0, 0]);
    cv.circle(r, r, r - 0.5, '#ffffff');
    cv.arc(r, r, r * 0.8, r - 0.5, 0, 360, '#e3201b');
    const rr = (x, y, w, h, rad, c) => cv.roundRect(x * k, y * k, w * k, h * k, rad * k, c);
    [[32, '#dd211c'], [68, '#141414']].forEach((m) => {
        const cx = m[0], c = m[1];
        rr(cx - 10, 37, 20, 12, 4, c);   // roof
        rr(cx - 14, 47, 28, 16, 4, c);   // body
        rr(cx - 12, 62, 6, 7, 2, c); rr(cx + 6, 62, 6, 7, 2, c);   // wheels
        rr(cx - 7, 40, 14, 6, 2, '#ffffff');   // rear window
    });
    return Buffer.from(cv.d.buffer, cv.d.byteOffset, cv.d.length);
}

/** 0.9.0: the warning triangle (Figma 119:2), drawn by us (not the BMW icon): coloured, exclamation mark cut out. */
function warnSign(w, h, color) {
    const cv = new Canvas(w, h);
    cv.clear([0, 0, 0, 0]);
    const k = w / 100, kh = h / 88;
    cv.triangle([[50 * k, 3 * kh], [98 * k, 85 * kh], [2 * k, 85 * kh]], color);
    cv.roundRect(44.5 * k, 28 * kh, 11 * k, 33 * kh, 5 * k, '#000000');
    cv.circle(50 * k, 72 * kh, 6.5 * k, '#000000');
    return Buffer.from(cv.d.buffer, cv.d.byteOffset, cv.d.length);
}

module.exports = { warnSign, noPassSign, limitSign, cameraSign, digitAtlas, label, carOutline, textFont, turnFonts, ASCII_CHARS, DIST_CHARS, CELL_H, CELL_ASPECT, Canvas };
