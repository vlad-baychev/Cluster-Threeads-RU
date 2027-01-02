#!/usr/bin/env node
'use strict';
/**
 * preview.js - the theme on a PC, as 1920x720 PNGs, without the unit and without the SDK.
 *
 *   node apps/threeads_cluster/preview.js [folder]      (default preview/cluster_tema)
 *
 * Runs theme.js on top of FakeCR, then composes what the cluster would draw, bottom to top:
 *   1. "BMW under the panel": the stock gauges (striped grey, to show if anything is transparent where it should not be)
 *      and the BMW bottom strip (clock, range, temperature, gear letter);
 *   2. the hosted map (a map drawn here, 1088x480, cropped with src_* and scaled into the rectangle)
 *      when a video frame exists, immediately above the exclusive backing;
 *   3. our layers in class and z order, with the JS twin of each shader.
 * Writes one PNG per state (navigation, BC cards, media, warnings, units, no map, no data...).
 */
const fs = require('fs');
const path = require('path');
const { Canvas } = require('./art');
const { Theme } = require('./theme');
const { FakeCR } = require('./fake_cr');
const L = require('./layout');
const S = require('./shaders');

const CLASS = { ambient: 0, content: 1, overlay: 2, alert: 3 };

/** A made-up navigation map, 1088x480 (what Maps on cluster would send). */
function fakeMap() {
    const w = L.MAP_SRC.w, h = L.MAP_SRC.h, cv = new Canvas(w, h);
    cv.clear('#141b26');
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 60; i++) cv.roundRect(rnd() * w, rnd() * h, 30 + rnd() * 120, 24 + rnd() * 90, 5, '#1a2331');
    cv.roundRect(w * 0.70, h * 0.08, w * 0.16, h * 0.22, 14, '#17271f');
    for (let i = 1; i < 9; i++) cv.line(w * i / 9, 0, w * i / 9 + w * 0.04, h, 4, '#263244');
    for (let i = 1; i < 6; i++) cv.line(0, h * i / 6, w, h * i / 6 - h * 0.05, 4, '#263244');
    cv.polyline([[w * 0.05, h], [w * 0.3, h * 0.62], [w * 0.6, h * 0.48], [w, h * 0.35]], 12, '#3a4a61');
    cv.line(w * 0.62, 0, w * 0.58, h, 11, '#3a4a61');
    cv.polyline([[w * 0.5, h], [w * 0.5, h * 0.6], [w * 0.52, h * 0.47], [w * 0.585, h * 0.44], [w * 0.6, 0]], 11, '#2f8cff');
    const ax = w * 0.5, ay = h * 0.74;
    cv.arc(ax, ay, 0, 24, 0, 360, [47, 140, 255, 70]);
    cv.convex([[ax, ay - 19], [ax + 14, ay + 15], [ax, ay + 7], [ax - 14, ay + 15]], '#ffffff');
    return cv;
}

/** What is under the panel: the BMW gauges (grey stripes, so any unwanted hole stands out) and the bottom strip. */
function stockUnder(cv, gear) {
    for (let x = -720; x < 1920; x += 40) cv.line(x, 0, x + 720, 720, 10, '#3b3f46');
    cv.fillRect(0, L.STRIP_Y, 1920, 720 - L.STRIP_Y, '#0e1218');
    const y = L.STRIP_Y + 46;   // baseline
    cv.text('14:32', 60, y, 30, '#c9d1dc', { literal: true });
    cv.text('612 km', 960, y, 30, '#c9d1dc', { literal: true, align: 'center' });
    cv.text('4 C', 1500, y, 30, '#c9d1dc', { literal: true });
    cv.text('D', 1810, y + 4, 44, '#ffffff', { literal: true, font: 'bold' });
    // what the car draws in the theme's free zone (x 1190-1450): the driving mode and P
    cv.text('COMFORT', 1206, 702, 26, '#c9d1dc', { literal: true });
    cv.text(gear || 'P', 1404, 704, 34, '#ffffff', { literal: true, font: 'bold' });
    cv.roundRect(L.BELT[0], L.BELT[1], L.BELT[2] - L.BELT[0], L.BELT[3] - L.BELT[1], 6, '#d9342b');
    // what BMW draws above the strip (photos with the theme off, 07.12.2026): speed limit, set speed,
    // the Check Control message, the triangle; a theme that covers y >= 568 hides them
    cv.fillRect(0, 568, 1920, L.STRIP_Y - 568, '#0e1218');
    cv.circle(495, 613, 32, '#d62828'); cv.circle(495, 613, 24, '#ffffff');
    cv.text('50', 495, 624, 28, '#141414', { literal: true, font: 'bold', align: 'center' });
    cv.text('0 km/h', 340, 622, 24, '#dce0e6', { literal: true });
    cv.fillRect(110, 640, 560, 3, '#dce0e6'); cv.fillRect(1150, 640, 400, 3, '#dce0e6');
    cv.roundRect(700, 596, 440, 52, 26, '#1e2228');
    cv.text('Door open.', 920, 632, 26, '#ffffff', { literal: true, font: 'bold', align: 'center' });
    cv.text('(!)', 1170, 622, 24, '#dce0e6', { literal: true });
    // the BMW on-board computer, made up, where the photos with the theme off show it (x ~1150-1470, y ~190-510)
    const b = { x: 1150, y: 190, w: 320, h: 320 };
    cv.fillRect(b.x, b.y, b.w, b.h, '#0b0d11');
    cv.text('Avg consumption', b.x + 30, b.y + 60, 30, '#8a96a8', { literal: true });
    cv.text('7.4 l/100 km', b.x + 30, b.y + 130, 56, '#ffffff', { literal: true, font: 'bold' });
    cv.text('Trip 1  -  128 km', b.x + 30, b.y + Math.min(178, b.h - 18), 26, '#8a96a8', { literal: true });
}

/** Blends the pixel (r, g, b, a in 0..1, straight alpha) over the canvas. */
function over(cv, x, y, p) {
    const a = p[3];
    if (a <= 0 || x < 0 || x >= cv.w || y < 0 || y >= cv.h) return;   // off the panel: not drawn (it wrapped to the other edge)
    const i = (y * cv.w + x) * 4, d = cv.d;
    d[i] = Math.round(p[0] * 255 * a + d[i] * (1 - a));
    d[i + 1] = Math.round(p[1] * 255 * a + d[i + 1] * (1 - a));
    d[i + 2] = Math.round(p[2] * 255 * a + d[i + 2] * (1 - a));
    d[i + 3] = 255;
}

function drawEffect(cv, l, cr) {
    const o = l.opts, u = l.uniforms;
    let fn;
    if (o.fs === S.BG_FS || o.fs === S.BG_FOOTER_FS) fn = S.js.bg(u);
    else if (o.fs === S.CHIP_FS) fn = S.js.chip(u);
    else if (o.fs === S.ARROW_FS) fn = S.js.arrow(u);
    else if (o.fs === S.LANES_FS) fn = S.js.lanes(u);
    else if (o.fs === S.SHADE_FS) fn = S.js.shade(u);
    else if (o.fs === S.BAR_FS) fn = S.js.bar(u);
    else if (o.fs === require('./classic').FS) {
        fn = require('./classic').sample(u,cr.layers.get(l.binds.u_face).pixels);
    }
    else if (o.fs === require('./msport').FS) fn = require('./msport').sample(u);
    else if (o.fs === require('./id8').FS) fn = require('./id8').sample(u);
    else if (o.fs === require('./f90').FS) fn = require('./f90').sample(u);
    else if (o.fs === S.DIGITS_FS) {
        const a = cr.layers.get(l.binds.u_font);
        fn = S.js.digits(u, { w: a.opts.w, h: a.opts.h, d: a.pixels });
    } else throw new Error('unknown shader');
    for (let y = 0; y < o.h; y++) {
        for (let x = 0; x < o.w; x++) over(cv, o.x + x, o.y + y, fn(x + 0.5, y + 0.5, o.w, o.h));
    }
}

function drawImage(cv, l) {
    const o = l.opts, px = l.pixels;
    if (!px) return;
    const iw = o.iw || o.w, ih = o.ih || o.h, op = o.opacity == null ? 1 : o.opacity;
    if (op <= 0) return;
    if (o.sampling === 'bilinear' && ((iw*8===o.w && ih*8===o.h) ||
        (iw*4===o.w && ih*4===o.h) || (iw===630 && ih===584 && o.w===567 && o.h===526))) {
        // Resized F90 sky and wide dials. Sample at the same texel centres as the GPU.
        const rgba=[0,0,0,0];
        for(let y=0;y<o.h;y++) for(let x=0;x<o.w;x++){
            const u=Math.max(0,(x+.5)*iw/o.w-.5),v=Math.max(0,(y+.5)*ih/o.h-.5);
            const sx=Math.floor(u),sy=Math.floor(v),fx=u-sx,fy=v-sy;
            const i=4*(sx+sy*iw),dx=sx+1<iw?4:0,dy=sy+1<ih?4*iw:0;
            for(let k=0;k<4;k++) rgba[k]=((1-fy)*((1-fx)*px[i+k]+fx*px[i+k+dx])+
                fy*((1-fx)*px[i+k+dy]+fx*px[i+k+dy+dx]))/255;
            rgba[3]*=op;
            over(cv,o.x+x,o.y+y,rgba);
        }
        return;
    }
    // At exactly 2:1, the GPU samples between four texel centres.
    if (o.sampling === 'bilinear' && iw*2===o.w && ih*2===o.h) {
        // Match the native sampler at the half-size housing's texel centres.
        const channel = (x,y,k) => px[(Math.min(ih-1,Math.max(y,0))*iw+Math.min(iw-1,Math.max(x,0)))*4+k];
        const rgba = [0,0,0,0];
        for(let y=0;y<o.h;y++) for(let x=0;x<o.w;x++) {
            const ix=x>>1, iy=y>>1, nx=ix+(x%2?1:-1), ny=iy+(y%2?1:-1);
            for(let k=0;k<4;k++) rgba[k]=(9*channel(ix,iy,k)+3*channel(nx,iy,k)+
                3*channel(ix,ny,k)+channel(nx,ny,k))/4080;
            rgba[3]*=op;
            over(cv,o.x+x,o.y+y,rgba);
        }
        return;
    }
    const half = o.sampling === 'bilinear' && iw === 2 * o.w && ih === 2 * o.h;
    const stride = 4 * iw;
    const mean = i => (px[i] + px[i - 4] + px[i - stride] + px[i - stride - 4]) / 1020;
    for (let y = 0; y < o.h; y++) {
        const sy = iw === o.w && ih === o.h ? y : Math.min(ih - 1, Math.floor((y + 0.5) * ih / o.h));
        for (let x = 0; x < o.w; x++) {
            const sx = iw === o.w ? x : Math.min(iw - 1, Math.floor((x + 0.5) * iw / o.w));
            const i = (sy * iw + sx) * 4;
            const rgba = half ? [mean(i), mean(i + 1), mean(i + 2), mean(i + 3) * op] :
                [px[i] / 255, px[i + 1] / 255, px[i + 2] / 255, px[i + 3] / 255 * op];
            over(cv, o.x + x, o.y + y, rgba);
        }
    }
}

/**
 * A text layer, laid out as the service does (PROTOCOL.md "Text"): the font scaled to `size`, each glyph's corner on
 * whole pixels, aligned in the rectangle, clipped at the edges; bilinear sampling from the atlas.
 */
function drawText(cv, l, cr) {
    const o = l.opts, f = cr.layers.get(o.font), atlas = cr.layers.get(f.opts.asset);
    const A = atlas.pixels, AW = atlas.opts.w, AH = atlas.opts.h;
    const size = o.size || o.h, k = size / f.opts.line, space = f.glyphs['32'] ? f.glyphs['32'][6] : 0;
    const chars = Array.from(l.text).slice(0, o.max || 64);
    let w = 0;
    chars.forEach((ch, i) => { const g = f.glyphs[String(ch.codePointAt(0))]; w += (g ? g[6] : space) * k + (i ? o.spacing || 0 : 0); });
    let pen = o.align === 'center' ? (o.w - w) / 2 : o.align === 'right' ? o.w - w : 0;
    pen = Math.round(pen);
    const C = o.opacity == null ? o.color : [o.color[0], o.color[1], o.color[2], o.color[3] * o.opacity];
    const at = (x, y) => (x < 0 || y < 0 || x >= AW || y >= AH ? 0 : A[y * AW + x] / 255);
    chars.forEach((ch) => {
        const g = f.glyphs[String(ch.codePointAt(0))];
        if (!g) { pen += space * k; return; }
        const gx = Math.round(pen + g[4] * k), gy = Math.round(g[5] * k), gw = g[2] * k, gh = g[3] * k;
        for (let y = 0; y < Math.ceil(gh); y++) {
            for (let x = 0; x < Math.ceil(gw); x++) {
                const X = gx + x, Y = gy + y;
                if (X < 0 || Y < 0 || X >= o.w || Y >= o.h) continue;
                const u = g[0] + (x + 0.5) / k - 0.5, v = g[1] + (y + 0.5) / k - 0.5;
                const x0 = Math.floor(u), y0 = Math.floor(v), fx = u - x0, fy = v - y0;
                const cl = (xx, yy) => (xx < g[0] || yy < g[1] || xx >= g[0] + g[2] || yy >= g[1] + g[3] ? 0 : at(xx, yy));
                const ink = (cl(x0, y0) * (1 - fx) + cl(x0 + 1, y0) * fx) * (1 - fy) + (cl(x0, y0 + 1) * (1 - fx) + cl(x0 + 1, y0 + 1) * fx) * fy;
                over(cv, o.x + X, o.y + Y, [C[0], C[1], C[2], C[3] * ink]);
            }
        }
        pen += g[6] * k + (o.spacing || 0);
    });
}

/** Approximate the renderer's unrotated host edge. Blur one row of the
 * already scaled picture, then reuse it for the extension and the inner fade. */
function drawMapEdge(cv, o, top) {
    const height = top ? o.edge_top : o.edge_bottom;
    if (!(height > 0)) return;
    const sign = top ? 1 : -1;
    const y0 = top ? o.y : o.y + o.h - 1;
    const outside = Math.min(height, top ? o.y : cv.h - o.y - o.h);
    const fade = Math.min(o.edge_fade || 0, Math.floor(o.h / 2));
    const sigma = Math.max(0, Math.min(32, o.edge_blur || 0));
    const radius = Math.ceil(3 * sigma);
    const weights = [];
    let sum = 0;
    for (let k = -radius; k <= radius; k++) {
        const weight = sigma ? Math.exp(-0.5 * k * k / (sigma * sigma)) : 1;
        weights.push(weight);
        sum += weight;
    }
    const row = new Float32Array(o.w * 3);
    const start = ((y0 + sign * Math.min(2, o.h - 1)) * cv.w + o.x) * 4;
    for (let x = 0; x < o.w; x++) {
        for (let k = -radius; k <= radius; k++) {
            const i = start + Math.max(0, Math.min(o.w - 1, x + k)) * 4;
            const weight = weights[k + radius] / sum;
            for (let c = 0; c < 3; c++) row[x * 3 + c] += cv.d[i + c] * weight;
        }
    }
    for (let y = -outside; y < fade; y++) {
        const a = y < 0 ? 1 : 1 - (y + 0.5) / fade;
        const dim = y < 0 && o.edge_dim > 0 ? Math.max(0.25, 1 + (y + 0.5) / o.edge_dim) : 1;
        let i = ((y0 + sign * y) * cv.w + o.x) * 4;
        for (let x = 0; x < o.w; x++, i += 4) {
            for (let c = 0; c < 3; c++) {
                cv.d[i + c] = Math.round(cv.d[i + c] * (1 - a) + row[x * 3 + c] * dim * a);
            }
            cv.d[i + 3] = 255;
        }
    }
}

/** Draw the cropped map and any top and bottom extensions in panel coordinates. */
function drawMap(cv, map, h) {
    const o = h.opts;
    if (o.shown === false || o.shown === 0) return;
    const sx0 = o.src_x || 0, sy0 = o.src_y || 0, sw = o.src_w || map.w, sh = o.src_h || map.h;
    for (let y = 0; y < o.h; y++) {
        const sy = Math.min(map.h - 1, Math.floor(sy0 + (y + 0.5) * sh / o.h));
        for (let x = 0; x < o.w; x++) {
            const sx = Math.min(map.w - 1, Math.floor(sx0 + (x + 0.5) * sw / o.w));
            const i = (sy * map.w + sx) * 4, j = ((o.y + y) * cv.w + o.x + x) * 4;
            cv.d[j] = map.d[i]; cv.d[j + 1] = map.d[i + 1]; cv.d[j + 2] = map.d[i + 2]; cv.d[j + 3] = 255;
        }
    }
    drawMapEdge(cv, o, true);
    drawMapEdge(cv, o, false);
}

/** Composes the panel as the cluster would draw it. */
function compose(cr, mapCv, mapInPanel, gear) {
    const cv = new Canvas(L.PANEL.w, L.PANEL.h);
    cv.clear('#000000');
    stockUnder(cv, gear);
    const list = [];
    cr.layers.forEach((l, ref) => { if (l.kind !== 'asset' && l.kind !== 'font' && l.opts.visible !== false) list.push({ ref: ref, l: l }); });
    list.sort((a, b) => (CLASS[a.l.opts.klass || 'content'] - CLASS[b.l.opts.klass || 'content']) ||
        ((a.l.opts.z || 0) - (b.l.opts.z || 0)) || (a.ref - b.ref));
    const host = cr.hosts.get('map');
    const anchor = host && list.find((e) => {
        const o = e.l.opts, m = host.opts;
        return o.target === host.into && (e.l.kind !== 'image' || e.l.pixels) &&
            o.x < m.x + m.w && o.x + o.w > m.x && o.y < m.y + m.h && o.y + o.h > m.y;
    });
    list.forEach((e) => {
        const video = e === anchor && mapInPanel && mapCv;
        if (video && !e.l.opts.exclusive) drawMap(cv, mapCv, host);
        if (e.l.kind === 'effect') drawEffect(cv, e.l, cr); else if (e.l.kind === 'text') drawText(cv, e.l, cr); else drawImage(cv, e.l);
        if (video && e.l.opts.exclusive) drawMap(cv, mapCv, host);
    });
    // cutouts: what is under the panel shows through all our layers and through the map
    if (cr.cutouts.size) {
        const under = new Canvas(L.PANEL.w, L.PANEL.h);
        under.clear('#000000');
        stockUnder(under, gear);
        cr.cutouts.forEach((c) => {
            for (let y = c.y; y < c.y + c.h; y++) {
                const i = (y * cv.w + c.x) * 4;
                cv.d.set(under.d.subarray(i, i + c.w * 4), i);
            }
        });
    }
    return cv;
}

/** A lane as in nav.js decodeLanes. */
function lane(follow, hi, others) {
    return { follow: follow, follows: follow === 'NONE' ? [] : [follow], others: others || [], hi: !!hi, info: 'NONE' };
}

function main() {
    const out = path.resolve(process.argv[2] || path.join(__dirname, '..', '..', 'preview', 'cluster_tema'));
    [path.dirname(out), out].forEach((d) => { if (!fs.existsSync(d)) fs.mkdirSync(d); });
    const map = fakeMap();
    const shots = [];
    const benzi = { lanes: [lane('NONE', 0, ['LEFT']), lane('NONE', 0, ['STRAIGHT_ON']), lane('RIGHT', 1), lane('RIGHT', 1)],
        rec: 3, markers: ['SOLID', 'DASHED', 'DASHED', 'DASHED', 'SOLID'] };
    // 0.8.19: the BC button cards (Figma 82:687 pressure, 82:797 consumption)
    shots.push(
        { name: 'b8-bc-pressure', map: true, tank: 52, temps: [-2, 92], speed: 135, rpm: 2200, cons: [7.4, null], range: 611, bc: 1, dest: { travelS: 1560, distM: 18200 },
            tyres: [[2.4, 2.4, 2.5, 2.2], [2.5, 2.5, 2.7, 2.7]], turn: { kind: 'turn', dir: 'RIGHT', dist: '300', unit: 'm', road: 'Main Street', lanes: benzi } },
        { name: 'b8-warning-red', map: true, tank: 52, temps: [-2, 92], speed: 135, rpm: 2200, cons: [7.4, null], range: 611,
            warn: { level: 'red', text: 'Low engine oil pressure', fresh: true, more: 1 }, dest: { travelS: 1560, distM: 18200 },
            turn: { kind: 'turn', dir: 'RIGHT', dist: '300', unit: 'm', road: 'Main Street' } },
        { name: 'b8-warning-yellow-old', map: true, tank: 52, temps: [-2, 92], speed: 135, rpm: 2200, cons: [7.4, null], range: 611,
            warn: { level: 'yellow', text: 'Driver door open', fresh: false, more: 0 } },
        { name: 'b8-bc-consumption', map: true, inst: { n: 6.8, u: 'l/100' }, temps: [-2, 92], speed: 135, rpm: 2200, cons: [7.4, null], range: 611, bc: 2, avgSpeed: 58, dest: { travelS: 1560, distM: 18200 },
            turn: { kind: 'turn', dir: 'RIGHT', dist: '300', unit: 'm', road: 'Main Street', lanes: benzi } },
        // media without a cover (radio with no station image): the orange placeholder, in the card and blurred on the right
        { name: 'b8-media-no-cover', map: true, tank: 52, temps: [-2, 92], speed: 72, rpm: 1600, cons: [7.4, null], range: 611,
            media: { show: true, title: 'Radio Station', radio: true, freq: '90.8', unit: 'MHz' } },
        // 0.12.0: US units (mph, miles, deg F, mpg), the consumption circle
        { name: 'b8-units-us', units: 'us', map: true, inst: { n: 6.8, u: 'l/100' }, temps: [-2, 92], speed: 105, rpm: 2200, cons: [7.4, null], range: 611, tank: 52, bc: 2, avgSpeed: 58, dest: { travelS: 1560, distM: 18200 },
            turn: { kind: 'turn', dir: 'RIGHT', dist: '0.2', unit: 'mi', road: 'Main Street', lanes: benzi } },
        // the car not ready to drive (before the engine starts / after it stops): the map window closed
        { name: 'b8-not-ready', map: true, ready: false, tank: 52, temps: [-2, 92], speed: 0, rpm: 0, cons: [7.4, null], range: 611 },
        // the states the old variants' shots covered, now on B8
        { name: 'b8-turn-lanes-then', map: true, tank: 52, temps: [-2, 92], speed: 128, rpm: 4600, cons: [8.4, null], range: 438, dest: { travelS: 4500, distM: 92000 },
            turn: { kind: 'turn', dir: 'RIGHT', dist: '1,2', unit: 'km', road: 'A3 North', lanes: benzi,
                then: { kind: 'turn', dir: 'LEFT', gap: 120 } } },
        { name: 'b8-turn-roundabout', map: true, tank: 52, temps: [-2, 92], speed: 38, rpm: 1300, cons: [7.4, null], range: 611, dest: { travelS: 4500, distM: 92000 },
            turn: { kind: 'roundabout', exit: 2, exitAngle: 60, side: 'right', dist: '1,2', unit: 'km', road: 'Central Square' } },
        { name: 'b8-turn-destination', map: true, tank: 52, temps: [-2, 92], speed: 18, rpm: 1000, cons: [7.4, null], range: 611, dest: { travelS: 60, distM: 150 },
            turn: { kind: 'destination', dir: 'RIGHT', flag: true, dist: '150', unit: 'm', road: 'Main Street 11' } },
        { name: 'b8-turn-12-lanes', map: true, tank: 52, temps: [-2, 92], speed: 71, rpm: 1600, cons: [7.4, null], range: 611, dest: { travelS: 600, distM: 7000 },
            turn: { kind: 'turn', dir: 'STRAIGHT_ON', dist: '1,5', unit: 'km', road: 'Ring road',
                lanes: { lanes: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => (i === 5 || i === 6 ? lane('STRAIGHT_ON', 1)
                    : lane('NONE', 0, [i < 3 ? 'LEFT' : i > 9 ? 'RIGHT' : 'STRAIGHT_ON']))), rec: 5, markers: [] } } },
        { name: 'b8-no-route', map: true, tank: 12, temps: [24, 105], speed: 87, rpm: 1700, cons: [7.4, null], range: 85 },
        { name: 'b8-no-data', map: true, speed: null, rpm: null, cons: null },
        { name: 'b8-no-map', map: false, tank: 52, temps: [-2, 92], speed: 0, rpm: 800, cons: [7.2, null], range: 611 },
        { name: 'b8-turn-lanes', map: true, tank: 52, temps: [-2, 92], speed: 52, rpm: 1800, cons: [7.2, null], range: 611, dest: { travelS: 1560, distM: 18200 },
            turn: { kind: 'turn', dir: 'RIGHT', dist: '300', unit: 'm', road: 'Main Street', dtd: 18000, lanes: benzi } },
        { name: 'b8-units-uk', units: 'uk', map: true, tank: 52, temps: [3, 88], speed: 70, rpm: 1900, cons: [6.1, null], range: 480 },
        // 0.21.0: Noto Sans + Thai: a Thai cluster (street, card, BC title, warning, music) and Romanian diacritics
        { name: 'th-bc-pressure', lang: 'th', map: true, tank: 52, temps: [34, 92], speed: 62, rpm: 1500, cons: [7.4, null], range: 611, bc: 1, dest: { travelS: 1560, distM: 18200 },
            tyres: [[2.7, 2.6, 2.9, 2.9], [2.4, 2.4, 2.9, 2.9]], turn: { kind: 'turn', dir: 'RIGHT', dist: '300', unit: 'm', road: '\u0e16\u0e19\u0e19\u0e2a\u0e38\u0e02\u0e38\u0e21\u0e27\u0e34\u0e17 \u0e0b\u0e2d\u0e22 \u0e17\u0e48\u0e32\u0e19\u0e49\u0e33\u0e1b\u0e35\u0e48', lanes: benzi } },
        { name: 'th-warning-media', lang: 'th', map: true, tank: 34, temps: [34, 88], speed: 0, rpm: 950, cons: [7.4, null], range: 307,
            warn: { level: 'yellow', text: 'Driver door open', fresh: true, more: 0 }, media: { show: true, title: '\u0e1b\u0e32\u0e25\u0e4c\u0e21\u0e21\u0e35 - \u0e40\u0e1e\u0e25\u0e07\u0e17\u0e35\u0e48\u0e44\u0e21\u0e48\u0e40\u0e04\u0e22\u0e40\u0e1b\u0e25\u0e35\u0e48\u0e22\u0e19', radio: false },
            turn: { kind: 'roundabout', exit: 2, exitAngle: 60, side: 'right', dist: '1,2', unit: 'km', road: '' } },
        { name: 'ro-diacritics', lang: 'ro', map: true, tank: 52, temps: [-2, 92], speed: 52, rpm: 1800, cons: [7.2, null], range: 611, dest: { travelS: 1560, distM: 18200 },
            warn: { level: 'red', text: 'Presiune ulei motor scăzută', fresh: true, more: 0 },
            turn: { kind: 'turn', dir: 'RIGHT', dist: '300', unit: 'm', road: 'Șoseaua Ștefan cel Mare', lanes: benzi } });
    // 0.22.5: the pressure unit alone (kPa, three digits, the widest)
    // 0.22.10: the volume pill as wide as its text, in each language
    ['en', 'ro', 'th'].forEach((lang) => shots.push({ name: 'volume-' + lang, lang: lang, map: true, tank: 52, temps: [3, 88], speed: 50, rpm: 1500,
        cons: [7.4, null], range: 480, media: { show: true, title: 'Freehand - Finally Shine', radio: false }, volume: 12 }));
    shots.push({ name: 'b8-bc-pressure-kpa', pressure: 'kpa', map: true, tank: 52, temps: [-2, 92], speed: 62, rpm: 1500, cons: [7.4, null], range: 611, bc: 1,
        tyres: [[2.7, 2.6, 2.9, 2.9], [2.4, 2.4, 2.9, 2.9]] });
    // 0.22.1: engine off without the car picture: the last drive alone
    shots.push({ name: 'b8-engine-off-trip', map: true, tank: 52, temps: [-2, 92], speed: 0, rpm: 0, cons: [7.2, null], range: 611, ready: false, trip: { km: 18.2, min: 26, cons: 7.4 } });
    // 0.22.0: the traffic signs (signs.js), one per shot, left of the speed
    Object.keys(require('./sign_img')).forEach((k) => shots.push({ name: 'sign-' + k, map: true, tank: 52,
        temps: [-2, 92], speed: 48, rpm: 1500, cons: [7.2, null], range: 611, sign: k, dest: { travelS: 1560, distM: 18200 },
        turn: { kind: 'turn', dir: 'RIGHT', dist: '300', unit: 'm', road: 'Main Street', lanes: benzi } }));
    shots.forEach((s) => {
        let t = Date.UTC(2026, 11, 7, 10, 30);   // 12:30 in Romania (the clock's fallback without the car's offset)
        const cr = new FakeCR();
        const th = new Theme(cr, { now: () => t, units: s.units, pressure: s.pressure, lang: s.lang, timers: false }).build();   // 0.20.0: fades at their end
        if (s.map) cr.serviceHost('panel');
        t += 1000;
        th.setValues(s.speed, s.rpm);
        if (s.cons) th.setCons(s.cons[0], s.cons[1]);
        if (s.range != null) th.setRange(s.range);
        if (s.tank != null) th.setTank(s.tank);
        if (s.tyres) th.setTyres(s.tyres[0], s.tyres[1]);
        if (s.avgSpeed != null) th.setAvgSpeed(s.avgSpeed);
        if (s.bc) th.setBc(s.bc);
        if (s.temps) th.setTemps(s.temps[0], s.temps[1]);
        if (s.inst) th.setInstCons(s.inst);
        if (s.warn) th.setWarn(s.warn);
        if (s.media) th.setMedia(s.media);
        if (s.volume !== undefined) th.setVolume(s.volume);   // 0.22.10
        if (s.trip) th.setTrip(s.trip);
        if (s.ready === false) th.setReady(false);
        if (s.turn) { t = Date.UTC(2026, 11, 7, 12, 32); th.setTurn(s.turn, s.dest); }
        if (s.sign) { th.showSign(s.sign); t += 4000; th.signStep(); }
        const f = path.join(out, s.name + '.png');
        fs.writeFileSync(f, compose(cr, map, s.map).png());
        console.log(f + '  (' + cr.layers.size + ' layers/assets, ' + Math.round(cr.bytes / 1024) + ' KB sent at startup)');
    });
    // 0.19.0: the car picture (car.js): the entry after the engine stops, frame by frame, and the start entry fading out
    const Car = require('./car'), pic = Car.pick('JU81');
    if (pic) {
        [[300, 'stopped'], [800, 'stopped'], [1300, 'stopped'], [2200, 'stopped'], [2700, 'intro'], [2200, 'door']].forEach((e) => {
            let t = Date.UTC(2026, 11, 7, 10, 30);
            const cr = new FakeCR();
            const th = new Theme(cr, { now: () => t, car: pic, timers: false }).build();
            cr.serviceHost('panel');
            th.setValues(0, 0); th.setTemps(-2, 92); th.setRange(611); th.setTank(52); th.setCons(7.4, null);
            th.setTrip({ km: 18.2, min: 26, cons: 7.4 });   // 0.20.0: the last drive under the car
            if (e[1] === 'door') th.setDoorText('Usa sofer deschisa');   // 0.20.1: centered under the car
            th.setReady(e[1] === 'intro');
            t += e[0]; th.carStep();
            const f = path.join(out, 'b8-car-' + e[1] + '-' + e[0] + 'ms.png');
            fs.writeFileSync(f, compose(cr, map, true).png());
            console.log(f);
        });
    }
}

/*
 * Simulation: PNG frames at 10 per second from a made-up drive - pulling away, gear changes, SPORT with rpm in
 * the red, approaching a turn (lanes under 600 m), then the next turn and slowing down. From the frames: a GIF (see README).
 *   node apps/threeads_cluster/preview.js <folder> --sim
 */
function sim(out) {
    if (!fs.existsSync(out)) fs.mkdirSync(out);
    const map = fakeMap(), T0 = Date.UTC(2026, 11, 7, 12, 32), FPS = 10, SEC = 12;
    let t = T0;
    const cr = new FakeCR();
    const th = new Theme(cr, { now: () => t }).build();
    cr.serviceHost('panel');
    const R = [0, 105, 62, 43, 33, 26, 21, 17, 14];          // rpm per km/h in gears 1..8
    const benzi = { lanes: [lane('NONE', 0, ['LEFT']), lane('NONE', 0, ['STRAIGHT_ON']), lane('RIGHT', 1), lane('RIGHT', 1)],
        rec: 3, markers: ['SOLID', 'DASHED', 'DASHED', 'DASHED', 'SOLID'] };
    let v = 0, gear = 1, dist = 700, left = 1500, range = 612, n = 0;
    for (let f = 0; f < FPS * SEC; f++) {
        const s = f / FPS, dt = 1 / FPS, sport = s >= 4 && s < 7.5;
        // speed: accelerating, SPORT (hard acceleration), cruising, braking before the turn
        const acc = s < 4 ? 12 : sport ? 18 : s < 9.5 ? 0 : -14;      // km/h per second
        v = Math.max(0, Math.min(115, v + acc * dt));
        let rpm = Math.max(800, v * R[gear]);
        const up = sport ? 4900 : 2600;
        if (rpm > up && gear < 8) { gear++; rpm = Math.max(800, v * R[gear]); }
        if (rpm < 1100 && gear > 1 && acc <= 0) { gear--; rpm = Math.max(800, v * R[gear]); }
        if (s < 0.6) { v = 0; rpm = 800; }
        dist -= 5 * v / 3.6 * dt; left -= 5 * dt; range -= 5 * v / 3.6 * dt / 1000;   // the drive 5x faster, so the turn shows up
        if (dist < 20) { dist = 2400; n++; }
        const d = dist >= 1000 ? (Math.round(dist / 100) / 10).toFixed(1).replace('.', ',') : String(Math.max(10, Math.round(dist / 10) * 10));
        const turn = n === 0 ? { kind: 'turn', dir: 'RIGHT', dist: d, unit: dist >= 1000 ? 'km' : 'm', road: 'Main Street',
            lanes: dist < 600 ? benzi : undefined, then: dist < 300 ? { kind: 'turn', dir: 'LEFT', gap: 120 } : undefined }
            : { kind: 'roundabout', exit: 2, exitAngle: 60, side: 'right', dist: d, unit: dist >= 1000 ? 'km' : 'm', road: 'Central Square' };
        t = T0 + Math.round(s * 1000);
        th.setValues(v, rpm);
        th.setRange(range);
        th.setCons(7.4, null);
        th.setTurn(turn, { travelS: Math.round(left), distM: 18200 - (700 - dist) });
        fs.writeFileSync(path.join(out, 'f' + String(f).padStart(4, '0') + '.png'), compose(cr, map, true).png());
        if (f % 20 === 0) console.log('frame ' + f + ': ' + Math.round(v) + ' km/h, ' + Math.round(rpm) + ' rpm, D' + gear + ', ' + d);
    }
}

if (require.main === module) { if (process.argv.indexOf('--sim') > 0) sim(path.resolve(process.argv[2])); else main(); }
module.exports = { compose, fakeMap, drawMap };
