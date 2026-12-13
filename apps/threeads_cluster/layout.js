'use strict';
/**
 * layout.js - where everything sits on cluster-render's `panel` target (1920x720, the whole cluster, over
 * the BMW gauges, under the warning lights). Only numbers and maths, no I/O: used by theme.js (on the unit),
 * preview.js (PNGs on the PC) and the tests.
 *
 * Measurements taken (MIT) from bimmer-lab/apps shared/visible.js, made on an X3 G01 with the same
 * 12.3" cluster (photos 05.11.2026): HOOD = the cowl hides the top corners; BELT = the seatbelt warning light,
 * drawn by BMW over the theme, in the bottom strip. To be checked on the X5 (test steps in the README).
 *
 * Node 8: no ?. / ?? / object spread.
 */

const PANEL = { w: 1920, h: 720 };
/** The Maps on cluster map (target `map`, 1088x480): the source we crop (src_*). */
const MAP_SRC = { w: 1088, h: 480 };
/** From here down is the BMW strip (clock, range, temperature, gear letter): we leave it TRANSPARENT. */
const STRIP_Y = 652;
/** Seatbelt warning light (G01): BMW draws it over us, in the strip. [x0, y0, x1, y1] */
const BELT = [587, 663, 626, 700];
/** First visible y on vertical x (the cowl hides what is above). */
const HOOD = [
    [0, 273], [100, 138], [200, 85], [300, 57], [400, 36], [500, 21], [600, 18], [700, 12], [800, 3], [900, 2],
    [1000, 1], [1100, 2], [1200, 5], [1300, 10], [1400, 19], [1500, 37], [1600, 67], [1700, 84], [1800, 128],
    [1900, 196], [1920, 240],
];
/** Driver attention camera (X5 G05, photos with the theme off from 07.12.2026): its housing at the top centre hides
 *  what is under it. Based on bimmer-lab shared/visible.js (MIT, [760, 0, 1160, 110]), widened from the photos. BMW puts
 *  its own navigation card right below it (y ~130). [x0, y0, x1, y1] */
const CAMERA = [740, 0, 1180, 112];
/** The smallest map area the producer draws (PROTOCOL.md "Hosting from layers"). */
const MIN_HOST = { w: 64, h: 32 };

function hoodY(x) {
    if (x <= HOOD[0][0]) return HOOD[0][1];
    for (let i = 1; i < HOOD.length; i++) {
        const a = HOOD[i - 1], b = HOOD[i];
        if (x <= b[0]) return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]);
    }
    return HOOD[HOOD.length - 1][1];
}

const even = (v) => 2 * Math.round(v / 2);

/**
 * The largest part of the map (src_x, src_y, src_w, src_h) with the same aspect as the rectangle (w x h),
 * placed vertically at `biasY` (0 = top, 0.5 = centre, 1 = bottom) and horizontally at `biasX` (default 0.5).
 * Even numbers.
 */
function srcCrop(w, h, biasY, biasX) {
    const by = biasY == null ? 0.5 : biasY, bx = biasX == null ? 0.5 : biasX;
    const want = w / h, have = MAP_SRC.w / MAP_SRC.h;
    let sw = MAP_SRC.w, sh = MAP_SRC.h;
    if (want > have) sh = Math.min(MAP_SRC.h, even(MAP_SRC.w / want));
    else sw = Math.min(MAP_SRC.w, even(MAP_SRC.h * want));
    return { src_x: even((MAP_SRC.w - sw) * bx), src_y: even((MAP_SRC.h - sh) * by), src_w: sw, src_h: sh };
}

/*
 * The layout (B8, the last of the variants tried in the car: A...B7 are in x5-termene's history and docs/journal.md).
 * Map on the left, cut by a slanted edge with the M stripes; on the right, on black: outside and oil temperature,
 * the speed with the rpm line under it, date and time, the car's warning, the bottom row (rpm, range, tank,
 * consumption). The BMW strip at the bottom is covered except the `free` zone (mode and P): covering it there makes the
 * cluster draw a black square over the speed (in-car tests 0.5.2-0.7.4).
 */
const B8 = {
    name: 'B8',
    // the map: 1420 wide, cropped towards the right (biasX), so the car (the stream's centre) lands left of the camera
    map: { x: 0, y: 0, w: 1420, h: 720, r: 0, vig: 110, biasY: 0.5, biasX: 0.85 },
    stripY: 720,                                    // no transparent bottom BMW area (only the `free` zone)
    // the M edge: x at y 0, angle from vertical ("/"), stripe width; at y 672 it reaches x ~1160 (0.6.5)
    slant: { x: 1378, deg: 18, band: 11 },
    // the turn card (TURN_CARD), top left of the map; the arrival-time row aligned with the arrow (trip.x, Figma 30:2)
    // Keep the entire arrow below the curved hood and the street left of the camera.
    turn: { x: 144, y: 136, w: 460, h: 112 },
    trip: { x: 78 },
    // 0.8.15: a shade under the turn card, only while the card is shown
    shade: { x: 20, y: 8, w: 700, h: 460, a: 0.83, withCard: true },
    // the BMW strip left free (mode and P); 0.7.4: x 1190-1450, y 660-720 (a smaller one brings the square back)
    free: { x: 1190, y: 660, w: 260, h: 60 },
    // bottom row on the right: "2.2   611 km   52%   7.4 l", right-aligned with the speed; range yellow below 100 km,
    // red below 50 (0.8.14); 34 px so the tank fits too without entering the free zone (0.8.6)
    info: { right: 1823, y: 662, em: 34, color: [1, 1, 1, 1],
        rangeWarn: { yellow: [1, 0.80, 0.10, 1], red: [0.93, 0.18, 0.15, 1] } },
    gauges: {
        // 0.8.2: digits 128 px tall, right-aligned; "km/h" under them (0.8.3); "Let's Go" with no speed (0.8.31, Figma 115:2)
        speed: { box: { x: 1443, y: 301, w: 380, h: 128 }, num: { x: 1443, y: 301, w: 380, h: 128, align: 1 }, max: 260, red: null,
            color: [0.31, 0.64, 1, 1],
            label: { x: 1623, y: 427, w: 200, h: 26, text: 'km/h', align: 'right', color: '#808080' },
            idle: { x: 1443, y: 320, w: 380, em: 64, text: "Let's Go", color: [1, 1, 1, 1] } },
        // rpm: no digits of its own, the line under the speed (rpmBar), red from `red`
        rpm: { box: { x: 1525, y: 473, w: 8, h: 8 }, num: null, max: 5000, red: 4400, color: [1, 1, 1, 1] },
    },
    rpmBar: { x: 1525, y: 473, w: 298, h: 12, fromRight: true },   // fills from the right
    // above the speed: the outside temperature, right-aligned, and the oil line (green = normal, blue cold, red hot;
    // fills from the right, 0.8.4). The dash is curved: x 1775+, y < 125 is not visible
    temps: { ext: { right: 1823, y: 209, w: 200, em: 40, unit: ' °C', color: [1, 1, 1, 1] },
        oil: { x: 1643, y: 263, w: 180, h: 12, min: 40, max: 150, cold: 70, hot: 130, normal: [0.53, 0.84, 0.52, 1], fromRight: true } },
    clock: { right: 1824, y: 502, w: 420, em: 30, color: [1, 1, 1, 1] },
    // 0.9.0 (Figma 119:2): the car's warnings (Check Control): triangle + message between the date and the bottom row,
    // right-aligned; white = new / red active, grey = old yellow still active; "+N" = other active messages
    warn: { right: 1824, cy: 584, em: 24, moreEm: 20, tri: { w: 32, h: 28 }, gap: 10, maxW: 365,
        white: [1, 1, 1, 1], dim: [0.62, 0.64, 0.68, 1], red: '#dc211c', yellow: '#fab81a' },
    // 0.8.19: the BC button screens (Figma 82:687 pressure, 82:797 consumption): a card like the media one, same place
    bc: { card: { x: 1051, y: 224, w: 324, h: 318, r: 20, color: [10, 13, 18, 255] },
        dots: [[1128, 367], [1288, 367], [1128, 478], [1288, 478]], car: { x: 1138, y: 310, w: 150, h: 200 } },
    // 0.8.17: without CarPlay, the map window stays closed (black) and says so (Figma 77:2)
    noPhone: { x: 100, y: 312, w: 1000, em: 34, color: [0.56, 0.59, 0.63, 1], text: 'Connect your phone (CarPlay / Android Auto)' },
    // 0.8.18: now playing (Figma 82:376): the card at step 0 of the BC button, blurred cover art on the black panel;
    // 0.8.19: volume attached to the left of the card, 5 s
    media: {
        card: { x: 1051, y: 224, w: 324, h: 318, r: 20, color: [10, 13, 18, 255] },
        cover: { x: 34, y: 28, w: 256, h: 144, r: 6 },
        title: { x: 34, y: 186, w: 256, em: 25, lh: 30, color: [1, 1, 1, 1] },
        // 0.8.30 (Figma 112:2): for music the track on one line (title), the artist below, grey
        artist: { y: 218, em: 20, color: [0.6, 0.6, 0.6, 1] },
        time: { right: 290, y: 255, em: 20, color: [0.85, 0.87, 0.90, 1] },
        bar: { x: 34, y: 284, w: 256, h: 6, color: [0.95, 0.33, 0.12, 1] },
        // down to y 656: the free BMW zone (mode and P, y 660-720) stays untouched
        // 0.8.22 (Figma 82:376): across the whole panel; full up to x 1400, then fades to 45% by x 1700 (also behind the speed)
        bg: { x: 1144, y: 0, w: 776, h: 656, iw: 776, ih: 656, fadeFrom: 1400, fadeTo: 1700, floor: 0.45, bottom: 540, dim: 0.75, alpha: 0.9,
            grid: [100, 85], soft: 1 },   // 0.8.24: cover scaled down to 100x85: slightly blurred, you can still see what is on it
        // 0.8.21: radio (coordinates relative to the card). With a logo (Figma 92:1149): square logo, title lower, "90.8 MHz";
        // with a wide picture (0.8.25): like music, "90.8 MHz" on the time row
        radio: { logo: { x: 90, y: 47, w: 144, h: 144, r: 10 }, titleY: 205, wideLabelY: 262, label: { y: 245, em: 20 }, grey: [0.6, 0.6, 0.6, 1] },
        // 0.8.26: anything without an image (radio without a logo, shows, tracks without cover art) = the artist image from
        // Figma 82:376 (orange -> brown -> purple, diagonal) in place of the cover and faded on the right. Music and shows:
        // only after `wait` ms without a cover (a track's arrives in ~2 s); radio: immediately
        placeholder: { wait: 4000, w: 256, h: 144, kx: 1, ky: 0.4, stops: [[0, [217, 115, 51]], [0.55, [140, 77, 64]], [1, [51, 41, 77]]] },
        vol: { x: 858, y: 360, w: 196, h: 56, em: 30, textX: 66, textY: 10, color: [10, 13, 18, 224], ms: 5000 },
    },
};

/*
 * The turn card (top left of the map), as in Figma: arrow (ARROW_FS), distance and street (text layers, PROTOCOL.md
 * "Text", font `big` or `small` (art.js) at size `em` px), coordinates relative to `turn`. The rows are centred on each
 * other (theme.js _center), the block starts at turn.x. Lanes (and "then") under it, centred.
 */
const TURN_CARD = {
    arrow: { x: 0, y: 0, w: 112, h: 112 },
    texts: {
        dist: { x: 138, y: 2, w: 300, em: 60, font: 'big', color: [1, 1, 1, 1] },
        road: { x: 140, y: 76, w: 320, em: 32, font: 'small', color: [0.79, 0.82, 0.86, 1] },
    },
    // arrival time, remaining time and km: one row at the bottom, same font and color (panel coordinates)
    trip: { x: 105, y: 657, w: 600, em: 40, font: 'small', color: [1, 1, 1, 1] },
    /* The row under the card (only with lanes or a "then"): y relative to the card, height; lanes in `cell` px cells;
     * the "then" group: the text, the small arrow and the distance to the second turn. The row width shrinks to the
     * number of lanes (theme.js _strip). */
    strip: { y: 132, h: 66, pad: 18, cell: 50, maxW: 460,
        then: { text: { em: 27, w: 56, y: 18 }, arrow: { dx: 58, y: 10, w: 46, h: 46 }, gap: { dx: 110, em: 27, w: 84, y: 18 } } },
};

// Keep the full video left of the stock window even without cutouts.
// Align down to 16 px (1184), giving an exact 4:3 scale in the default view.
const MAP_RIGHT = Math.floor((B8.free.x - 2) / 16) * 16;

// Offsets are measured in panel pixels from the top-aligned 0.22.16 positions.
// The car intro and the mask do not move. Only the phone's video is panned.
const MAP_SIZES = {
    compact: { w: 1360, h: 600, key: 'mapPosCompact' },
    balanced: { w: 1392, h: 640, key: 'mapPosMedium' },
    classic: { w: 1420, h: 720, key: 'mapPosClassic' },
    // At 1:1 the preset is the full source. Panning clips the same number
    // of pixels on both sides of the transfer, keeping the scale exactly 1.
    native: { w: MAP_SRC.w, h: MAP_SRC.h, key: 'mapPosNative' },
    // Keep the entire height of the feed and 52 more columns than classic.
    // The asymmetric crop keeps the car near its balanced-mode position.
    full: { w: MAP_RIGHT, h: PANEL.h, key: 'mapPosFull',
        crop: { src_x: 72, src_y: 0, src_w: 840, src_h: MAP_SRC.h } },
    // Keep every column of the 1:1 feed. This explicitly stretches the
    // existing 480 rows, with no synthetic streets or repeated edge pixels.
    frame: { w: MAP_RIGHT, h: PANEL.h, key: 'mapPosFrame',
        crop: { src_x: 0, src_y: 0, src_w: MAP_SRC.w, src_h: MAP_SRC.h } },
};
function mapPreset(size) {
    return typeof size === 'string' && Object.prototype.hasOwnProperty.call(MAP_SIZES, size)
        ? MAP_SIZES[size] : MAP_SIZES.balanced;
}
function mapPositionKey(size) { return mapPreset(size).key; }
function mapLimits(size) {
    const bottom = PANEL.h - mapPreset(size).h;
    return { left: -160, right: size === 'full' ? 100 : 120, up: -100, down: bottom + 100, bottom: bottom };
}
/** Validate saved coordinates, including when restoring settings from an older app. */
function mapPosition(size, value) {
    const b = mapLimits(size);
    if (typeof value !== 'string' || !/^-?\d{1,6},-?\d{1,6}$/.test(value)) return { x: 0, y: b.bottom };
    const p = value.split(',').map(Number);
    const snap = (n, lo, hi) => Math.min(hi, Math.max(lo, 4 * Math.round(n / 4))) || 0;
    return { x: snap(p[0], b.left, b.right), y: snap(p[1], b.up, b.down) };
}
/** A single persisted value keeps X and Y in sync on restart or undo. */
function moveMap(size, value, command, step) {
    const p = mapPosition(size, value), b = mapLimits(size);
    const d = step === 4 || step === 40 ? step : 20;
    switch (command) {
    case 'left': p.x -= d; break;
    case 'right': p.x += d; break;
    case 'up': p.y -= d; break;
    case 'down': p.y += d; break;
    case 'top': p.y = 0; break;
    case 'bottom': p.y = b.bottom; break;
    case 'reset': p.x = 0; p.y = b.bottom; break;
    }
    const next = mapPosition(size, p.x + ',' + p.y);
    return next.x + ',' + next.y;
}
function mapLayout(size, position, turnPosition) {
    const rect = mapPreset(size);
    const m = size === 'classic' ? B8.map : Object.assign({}, B8.map, { w: rect.w, h: rect.h, biasX: 1 });
    if (rect.crop) m.crop = rect.crop;
    const layout = Object.assign({}, B8, { map: m, mapPosition: mapPosition(size, position) });
    if (turnPosition === 'classic') {
        layout.turn = Object.assign({}, B8.turn, { x: 28, y: 270 });
        layout.shade = Object.assign({}, B8.shade, { x: 0, y: 145, w: 660, a: 0.7 });
    }
    return layout;
}

/** The turn card, with the layout's arrival-time row position (trip.x). */
function turnCard(v) {
    return Object.assign({}, TURN_CARD, { trip: Object.assign({}, TURN_CARD.trip, v.trip) });
}

/** Where the bottom BMW area (transparent) starts. */
function stripY(v) { return v && v.stripY ? v.stripY : STRIP_Y; }

/*
 * Average consumption: the car's on-board computer (KombiIF . statusBordcomputerAverage . consumptionAverage1BC1, in
 * tenths, 65535 = no data), same as the kit's Live Data app; it is the "since start" average shown on the cluster.
 * In 0.2.x we read ResetLogic averageConsumption / currentConsumption: in the car it came as 0 (07.12.2026).
 * Returns l/100 km or null (no data, 0, a unit other than l/100 km).
 */
function bcAvgOf(v) {
    if (!v || typeof v !== 'object') return null;
    const u = v.statusUnitOfMeasurementConsumptionBC;
    if (u != null && u !== 'VERBRAUCH_IN_L_S_100KM' && u !== 1) return null;
    const n = typeof v.consumptionAverage1BC1 === 'string' ? Number(v.consumptionAverage1BC1) : v.consumptionAverage1BC1;
    if (typeof n !== 'number' || !isFinite(n) || n <= 0 || n >= 65535) return null;
    const l = n / 10;
    return l < 100 ? l : null;
}

/** Range (KombiIF . statusRangeTankStatus . range, km, like Live Data; 4095 = no data): km or null. */
function rangeOf(v) {
    const x = v && typeof v === 'object' ? v.range : null;
    const n = typeof x === 'string' ? Number(x) : x;
    return typeof n === 'number' && isFinite(n) && n >= 0 && n < 4095 ? n : null;
}

/** Fuel tank (KombiIF . statusRangeTankStatus . fluidLevelFuelTank, litres, like Live Data; 255 = no data) as a percentage
 *  of the tank's size (setting "Fuel tank size", 0.22.6; TANK_L = X5 G05 30d: 80 l, the default): 0-100 or null.
 *  0.22.6: a G20 330e (40 l) showed 33 % with 26 l in its tank (GitHub issue #1). */
const TANK_L = 80;
/**
 * 0.22.7: the tank by the BMW type code (VIN characters 4-7, read locally; setting "Fuel tank size" on Automatic): only
 * the codes whose tank is known for sure. Another code: TANK_L, until the setting says otherwise.
 */
const TANKS = {
    JU81: 80,    // X5 G05 xDrive30d (the user's car)
    '54EB': 40,  // 330e G20, assembled in Thailand (GitHub issue #1: its owner, the shared data)
};
/** The tank size in litres: the setting's litres, else (Automatic) the type code's, else TANK_L. */
function tankSize(setting, code) {
    const n = Number(setting);
    if (n >= 20 && n <= 150) return n;
    return TANKS[String(code || '').toUpperCase()] || TANK_L;
}
function tankOf(v, size) {
    const x = v && typeof v === 'object' ? v.fluidLevelFuelTank : null;
    const n = typeof x === 'string' ? Number(x) : x;
    const cap = Number(size) >= 20 && Number(size) <= 150 ? Number(size) : TANK_L;
    return typeof n === 'number' && isFinite(n) && n >= 0 && n < 255 ? Math.min(100, n / cap * 100) : null;
}

/** Average speed (KombiIF . statusBordcomputerAverage . speedAverage1BC1, x0.1 km/h, 65535 = no data): km/h or null. */
function avgSpeedOf(v) {
    const x = v && typeof v === 'object' ? v.speedAverage1BC1 : null;
    const n = typeof x === 'string' ? Number(x) : x;
    return typeof n === 'number' && isFinite(n) && n > 0 && n < 65535 ? n / 10 : null;
}

/** Tyre pressure (TPMS . statusTyrePressure / statusTargetTyrePressure, x0.1 bar, 65535 = no data):
 *  [FL, FR, RL, RR] in bar (null = unknown). pre = 'actualValuePressureTyre' or 'targetPressureTyre'.
 *  0.22.0: in the unit iDrive shows: a car set to psi sends x0.1 psi (a G20 330e's QR log, issue #1: 380 / 400, target
 *  350 / 400, its screen 38-42 psi). x0.1 bar never reaches 100 (10 bar), so 100-999 = x0.1 psi. */
function tyresOf(v, pre) {
    return ['FLH', 'FRH', 'RLH', 'RRH'].map((k) => {
        const x = v && typeof v === 'object' ? v[pre + k] : null;
        const n = typeof x === 'string' ? Number(x) : x;
        if (!(typeof n === 'number' && isFinite(n) && n > 0)) return null;
        if (n < 100) return n / 10;
        return n < 1000 ? Math.round(n / 10 / 14.5038 * 100) / 100 : null;
    });
}

/**
 * Color of a wheel's dot (0.8.20): 0 grey (unknown), 1 green, 2 yellow = different from the recommended one (by 0.2 bar
 * or more, below or above; 0.1 is just sensor noise), 3 red = alarm: 0.4 bar or more below the
 * recommended one (BMW warns at about 20% loss, ~0.5 bar; here a bit earlier). No target: green.
 */
function tyreState(p, target) {
    if (p == null) return 0;
    if (target == null) return 1;
    const d = p - target, e = 1e-9;
    return -d >= 0.4 - e ? 3 : Math.abs(d) >= 0.2 - e ? 2 : 1;
}

/**
 * State of the four wheels [FL, FR, RL, RR]. Besides tyreState: "dropping" = a wheel 0.3 bar or more below the other one
 * on the same axle and below the recommended one -> red. Temperature (driving, sun, cold) changes the pressure of all wheels
 * at once; a wheel losing air falls behind its pair.
 */
function tyreStates(ps, targets) {
    ps = ps || []; targets = targets || [];
    return [0, 1, 2, 3].map((i) => {
        const p = ps[i], t = targets[i], s = tyreState(p, t), q = ps[i ^ 1];
        if (s === 0 || s === 3) return s;
        if (q != null && q - p >= 0.3 - 1e-9 && (t == null || p < t)) return 3;
        return s;
    });
}

/** "7.2" (average only) or "7.2 / 27.4" (average / instant); "--" for what is missing; '' if both are missing. */
function fmtCons(avg, cur) {
    if (avg == null && cur == null) return '';
    const f = (x) => (x == null ? '--' : (Math.round(Math.min(99.9, x) * 10) / 10).toFixed(1));
    return cur == null ? f(avg) : f(avg) + ' / ' + f(cur);
}

/** The bottom row on the right: "2.2   611 km  52%   7.4 l" (rpm in thousands with one decimal, range, tank, average
 *  consumption); what is missing is skipped, '' if all are missing. No gear or mode: the car shows them right there. */
function bottomText(range, rpm, cons, tank, units) {
    const p = bottomParts(range, rpm, cons, tank, units);
    return p.mid ? p.pre + p.preSep + p.mid + p.postSep + p.post : p.pre;
}

/**
 * 0.8.14: the bottom row in three pieces, so the range ("126 km") can have its own color: { pre, preSep, mid, postSep, post }.
 * No range: all the text in `pre`, the rest ''. Separators are kept apart (no spaces at the ends of the texts).
 */
function bottomParts(range, rpm, cons, tank, units) {
    const un = units || { dist: 'km', cons: 'l' };   // 0.12.0: already converted (units.js); these are the labels
    const before = [], after = [], r = rpm != null ? (Math.round(rpm / 100) / 10).toFixed(1) : null;
    // 0.12.0: mpg is longer than "l": whole mpg and tighter spaces, so the row still ends right of x 1450 (the free zone)
    const mpg = un.cons === 'mpg';
    const sep = mpg ? '  ' : '   ';
    if (r != null) before.push(r);
    // 0.8.6: tank percentage next to the range ("611 km  52%"); without range, on its own
    const tk = tank != null ? Math.round(tank) + '%' : null;
    const mid = range != null ? Math.round(range) + ' ' + un.dist : '';
    if (range != null) { if (tk) after.push(tk); } else if (tk) before.push(tk);
    const rest = [];
    if (cons != null) rest.push((mpg ? String(Math.round(Math.min(cons, 999))) : fmtCons(cons, null)) + ' ' + un.cons);
    if (!mid) return { pre: before.concat(rest).join(sep), preSep: '', mid: '', postSep: '', post: '' };
    const post = (tk ? tk + (rest.length ? sep : '') : '') + rest.join(sep);
    return { pre: before.join(sep), preSep: before.length ? sep : '', mid: mid,
        postSep: post ? (tk ? '  ' : sep) : '', post: post };
}

/** 0.8.14: range: 0 = normal, 1 = yellow (below 100 km), 2 = red (below 50 km). */
function rangeWarn(km) {
    if (km == null || !isFinite(km)) return 0;
    const n = Math.round(km);
    return n < 50 ? 2 : n < 100 ? 1 : 0;
}

/** The layout's slanted edge as u_slant [x at y 0, dx/dy, stripe width, 1] or zero. "/": x decreases downwards. */
function slantU(v) {
    const k = v.slant;
    if (!k) return [0, 0, 0, 0];
    return [k.x, -Math.tan(k.deg * Math.PI / 180), k.band || 0, 1];
}
/** x of the slanted edge at y (or the panel width without an edge). */
function slantX(v, y) { const u = slantU(v); return u[3] ? u[0] + u[1] * y : PANEL.w; }

// Translate first and intersect with the panel. Recover unused source columns
// when moving right before leaving a gap. Round only at 4:2:0 boundaries.
function panAxis(start, span, pixels, source, delta, limit) {
    const scale = span / pixels;
    const origin = start + delta - source * scale;
    const a = Math.max(0, even(origin));
    const z = Math.min(limit, even(start + delta + span));
    const src = Math.max(0, even((a - origin) / scale));
    const end = Math.min(source + pixels, even((z - origin) / scale));
    return { start: a, length: z - a, src: src, count: end - src };
}

/** The actual video rectangle is independent of the fixed, fully backed map window. */
function hostOpts(v, shown) {
    const m = v.map, c = m.crop || srcCrop(m.w, m.h, m.biasY, m.biasX);
    const p = v.mapPosition || { x: 0, y: 0 };
    // Pan inside the spare source columns, keeping the visible width fixed.
    const x = m.crop && c.src_w < MAP_SRC.w ? { start: m.x, length: m.w, count: c.src_w,
        src: Math.max(0, Math.min(MAP_SRC.w - c.src_w, c.src_x - even(p.x * c.src_w / m.w))) }
        : panAxis(m.x, m.w, c.src_w, c.src_x, p.x, MAP_RIGHT);
    const y = panAxis(m.y, m.h, c.src_h, c.src_y, p.y, PANEL.h);
    // Leave unused rows on the opaque backing. Extending a single video row
    // turns labels, traffic and the route into long vertical streaks.
    return { target: 'map', x: x.start, y: y.start, w: x.length, h: y.length,
        src_x: x.src, src_y: y.src, src_w: x.count, src_h: y.count, shown: shown !== false };
}

/** Outside temperature (EnvironmentalInformation . ExteriorTemperature . temperatureExterior: raw / 2 - 40,
 *  like the kit's Live Data; 255 = no data): degrees C or null. */
function outsideOf(v) {
    const x = v && typeof v === 'object' ? v.temperatureExterior : v;
    const n = typeof x === 'string' ? Number(x) : x;
    if (typeof n !== 'number' || !isFinite(n) || n < 0 || n >= 255) return null;
    return n / 2 - 40;
}
/** Oil temperature (CDS . statusEngineTemperature . temperatureEngineOilDrive: raw - 48, like kit/car.js; 255 = no
 *  data): degrees C or null. */
function oilOf(v) {
    const x = v && typeof v === 'object' ? v.temperatureEngineOilDrive : v;
    const n = typeof x === 'string' ? Number(x) : x;
    if (typeof n !== 'number' || !isFinite(n) || n < 0 || n >= 255) return null;
    return n - 48;
}
/** "4°", "-3°" or '' (unknown). */
function fmtTemp(c, unit) { return c == null || !isFinite(c) ? '' : Math.round(c) + (unit || '°'); }
/** The oil line: { frac (0..1), color } for `oil` (the layout's temps.oil); frac 0 / null when unknown. */
function oilBar(c, O) {
    if (c == null || !isFinite(c)) return { frac: 0, known: false, color: [0.31, 0.64, 1, 1] };
    const f = Math.max(0, Math.min(1, (c - O.min) / (O.max - O.min)));
    const color = c < O.cold ? [0.31, 0.64, 1, 1] : c >= O.hot ? [0.86, 0.20, 0.17, 1] : O.normal || [0.95, 0.96, 0.97, 1];
    return { frac: f, known: true, color: color };
}

/** Displayed speed / rpm: whole number km/h; rpm in thousands with one decimal ("1.8"). */
function fmtSpeed(kmh) { return kmh == null || !(kmh >= 0) ? '--' : String(Math.min(399, Math.round(kmh))); }
function fmtRpm(rpm) { return rpm == null || !(rpm >= 0) ? '-.-' : (Math.round(Math.min(9900, rpm) / 100) / 10).toFixed(1); }

/*
 * Instant consumption (0.8.5), as in the kit's Live Data app: CDS2 . statusInjectionVolume .
 * injectionVolumeFuelEngine is a 16-bit counter of injected diesel (wraps to 0). Its rate (steps / s,
 * over at least one second) x FUEL_K = l/h. The kit learns FUEL_K from engine diagnostics; here it is the scale from the
 * kit's demo (1 step = 1 microlitre), to be checked against the BC average consumption (the log: "instant consumption").
 */
const FUEL_K = 0.0036;
class FuelFlow {
    constructor(k) { this.k = k || FUEL_K; this.last = null; this.acc = 0; this.accT = 0; this.rate = null; this.total = 0; }
    feed(raw, t) {
        const n = typeof raw === 'string' ? Number(raw) : raw;
        if (typeof n !== 'number' || !isFinite(n)) return;
        if (this.last && t > this.last.t) {
            const d = (n - this.last.raw + 65536) % 65536, dt = t - this.last.t;
            if (dt > 5000 || d > 40000) { this.acc = 0; this.accT = 0; }          // a pause or a reset: start over
            else {
                this.acc += d; this.accT += dt; this.total += d;
                if (this.accT >= 1000) { this.rate = this.acc / this.accT * 1000; this.acc = 0; this.accT = 0; }
            }
        }
        this.last = { raw: n, t: t };
    }
    /** steps / s now (0 if the signal hasn't changed for 3 s: engine off) */
    rateAt(now) { return !this.last ? null : now - this.last.t > 3000 ? 0 : this.rate; }
    lph(now) { const r = this.rateAt(now); return r == null ? null : r * this.k; }
}
/** What the circle shows: { n, u: 'l/100' } when moving, { n, u: 'l/h' } below 5 km/h; null = no data. */
function instCons(lph, speed) {
    if (lph == null || !isFinite(lph) || lph < 0) return null;
    if (speed == null || speed < 5) return { n: Math.min(lph, 99.9), u: 'l/h' };
    return { n: Math.min(lph / speed * 100, 99.9), u: 'l/100' };
}
/** "8.4" (l/100 km) or "0.9 l/h"; "--" with no data. */
function fmtInst(c) { return !c ? '--' : (Math.round(c.n * 10) / 10).toFixed(1) + (c.u === 'l/h' || c.u === 'gal/h' ? ' ' + c.u : ''); }

/*
 * Speed limit read by the camera (0.8.7, found in the car 09.12.2026 with av_semnale 0.2.0):
 * de.bmw.environmentalmodel.SignRecognitionFrontCamera, event TrafficSignRecognitionFrontCamera, arrives only when
 * the camera sees a sign: { extendedQualifier, trafficSignRecognition: { speedLimitUnit: 'KM_H', numberSigns, ... },
 * trafficSign: [{ timestamp, timestampSec, value: 50, type: 'SPEED_LIMIT', firstSupplementalType, location: { x }, ... }] }.
 * The list has ALL signs seen (GIVE_WAY, ROUNDABOUT_SIGN, MANDATORY_PASSING_RIGHT...), 20 slots, the empty ones
 * 'SIGNAL_UNFILLED' with value 255. firstSupplementalType != SIGNAL_UNFILLED = a plate under the sign (trucks only, when wet...):
 * that limit is not used. Among limits: the most recent (timestampSec), then the closest (location.x).
 * Returns km/h (5-150), 0 if the sign cancels the limit (type with END / CANCEL / ENDE, e.g. end of all
 * restrictions), undefined if there is nothing usable (the previous limit stays).
 */
const FREE = (x) => x == null || x === 'SIGNAL_UNFILLED' || x === 'NONE';
function limitOf(v) {
    const list = v && typeof v === 'object' && Array.isArray(v.trafficSign) ? v.trafficSign : [];
    const rec = v && v.trafficSignRecognition, unit = rec && rec.speedLimitUnit;
    if (unit && unit !== 'KM_H') return undefined;
    let best = null;
    list.forEach((s) => {
        s = s || {};
        const t = String(s.type || ''), n = Number(s.value);
        // 0.8.10: the end of a limit arrives as WITHDRAWAL_SPEED_LIMIT_3_DIGITS (seen in the car)
        if (!/SPEED_LIMIT|END|CANCEL|ENDE|WITHDRAWAL/.test(t) || t === 'SIGNAL_UNFILLED' || !FREE(s.firstSupplementalType)) return;
        const end = /END|CANCEL|ENDE|WITHDRAWAL/.test(t);
        // 0.8.12: from 20 up (5 / 10 km/h = yards, car parks; once a 5 stuck on a 70 road)
        if (!end && !(t === 'SPEED_LIMIT' && n >= 20 && n <= 150)) return;
        // 0.8.11: GENERAL_WITHDRAWAL (end of all restrictions, seen in the car after a roadworks limit)
        if (end && !/SPEED|LIMIT|RESTRICTION|ALL|GENERAL/.test(t)) return;
        const at = Number(s.timestampSec) || 0, x = s.location && isFinite(s.location.x) ? s.location.x : 1e9;
        if (!best || at > best.at || (at === best.at && x < best.x)) best = { n: end ? 0 : n, at, x };
    });
    return best ? best.n : undefined;
}
/** For the log: the real signs in the event, short (type, value, side (L = left, R = right, up = overhead), x ahead / y lateral (+ left) in m, plate). */
function signsBrief(v) {
    const list = v && typeof v === 'object' && Array.isArray(v.trafficSign) ? v.trafficSign : [];
    const r1 = (n) => (typeof n === 'number' && isFinite(n) ? Math.round(n * 10) / 10 : '-');
    return list.filter((s) => s && s.type && s.type !== 'SIGNAL_UNFILLED').map((s) => {
        const p = s.position || {}, side = (p.left ? 'L' : '') + (p.right ? 'R' : '') + (p.overhead ? 'up' : '');
        const l = s.location || {};
        return s.type + (s.value ? ' ' + s.value : '') + ' [' + side + ' x' + r1(l.x) + ' y' + r1(l.y) + ' t' + s.timestampSec +
            (FREE(s.firstSupplementalType) ? '' : ' +' + s.firstSupplementalType) + (s.additionalInfo && s.additionalInfo !== 'NO_ADDITIONAL_RESTRICTION' ? ' ' + s.additionalInfo : '') + ']';
    }).join('; ');
}
/** The sign types in the event (for the log: new ones once). */
function signTypesOf(v) {
    const list = v && typeof v === 'object' && Array.isArray(v.trafficSign) ? v.trafficSign : [];
    return list.map((s) => String((s && s.type) || '?'));
}

module.exports = { B8, MAP_RIGHT, mapLayout, mapPositionKey, mapLimits, mapPosition, moveMap, TURN_CARD, signsBrief, limitOf, signTypesOf, TANK_L, TANKS, tankSize, tankOf, FUEL_K, FuelFlow, instCons, fmtInst, avgSpeedOf, tyresOf, tyreState, tyreStates, outsideOf, oilOf, fmtTemp, oilBar, rangeOf, slantU, slantX, CAMERA, turnCard, stripY, bcAvgOf, fmtCons, bottomText, bottomParts, rangeWarn, PANEL, MAP_SRC, STRIP_Y, BELT, HOOD, MIN_HOST, hoodY, srcCrop, hostOpts, fmtSpeed, fmtRpm };
