'use strict';
/**
 * 0.18.0: the turn on the head-up display (setting "HUD turn info", off by default), from the HUD Navigation app.
 *
 * With Google Maps / Apple Maps via CarPlay or Android Auto the BMW HUD stays blank. The theme already reads the phone's
 * turns (nav.js); this draws the next one (card.js: arrow, distance, street or lanes, the arrival time) as an image
 * layer on cluster-render's 'hud' target (the iDrive 7 HUD scene, 800 x 480, of which only a part is seen), class
 * 'overlay', in the bottom right corner, clear of BMW's speed and limit sign at the bottom left. The picture is drawn at
 * 200 x 104 and cluster-render scales it (setting "HUD size", 100-150 %, bilinear).
 *
 * Its own cluster-render connection ('threeads_hud'): it runs with the theme stopped too, and a problem with the HUD
 * layer doesn't touch the theme's. On a BMW route without readable turns nav.js says to give way to BMW's own card:
 * the layer is taken off.
 *
 *   const hud = Hud.create(log, { place: () => ({ dx, dy, scale }) })
 *   hud.update(m, eta, opts)  m: nav.js's object or null; eta { at, left } or null; opts { palette }. Nothing: hidden
 *   hud.sample()              the sample for 10 s (shown when the setting is switched on)
 *   hud.move()                position / size changed
 *   hud.hide(), hud.close(), hud.status() -> { connected, target, layer, shown, absent }
 *
 * A car without a HUD: when cluster-render's hello lists its targets and 'hud' is not among them, or the layer is
 * refused MAX_REFUSALS times in a row, it stops trying (status absent, one log line) until the setting is switched off
 * and on again (a new create()).
 */
const { ClusterRender } = require('./cluster_render_client');
const { Canvas } = (() => { try { return require('./kit/canvas'); } catch (e) { return require('../../kit/runtime/canvas'); } })();   // ./kit in the build, the repo's kit in the tests
const Card = require('./card');

const { CW, CH } = Card;
// the part of the scene that is seen (Redline's test pattern on a G21: x 120..680, y 120..360); its bottom right corner
const NAV_RIGHT = 672, NAV_BOTTOM = 356, SCENE_W = 800, SCENE_H = 480;
const MAX_SCALE = 1.5;          // the user's choice: 150 % at most
const RETRY_MS = 5000;
const SAMPLE_MS = 10000;
const CLIENT_ID = 'threeads_hud';
const MAX_REFUSALS = 3;
// 0.19.3: not for good: the X5 with a HUD was marked absent (the HUD may be off while parked); tried again after this
const ABSENT_RETRY_MS = 5 * 60 * 1000;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const asBuffer = (u8) => Buffer.from(u8.buffer, u8.byteOffset, u8.length);
function monoMs() { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; }

/** Where the picture sits: the bottom right corner moved by dx / dy (px) in the scene; scale 1 = 200 x 104, at most 1.5. */
function placeOf(dx, dy, scale) {
    const k = clamp(Number(scale) || 1, 1, MAX_SCALE), w = Math.round(CW * k), h = Math.round(CH * k);
    const x = NAV_RIGHT - w + clamp(Number(dx) || 0, -400, 100);
    const y = NAV_BOTTOM - h + clamp(Number(dy) || 0, -200, 100);
    return { x: clamp(Math.round(x), 0, SCENE_W - w), y: clamp(Math.round(y), 0, SCENE_H - h), w: w, h: h };
}

/** The box of what changed between a and b (RGBA, w x h), or null. */
function changedBox(a, b, w, h) {
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) {
        let i = y * w * 4;
        for (let x = 0; x < w; x++, i += 4) {
            if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3]) {
                if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
            }
        }
    }
    return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
/** The rows of box r of an RGBA picture w wide, packed (what cr.pixels takes). */
function packRect(d, w, r) {
    const out = Buffer.alloc(r.w * r.h * 4), src = asBuffer(d);
    for (let y = 0; y < r.h; y++) src.copy(out, y * r.w * 4, ((r.y + y) * w + r.x) * 4, ((r.y + y) * w + r.x + r.w) * 4);
    return out;
}

/** Does cluster-render's target list (hello) say there is no HUD? Unknown or empty list: no (keep trying). */
function noHud(targets) {
    const list = Array.isArray(targets) ? targets.map(String) : typeof targets === 'string' ? targets.split(/[\s,;]+/) : [];
    const names = list.filter(Boolean);
    return names.length > 0 && names.indexOf('hud') < 0;
}

function create(log, opts) {
    opts = opts || {};
    const place = () => { const p = opts.place ? opts.place() : {}; return placeOf(p.dx, p.dy, p.scale); };
    const Client = opts.Client || ClusterRender;
    const now = opts.now || monoMs;
    const cv = new Canvas(CW, CH);
    let cr = null, layer = 0, prev = null, first = true, lastKey = '', failedAt = -Infinity, refusedLogged = false, sampleUntil = 0, refusals = 0;
    const st = { connected: false, target: '', layer: '', shown: false, absent: false };

    const drop = () => { if (cr && layer) { try { cr.drop(layer); } catch (e) { /* gone */ } } layer = 0; lastKey = ''; prev = null; st.shown = false; };
    let absentAt = -Infinity, absentLogged = false;
    const absent = (why) => {
        if (st.absent) return;
        drop(); st.absent = true; absentAt = now();
        if (!absentLogged) { absentLogged = true; log.warn('hud: not found (' + why + '), tried again every ' + ABSENT_RETRY_MS / 60000 + ' min'); }
    };
    const failed = (why) => {
        if (++refusals >= MAX_REFUSALS) { absent('layer ' + why + ' ' + refusals + ' times'); return; }
        log.warn('hud: layer ' + why + ', again in ' + RETRY_MS / 1000 + ' s'); drop(); failedAt = now();
    };

    const connect = () => {
        if (cr) return;
        cr = new Client(CLIENT_ID);
        cr.on('ready', () => {
            st.connected = true; first = true; lastKey = '';
            log.info('hud: connected to cluster-render (' + cr.targets + ')');
            // 0.19.3: the list is only logged: a car with a HUD was marked absent by it
            if (noHud(cr.targets)) log.info('hud: cluster-render does not list hud now (' + cr.targets + '), trying anyway');
        });
        cr.on('disconnected', () => { st.connected = false; log.warn('hud: cluster-render went away, reconnecting'); });
        cr.on('target', (name, state, holder, reason, guideDisabled, disabled) => {
            if (name !== 'hud') return;
            const s = disabled ? 'stopped by the cluster-render guard' : state + (holder ? ' under ' + holder : '') + (reason ? ' (' + reason + ')' : '');
            if (s !== st.target) { st.target = s; log.info('hud: target ' + s); }
        });
        cr.on('layer', (ref, state, reason) => {
            if (ref !== layer) return;
            st.layer = state + (reason ? ' (' + reason + ')' : '');
            log.info('hud: layer ' + st.layer);
            if (state === 'error') failed('in error');
            else if (state !== 'refused') refusals = 0;
        });
        cr.on('refused', (op, ref, reason) => {
            log.warn('hud: refused ' + op + ' ' + ref + ': ' + reason);
            if (layer && ref === layer) failed('refused');
        });
        cr.on('error', (e) => log.warn('hud: ' + (e && e.message || e)));
        cr.connect();
        log.info('hud: connecting to cluster-render');
    };

    function show(key) {
        connect();
        if (st.absent && now() - absentAt >= ABSENT_RETRY_MS) { st.absent = false; refusals = 0; failedAt = -Infinity; }
        if (st.absent) return;
        if (!layer) {
            if (now() - failedAt < RETRY_MS) return;
            const r = place();
            layer = cr.image({ target: 'hud', klass: 'overlay', z: 0, x: r.x, y: r.y, w: r.w, h: r.h, iw: CW, ih: CH, fps: 5, sampling: 'bilinear' });
            if (!layer) { if (!refusedLogged) { refusedLogged = true; log.warn('hud: layer refused by the client'); } return; }
            refusedLogged = false; first = true; lastKey = ''; prev = new Canvas(CW, CH);
        }
        st.shown = true;
        if (!first && key === lastKey) return;
        if (first) {
            if (cr.pixels(layer, null, asBuffer(cv.d))) first = false;
        } else {
            const r = changedBox(cv.d, prev.d, CW, CH);
            if (r) cr.pixels(layer, [r], packRect(cv.d, CW, r));
        }
        lastKey = key;
        prev.d.set(cv.d);
    }

    return {
        update(m, eta, o) {
            if (now() < sampleUntil) { m = Card.SAMPLE.m; eta = Card.SAMPLE.eta; }
            if (!m && !eta) { if (layer) drop(); return false; }
            Card.drawCard(cv, m, eta, o);
            show(Card.cardKey(m, eta, o));
            return true;
        },
        sample() { sampleUntil = now() + SAMPLE_MS; },
        sampling: () => now() < sampleUntil,
        move() { if (cr && layer) cr.set(layer, place()); },
        hide() { drop(); },
        status: () => st,
        canvas: () => cv,
        close() { drop(); if (cr) { try { cr.close(); } catch (e) { /* gone */ } } cr = null; st.connected = false; st.target = ''; st.layer = ''; },
    };
}

module.exports = { create, placeOf, changedBox, packRect, noHud, MAX_SCALE, SAMPLE_MS, CLIENT_ID, MAX_REFUSALS, ABSENT_RETRY_MS };
