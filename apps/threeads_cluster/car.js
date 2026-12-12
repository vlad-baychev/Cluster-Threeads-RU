'use strict';
/**
 * 0.19.0: the car picture on the cluster (Figma "Intrare din dreapta", 126:3), for the cars whose picture is in
 * car_img.js (scripts/car.py from data/car/), chosen by the BMW type code: VIN characters 4-7 (JU81 = X5 G05 xDrive30d).
 *
 * - When the car becomes ready to drive (engine start): the car comes out from under the M stripes, crosses to the left,
 *   brakes a little past its place and settles; after INTRO_HOLD_MS it fades out and the map opens. Only the picture
 *   (no name), at SCALE of its size, centred in the visible part of the map window.
 * - When it stops being ready (engine off): the same entry, and it stays until the car is ready again (or the cluster
 *   goes dark).
 *
 * theme.js draws it on cluster-render's `ambient` class, under the theme's background: the map window (open while the car
 * shows) cuts it at the slanted M edge, so it seems to come from under the stripes. A black backdrop covers the window
 * (BMW's gauges and an idle map stay hidden). Moved and faded with `set` from a 30 Hz timer: no new shader, no animate.
 *
 * Only the type code is kept (dataDir/car.json), never the VIN; it is read once, locally, with read-only diagnostics.
 */
let IMG = null;
function images() { if (!IMG) { try { IMG = require('./car_img'); } catch (e) { IMG = {}; } } return IMG; }

/** The type code from a VIN (characters 4-7), or ''. */
function codeOf(vin) {
    const v = String(vin || '').toUpperCase();
    return /^[0-9A-HJ-NPR-Z]{17}$/.test(v) ? v.slice(3, 7) : '';
}

/** The picture for a type code: { code, model, w, h, jpg } or null. */
function pick(code) {
    const c = String(code || '').toUpperCase(), e = images()[c];
    return e ? { code: c, model: e.model, w: e.w, h: e.h, jpg: e.jpg, alpha: e.alpha } : null;
}

// the entry (Figma 126:3): [ms, dx from its place (px), opacity]
const ENTRY = [[0, 120, 0], [500, 50, 0.7], [1000, -6, 1], [1300, 0, 1]];   // 0.19.2: short, stays left of the M edge
const ENTRY_MS = 1300;                        // entry finished
const INTRO_HOLD_MS = 2500;                   // at start: then it fades out and the map opens
const FADE_MS = 400;
const STEP_MS = 33;

const smooth = (u) => u * u * (3 - 2 * u);

/** Where the car is t ms into the entry: { dx, op }. */
function entryAt(t) {
    const K = ENTRY;
    let dx = K[K.length - 1][1], op = K[K.length - 1][2];
    if (t <= 0) { dx = K[0][1]; op = K[0][2]; } else {
        for (let i = 1; i < K.length; i++) {
            if (t <= K[i][0]) {
                const a = K[i - 1], b = K[i], u = smooth((t - a[0]) / (b[0] - a[0]));
                dx = a[1] + (b[1] - a[1]) * u; op = a[2] + (b[2] - a[2]) * u;
                break;
            }
        }
    }
    return { dx: Math.round(dx), op: Math.round(op * 100) / 100 };
}

const SCALE = 0.75;          // the user's choice: 25 % smaller than the picture (1100 px wide)

/** Where the car sits (panel px): SCALE of the picture, centred between the window's left edge and the M edge (right). */
function placeIn(win, pic, right) {
    const w = Math.round(pic.w * SCALE), h = Math.round(pic.h * SCALE);
    const r = right == null ? win.x + win.w : right;
    return { x: Math.round(win.x + (r - win.x - w) / 2), y: Math.round(win.y + (win.h - h) / 2), w: w, h: h };
}

module.exports = { codeOf, pick, entryAt, placeIn, SCALE, ENTRY, ENTRY_MS, INTRO_HOLD_MS, FADE_MS, STEP_MS };
