'use strict';
/**
 * turn.js - what the turn + ETA card shows, from what the car says. Pure computation, no I/O (tested on the PC).
 *
 * Where the data comes from (on the unit, main.js):
 *   - the next turn (type, direction, distance "300 m", street, distance to destination): nav.js, copied
 *     unchanged from bimmer-lab/apps shared/nav.js (MIT), ported from Redline (idrive7-apps, MIT). It reads
 *     GuidanceEventList.queryContent once a second while a route runs. Apple Maps / Google Maps over CarPlay
 *     send the turns; Waze over CarPlay does NOT (the card doesn't appear).
 *   - time left: Guidance.finalDestinationInfo.travelTime (seconds; 0xffffffff = no route), the same source as
 *     waze-on-cluster's card (src/arrival.h). WE compute the arrival time: Romanian time + time left, so we don't
 *     depend on the phone's time zone (CarPlay sometimes sends the time in UTC, see arrival.h).
 *   - km left: the final destination update or, as an estimate, both legs via the upcoming event.
 *
 * The street goes through clean() (0.21.0: the cluster font is Noto, with diacritics and Thai) and is shortened with "..." to the card width.
 *
 * Node 8.
 */

/* Arrow modes (u_arrow.x in ARROW_FS). */
const MODE = { NONE: 0, ARROW: 1, ROUNDABOUT: 2, UTURN: 3, DESTINATION: 4, DOT: 5 };

/* Arrow angle (degrees, clockwise from "straight ahead") for the direction the car gives. */
const TURN_DEG = { STRAIGHT_ON: 0, SLIGHT_LEFT: -45, LEFT: -90, HARD_LEFT: -135, SLIGHT_RIGHT: 45, RIGHT: 90, HARD_RIGHT: 135 };
function branchDeg(dir) {
    if (!dir) return null;
    if (/STRAIGHT|OVERPASS|UNDERPASS/.test(dir)) return 0;
    if (/LEFT/.test(dir)) return -40;
    if (/RIGHT/.test(dir)) return 40;
    return null;
}

/** Arrow for manoeuvre m (nav.js's object): { mode, angle, side }. side: -1 left / +1 right (U-turn). */
function arrowOf(m) {
    if (!m) return { mode: MODE.NONE, angle: 0, side: 0 };
    switch (m.kind) {
    case 'turn':
        if (m.dir === 'UTURN_LEFT') return { mode: MODE.UTURN, angle: 0, side: -1 };
        if (m.dir === 'UTURN_RIGHT') return { mode: MODE.UTURN, angle: 0, side: 1 };
        if (TURN_DEG[m.dir] !== undefined) return { mode: MODE.ARROW, angle: TURN_DEG[m.dir], side: 0 };
        break;
    case 'branch': {
        const a = branchDeg(m.dir);
        if (a !== null) return { mode: MODE.ARROW, angle: a, side: 0 };
        break;
    }
    case 'keep':
    case 'lanechange':
        if (m.dir === 'LEFT') return { mode: MODE.ARROW, angle: -25, side: 0 };
        if (m.dir === 'RIGHT') return { mode: MODE.ARROW, angle: 25, side: 0 };
        break;
    case 'roundabout':
        // without the exit angle: only the roundabout direction (the exit number appears in the text)
        return { mode: MODE.ROUNDABOUT, angle: typeof m.exitAngle === 'number' ? (m.exitAngle > 180 ? m.exitAngle - 360 : m.exitAngle) : 999,
            side: m.side === 'left' ? -1 : 1 };
    case 'destination':
        return { mode: MODE.DESTINATION, angle: 0, side: 0 };
    default:
    }
    // a direction the catalog doesn't name: the "follow the route" dot, never a guessed arrow (like Redline)
    return { mode: MODE.DOT, angle: 0, side: 0 };
}

/* ---------- lanes (the row under the card) ---------- */
/* A lane's direction code (LANES_FS): the index here; +10 = lane to follow (white), otherwise grey. 9 = no arrow. */
const LANE_DIRS = ['STRAIGHT_ON', 'SLIGHT_LEFT', 'LEFT', 'HARD_LEFT', 'UTURN_LEFT', 'SLIGHT_RIGHT', 'RIGHT', 'HARD_RIGHT', 'UTURN_RIGHT'];
const LANES_MAX = 8;
/**
 * At most LANES_MAX lanes from L (nav.js decodeLanes): the lanes to follow if they fit, otherwise around the
 * recommended one (after laneWindow in bimmer-lab shared/hud_nav.js, MIT). cutL / cutR: more lanes on that side.
 */
function laneWindow(L) {
    const n = L.lanes.length;
    if (n <= LANES_MAX) return { lanes: L.lanes, markers: L.markers || [], cutL: false, cutR: false };
    const hi = [];
    L.lanes.forEach((l, i) => { if (l.hi) hi.push(i); });
    const isNum = (v) => typeof v === 'number' && isFinite(v);
    let mid;
    if (hi.length && hi[hi.length - 1] - hi[0] < LANES_MAX) mid = (hi[0] + hi[hi.length - 1]) / 2;
    else if (isNum(L.rec)) mid = hi.length ? hi.reduce((b, i) => (Math.abs(i - L.rec) < Math.abs(b - L.rec) ? i : b), hi[0]) : L.rec;
    else mid = hi.length ? hi[0] : (n - 1) / 2;
    const from = Math.max(0, Math.min(n - LANES_MAX, Math.round(mid - (LANES_MAX - 1) / 2)));
    return { lanes: L.lanes.slice(from, from + LANES_MAX), markers: (L.markers || []).slice(from, from + LANES_MAX + 1),
        cutL: from > 0, cutR: from + LANES_MAX < n };
}
/**
 * Lanes for LANES_FS: { codes: [8 numbers], n, solid (bit mask: the solid lines between lanes, n + 1),
 * cutL, cutR } or null. A lane to follow: its arrow (white if highlighted; with no highlight, any lane for the
 * route); the others: their first arrow, grey.
 */
function lanesOf(L) {
    if (!L || !Array.isArray(L.lanes) || !L.lanes.length) return null;
    const W = laneWindow(L), anyHi = W.lanes.some((l) => l.hi);
    const codes = [9, 9, 9, 9, 9, 9, 9, 9];
    W.lanes.forEach((l, i) => {
        const route = l.follow && l.follow !== 'NONE';
        const dir = route ? l.follow : (l.others && l.others[0]) || null;
        const k = LANE_DIRS.indexOf(dir);
        codes[i] = (k < 0 ? 9 : k) + (route && (l.hi || !anyHi) ? 10 : 0);
    });
    let solid = 0;
    for (let i = 0; i <= W.lanes.length; i++) if (W.markers[i] === 'SOLID') solid += Math.pow(2, i);
    return { codes: codes, n: W.lanes.length, solid: solid, cutL: W.cutL, cutR: W.cutR };
}

/* ---------- Romanian time, without Intl (same rule as apps/av_termene/termene.js) ---------- */
function lastSunday(y, m) {
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return last - new Date(Date.UTC(y, m - 1, last)).getUTCDay();
}
function bucharestOffset(ms) {
    const y = new Date(ms).getUTCFullYear();
    const start = Date.UTC(y, 2, lastSunday(y, 3), 1), end = Date.UTC(y, 9, lastSunday(y, 10), 1);
    return ms >= start && ms < end ? 3 : 2;
}
const pad2 = (n) => (n < 10 ? '0' : '') + n;
/*
 * 0.10.0: the car's own time (the clock on the instrument cluster). The kit reads the time the cluster shows
 * (KombiIF.statusShowTimeDate, kit/runtime/carclock.js) and keeps the offset from UTC that iDrive's time zone and
 * summer time give. Romanian time is only the fallback, until the cluster has told us (and in tests / preview).
 */
let carOffset = null;
try { const cc = require('./kit/carclock'); carOffset = () => cc.offset(); } catch (e) { carOffset = null; }
/** Replace the source of the car's offset (minutes east of UTC, or null): for tests. */
function setCarClock(fn) { carOffset = fn || null; }
/** ms to add to UTC for the car's local time at time ms. */
function localOffsetMs(ms) {
    const m = carOffset ? carOffset() : null;
    return (typeof m === 'number' && isFinite(m) ? m / 60 : bucharestOffset(ms)) * 3600000;
}
/** "HH:MM" in the car's time at time ms. */
function clockRO(ms) {
    const d = new Date(ms + localOffsetMs(ms));
    return pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes());
}

// 0.17.0: the language of the words drawn (setting "Language", i18n.js)
const I = require('./i18n');
const nav = require('./nav');
let lang = 'en';
function setLang(l) { lang = I.of(l); }
/** "Monday, 08.12.2026 13:30" in the car's time at time ms. */
function dateRO(ms) {
    const d = new Date(ms + localOffsetMs(ms));
    return thai(I.days(lang)[d.getUTCDay()]) + ', ' + pad2(d.getUTCDate()) + '.' + pad2(d.getUTCMonth() + 1) + '.' + d.getUTCFullYear() + ' ' +
        pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes());
}

/* ---------- Guidance.finalDestinationInfo ---------- */
const MAX_TRAVEL_S = 4 * 24 * 3600;    // like arrival.h: more than a few days is not a believable value
const NONE_U32 = 4294967295;
function plausible(m, travelS) {
    return Number.isFinite(m) && m >= 0 && m < 5e6 && !(m < 50 && travelS > 60);
}

/** finalDestinationInfo on G05 carries a distance with a unit and a separate Double. */
function destinationOf(v) {
    const out = { travelS: null, distM: null };
    if (!v || typeof v !== 'object') return out;
    const t = typeof v.travelTime === 'string' ? Number(v.travelTime) : v.travelTime;
    if (t === NONE_U32) return out;
    if (Number.isFinite(t) && t > 0 && t <= MAX_TRAVEL_S) out.travelS = t;
    const candidates = [nav.metres(nav.distOf(v)), v.distanceFromCurrentToFinalDestination,
        v.distance, v.remainingDistance, v.distanceToDestination];
    for (let d of candidates) {
        if (d && typeof d === 'object') d = d.value !== undefined ? d.value : d.distance;
        d = nav.distanceM(d);
        if (plausible(d, out.travelS) && (d !== 0 || out.travelS !== null)) {
            out.distM = d;
            break;
        }
    }
    return out;
}

/** In the CarPlay recording, distanceToDestination stays fixed as the car approaches
 * the same turn. It measures the leg AFTER that turn, not the current route total. */
function remainingM(m, d) {
    if (plausible(d.distM, d.travelS)) return d.distM;
    if (m.unreliable) return null;
    const toEvent = nav.metres(m), after = nav.distanceM(m.dtd);
    let total = null;
    if (m.kind === 'destination' && m.flag !== false) {
        // Older, unflagged destination objects can carry the total in dtd.
        total = m.flag == null && after > 0 ? after : toEvent;
    } else if (toEvent !== null && after > 0) {
        total = toEvent + after;
    }
    return plausible(total, d.travelS) ? total : null;
}

/** Keep the destination tied to one uninterrupted, unambiguous route. */
function destinationTracker(directions, mono) {
    let dest = null, generation, at;
    return {
        feed(v) {
            dest = directions.routing() ? destinationOf(v) : null;
            generation = directions.generation();
            at = mono();
        },
        current(view) {
            if (!dest) return null;
            const age = mono() - at;
            if (!directions.routing() || view.mismatch || generation !== directions.generation() ||
                !Number.isFinite(age) || age < 0 || age > 120000) dest = null;
            if (!dest || view.giveWay) return null;
            if (dest.travelS == null) return dest;
            const left = dest.travelS - age / 1000;
            if (left <= 0) { dest = null; return null; }
            return { travelS: left, distM: dest.distM };
        },
    };
}

/** Separate bottom row when the phone supplies a destination but no turn. */
function arrivalRow(dest, now) {
    if (!dest || !Number.isFinite(dest.travelS) || dest.travelS <= 0 || dest.travelS > MAX_TRAVEL_S) return null;
    const d = dest.distM;
    return {
        eta: clockRO(now + dest.travelS * 1000),
        left: I.quantity(lang, fmtLeft(dest.travelS)),
        km: plausible(d, dest.travelS) ? I.quantity(lang, fmtKm(d)) : '',
    };
}

/** "26 min", "1 h 05" (like waze-on-cluster). */
function fmtLeft(s) {
    if (s == null) return '';
    const min = Math.max(1, Math.round(s / 60));
    return min < 60 ? min + ' min' : Math.floor(min / 60) + ' h ' + pad2(min % 60);
}
let units = null;
/** 0.12.0: the distance units of the card (units.js id: metric / uk / us). */
function setUnits(id) { units = id && id !== 'metric' ? require('./units').of(id) : null; }
/** "650 m", "8.4 km", "18 km" (or miles / feet / yards with setUnits). */
function fmtKm(m) {
    if (units) return require('./units').fmtDist(m, units);
    if (m == null || !(m >= 0)) return '';
    if (m < 1000) return Math.round(m / 10) * 10 + ' m';
    if (m < 10000) return (Math.round(m / 100) / 10).toFixed(1) + ' km';
    return Math.round(m / 1000) + ' km';
}

const ASCII = { 'ă': 'a', 'â': 'a', 'î': 'i', 'ș': 's', 'ş': 's', 'ț': 't', 'ţ': 't', 'Ă': 'A', 'Â': 'A', 'Î': 'I', 'Ș': 'S', 'Ş': 'S', 'Ț': 'T', 'Ţ': 'T' };
/** Text the kit's fonts can show: Romanian diacritics without the cedillas, everything else outside ASCII removed. */
function ascii(s) {
    return String(s == null ? '' : s).replace(/[ăâîșşțţĂÂÎȘŞȚŢ]/g, (c) => ASCII[c]).replace(/[^\x20-\x7e]/g, '').replace(/\s+/g, ' ').trim();
}
/*
 * 0.21.0: the cluster font is Noto Sans + Noto Sans Thai (noto.js): Latin with diacritics and Thai. clean() keeps what it has
 * (the status screen on the central display still uses the kit's fonts: ascii() there). thai() picks the extra marks
 * bake-fonts.py made, in place of a shaping engine: a tone mark with no upper vowel under it sits lower, and after a tall
 * consonant the upper vowels and tone marks move left.
 */
const KEEP = /[^\u0400-\u04ff\x20-\x7e\u00a0-\u017f\u0218-\u021b\u2013\u2014\u2018\u2019\u201c\u201d\u2026\u2022\u20ac\u0e01-\u0e3a\u0e3f-\u0e5b\uf70a-\uf70e\uf720-\uf734]/g;
const T_UPPER = [0x0E31, 0x0E34, 0x0E35, 0x0E36, 0x0E37, 0x0E47, 0x0E4D];
const T_TALL = [0x0E1B, 0x0E1D, 0x0E1F, 0x0E2C];
const T_MARK = (c) => (c >= 0xF70A && c <= 0xF734) || T_UPPER.indexOf(c) >= 0 || (c >= 0x0E48 && c <= 0x0E4C) || (c >= 0x0E38 && c <= 0x0E3A) || c === 0x0E4E;
function thai(s) {
    if (!/[\u0e31-\u0e4e]/.test(s)) return s;
    const cs = Array.from(s).map((ch) => ch.codePointAt(0));
    let base = 0, out = '';
    cs.forEach((c, i) => {
        let o = c;
        const up = T_UPPER.indexOf(c), tall = T_TALL.indexOf(base) >= 0;
        if (up >= 0 && tall) o = 0xF720 + up;
        else if (c >= 0x0E48 && c <= 0x0E4C) {
            const k = c - 0x0E48, high = T_UPPER.indexOf(cs[i - 1]) >= 0 || cs[i + 1] === 0x0E33;
            o = tall ? (high ? 0xF728 : 0xF730) + k : high ? c : 0xF70A + k;
        }
        if (!T_MARK(c)) base = c;
        out += String.fromCharCode(o);
    });
    return out;
}
/** Text for the cluster's font (0.21.0): what Noto has, spaces collapsed, Thai marks placed. */
function clean(s) {
    let t = String(s == null ? '' : s);
    if (t.normalize) t = t.normalize('NFC');
    return thai(t.replace(KEEP, '').replace(/\s+/g, ' ').trim());
}
/** s shortened with "..." until it fits in maxW, per width(str). */
function fit(s, maxW, width) {
    if (width(s) <= maxW) return s;
    let t = s;
    while (t.length > 1 && width(t + '...') > maxW) t = t.slice(0, -1);
    return t.replace(/\s+$/, '') + '...';
}

/**
 * What the card shows: null = hidden (no manoeuvre to show: no route, Waze, stale data), otherwise
 * { arrow, dist, road, eta, left, km } (texts ready to draw; '' = empty).
 *   m       : the manoeuvre (nav.js view().show) or null
 *   dest    : destinationOf(finalDestinationInfo) or null
 *   now     : ms (the unit's clock, UTC)
 *   width   : (text) => street width in px, for "..."; roadW: the maximum width
 */
function cardView(m, dest, now, width, roadW) {
    if (!m) return null;
    const d = dest || { travelS: null, distM: null };
    // distance: only digits and units (its big font has only those, art.js DIST_CHARS)
    const dist = m.dist ? ascii(m.dist).replace(/[^0-9.,]/g, '') + ' ' + I.tr(lang, m.unit) : '';
    let road = clean(m.road || '');
    if (m.kind === 'roundabout' && m.exit) road = thai(I.tr(lang, 'Exit ')) + m.exit + (road ? ' - ' + road : '');
    if (m.kind === 'destination') road = road || thai(m.flag === false ? I.tr(lang, 'Stop') + (m.stop ? ' ' + m.stop : '') : I.tr(lang, 'Destination'));
    const distM = remainingM(m, d);
    return {
        arrow: arrowOf(m),
        dist: dist,
        road: width && roadW ? fit(road, roadW, width) : road,
        eta: d.travelS !== null ? clockRO(now + d.travelS * 1000) : '',
        left: I.quantity(lang, fmtLeft(d.travelS)),
        km: I.quantity(lang, fmtKm(distM)),
        lanes: lanesOf(m.lanes),
        // the turn after, when it comes close (nav.js thenOf); gap: the metres between them, only when known exactly
        then: m.then ? { arrow: arrowOf(m.then), gap: m.then.gap != null ? I.quantity(lang, fmtKm(m.then.gap)) : '' } : null,
    };
}

module.exports = { MODE, LANE_DIRS, LANES_MAX, laneWindow, lanesOf, arrowOf, clockRO, dateRO, bucharestOffset, setCarClock, setUnits, setLang, destinationOf, destinationTracker, arrivalRow, fmtLeft, fmtKm, ascii, clean, thai, fit, cardView };
