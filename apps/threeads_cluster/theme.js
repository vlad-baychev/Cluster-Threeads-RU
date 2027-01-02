'use strict';
/**
 * theme.js - theme on cluster-render's `panel` target, on top of a ClusterRender client (cluster_render_client.js,
 * MPL-2.0, copied unchanged) or a fake one in tests / preview.
 *
 * What it sends:
 *   - the background: an `effect` layer (BG_FS) over the whole panel: black, with the map window and the bottom BMW strip transparent;
 *   - the speed digits (an `effect`, r8 atlas sent once), its unit image and the rpm line under it;
 *   - the map on the left (slanted M edge), the turn card with a subtle shade (SHADE_FS), the right column (temperatures,
 *     date and time, warnings, bottom row), the BC / media card;
 *   - `host` of the `map` target in `panel` (PROTOCOL.md "Hosting from layers"): Maps on cluster draws the map
 *     (waze-on-cluster), we only tell it where. The lowest layer is an opaque exclusive anchor. Hosted video
 *     goes above that anchor but below the transparent part of our background and its M stripes.
 *
 * A host is a placement, not a video frame. Only open the mask over a confirmed backing layer. If the
 * producer is idle or freezes, the compositor exposes the backing immediately without a round trip to JS.
 *
 * Cost while driving: a speed change = 2 `uniform` messages (~150 bytes). Pixels: only the atlas (~13 KB) and
 * the labels (~30 KB), once per scene. The map: its usual cost (max 1088x480 per frame), not the panel's.
 *
 * Node 8.
 */
const EventEmitter = require('events');
const L = require('./layout');
const Classic = require('./classic');
const S = require('./shaders');
const T = require('./turn');
const M = require('./media');
const J = require('./jpeg');
const U = require('./units');
const I = require('./i18n');
const Car = require('./car');
const Sg = require('./signs');
const LateralArt = require('./lateral_art');
const CockpitArt = require('./cockpit_art');
// 0.22.0: the traffic sign's place (Figma 150:56, where the camera's speed limit was up to 0.8.33): left of the speed
const SIGN = { x: 1468, y: 317, w: 100, h: 100 };

/** At most this many value updates per second (the rest are folded into the last one). */
const MAX_HZ = 10;

// 0.20.0: the cards' shadow (Figma 137:4), drawn once into the card image
const CARD_PAD = 36, SHADOW_DY = 10, SHADOW_A = 0.7;
// 0.20.4: from one BC card to the other the old contents go out completely first, then the new come in (the user:
// they overlapped and were slow, 10.12.2026)
const BC_OUT_MS = 120, BC_IN_MS = 150;
function rrDist(px, py, hw, hh, r) {
    const qx = Math.abs(px) - hw + r, qy = Math.abs(py) - hh + r;
    return Math.min(Math.max(qx, qy), 0) + Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - r;
}
function cardShadow(d, W, H, P, C) {
    const cx = P + C.w / 2, cy = P + SHADOW_DY + C.h / 2;
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const t = (rrDist(x + 0.5 - cx, y + 0.5 - cy, C.w / 2, C.h / 2, C.r) + 8) / 36;
            if (t >= 1) continue;
            const u = t <= 0 ? 0 : t * t * (3 - 2 * t);
            d[(y * W + x) * 4 + 3] = Math.round(255 * SHADOW_A * (1 - u));
        }
    }
}

class Theme extends EventEmitter {
    /**
     * cr   : ClusterRender (or fake) - not yet connected
     * opts : { art: { digitAtlas, label } (art.js), log, now: () => ms, units: 'metric' | 'uk' | 'us', lang: 'en' | 'ro',
     *          car: car.js pick() or null (0.19.0, the car picture), timers: false = no animation timer (tests call carStep) }
     */
    constructor(cr, opts) {
        super();
        const o = opts || {};
        this.cr = cr;
        // 0.12.0: the units shown (setting "Units"): the car's metric values converted for display only
        this.u = U.of(o.units, o.pressure);
        T.setUnits(this.u.id);
        // 0.17.0: the language of the texts (setting "Language", i18n.js)
        this.lang = I.of(o.lang);
        T.setLang(this.lang);
        this.tr = (s) => T.thai(I.tr(this.lang, s));   // 0.21.0: Thai marks placed (turn.thai)
        this.mapSize = o.mapSize;
        // The fixed-window themes share the original host and signal lifecycle.
        this.id8 = ['id8road','id8sport','id8map','f90'].includes(o.id8) ? o.id8 : null;
        this.msport = !!this.id8 || o.msport === true;
        this.f90Navigation = this.id8 === 'f90' ? o.f90Navigation : null;
        this.videoPanel = !this.id8 || this.id8 === 'id8map' || this.f90Navigation === 'map';
        this.classic = !this.msport && o.classic === true;
        this.fixed = this.classic || this.msport;
        this.reserveRoad = !this.fixed && !!o.reserveRoad;
        this.scene = this.id8 ? require('./id8').create(this.id8) : this.msport ? require('./msport') : Classic;
        this.v = U.labels(this.fixed ? this.scene.layout(L.B8) : L.mapLayout(this.mapSize, o.mapPosition, o.turnPosition), this.u);
        this.mapHost = L.hostOpts(this.v);
        this.C = this.fixed ? this.scene.turnCard(L.TURN_CARD) : L.turnCard(this.v);
        this.art = o.art || require('./art');
        this.log = o.log || { info() {}, warn() {} };
        this.now = o.now || Date.now;
        if (this.fixed) this.rpmNow = o.mono || this.now;
        this.refs = {};
        this.open = false;
        this.placement = null;
        // 0.19.0: the car picture (car.js): what to show, what is shown, whether the start entry played
        this.car = this.fixed ? null : o.car || null;
        this.carSt = null;
        this.carDone = false;
        this.timers = o.timers !== false;
        this.fades = {}; this.ops = {}; this.fadeTick = null;   // 0.20.0: opacity fades (_fade)
        this.backingShown = false;
        this.hosting = null;
        this.quarantine = '';
        this.shown = {};
        this.pending = null;
        this.lastSend = 0;
        this.lastSpeedSend = 0;
    }

    build() {
        // Cover the union of every video position, including unused rows. The
        // anchor and mask stay still while the phone image moves under them.
        const cr = this.cr, v = this.v, m = this.fixed ? v.map : L.B8.map;
        // A normal (non-exclusive) anchor would put the map *under* this image.
        // At the minimum stack position the anchor leaves the theme, HUD and alerts above it.
        const backing = cr.image({ target: 'panel', klass: 'ambient', z: -1000, exclusive: true,
            x: m.x, y: m.y, w: this.fixed ? m.w : L.MAP_RIGHT - m.x, h: m.h, iw: 4, ih: 4, fps: 1 });
        this.refs.backing = backing;
        cr.pixels(backing, null, Buffer.alloc(64, Buffer.from([11, 15, 21, 255])));
        const atlas = this.msport ? this.scene.digitAtlas() : this.art.digitAtlas();
        this.atlas = atlas;
        const font = cr.asset({ target: 'panel', format: 'r8', w: atlas.w, h: atlas.h, sampling: 'bilinear' });
        cr.pixels(font, null, Buffer.from(atlas.d.buffer, atlas.d.byteOffset, atlas.d.length));
        this.refs.font = font;

        const bg = cr.effect({ target: 'panel', klass: 'content', z: 0, x: 0, y: 0, w: L.PANEL.w, h: L.PANEL.h, fs: v.footerColor ? S.BG_FOOTER_FS : S.BG_FS });
        cr.uniform(bg, 'u_size', [L.PANEL.w, L.PANEL.h]);
        cr.uniform(bg, 'u_rect', this.videoPanel || this.f90Navigation === 'auto' ? [m.x, m.y, m.w, m.h] : [-100, -100, 4, 4]);
        // The shader's options for the earlier layouts stay off.
        // u_hole / u_holer = a round window onto the BMW trip computer, u_rev = rpm on the M edge, u_opt = black outline
        cr.uniform(bg, 'u_hole', [0, 0, 0, 0]);
        cr.uniform(bg, 'u_holer', [0]);
        // slanted map edge with the M stripes; black to its right
        cr.uniform(bg, 'u_slant', L.slantU(v));
        cr.uniform(bg, 'u_rev', [0, 0, 0, 0]);
        // Preserve the full stock mode/gear area, including its corners.
        const f = v.free;
        cr.uniform(bg, 'u_hole2', [f.x, f.y, f.w, f.h]);
        if (v.footerColor) cr.uniform(bg, 'u_footer', v.footerColor);
        this._mapOptions(bg, false);
        // Extra protection on renderers with functioning panel cutouts.
        cr.cutout('panel', { x: f.x, y: f.y, w: f.w, h: f.h }, 2);
        this.refs.bg = bg;
        this._shape();

        Object.keys(v.gauges).forEach((k) => {
            // speed: digits, "km/h", "Let's Go" with no value; rpm: no layer of its own (the line under the speed, rpmBar)
            const g = v.gauges[k], r = { num: null };
            const n = g.num;
            if (n) {
                r.num = cr.effect({ target: 'panel', klass: 'overlay', z: 2, x: n.x, y: n.y, w: n.w, h: n.h, fs: S.DIGITS_FS });
                cr.bind(r.num, 'u_font', font);
                cr.uniform(r.num, 'u_size', [n.w, n.h]);
                cr.uniform(r.num, 'u_color', n.color || [1, 1, 1, 1]);
            }
            // the unit ("km/h"): a small image sent once
            r.labels = (g.label ? [g.label] : []).map((lb) => {
                const ref = cr.image({ target: 'panel', klass: 'overlay', z: 2, x: lb.x, y: lb.y, w: lb.w, h: lb.h, iw: lb.w, ih: lb.h, fps: 1 });
                cr.pixels(ref, null, this.art.label(this.tr(lb.text), lb.w, lb.h, lb.color, lb.align));
                return ref;
            });
            if (g.idle && this._fonts()) {
                const I = g.idle, h = this.fonts.small.px(I.em);
                const size = !this.fixed && this.lang === 'ru' ? this.fonts.small.px(54) : h;
                r.idle = cr.text({ target: 'panel', klass: 'overlay', z: 2, x: I.x, y: I.y, w: I.w, h: h, font: this._fonts().small,
                    size, color: I.color, align: this.fixed ? 'center' : 'right', max: 16, text: this.tr(I.text), visible: false });
            }
            this.refs[k] = r;
            this._gauge(k, null);
        });

        if (this.msport) this._reservePanel();
        if (this.fixed) this.refs.shade = this.scene.shade(cr, v.shade);
        else {
            const sd = v.shade;
            this.refs.shade = cr.effect({ target: 'panel', klass: 'overlay', z: 0, x: sd.x, y: sd.y, w: sd.w, h: sd.h, fs: S.SHADE_FS,
                visible: !sd.withCard });
            cr.uniform(this.refs.shade, 'u_size', [sd.w, sd.h]);
            cr.uniform(this.refs.shade, 'u_alpha', [sd.a]);
        }
        this._buildTurn();
        this._buildBottom();
        this._buildTemps();
        if (this.fixed) this.scene.build(this);
        else this._buildRpmBar();
        this.roadCards = this.sport || {};
        if (this.reserveRoad) require('./msport').roadLayer(this);
        this._buildClock(); this._clock();
        this._buildBc();
        this._buildNoPhone();
        if (this.msport) this.scene.trip(this);
        this._buildWarn();
        this._buildStandstill();

        cr.on('layer', (ref, state) => {
            this._roadEvent(ref, state);
            if (this.msport) this._panelEvent(ref, state);
            if (ref !== backing) return;
            this.backingShown = state === 'shown';
            this.tick();
        });
        cr.on('refused', (op, ref) => {
            this._roadEvent(ref, 'error');
            if (this.msport) this._panelEvent(ref, 'error');
            if (op === 'host') {
                this.placement = null;
                if (this.msport) this.hosting = null;
            }
            else if (ref === backing) this.backingShown = false;
            else return;
            this.tick();
        });
        cr.on('disconnected', () => {
            this.roadLayer = 'waiting';
            if (this.fixed) {
                this.clearRpm();
                if (this.msport) { this.setGear(null); this.setPower(null,null); if (this.id8 === 'f90') this.setInstCons(null); }
                this.pending = { speed: null, rpm: null }; this._flush();
                this.setTank(null); this.setTemps(null, null);
            }
            this.setLateral(null);
            this.setCockpit(null);
            this.setRouteCamera(null);
            this.roadCards.cameraFailed = false;
            if (this.msport) {
                this._hideTrack();
                this.scene.resetMusic(this);
                this._resetPanel();
            }
            this.setEngineNumbers(false);
            this.setStandstill(null);
            this.setCameraLimit(null);
            this.setTurn(null, null);
            // The client replays uniforms on the next connection, before any new host events.
            this.placement = null;
            this.hosting = null;
            this.backingShown = false;
            this.tick();
        });
        cr.on('host', (target, ev) => this._onHost(target, ev));
        cr.on('hosting', (target, ev) => {
            if (!this.videoPanel || target !== 'map') return;
            // Ignore late acknowledgements after a refusal or a manual release.
            if (this.msport && cr.layerHosts && !cr.layerHosts.has('map')) return;
            this.hosting = { state: ev.state, reason: ev.reason || '' };
            this.log.info(ev.state === 'live' ? 'map: our host is live' : 'map: our host is waiting: ' + (ev.reason || '?'));
            this.tick();
            this.emit('hosting', this.hosting);
        });
        cr.on('quarantine', (reason) => {
            if (this.fixed && reason) {
                this.clearRpm();
                if (this.msport) { this.setGear(null); this.setPower(null,null); if (this.id8 === 'f90') this.setInstCons(null); }
                this.pending = { speed: null, rpm: null }; this._flush();
                this.setTank(null); this.setTemps(null, null);
            }
            if (reason) { this.setCockpit(null); this.setEngineNumbers(false); this.setLateral(null); this.setStandstill(null); this.setCameraLimit(null); this.setTurn(null, null); }
            this.quarantine = reason || '';
            if (reason) this.setRouteCamera(null);
            if (this.id8) this.scene.trip(this);
            if (this.msport) this.scene.media(this);
            if (reason) { this.placement = null; this.backingShown = false; this.hosting = null; }
            this.tick();
            if (reason) this.log.warn('cluster-render is keeping us aside (loss guard): ' + reason);
            this.emit('quarantine', this.quarantine);
        });
        if (this.videoPanel) cr.host('panel', this.mapHost);
        return this;
    }

    /*
     * Turn card + ETA: arrow (ARROW_FS), distance and street text layers and the arrival-time row (PROTOCOL.md
     * "Text", cluster-render >= 0.8.11): fonts are sent once (~85 KB), then a change = just the string (~60 B).
     * Hidden until a maneuver arrives. No fonts (art without turnFonts): no card.
     */
    /** Text fonts (art.turnFonts), sent once and used by the card and the consumption. null without fonts. */
    _fonts() {
        if (this.fontRefs !== undefined) return this.fontRefs;
        this.fontRefs = null;
        if (!this.art.turnFonts) return null;
        const cr = this.cr, fonts = this.art.turnFonts(this.lang), refs = {};
        this.fonts = fonts;
        Object.keys(fonts).forEach((k) => {
            const f = fonts[k];
            const a = cr.asset({ target: 'panel', format: 'r8', w: f.w, h: f.h, sampling: 'bilinear' });
            cr.pixels(a, null, f.pixels);
            refs[k] = cr.font(a, { line: f.line, glyphs: f.glyphs });
            if (this.msport && k === 'small') this.trackAtlas = a;
        });
        this.fontRefs = refs;
        return refs;
    }

    /** Average consumption (l/100 km, null = unknown): bottom row and the BC consumption card. Sends only on change. */
    setCons(avg) {
        this._bottom({ cons: avg });
        if (this.bcState) { this.bcState.cons = avg; this._bcTexts(); }
    }

    /** The bottom-right row (range, tank, average consumption), right-aligned, in the font and color
     *  of the left row (ETA, time and km remaining). */
    _buildBottom() {
        if (this.id8) return this.scene.footer(this);
        const fr = this._fonts();
        if (!fr) return;
        const K = this.v.info, f = this.fonts.small, left = this.v.free.x + this.v.free.w + 4;
        // A three-digit mpg value takes more room than litres. Use the actual
        // rounded text-layer height when measuring both the font and its gaps.
        const h = f.px(this.u.cons === 'mpg' ? K.em - 2 : K.em);
        const mk = (color) => this.cr.text({ target: 'panel', klass: 'overlay', z: 2, x: left, y: K.y, w: K.right - left, h: h,
            font: fr.small, size: h, color: color || K.color, align: 'right', max: 48, text: '', visible: false });
        // Fallback when the range is unknown, or range and tank/consumption (right-aligned, side by
        // side); the range in three layers (white, yellow, red), only the matching one is visible (no color change on a layer)
        this.refs.info = { text: mk(), mid: [mk(), mk(K.rangeWarn.yellow), mk(K.rangeWarn.red)], post: mk() };
        this.bot = { range: null, cons: null, tank: null, text: '', parts: null, warn: null,
            left: left, em: h * f.size / f.line };
    }

    /** 0.8.14: the bottom row in three pieces (pre, range, post), right-aligned at K.right. */
    _bottomSplit(p, warn) {
        const r = this.refs.info, b = this.bot, K = this.v.info, f = this.fonts.small;
        const old = b.parts || { pre: '', mid: '', post: '', warn: 0 }, wd = (s) => (s ? f.width(s, b.em) : 0);
        if (wd(p.pre + p.mid + p.postSep + p.post) > K.right - b.left) {
            // Tighten gaps for long readings, without losing values or range colour.
            p.postSep = p.postSep && ' ';
            p.pre = p.pre.replace(/  +/g, ' ');
            p.post = p.post.replace(/  +/g, ' ');
        }
        const midR = K.right - wd(p.post) - wd(p.postSep);
        const set = (ref, t, was, right, key) => {
            if ((t !== '') !== (was !== '')) this.cr.set(ref, { visible: t !== '' });
            if (t && t !== was) this.cr.setText(ref, t);
            const width = Math.max(1, Math.round(right) - b.left);
            if (t && b[key] !== width) { b[key] = width; this.cr.set(ref, { w: width }); }
        };
        set(r.text, p.pre, old.pre, K.right, 'wPre');
        r.mid.forEach((ref, i) => set(ref, i === warn ? p.mid : '', i === old.warn ? old.mid : '', midR, 'wMid' + i));
        set(r.post, p.post, old.post, K.right, 'wPost');
        b.parts = { pre: p.pre, mid: p.mid, post: p.post, warn: warn };
    }

    /** The bottom row text from what was received (o = { range | tank | cons }); sends only on change. */
    _bottom(o) {
        if (this.id8) return this.scene.values(this,o);
        const r = this.refs.info, b = this.bot;
        if (!r) return;
        Object.keys(o).forEach((k) => { b[k] = o[k]; });
        const u = this.u, ru = U.dist(b.range, u), cu = U.cons(b.cons, u), un = { dist: this.tr(u.dist), cons: this.tr(u.cons) };
        const t = L.bottomText(ru, null, cu, b.tank, un);
        const w = L.rangeWarn(b.range);
        if (t === b.text && w === b.warn) return;
        b.text = t; b.warn = w;
        this._bottomSplit(L.bottomParts(ru, null, cu, b.tank, un), w);
    }

    /** Fuel tank (percent, null = unknown): next to the range, on the bottom row. */
    setTank(pct) {
        if (this.fixed) {
            if (this.quarantine || !Number.isFinite(pct) || pct < 0 || pct > 100) pct = null;
            this.scene.auxiliary(this, 'speed', pct);
        }
        this._bottom({ tank: pct == null ? null : pct });
    }

    /** Remaining range (km, null = unknown). Sends only on change. */
    setRange(km) {
        this._bottom({ range: km == null ? null : km });
        if (this.bcState) { this.bcState.range = km == null ? null : km; this._bcTexts(); }
    }

    /** Outside temperature (text, bottom row font, right-aligned) and the oil line (BAR_FS) under it; hidden until a
     *  value arrives. */
    _buildTemps() {
        const fr = this._fonts();
        const cr = this.cr, T = this.v.temps, O = T.oil, refs = {};
        if (fr) {
            const E = T.ext, h = this.fonts.small.px(E.em);
            refs.ext = cr.text({ target: 'panel', klass: 'overlay', z: 2, x: E.right - E.w, y: E.y, w: E.w, h: h,
                font: fr.small, size: h, color: E.color, align: 'right', max: 8, text: '', visible: false });
        }
        if (!this.fixed) {
            refs.oil = cr.effect({ target: 'panel', klass: 'overlay', z: 2, x: O.x, y: O.y, w: O.w, h: O.h,
            fs: S.BAR_FS, visible: false });
            cr.uniform(refs.oil, 'u_size', [O.w, O.h]);
            cr.uniform(refs.oil, 'u_val', [0, 0, 0, 0]);
            cr.uniform(refs.oil, 'u_color', [0.31, 0.64, 1, 1]);
        }
        this.refs.temps = refs;
        this.tempShown = { ext: '', oil: '' };
    }

    /** Temperatures (degrees C, null = unknown): outside and oil. Sends only what changes. */
    setTemps(ext, oil) {
        const r = this.refs.temps;
        if (!r) return;
        const sh = this.tempShown, t = L.fmtTemp(U.temp(ext, this.u), this.v.temps.ext.unit);
        if (r.ext && t !== sh.ext) {
            if ((t !== '') !== (sh.ext !== '')) this.cr.set(r.ext, { visible: t !== '' });
            if (t) this.cr.setText(r.ext, t);
            sh.ext = t;
        }
        if (this.fixed) return this.scene.auxiliary(this, 'rpm', this.quarantine ? null : oil);
        const b = L.oilBar(oil, this.v.temps.oil), k = b.known ? Math.round(b.frac * 200) + ':' + b.color.join(',') : '';
        if (k !== sh.oil) {
            if ((k !== '') !== (sh.oil !== '')) this.cr.set(r.oil, { visible: k !== '' });
            if (k) { this.cr.uniform(r.oil, 'u_val', [b.frac, 1, 1, 0]); this.cr.uniform(r.oil, 'u_color', b.color); }   // fills from the right
            sh.oil = k;
        }
    }

    /** rpm as a horizontal line under the speed (BAR_FS): white, red from `red`; hidden while unknown. */
    _buildRpmBar() {
        const R = this.v.rpmBar, ref = this.cr.effect({ target: 'panel', klass: 'overlay', z: 2, x: R.x, y: R.y, w: R.w, h: R.h,
            fs: S.BAR_FS, visible: false });
        this.cr.uniform(ref, 'u_size', [R.w, R.h]);
        this.cr.uniform(ref, 'u_val', [0, 0, 0, 0]);
        this.cr.uniform(ref, 'u_color', [1, 1, 1, 1]);
        this.refs.rpmBar = ref;
        this.rpmBarShown = '';
    }

    _rpmBar(w, red) {
        const ref = this.refs.rpmBar;
        if (!ref) return;
        const hot = w.known && w.frac >= red, k = w.known ? Math.round(w.frac * 300) + (hot ? 'r' : 'w') : '';
        if (k === this.rpmBarShown) return;
        if ((k !== '') !== (this.rpmBarShown !== '')) this.cr.set(ref, { visible: k !== '' });
        if (k) { this.cr.uniform(ref, 'u_val', [w.frac, 1, 1, 0]); this.cr.uniform(ref, 'u_color', hot ? [0.86, 0.20, 0.17, 1] : [1, 1, 1, 1]); }
        this.rpmBarShown = k;
    }

    /** Date and time (the car's time, "Tuesday, 08.12.2026 13:30"), right-aligned text; tick() keeps it current. */
    _buildClock() {
        const fr = this._fonts();
        if (!fr) return;
        const K = this.v.clock, h = this.fonts.small.px(K.em);
        this.refs.clock = this.cr.text({ target: 'panel', klass: 'overlay', z: 2, x: K.right - K.w, y: K.y, w: K.w, h: h,
            font: fr.small, size: h, color: K.color, align: 'right', max: 32, text: '', visible: true });
        this.clockShown = '';
    }

    _clock() {
        if (!this.refs.clock) return;
        const date = T.dateRO(this.now()), t = this.fixed ? date.slice(-5) : date;
        if (t === this.clockShown) return;
        this.clockShown = t;
        this.cr.setText(this.refs.clock, t);
    }

    /*
     * B8: the BC button circle (Figma 37:2 pressure, 37:73 consumption) and each screen's texts; all hidden until
     * the first press. setBc(0|1|2).
     * 0.8.1: no new shader (in the car, 0.8.0: "effect did not compile" on the cluster GPU, although WebGL accepted it):
     * only the oil line shader (BAR_FS, works in the car) - the ring = a white disc with a black one on top, the wheel
     * dots = small discs, the separator = a line; the car outline = a small image (like the labels), sent once.
     */
    _bar(x, y, w, h, z, color) {
        const ref = this.cr.effect({ target: 'panel', klass: 'overlay', z: z, x: x, y: y, w: w, h: h, fs: S.BAR_FS, visible: false });
        this.cr.uniform(ref, 'u_size', [w, h]);
        this.cr.uniform(ref, 'u_val', [1, 1, 0, 0]);
        this.cr.uniform(ref, 'u_color', color);
        return ref;
    }

    /**
     * 0.9.0 (Figma 119:2): the car's warning (Check Control), a subtle right-aligned row: the triangle (red /
     * yellow, images sent once), the message (white or grey: two text layers, like the range) and "+N". No new shader.
     */
    _buildWarn() {
        const fr = this._fonts();
        if (!fr) return;
        const K = this.v.warn, cr = this.cr, r = {}, f = this.fonts.small;
        const h = f.px(K.em), hm = f.px(K.moreEm), y = Math.round(K.cy - h / 2), x0 = K.right - K.maxW;
        ['red', 'yellow'].forEach((c) => {
            r[c] = cr.image({ target: 'panel', klass: 'overlay', z: 2, x: x0, y: Math.round(K.cy - K.tri.h / 2), w: K.tri.w, h: K.tri.h,
                iw: K.tri.w, ih: K.tri.h, fps: 1, visible: false });
            cr.pixels(r[c], null, this.art.warnSign ? this.art.warnSign(K.tri.w, K.tri.h, K[c]) : Buffer.alloc(K.tri.w * K.tri.h * 4));
        });
        const txt = (color, hh, em) => cr.text({ target: 'panel', klass: 'overlay', z: 2, x: x0, y: Math.round(K.cy - hh / 2), w: K.maxW, h: hh,
            font: fr.small, size: hh, color: color, align: 'left', max: 48, text: '', visible: false });
        r.white = txt(K.white, h); r.dim = txt(K.dim, h); r.more = txt(K.dim, hm);
        this.refs.warn = r;
        this.warnShown = { key: '' };
    }

    /** 0.9.0: which warning is shown (warn.js view(): null or { level, text, fresh, more }). */
    setWarn(w) {
        this.warnIn = w || null;
        if (this._roadBlocked()) this.setRouteCamera(null);
        if (this.fixed) this.scene.media(this);
        // 0.20.1: an open door is written under the car while the engine is off, not here too
        if (w && w.door && this.carSt && this.carSt.mode === 'stopped') w = w.more ? w.cc || null : null;
        const r = this.refs.warn;
        if (!r) return;
        const K = this.v.warn, f = this.fonts.small;
        const key = w ? [w.level, w.text, w.fresh ? 1 : 0, w.more].join('|') : '';
        if (key === this.warnShown.key) return;
        const old = this.warnShown;
        const vis = (ref, on) => { if (!!old[ref] !== on) this.cr.set(r[ref], { visible: on }); };
        const now = { key: key };
        if (w) {
            const more = w.more ? '+' + w.more : '', wm = more ? f.width(more, K.moreEm) : 0;
            const room = K.maxW - K.tri.w - K.gap - (more ? K.gap + wm : 0);
            const text = T.fit(T.clean(this.tr(w.text)), room, (x) => f.width(x, K.em));
            const wt = f.width(text, K.em), tx = K.right - (more ? wm + K.gap : 0) - wt;
            const tone = w.level === 'red' || w.fresh ? 'white' : 'dim', tri = w.level === 'red' ? 'red' : 'yellow';
            this.cr.setText(r[tone], text); this.cr.set(r[tone], this.id8 ? { x: Math.round(tx), w: Math.ceil(wt) + 2 } : { x: Math.round(tx) });
            this.cr.set(r[tri], { x: Math.round(tx - K.gap - K.tri.w) });
            if (more) { this.cr.setText(r.more, more); this.cr.set(r.more, this.id8 ? { x: Math.round(K.right - wm), w: Math.ceil(wm) + 2 } : { x: Math.round(K.right - wm) }); }
            now[tone] = true; now[tri] = true; now.more = !!more;
        }
        ['red', 'yellow', 'white', 'dim', 'more'].forEach((k) => vis(k, !!now[k]));
        this.warnShown = now;
    }

    // Reserve the hidden M Sport layers before optional cards. The client
    // holds text until hello and sends image pixels only when data arrives.
    _reservePanel() {
        this.refs.lateral = this._lateralImage();
        this.refs.cockpit = { cruise: this._cockpitImage('cruise') };
        this.coKeys = {};
        this.refs.track = this.id8 ? this.scene.trackLayer(this) : Classic.trackLayer(this);
        this.trackShown = '';
        this._resetPanel();
        this.cr.on('ready', () => this.scene.media(this));
    }

    _resetPanel() {
        this.panelState = {
            wheel: this.refs.lateral ? 'none' : 'refused',
            cruise: this.refs.cockpit.cruise ? 'none' : 'refused',
            track: this.refs.track ? 'none' : 'refused'
        };
    }

    /** A shown layer requires a service event. It cannot confirm physical visibility. */
    panelLayers() {
        return this.panelState ? Object.assign({}, this.panelState) : { wheel: 'none', cruise: 'none', track: 'none' };
    }

    _panelRequest(key, on) {
        const s = this.panelState;
        if (s[key] === 'refused') return false;
        if (!on) s[key] = 'none';
        else if (key === 'track' && !this.trackBitmap && this.cr.ready && !this.cr.texts) s[key] = 'noText';
        else if (s[key] !== 'shown') s[key] = 'requested';
        return s[key] !== 'noText';
    }

    _hideTrack() {
        if (this.trackShown) this.cr.set(this.refs.track, { visible: false });
        this.trackShown = '';
        this._panelRequest('track', false);
    }

    _panelEvent(ref, state) {
        if (!ref) return;
        const s = this.panelState, r = this.refs;
        const fontError = !this.trackBitmap && state === 'error' && (ref === this.trackAtlas || (this.fontRefs && ref === this.fontRefs.small));
        let key;
        if (ref === r.lateral) key = 'wheel';
        else if (ref === r.cockpit.cruise) key = 'cruise';
        else if (ref === r.track || fontError) key = 'track';
        else return;
        if (s[key] === 'refused') return;
        if (state === 'error') {
            // A rejected ref stays in the client for its next connection.
            // Hide stale contents once, without retrying on each dashboard tick.
            s[key] = 'refused';
            if (key === 'wheel') this.setLateral(null);
            else if (key === 'cruise') this._cockpitLayer('cruise', null);
            else this._hideTrack();
        } else if (s[key] === 'requested' || s[key] === 'shown') {
            s[key] = state === 'shown' ? 'shown' : 'requested';
        }
    }

    _cockpitImage(key) {
        const src = CockpitArt.boxes[key], b = this.fixed ? this.scene.boxes[key] : src;
        return this.cr.image({ target: 'panel', klass: 'overlay', z: 6, x: b[0], y: b[1],
            w: b[2], h: b[3], iw: src[2] * 2, ih: src[3] * 2, sampling: 'bilinear', visible: false });
    }

    _cockpitLayer(key, value) {
        const cr = this.cr, refs = this.refs.cockpit;
        let ref = refs[key];
        const cruise = this.msport && key === 'cruise';
        if (!value) {
            if (cruise) this._panelRequest(key, false);
            if (ref && this.coKeys[key]) cr.set(ref, { visible: false });
            this.coKeys[key] = null;
            return;
        }
        if (cruise && !this._panelRequest(key, true)) return;
        const id = JSON.stringify(value);
        if (id === this.coKeys[key]) return;
        if (!ref) {
            ref = this._cockpitImage(key);
            if (!ref) return;
            refs[key] = ref;
        }
        if (!cr.pixels(ref, null, CockpitArt.pixels(key, value, this.lang === 'ru'))) {
            if (cruise) this._panelEvent(ref, 'error');
            else this._cockpitLayer(key, null);
            return;
        }
        if (!this.coKeys[key]) cr.set(ref, { visible: true });
        this.coKeys[key] = id;
    }

    // The renderer owns the panel independently of CarPlay's map window.
    // Yield to urgent Check Control messages and the centred BC pages.
    _roadBlocked() {
        const w = this.warnIn;
        return this.quarantine || this.carSt || this.ready === false || this.bcCentered ||
            (w && (w.level !== 'yellow' || w.fresh));
    }

    /** A phone disconnection invalidates only a camera supplied by that phone. */
    setRouteCamera(event, light, fromPhone) {
        const s = this.roadCards;
        if (!s || s.cameraFailed) return;
        if (this._roadBlocked()) event = light = null;
        const phone = fromPhone === undefined ? event && event.source !== 'speedcam' && event.source !== 'bmw' : fromPhone;
        if (phone && this.phone === false) event = null;
        if (!event && !light && !s.cameraKey && !s.lightKey) return;
        const showing = !!(s.cameraKey || s.lightKey);
        require('./msport').routeCamera(this, event, light);
        s.phoneCamera = !!(s.cameraKey && phone);
        s.lightMetres = s.lightKey ? light.metres : null;
        if (showing !== !!(s.cameraKey || s.lightKey) && this.msport && (!this.id8 || this.id8 === 'f90'))
            this.scene.trip(this);
    }

    /** Keep optional indicators outside the speed, gear, warnings and map guidance. */
    setCockpit(value) {
        const v = this.quarantine || this.carSt ? null : value || null;
        this.cockpitView = v;
        if (!this.refs.cockpit) {
            if (!v) return;
            this.refs.cockpit = {};
            this.coKeys = {};
        }
        this._cockpitLayer('cruise', v && v.mode && { mode: v.mode, state: v.state, target: v.target,
            bars: v.bars, speed: v.speed, speedTone: v.speedTone });
        this._cockpitLayer('next', v && v.next);
        this._cockpitLayer('ban', v && v.noPassing && !this.sign);
        const dir = v && !v.hands && (v.left || v.right || v.arrowLeft || v.arrowRight);
        const hadSide = !!this.coKeys.side;
        this._cockpitLayer('side', dir && { left: v.left, right: v.right, arrowLeft: v.arrowLeft, arrowRight: v.arrowRight });
        if (this.msport && this.warnIn && hadSide !== !!this.coKeys.side) this.scene.media(this);
        this._cockpitLayer('bc', v && this.bcState && this.bcState.mode === 4 && {
            lateral: v.lateral, left: v.left, right: v.right, belts: v.belts,
            parking: v.parking, target: v.target, state: v.state, nearLeft: v.nearLeft, nearRight: v.nearRight
        });
    }

    /** Only the two small text layers change when engine values change. */
    setEngineNumbers(enabled, oil, rpm) {
        const on = enabled && !this.quarantine && !this.carSt;
        if (!on && !this.refs.engineNumbers) return;
        const refs = this.refs.engineNumbers || (this.refs.engineNumbers = {});
        const ru = this.lang === 'ru';
        const show = (key, x, y, w, text) => {
            if (!text && !refs[key]) return;
            const prev = key + 'Text';
            if (refs[prev] === text) return;
            if (!refs[key]) {
                const f = this._fonts();
                if (!f) return;
                if (this.fixed) {
                    x = this.msport ? (key === 'rpm' ? 1194 : 1460) : (key === 'rpm' ? 51 : 1692);
                    y = 620; w = 155;
                    if (this.id8) { x = key === 'rpm' ? 1195 : 1360; y = 10; }
                }
                const h = this.fonts.small.px(this.fixed ? 21 : 24);
                refs[key] = this.cr.text({ target: 'panel', klass: 'overlay', z: 2, x, y, w, h,
                    font: f.small, align: 'right', size: h, max: 22, color: [0.9, 0.94, 1, 1], text: '', visible: false });
                if (!refs[key]) return;
            }
            if (text) this.cr.setText(refs[key], text);
            if (!!text !== !!refs[prev]) this.cr.set(refs[key], { visible: !!text });
            refs[prev] = text;
        };
        show('oil', 1630, 164, 170, on && Number.isFinite(oil) ?
            (ru ? 'Масло ' : 'Oil ') + Math.round(U.temp(oil, this.u)) + ' °' + this.u.temp : '');
        show('rpm', 1525, 428, 186, on && Number.isFinite(rpm) && rpm >= 0 ?
            Math.round(rpm) + (ru ? ' об/мин' : ' rpm') : '');
    }

    _lateralImage() {
        const b = this.msport ? this.scene.assist : this.fixed ? { x: 678, y: 156, w: 152, h: 47 } : LateralArt.box;
        return this.cr.image({ target: 'panel', klass: 'overlay', z: 6, x: b.x, y: b.y, w: b.w, h: b.h,
            iw: LateralArt.box.w * 2, ih: LateralArt.box.h * 2, sampling: 'bilinear', visible: false });
    }

    setLateral(value) {
        const cr = this.cr;
        let ref = this.refs.lateral;
        if (!value || this.quarantine || this.carSt) {
            if (this.msport) this._panelRequest('wheel', false);
            if (ref && this.lateralKey) cr.set(ref, { visible: false });
            this.lateralKey = null;
            return;
        }
        if (this.msport && !this._panelRequest('wheel', true)) return;
        const pulse = !!value.blink && Math.floor(this.now() / 500) % 2 === 1;
        const key = JSON.stringify([value.wheel, value.left, value.right, value.hands, pulse]);
        if (key === this.lateralKey) return;
        if (!ref) {
            ref = this._lateralImage();
            if (!ref) return;
            this.refs.lateral = ref;
        }
        if (!cr.pixels(ref, null, LateralArt.pixels(value, this.lang === 'ru', pulse))) {
            if (this.msport) this._panelEvent(ref, 'error');
            else this.setLateral(null);
            return;
        }
        if (!this.lateralKey) cr.set(ref, { visible: true });
        this.lateralKey = key;
    }

    // B8: between the Check Control row and the stock mode/gear cutout.
    _buildStandstill() {
        const fr = this._fonts();
        if (!fr) return;
        const h = this.fonts.small.px(this.fixed ? 23 : 26), right = this.id8 ? 720 : this.fixed ? 878 : this.v.warn.right;
        const label = (x, w, text, color) => this.cr.text({ target: 'panel', klass: 'overlay', z: 2,
            x, y: Math.round((this.id8 ? 24 : this.fixed ? 626 : 631) - h / 2), w, h, font: fr.small, size: h, color,
            align: 'right', max: 24, visible: false, text });
        const ru = this.lang === 'ru', autoW = this.fixed ? 232 : 290;
        this.refs.standstill = {
            ready: label(right - autoW, autoW, ru ? 'AUTO H   ВКЛ' : 'AUTO H   ON', [1, 1, 1, 1]),
            holding: label(right - autoW, autoW, ru ? 'AUTO H   УДЕРЖАНИЕ' : 'AUTO H   HOLD', [0.26, 1, 0.49, 1]),
            parking: label(right - (this.fixed ? 292 : 365), 60, '(P)', [1, 0.23, 0.18, 1]),
        };
        this.holdVisible = { ready: false, holding: false, parking: false };
    }

    setStandstill(state) {
        const refs = this.refs.standstill;
        if (!refs) return;
        if (this.quarantine || this.carSt) state = null;
        const auto = state && state.auto;
        const show = (k, on) => {
            if (!refs[k] || this.holdVisible[k] === on) return;
            this.cr.set(refs[k], { visible: on });
            this.holdVisible[k] = on;
        };
        // Hide the previous state first, including on loss of the provider.
        if (auto !== 'holding') show('holding', false);
        show('ready', auto === 'ready');
        if (auto === 'holding') show('holding', true);
        show('parking', !!state && state.parking === true);
    }

    _buildNoPhone() {
        if (this.msport) return;
        const fr = this._fonts();
        if (!fr) return;
        const P = this.v.noPhone, h = this.fonts.small.px(P.em);
        const msg = this.fixed && this.lang === 'ru' ? 'Подключите телефон' : this.tr(P.text);
        this.refs.noPhone = this.cr.text({ target: 'panel', klass: 'overlay', z: 2, x: P.x, y: P.y, w: P.w, h: h,
            font: fr.small, size: h, color: P.color, align: 'center', max: 48, text: msg, visible: false });
    }

    /**
     * 0.8.17: phone connected to CarPlay (true / false; undefined = unknown, as before). Without it the map window
     * stays closed (Maps on cluster puts the map in the panel even without a phone: the BMW theme showed) and the text appears.
     */
    setPhone(on) {
        const was = this.phone;
        this.phone = on === undefined || on === null ? undefined : !!on;
        if (this.phone === was) return;
        const s = this.roadCards;
        if (this.phone === false && s && s.phoneCamera)
            this.setRouteCamera(null, s.lightMetres ? { metres: s.lightMetres } : null);
        if (this.fixed) this._turnAgain();
        this._noPhoneVis();
        this.tick();
    }

    _noPhoneVis() { if (this.msport) return this.scene.trip(this); if (this.refs.noPhone) this._vis(this.refs.noPhone, this.phone === false && this.ready !== false && !this.cardVis && !this.bcCentered); }

    /**
     * 0.8.36: car ready to drive (VehicleCondition 8 / 10; true / false; undefined = unknown, as before). After the engine
     * stops, Maps on cluster may keep the map in the panel without drawing: the BMW cluster showed through the window.
     * When not ready, the window closes immediately and the phone text does not appear.
     */
    setReady(on) {
        const was = this.ready;
        this.ready = on === undefined || on === null ? undefined : !!on;
        if (this.msport && this.ready === false) { this.setGear(null); this.setPower(null,null); if (this.id8 === 'f90') this.setInstCons(null); }
        if (this.ready === was) return;
        if (this.ready === false) this.setRouteCamera(null);
        if (this.fixed) this._turnAgain();
        this._noPhoneVis();
        this._carReady();
        if (!this.car) this._tripText();
        this.tick();
    }

    /** 0.19.0: the car picture to show (car.js pick(), or null: none). */
    setCar(pic) {
        if (this.fixed) return;
        if (pic === this.car || (pic && this.car && pic.code === this.car.code)) return;
        if (this.carSt) this._carDrop();
        this.car = pic || null;
        this.carImg = null; this.carVar = {};
        if (this.car && this.ready === false) this._carIn('stopped');
    }

    /** 0.20.0: the picture decoded, with its transparency (0.19.2: grey JPEG -> alpha byte). */
    _carDecode(key) {
        this.carVar = this.carVar || {};
        if (this.carVar[key]) return this.carVar[key];
        const src = this.car;
        const im = J.decode(Buffer.from(src.jpg, 'base64'));
        if (src.alpha) {
            const a = J.decode(Buffer.from(src.alpha, 'base64')).data, d = im.data;
            for (let i = 3; i < d.length; i += 4) d[i] = a[i - 3];
        }
        this.carVar[key] = im;
        return im;
    }

    /** 0.20.0: the last drive ({ km, min, cons } or null), written under the car when the engine is off (Figma 137:585). */
    setTrip(t) {
        const key = t ? [t.km.toFixed(1), t.min, t.cons == null ? '' : Number(t.cons).toFixed(1)].join('|') : '';
        if (key === this.tripKey) return;
        this.tripKey = key;
        this.trip = t || null;
        this._tripText();
    }

    _tripLine(t) {
        const u = this.u, d = U.dist(t.km, u), c = t.cons == null ? null : U.cons(t.cons, u);
        const parts = [(d < 10 ? d.toFixed(1) : String(Math.round(d))) + ' ' + this.tr(u.dist), t.min + ' ' + this.tr('min')];
        if (c != null) parts.push(u.cons === 'mpg' ? Math.round(Math.min(c, 999)) + ' mpg' : L.fmtCons(c, null) + ' ' + this.tr('l/100 km'));
        return T.clean(this.tr('Last drive')) + '   ' + parts.join('   ');
    }

    _warnAgain() { if (this.warnIn !== undefined) this.setWarn(this.warnIn); }

    /**
     * 0.20.1: an open door while the engine is off: written centered under the car, yellow (Figma 141:90), in place of the
     * last drive; the discreet warning row leaves it out meanwhile. Text only (the user's choice, 10.12.2026).
     */
    setDoorText(txt) {
        txt = txt ? T.clean(txt) : '';
        if (txt === (this.doorTxt || '')) return;
        this.doorTxt = txt;
        this._tripText();
        this._warnAgain();
    }

    /** Under the car (engine off): the open door if any (yellow, bigger), else the last drive (grey). */
    _tripText() {
        if (!this.car) { this._tripAlone(); return; }
        const s = this.carSt, stopped = !!(s && s.mode === 'stopped');
        const door = stopped && this.doorTxt ? this.doorTxt : '', trip = stopped && !door && this.trip ? this._tripLine(this.trip) : '';
        const fr = this._fonts();
        if (!fr || !s) return;
        const op = s.last.op !== undefined ? s.last.op : 0, p = s.p;
        const put = (k, txt, em, color) => {
            if (!txt) { if (s.refs[k]) this.cr.set(s.refs[k], { visible: false }); return; }
            if (!s.refs[k]) {
                const h = this.fonts.small.px(em);
                s.refs[k] = this.cr.text({ target: 'panel', klass: 'overlay', z: 1, x: p.x - 150, y: p.y + p.h + 14, w: p.w + 300, h: h,
                    font: fr.small, size: h, color: color, align: 'center', max: 64, text: txt, opacity: op });
            } else {
                this.cr.setText(s.refs[k], txt);
                this.cr.set(s.refs[k], { visible: true, opacity: op });
            }
        };
        put('trip', trip, 30, [0.62, 0.65, 0.7, 1]);
        put('door', door, 38, [1, 0.75, 0.1, 1]);
    }

    /**
     * 0.22.1: with no car picture (it is off), the last drive alone, engine off: centered in the closed map window, grey
     * (the user: "asta sa ramana", 11.12.2026). An open door stays on the warning row.
     */
    _tripAlone() {
        const txt = !this.bcCentered && this.ready === false && this.trip ? this._tripLine(this.trip) : '';
        const fr = this._fonts();
        if (!fr) return;
        if (!txt) { if (this.tripRef) this.cr.set(this.tripRef, { visible: false }); return; }
        if (!this.tripRef) {
            const win = this.v.map, h = this.fonts.small.px(this.fixed ? 23 : 30), y = Math.round(win.y + (win.h - h) / 2);
            const r = this.fixed ? win.x + win.w : L.slantX(this.v, win.y + win.h / 2);
            const pad = this.fixed ? 110 : 40;
            this.tripRef = this.cr.text({ target: 'panel', klass: 'overlay', z: 1, x: win.x + pad, y: y, w: r - win.x - 2 * pad, h: h,
                font: fr.small, size: h, color: [0.62, 0.65, 0.7, 1], align: 'center', max: 64, text: txt });
        } else {
            this.cr.setText(this.tripRef, txt);
            this.cr.set(this.tripRef, { visible: true });
        }
    }

    /** Engine start: the entry once per start (then it fades, the map opens); engine off: the entry, then it stays. */
    _carReady() {
        if (!this.car) return;
        if (this.ready === true) {
            if (this.carSt && this.carSt.mode === 'stopped') this._carOut();
            else if (!this.carDone) this._carIn('intro');
            this.carDone = true;
        } else if (this.ready === false) {
            this._carIn('stopped');
        }
    }

    _carIn(mode) {
        const s = this.carSt;
        if (s) {
            if (mode === 'stopped') { s.mode = 'stopped'; s.out = null; this._carTimer(true); this._tripText(); this._warnAgain(); }
            return;
        }
        const pic = this.car, cr = this.cr, win = this.v.map;
        try {
            if (!this.carImg) this.carImg = this._carDecode('');
        } catch (e) {
            this.log.warn('car picture: ' + (e && e.message || e)); this.car = null; return;
        }
        const img = this.carImg, p = Car.placeIn(win, { w: img.width, h: img.height }, L.slantX(this.v, win.y + win.h / 2));
        const r = {};
        // 0.19.2: over the background (in the car the map showed above an 'ambient' backdrop); the window stays closed
        // while it shows, so the black panel is behind it and the entry stays left of the M edge
        const e0 = Car.entryAt(0);
        r.car = cr.image({ target: 'panel', klass: 'overlay', z: 1, x: p.x + e0.dx, y: p.y, w: p.w, h: p.h, iw: img.width, ih: img.height,
            fps: 1, sampling: 'bilinear', opacity: e0.op });
        cr.pixels(r.car, null, img.data);
        this.carSt = { mode: mode, t0: this.now(), out: null, refs: r, p: p, last: {} };
        this.setRouteCamera(null);
        this._turnAgain();
        this._tripText();
        this._warnAgain();
        this.log.info('car picture: ' + pic.code + ' ' + (mode === 'intro' ? 'entry at start' : 'engine off'));
        this._carTimer(true);
        this.tick();
    }

    _carOut() { if (this.carSt && this.carSt.out == null) { this.carSt.out = this.now(); this._carTimer(true); } }

    _carTimer(on) {
        if (on && !this.carTick && this.timers) {
            this.carTick = setInterval(() => { try { this.carStep(); } catch (e) { this.log.warn('car picture: ' + e); this._carDrop(); } }, Car.STEP_MS);
            if (this.carTick.unref) this.carTick.unref();
        } else if (!on && this.carTick) { clearInterval(this.carTick); this.carTick = null; }
    }

    /** One animation step (the timer, every STEP_MS; tests call it). */
    carStep() {
        const s = this.carSt;
        if (!s) return;
        const now = this.now(), t = now - s.t0, e = Car.entryAt(t);
        let op = e.op;
        if (s.mode === 'intro' && s.out == null && t >= Car.INTRO_HOLD_MS) s.out = s.t0 + Car.INTRO_HOLD_MS;
        if (s.out != null) {
            const f = 1 - (now - s.out) / Car.FADE_MS;
            if (f <= 0) { this._carDrop(); return; }
            op *= f;
        }
        const x = s.p.x + e.dx, L0 = s.last;
        op = Math.round(op * 100) / 100;
        if (L0.x !== x || L0.op !== op) {
            this.cr.set(s.refs.car, { x: x, opacity: op });
            if (L0.op !== op) ['trip', 'door'].forEach((k) => { if (s.refs[k]) this.cr.set(s.refs[k], { opacity: op }); });
            L0.x = x; L0.op = op;
        }
        // engine off: still once in place, until the car is ready again
        if (s.mode === 'stopped' && s.out == null && t > Car.ENTRY_MS) this._carTimer(false);
    }

    _carDrop() {
        const s = this.carSt;
        this._carTimer(false);
        if (!s) return;
        this.carSt = null;
        ['car', 'trip', 'door'].forEach((k) => { if (s.refs[k]) { try { this.cr.drop(s.refs[k]); } catch (e) { /* gone */ } } });
        this._turnAgain();
        this._warnAgain();
        this.tick();
    }

    /** 0.19.2: the guidance (card, lanes, ETA row) is hidden while the car picture shows; re-applied when it goes. */
    _turnAgain() { if (this.lastTurn) this.setTurn(this.lastTurn[0], this.lastTurn[1]); }

    /** 0.22.9: the turn card and the arrival row off (setting "Turn card / ETA"; a user: Google Maps over Android Auto
     *  draws its own). The HUD's turn is not touched. */
    setCardOff(off) {
        off = !!off;
        if (off === !!this.cardOff) return;
        this.cardOff = off;
        this._turnAgain();
    }

    /*
     * 0.8.18: now playing (Figma 82:376). The card (cover, two-line title, time, progress) takes the place of the
     * BC circle, shown as long as something plays, hidden while the circle is up. Behind it, on the black panel, the blurred
     * cover fading out toward the speed. Volume: a pill on the left, ~3 s after the last change. No new shader: images
     * (Canvas / pixels), texts and BAR_FS (the progress bar). The layers are created on the first song (not at startup).
     */
    _buildMedia() {
        const fr = this._fonts();
        const K = this.v.media, cr = this.cr;
        if (!fr || !K || this.refs.media) return this.refs.media || null;
        const C = K.card, CV = K.cover, Bg = K.bg, Canvas = this.art.Canvas;
        const r = {};
        const img = (x, y, w, h, iw, ih, z, klass) => cr.image({ target: 'panel', klass: klass || 'overlay', z: z, x: x, y: y, w: w, h: h, iw: iw, ih: ih, fps: 1, visible: false });
        r.bg = img(Bg.x, Bg.y, Bg.w, Bg.h, Bg.iw, Bg.ih, 1, 'content');
        r.card = this._cardImage(C, 2);
        r.cover = img(C.x + CV.x, C.y + CV.y, CV.w, CV.h, CV.w, CV.h, 3);
        const tk = K.title, ht = this.fonts.small.px(tk.em);
        r.title = [0, 1].map((i) => cr.text({ target: 'panel', klass: 'overlay', z: 3, x: C.x + tk.x, y: C.y + tk.y + i * tk.lh, w: tk.w, h: ht,
            font: fr.small, size: ht, color: tk.color, align: 'center', max: 64, text: '', visible: false }));
        const AK = K.artist, ha = this.fonts.small.px(AK.em);
        r.artist = cr.text({ target: 'panel', klass: 'overlay', z: 3, x: C.x + tk.x, y: C.y + AK.y, w: tk.w, h: ha,
            font: fr.small, size: ha, color: AK.color, align: 'center', max: 64, text: '', visible: false });
        const tm = K.time, hm = this.fonts.small.px(tm.em);
        r.time = cr.text({ target: 'panel', klass: 'overlay', z: 3, x: C.x + tm.right - 120, y: C.y + tm.y, w: 120, h: hm,
            font: fr.small, size: hm, color: tm.color, align: 'right', max: 12, text: '', visible: false });
        const bk = K.bar;
        r.bar = this._bar(C.x + bk.x, C.y + bk.y, bk.w, bk.h, 3, bk.color);
        // 0.8.21: radio with logo (Figma 92:1149): square logo on top, the station, "90.8 MHz", the blurred background
        const RK = K.radio, LG = RK.logo;
        r.logo = img(C.x + LG.x, C.y + LG.y, LG.w, LG.h, LG.w, LG.h, 3);
        r.label = cr.text({ target: 'panel', klass: 'overlay', z: 3, x: C.x, y: C.y + RK.label.y, w: C.w, h: this.fonts.small.px(RK.label.em),
            font: fr.small, size: this.fonts.small.px(RK.label.em), color: RK.grey, align: 'center', max: 24, text: '', visible: false });
        // 0.8.26: no image: the artist placeholder from Figma (orange), in the cover's place and blurred on the right
        const PH = M.gradientImg(K.placeholder);
        r.phCover = img(C.x + CV.x, C.y + CV.y, CV.w, CV.h, CV.w, CV.h, 3);
        cr.pixels(r.phCover, null, M.coverPixels(PH, CV.w, CV.h, CV.r, J.scaleCrop));
        // The placeholder and cover never appear together. Share their 4 MB
        // background slot on B8 to fund the independent road overlay.
        const placeholder = M.blurBg(PH, Bg, (y) => L.slantX(this.v, y), J.scaleCrop);
        if (this.reserveRoad) r.placeholder = placeholder;
        else r.phBg = img(Bg.x, Bg.y, Bg.w, Bg.h, Bg.iw, Bg.ih, 1, 'content');
        cr.pixels(r.phBg || r.bg, null, placeholder);
        // the volume
        // 0.22.10: as wide as "Volume 88" in the theme's language (the bigger font cut "Volume 12" under the card, a
        // user's photo 11.12.2026): it grows to the left, its right side stays under the card
        const V0 = K.vol, vtw = Math.ceil(this.fonts.small.width(this.tr('Volume ') + '88', V0.em));
        const vw = Math.max(V0.w, V0.textX + vtw + 24 + (V0.x + V0.w - this.v.media.card.x));
        const V = Object.assign({}, V0, { x: V0.x + V0.w - vw, w: vw });
        // 0.8.19: attached to the card's left side (Figma 82:981), rounded only on the left, under the card
        r.vol = img(V.x, V.y, V.w, V.h, V.w, V.h, 1);
        const vc = new Canvas(V.w, V.h);
        vc.clear([0, 0, 0, 0]);
        vc.roundRect(0, 0, V.w, V.h, V.h / 2, V.color);
        vc.fillRect(V.w - V.h, 0, V.h, V.h, V.color);
        // the speaker: a rectangle, the cone and a wave (Figma: x 24, y 14, 16 x 26)
        vc.fillRect(24, 23, 7, 10, '#ffffff');
        vc.convex([[30, 23], [40, 15], [40, 41], [30, 33]], '#ffffff');
        vc.arc(42, 28, 7, 9.5, -50, 50, '#ffffff');
        cr.pixels(r.vol, null, Buffer.from(vc.d.buffer, vc.d.byteOffset, vc.d.length));
        const hv = this.fonts.small.px(V.em);
        r.volText = cr.text({ target: 'panel', klass: 'overlay', z: 2, x: V.x + V.textX, y: V.y + V.textY, w: V.w - V.textX - 12, h: hv,
            font: fr.small, size: hv, color: [1, 1, 1, 1], align: 'left', max: 16, text: '', visible: false });
        this.refs.media = r;
        this.media = { titleAt: 0, song: '', artist: '', show: false, title: '', lines: ['', ''], time: '', frac: -1, hasCover: false, hasBg: false, vis: null, label: '' };
        return r;
    }

    /** What is playing: { show, title, radio } (media.metaOf); null = nothing. */
    setMedia(m) {
        if (this.fixed) { this.classicTrack = m; this.scene.media(this); return; }
        if (!this.v.media) return;
        const { show, radio, song, artist } = M.displayText(m);
        if (!show && !this.refs.media) return;
        const r = this._buildMedia();
        if (!r) return;
        const s = this.media;
        s.show = show;
        if (show && (m.title !== s.title || song !== s.song || artist !== s.artist || radio !== s.radio)) {
            s.title = m.title; s.song = song;
            const tk = this.v.media.title, small = this.fonts.small, wf = (x) => small.width(x, tk.em);
            // 0.8.30: with artist: the track on one line + the artist; without (radio, shows): the title on two lines
            const lines = artist ? [T.fit(song, tk.w, wf), ''] : M.wrap2(m.title, tk.w, wf);
            if (artist !== s.artist) {
                s.artist = artist;
                this.cr.setText(r.artist, T.fit(artist, tk.w, (x) => small.width(x, this.v.media.artist.em)));
            }
            [0, 1].forEach((i) => { if (lines[i] !== s.lines[i]) { s.lines[i] = lines[i]; this.cr.setText(r.title[i], lines[i]); } });
            s.titleAt = this.now();
        }
        s.radio = !!(m && m.radio);
        const label = s.radio && m.freq ? m.freq + ' ' + m.unit : '';
        if (label !== s.label) { s.label = label; this.cr.setText(r.label, label); }
        this._mediaVis(true);
    }

    /** Progress: { elapsed, total } (media.progressOf) or null. */
    setProgress(p) {
        const r = this.refs.media, s = this.media;
        if (!r) return;
        const time = p ? M.fmtTime(p.elapsed) : '';
        const frac = p ? Math.round(p.elapsed / p.total * 200) / 200 : -1;
        if (time !== s.time) { s.time = time; this.cr.setText(r.time, time); }
        if (frac !== s.frac) {
            const had = s.frac >= 0;
            s.frac = frac;
            this.cr.uniform(r.bar, 'u_val', [Math.max(0, frac), frac >= 0 ? 1 : 0, 0, 0]);
            if (had !== (frac >= 0)) this._mediaVis(true);
        }
    }

    /** Decoded cover (jpeg.decode) or null: in the card and, blurred, on the black panel. */
    setCover(img, logo) {
        // 0.8.27: logo (radio, predefined images): the logo on the card, the right-hand background from the cover (img), if any
        const r = this.refs.media || (img || logo ? this._buildMedia() : null);
        if (!r) return;
        const K = this.v.media, s = this.media;
        if (img) this.cr.pixels(r.cover, null, M.coverPixels(img, K.cover.w, K.cover.h, K.cover.r, J.scaleCrop, K.card.color));
        if (img || logo) {
            const LG = K.radio.logo;
            this.cr.pixels(r.logo, null, M.coverPixels(logo || img, LG.w, LG.h, LG.r, J.scaleCrop));
            this.cr.pixels(r.bg, null, M.blurBg(img || logo, K.bg, (y) => L.slantX(this.v, y), J.scaleCrop));
        } else if (s.hasCover && r.placeholder) this.cr.pixels(r.bg, null, r.placeholder);
        s.hasCover = !!(img || logo);
        // 0.8.25: a station's wide image (Guerilla: a photo, not a logo) = like music; square (or a logo) = the logo
        s.wide = !logo && !!img && img.width / img.height > 1.3;
        this._mediaVis(true);
    }

    _mediaVis(force) {
        const r = this.refs.media, s = this.media, K = this.v.media;
        if (!r) return;
        const on = s.show && !(this.bcState && this.bcState.mode);   // only at step 0 of the BC button
        const radio = on && s.radio, music = on && !s.radio;
        // radio: square logo / wide photo (like music); music and shows: the cover
        const logo = radio && s.hasCover && !s.wide, cover = on && s.hasCover && !logo;
        // 0.8.26: no image = the artist placeholder (orange); for music / shows only after a few seconds
        const ph = on && !s.hasCover && (radio || this.now() - s.titleAt >= K.placeholder.wait);
        const key = [on, cover, logo, ph, radio, s.time !== '', s.frac >= 0].join(',');
        if (key === s.vis && !force) return;
        s.vis = key;
        const set = (ref, v) => this.cr.set(ref, { visible: !!v });
        const ty = K.card.y + (logo ? K.radio.titleY : K.title.y);
        [0, 1].forEach((i) => this.cr.set(r.title[i], { y: ty + i * K.title.lh, visible: on }));
        set(r.artist, on && !s.radio && s.artist !== '');
        set(r.card, on);
        set(r.cover, cover); set(r.bg, cover || logo || (!r.phBg && ph)); set(r.logo, logo);
        set(r.phCover, ph);
        if (r.phBg) set(r.phBg, ph);
        // radio: "90.8 MHz" under the logo, or on the time row (radio has no progress)
        // 0.8.28: under the logo, a two-line name ("RADIO ROMANIA / ACTUALITATI") moves the frequency down a row
        const ly = logo ? K.radio.label.y + (s.lines[1] ? K.title.lh : 0) : K.radio.wideLabelY;
        this.cr.set(r.label, { y: K.card.y + ly, visible: radio && s.label !== '' });
        set(r.time, music && s.time !== ''); set(r.bar, music && s.frac >= 0);
    }

    /** Volume (number): the "Volume N" pill for 5 s after the last change. */
    setVolume(n) {
        if (!this.v.media || n === null || n === undefined) return;
        const r = this._buildMedia();
        if (!r) return;
        const t = this.tr('Volume ') + n;
        if (t !== this.media.volText) { this.media.volText = t; this.cr.setText(r.volText, t); }
        this.media.volUntil = this.now() + (this.v.media.vol.ms || 5000);
        if (!this.media.volOn) { this.media.volOn = true; this.cr.set(r.vol, { visible: true }); this.cr.set(r.volText, { visible: true }); }
    }

    _volTick() {
        const s = this.media, r = this.refs.media;
        if (!r || !s.volOn || this.now() < s.volUntil) return;
        s.volOn = false;
        this.cr.set(r.vol, { visible: false }); this.cr.set(r.volText, { visible: false });
    }

    _buildBc() {
        const fr = this._fonts();
        const cr = this.cr, B = this.v.bc, C = B.card;
        const r = { t: { 1: {}, 2: {} } };
        // 0.8.19 (Figma 82:687 pressure, 82:797 consumption): a card like the media one, replacing the circle, same place.
        // 0.15.0: its image (~400 KB of pixels) is sent on the first press (setBc), not at startup
        r.card = null;
        // wheel dots (FS, FD, SS, SD): BAR_FS discs; the car seen from above = an image sent once
        r.dots = this.fixed ? [] : B.dots.map((d) => this._bar(d[0], d[1], 10, 10, 6, [0.6, 0.6, 0.6, 1]));
        // 0.9.1 (public repo): the car outline drawn by us (art.carOutline, as in 0.8.1), not a photo; centered in its place
        const K = B.car, CW = 64, CH = 130;
        r.car = cr.image({ target: 'panel', klass: 'overlay', z: 6, x: K.x + (K.w - CW) / 2, y: K.y + (K.h - CH) / 2, w: CW, h: CH, iw: CW, ih: CH, fps: 1, visible: false });
        cr.pixels(r.car, null, this.art.carOutline ? this.art.carOutline(CW, CH) : Buffer.alloc(CW * CH * 4));
        r.parts = { 1: r.dots.concat([r.car]), 2: [] };
        const grey = [0.6, 0.6, 0.6, 1], white = [1, 1, 1, 1];
        // [screen, key, center x, top y, width, size, color, font, text] - absolute, from Figma
        const TX = [
            [1, 'title', 1213, 275, 220, 22, grey, 'small', this.tr('PRESSURE')],
            [1, 'fl', 1133, 327, 80, 30, white, 'small', ''], [1, 'fr', 1293, 327, 80, 30, white, 'small', ''],
            [1, 'rl', 1133, 438, 80, 30, white, 'small', ''], [1, 'rr', 1293, 438, 80, 30, white, 'small', ''],
            [2, 'title', 1213, 275, 300, 22, grey, 'small', this.tr('CONSUMPTION')],
            [2, 'cons', 1213, 303, 300, 80, white, 'big', ''],
            [2, 'consU', 1213, 388, 300, 24, grey, 'small', this.tr(this.u.consLabel)],
            [2, 'inst', 1145, 445, 130, 30, white, 'small', ''], [2, 'speed', 1281, 445, 130, 30, white, 'small', ''],
            [2, 'instU', 1145, 479, 130, 18, grey, 'small', this.tr('instant')], [2, 'speedU', 1281, 479, 130, 18, grey, 'small', this.tr('avg speed')],
        ];
        if (fr) {
            TX.forEach((e) => {
                const h = this.fonts[e[7]].px(e[5]);
                r.t[e[0]][e[1]] = cr.text({ target: 'panel', klass: 'overlay', z: 7, x: e[2] - e[4] / 2 + C.x - 1051, y: e[3] + C.y - 224, w: e[4], h: h,
                    font: fr[e[7]], size: h, color: e[6], align: 'center', max: 16, text: e[8], visible: false });
            });
        }
        this.refs.bc = r;
        this.bcState = { mode: 0, tyres: [null, null, null, null], target: [null, null, null, null], cons: null, range: null, inst: null, speed: null, shown: {}, ty: '' };
    }

    /**
     * A card's background (rounded rectangle, solid color): an image sent once. C = { x, y, w, h, r, color }.
     * 0.20.0 (Figma 137:4): with a soft shadow (black 70 %, ~30 px, 10 px down) and a 1.5 px dark grey outline, in the
     * same image (no shader): the layer is CARD_PAD larger on each side.
     */
    _cardImage(C, z) {
        const P = CARD_PAD, W = C.w + 2 * P, H = C.h + 2 * P;
        const ref = this.cr.image({ target: 'panel', klass: 'overlay', z: z, x: C.x - P, y: C.y - P, w: W, h: H, iw: W, ih: H, fps: 1, visible: false });
        const Canvas = this.art.Canvas || require('./art').Canvas, cv = new Canvas(W, H);
        cv.clear([0, 0, 0, 0]);
        cardShadow(cv.d, W, H, P, C);
        cv.roundRect(P, P, C.w, C.h, C.r, C.color);
        if (cv.strokeRoundRect) cv.strokeRoundRect(P + 0.75, P + 0.75, C.w - 1.5, C.h - 1.5, C.r, 1.5, [52, 58, 70, 255]);
        this.cr.pixels(ref, null, Buffer.from(cv.d.buffer, cv.d.byteOffset, cv.d.length));
        return ref;
    }

    /**
     * The BC button (0.8.19, 4 presses): 0 the media card (if something is playing), 1 tyre pressure, 2 consumption, 3 nothing.
     */
    setBc(mode) {
        const r = this.refs.bc, b = this.bcState;
        if (!r) return;
        mode = mode === 1 || mode === 2 || mode === 3 || mode === 4 ? mode : 0;
        if (mode === b.mode) return;
        const old = b.mode;
        b.mode = mode;
        if (this.fixed) {
            this.bcCentered = mode === 1 || mode === 2 || mode === 4;
            if (this.bcCentered) this.setRouteCamera(null);
            this.tick(); this._turnAgain(); this._noPhoneVis(); this._tripAlone();
            this.scene.media(this);
        }
        this._mediaVis();
        if (mode === 4 || old === 4) this.setCockpit(this.cockpitView);
        const card = mode === 1 || mode === 2, was = old === 1 || old === 2;
        const items = (m) => Object.keys(r.t[m]).map((k) => r.t[m][k]).concat(r.parts[m]);
        // 0.20.0 (Figma 137:244-137:420): the card fades in when it appears; going away it is hidden at once.
        // 0.20.4: from one card to the other, on the same background, the old contents fade out (BC_OUT_MS) and only
        // then the new ones fade in (BC_IN_MS): no overlap
        if (was) {
            if (card) this._fade(items(old), 0, BC_OUT_MS);
            else items(old).forEach((ref) => this._fadeOff(ref));
        }
        if (card && !r.card) r.card = this._cardImage(this.v.bc.card, 5);
        if (r.card) {
            if (card && !was) this._fade([r.card], 1, BC_IN_MS, 0);
            else if (!card) this._fadeOff(r.card);
        }
        b.shown = {}; b.ty = '';
        this._bcTexts();
        // 0.20.7: when the card itself appears, its contents only after it (the texts came before the background, the
        // user 11.12.2026)
        if (card) this._fade(items(mode), 1, BC_IN_MS, 0, was ? BC_OUT_MS : BC_IN_MS);
    }

    /**
     * 0.20.0: opacity from where it is (or `from`) to `to` in ms, with set() at ~30 Hz (no shader, no animate). To 0:
     * hidden at the end. Without timers (tests) the end value at once. 0.20.4: `delay` ms at `from` first.
     */
    _fade(refs, to, ms, from, delay) {
        const now = this.now();
        refs.forEach((ref) => {
            if (!ref) return;
            const cur = from !== undefined ? from : (this.ops[ref] !== undefined ? this.ops[ref] : (to ? 0 : 1));
            // 0.20.5: with a delay, visible only when its turn comes (on the cluster the opacity may not apply to every
            // layer: the new contents showed over the old ones at once, the user 10.12.2026)
            const wait = to > 0 && delay > 0;
            if (to > 0) this.cr.set(ref, wait ? { visible: false, opacity: cur } : { visible: true, opacity: cur });
            this.ops[ref] = cur;
            this.fades[ref] = { from: cur, to: to, t0: now + (delay || 0), ms: ms, show: wait };
        });
        if (!this.timers) { this.fadeStep(Infinity); return; }
        if (!this.fadeTick) {
            this.fadeTick = setInterval(() => { try { this.fadeStep(); } catch (e) { this.log.warn('fade: ' + e); } }, Car.STEP_MS);
            if (this.fadeTick.unref) this.fadeTick.unref();
        }
    }

    _fadeOff(ref) {
        if (!ref) return;
        delete this.fades[ref];
        this.ops[ref] = 0;
        this.cr.set(ref, { visible: false });
    }

    /** One fade step (the timer; tests call it, Infinity = the end). */
    fadeStep(at) {
        const now = at === undefined ? this.now() : at;
        Object.keys(this.fades).forEach((k) => {
            const f = this.fades[k], ref = Number(k);
            if (now < f.t0) return;
            if (f.show) { f.show = false; this.cr.set(ref, { visible: true }); }
            const u = f.ms > 0 ? Math.min(1, Math.max(0, (now - f.t0) / f.ms)) : 1;
            const op = Math.round((f.from + (f.to - f.from) * u) * 100) / 100;
            if (op !== this.ops[ref]) { this.ops[ref] = op; this.cr.set(ref, { opacity: op }); }
            if (u >= 1) {
                delete this.fades[ref];
                if (f.to <= 0) this.cr.set(ref, { visible: false });
            }
        });
        if (!Object.keys(this.fades).length && this.fadeTick) { clearInterval(this.fadeTick); this.fadeTick = null; }
    }

    /** Pressure (bar) and target, [FS, FD, SS, SD], null = unknown. */
    setTyres(p, target) {
        const b = this.bcState;
        if (!b) return;
        if (p) b.tyres = p.slice(0, 4);
        if (target) b.target = target.slice(0, 4);
        this._bcTexts();
    }

    /** Instant consumption (L.instCons: { n, u } or null), replacing the range in the circle (0.8.5). */
    setInstCons(c) { if (this.bcState) { this.bcState.inst = c; this._bcTexts(); } }

    /** Average speed from the trip computer (km/h, null = unknown). */
    setAvgSpeed(kmh) { if (this.bcState) { this.bcState.speed = kmh; this._bcTexts(); } }

    /** Texts of the circle's current screen; sends only what changed. */
    _bcTexts() {
        if (this.msport) this.scene.trip(this);
        const r = this.refs.bc, b = this.bcState;
        if (!r || !(b.mode === 1 || b.mode === 2)) return;
        const u = this.u, f1 = (x) => U.pressText(x, u), cu = U.cons(b.cons, u);
        const vals = b.mode === 1
            ? { fl: f1(b.tyres[0]), fr: f1(b.tyres[1]), rl: f1(b.tyres[2]), rr: f1(b.tyres[3]) }
            : { cons: cu == null ? '--' : L.fmtCons(cu, null), inst: L.fmtInst(U.inst(b.inst, u)),
                speed: (b.speed == null ? '--' : Math.round(U.speed(b.speed, u))) + ' ' + u.speed };
        Object.keys(vals).forEach((k) => {
            if (b.shown[k] === vals[k] || !r.t[b.mode][k]) return;
            b.shown[k] = vals[k];
            this.cr.setText(r.t[b.mode][k], vals[k]);
        });
        if (b.mode === 1) {
            const ty = L.tyreStates(b.tyres, b.target);
            if (ty.join() !== b.ty) {
                b.ty = ty.join();
                const C = [[0.6, 0.6, 0.6, 1], [0.53, 0.84, 0.52, 1], [1, 0.78, 0, 1], [0.9, 0.25, 0.2, 1]];
                // In Classic the four tyre values carry their own colours. This
                // keeps four layer slots free even after all BC pages were used.
                ty.forEach((k, i) => {
                    if (this.fixed) {
                        const ref = r.t[1][['fl','fr','rl','rr'][i]];
                        if (ref) this.cr.textStyle(ref, { color: C[k] });
                    } else this.cr.uniform(r.dots[i], 'u_color', C[k]);
                });
            }
        }
    }

    _buildTurn() {
        const cr = this.cr, R = this.v.turn, C = this.C;
        const fr = this._fonts();
        if (!fr) return;
        const fonts = this.fonts, refs = {};
        refs.font_big = fr.big; refs.font_small = fr.small;
        const A = C.arrow;
        refs.arrow = cr.effect({ target: 'panel', klass: 'overlay', z: 2, x: R.x + A.x, y: R.y + A.y, w: A.w, h: A.h, fs: S.ARROW_FS, visible: false });
        cr.uniform(refs.arrow, 'u_size', [A.w, A.h]);
        cr.uniform(refs.arrow, 'u_color', [1, 1, 1, 1]);
        refs.texts = {};
        Object.keys(C.texts).forEach((k) => {
            const t = C.texts[k], f = fonts[t.font], h = f.px(t.em);
            refs.texts[k] = cr.text({ target: 'panel', klass: 'overlay', z: 2, x: R.x + t.x, y: R.y + t.y, w: t.w, h: h,
                font: refs['font_' + t.font], size: h, color: t.color, align: 'left', max: 48, text: '', visible: false });
        });
        // arrival time, time and km remaining on a single row at the bottom (C.trip, panel coordinates)
        {
            const P = C.trip, h = fonts[P.font].px(P.em);
            refs.trip = cr.text({ target: 'panel', klass: 'overlay', z: 2, x: P.x, y: P.y, w: P.w, h: h,
                font: refs['font_' + P.font], size: h, color: P.color, align: this.fixed ? 'center' : 'left', max: 48, text: '', visible: false });
        }
        // the row below the card: background, lanes, "then" + small arrow + distance
        const St = C.strip, Th = St.then, y = R.y + St.y, small = fonts.small;
        refs.strip = cr.effect({ target: 'panel', klass: 'overlay', z: 0, x: R.x, y: y, w: R.w, h: St.h, fs: S.CHIP_FS, visible: false });
        cr.uniform(refs.strip, 'u_size', [R.w, St.h]);
        cr.uniform(refs.strip, 'u_bar', [0, 0, 0, 0]);
        cr.uniform(refs.strip, 'u_bg', [1]);
        cr.uniform(refs.strip, 'u_val', [0, 2, 0, 0]);
        cr.uniform(refs.strip, 'u_color', [1, 1, 1, 1]);
        // with 10 px extra on each side, for the "more lanes" dots (lanes centered in the layer)
        refs.lanes = cr.effect({ target: 'panel', klass: 'overlay', z: 2, x: R.x + St.pad - 10, y: y, w: St.cell + 20, h: St.h, fs: S.LANES_FS, visible: false });
        cr.uniform(refs.lanes, 'u_size', [St.cell + 20, St.h]);
        cr.uniform(refs.lanes, 'u_cell', [St.cell, 0.5]);
        refs.thenText = cr.text({ target: 'panel', klass: 'overlay', z: 2, x: R.x, y: y + Th.text.y, w: Th.text.w, h: small.px(Th.text.em),
            font: refs.font_small, size: small.px(Th.text.em), color: [0.54, 0.59, 0.66, 1], align: 'left', max: 8, text: this.tr('then'), visible: false });
        refs.thenArrow = cr.effect({ target: 'panel', klass: 'overlay', z: 2, x: R.x, y: y + Th.arrow.y, w: Th.arrow.w, h: Th.arrow.h, fs: S.ARROW_FS, visible: false });
        cr.uniform(refs.thenArrow, 'u_size', [Th.arrow.w, Th.arrow.h]);
        cr.uniform(refs.thenArrow, 'u_color', [1, 1, 1, 1]);
        refs.thenGap = cr.text({ target: 'panel', klass: 'overlay', z: 2, x: R.x, y: y + Th.gap.y, w: Th.gap.w, h: small.px(Th.gap.em),
            font: refs.font_small, size: small.px(Th.gap.em), color: [0.54, 0.59, 0.66, 1], align: 'left', max: 16, text: '', visible: false });
        this.refs.turn = refs;
        this.turnShown = { visible: false, arrow: '', texts: {}, strip: '', lanes: '', thenArrow: '', gap: '', vis: {} };
        // all start hidden
        [refs.arrow, refs.strip, refs.lanes, refs.thenText, refs.thenArrow, refs.thenGap]
            .concat(Object.keys(refs.texts).map((k) => refs.texts[k])).filter((ref) => ref).forEach((ref) => { this.turnShown.vis[ref] = false; });
    }

    // The renderer reports the state of a layer, not a receipt for each string.
    // These observations never change the card, replay or navigation sources.
    _roadEvent(ref, state) {
        if (ref && ref === this.roadCards.cameraRef && state === 'error') {
            this.setRouteCamera(null);
            this.roadCards.cameraFailed = true;
            return;
        }
        const r = this.refs.turn;
        if (!ref || !r || !this.cr.ready) return;
        if (state === 'error' && (ref === r.texts.road || ref === r.font_small)) this.roadLayer = 'refused';
        else if (ref === r.texts.road && this.turnShown.visible && this.roadLayer !== 'refused')
            this.roadLayer = state === 'shown' ? 'shown' : 'waiting';
    }

    /** Fixed status for local diagnostics. No road or maneuver data leaves the scene. */
    roadLayerStatus() {
        const r = this.refs.turn, sh = this.turnShown;
        if (!r || !r.texts.road || this.roadLayer === 'refused') return 'refused';
        if (!sh.visible || !sh.texts.road) return 'hidden';
        return this.roadLayer || 'waiting';
    }

    /** Shows / hides a card layer, only on change. */
    _vis(ref, on) {
        if (!ref) return;
        const v = this.turnShown.vis;
        if (v[ref] === on) return;
        v[ref] = on;
        this.cr.set(ref, { visible: on });
    }

    /**
     * The row under the card for n lanes (0: none) and "then" (yes / no): its width and where the lanes and the "then"
     * group go. Sent only when the shape changes (rarely: a different lane count, "then" appears / disappears).
     */
    _strip(card) {
        const r = this.refs.turn, sh = this.turnShown, R = this.v.turn, St = this.C.strip, Th = St.then;
        const n = card && card.lanes ? card.lanes.n : 0, then = !!(card && card.then), on = !!card && (n > 0 || then);
        this._vis(r.strip, on);
        this._vis(r.lanes, on && n > 0);
        [r.thenText, r.thenArrow, r.thenGap].forEach((ref) => this._vis(ref, on && then));
        if (!on) return;
        const lw = n * St.cell, tx = St.pad + (n ? lw + St.pad : 0);
        const w = Math.min(St.maxW || R.w, then ? tx + Th.gap.dx + Th.gap.w : tx);
        // centered under the card (the center moves with the text width), never left of the card's edge: many lanes
        // and a "then" are wider than the card, and centered they went off the panel on the left
        const x0 = Math.max(R.x, Math.round(this._turnCx(card) - w / 2));
        const key = n + '|' + then + '|' + x0;
        if (key !== sh.strip) {
            sh.strip = key;
            this.cr.set(r.strip, { x: x0, w: w });
            this.cr.uniform(r.strip, 'u_size', [w, St.h]);
            if (n) {
                this.cr.set(r.lanes, { x: x0 + St.pad - 10, w: lw + 20 });
                this.cr.uniform(r.lanes, 'u_size', [lw + 20, St.h]);
            }
            this.cr.set(r.thenText, { x: x0 + tx });
            this.cr.set(r.thenArrow, { x: x0 + tx + Th.arrow.dx });
            this.cr.set(r.thenGap, { x: x0 + tx + Th.gap.dx });
        }
        if (n) {
            const Ls = card.lanes, lk = Ls.codes.join(',') + '|' + Ls.solid + '|' + Ls.cutL + Ls.cutR;
            if (lk !== sh.lanes) {
                sh.lanes = lk;
                this.cr.uniform(r.lanes, 'u_l0', Ls.codes.slice(0, 4));
                this.cr.uniform(r.lanes, 'u_l1', Ls.codes.slice(4, 8));
                this.cr.uniform(r.lanes, 'u_meta', [Ls.n, Ls.solid, Ls.cutL ? 1 : 0, Ls.cutR ? 1 : 0]);
            }
        }
        if (then) {
            const a = card.then.arrow, ak = [a.mode, a.angle, a.side].join(',');
            if (ak !== sh.thenArrow) { sh.thenArrow = ak; this.cr.uniform(r.thenArrow, 'u_arrow', [a.mode, a.angle, a.side, 0]); }
            if (card.then.gap !== sh.gap) { sh.gap = card.then.gap; this.cr.setText(r.thenGap, card.then.gap); }
        }
    }

    /**
     * The next maneuver (nav.js view().show, null = nothing to show) and the destination (turn.destinationOf), at ~1-2 Hz.
     * Sends only what changed: visibility, the arrow (one uniform), the strings.
     */
    setTurn(m, dest) {
        const r = this.refs.turn;
        if (!r) return null;
        const C = this.C, small = this.fonts.small;
        this.lastTurn = this.fixed && (this.phone === false || this.ready === false) ? null : [m, dest];
        const hidden = this.carSt || this.cardOff || this.quarantine || this.bcCentered ||
            (this.fixed && (this.phone === false || this.ready === false));
        const card = hidden ? null : T.cardView(m, dest, this.now(), (s) => small.width(s, C.texts.road.em), C.texts.road.w);
        const row = card || (hidden ? null : T.arrivalRow(dest, this.now()));
        const sh = this.turnShown, vis = !!card;
        const tl = row ? ['eta', 'left', 'km'].map((k) => row[k]).filter(Boolean).join('   ') : '';
        if (!!sh.etaShade !== !!tl) {
            sh.etaShade = !!tl;
            this._mapOptions(this.refs.bg, !!tl);
        }
        sh.visible = vis;
        if (!vis && this.roadLayer !== 'refused') this.roadLayer = 'waiting';
        if (row && sh.trip !== tl) { sh.trip = tl; this.cr.setText(r.trip, tl); }
        this.tripVis = !!tl;
        this._vis(r.trip, this.tripVis);
        [r.arrow].concat(Object.keys(r.texts).map((k) => r.texts[k])).forEach((ref) => this._vis(ref, vis));
        this._vis(this.refs.shade, vis);   // 0.8.15: shade only under the card
        this.cardVis = !!vis; this._noPhoneVis();   // 0.8.17: the no-CarPlay text does not sit under the card
        this._strip(card);
        if (!card) return row;
        const a = card.arrow, ak = [a.mode, a.angle, a.side].join(',');
        if (ak !== sh.arrow) { sh.arrow = ak; this.cr.uniform(r.arrow, 'u_arrow', [a.mode, a.angle, a.side, 0]); }
        Object.keys(r.texts).forEach((k) => {
            if (sh.texts[k] === card[k]) return;
            sh.texts[k] = card[k];
            const accepted = this.cr.setText(r.texts[k], card[k]);
            if (k === 'road' && accepted === false) this.roadLayer = 'refused';
        });
        this._center(card);
        return card;
    }

    /* The card's rows (arrow + distance / street; the lanes under them) centered on each other, by text width; the block
     * starts at R.x. Sends only the changed positions. */
    _turnCx(card) {
        const R = this.v.turn, C = this.C, T = C.texts;
        if (!card || this.fixed) return R.x + R.w / 2;
        const wd = (k) => (card[k] ? this.fonts[T[k].font].width(card[k], T[k].em) : 0);
        const w1 = T.dist.x + Math.max(wd('dist'), wd('road'));
        const row = ['eta', 'left', 'km'].filter((k) => card[k] && T[k]);
        const w2 = row.reduce((a, k) => a + wd(k), 0) + 28 * Math.max(0, row.length - 1);
        return R.x + Math.max(w1, w2) / 2;
    }

    _center(card) {
        const r = this.refs.turn, C = this.C, T = C.texts;
        const wd = (k) => (card[k] ? this.fonts[T[k].font].width(card[k], T[k].em) : 0);
        const gap1 = T.dist.x - C.arrow.w, textW = Math.max(wd('dist'), wd('road'));
        const cx = this._turnCx(card);
        const x1 = Math.round(cx - (C.arrow.w + gap1 + textW) / 2);
        const pos = { arrow: x1, dist: x1 + C.arrow.w + gap1, road: x1 + C.arrow.w + gap1 + (T.road.x - T.dist.x) };
        const row = ['eta', 'left', 'km'].filter((k) => card[k] && T[k]), G = 28;
        const w2 = row.reduce((a, k) => a + wd(k), 0) + G * Math.max(0, row.length - 1);
        let x2 = Math.round(cx - w2 / 2);
        row.forEach((k) => { pos[k] = x2; x2 += Math.round(wd(k)) + G; });
        const sh = this.turnShown.xs || (this.turnShown.xs = {});
        Object.keys(pos).forEach((k) => {
            if (sh[k] === pos[k]) return;
            sh[k] = pos[k];
            this.cr.set(k === 'arrow' ? r.arrow : r.texts[k], { x: pos[k] });
        });
    }

    // A native-sized feed can end before the fixed diagonal, especially after panning.
    _mapOptions(bg, eta) {
        if (this.fixed) {
            if (this.fadeTop === undefined) {
                this.fadeTop = 0;
                this.cr.uniform(bg, 'u_gap', [0, 0]);
                this.cr.uniform(bg, 'u_opt', [0, 0, 0, 0]);
            }
            return;
        }
        const m = this.mapHost, right = Math.min(L.MAP_RIGHT, m.x + m.w);
        const top = m.y, bottom = L.PANEL.h - m.y - m.h;
        if (top !== this.fadeTop || bottom !== this.fadeBottom) {
            this.fadeTop = top; this.fadeBottom = bottom;
            this.cr.uniform(bg, 'u_gap', [top, bottom]);
        }
        if (right === this.fadeRight && eta === this.etaShade) return;
        this.fadeRight = right; this.etaShade = eta;
        this.cr.uniform(bg, 'u_opt', [0, 0, eta ? 1 : 0, right]);
    }

    /** Move only the video. The service keeps ownership on a placement change
     * and may not repeat 'hosting' until that ownership actually changes. */
    setMapPosition(value) {
        if (this.fixed) return;
        const next = L.mapPosition(this.mapSize, value), p = this.v.mapPosition;
        if (p.x === next.x && p.y === next.y) return;
        this.v.mapPosition = next;
        this.mapHost = L.hostOpts(this.v);
        this._mapOptions(this.refs.bg, !!this.etaShade);
        this.tick();
        if (!this.cr.host('panel', this.mapHost)) { this.placement = null; this.tick(); }
    }

    // Routing comes from the session, independent of individual manoeuvres,
    // a temporarily hidden instruction, BC pages and gaps between ETA updates.
    setRouting(active) {
        if (this.f90Navigation !== 'auto' || this.videoPanel === !!active) return;
        this.videoPanel = !!active;
        this.placement = null;
        this.hosting = null;
        this.tick();
        if (this.videoPanel) this.cr.host('panel', this.mapHost);
        else this.cr.unhost('map');
    }

    _onHost(target, ev) {
        if (!this.videoPanel || target !== 'map') return;
        this.placement = ev.into === 'panel' && ev.shown === 1 ? ev : null;
        this.tick();
    }

    // A quick move followed by reset can leave the last confirmed rectangle
    // unchanged. The service need not announce that same rectangle twice.
    get mapIn() {
        const m = this.mapHost, ev = this.placement;
        return !!ev && ev.x === m.x && ev.y === m.y && ev.w === m.w && ev.h === m.h;
    }

    /** A placement can outlive the stream. Never leave an unprotected hole while the host changes. */
    tick() {
        const want = this.videoPanel && !this.bcCentered && !this.carSt && this.phone !== false && this.ready !== false && !this.quarantine &&
            this.backingShown && this.mapIn && !!this.hosting && this.hosting.state === 'live';
        if (want !== this.open) {
            this.open = want;
            this._shape();
            this.emit('window', want);
        }
        if (this.pending) this._flush(true);
        this._clock();
        this._volTick();
        this._mediaVis();
    }


    _shape() {
        const m = this.v.map;
        this.cr.uniform(this.refs.bg, 'u_shape', [m.r, m.vig, L.stripY(this.v), this.open ? 1 : 0]);
        if (this.msport) this.scene.trip(this);
    }

    /**
     * The numeric readouts use MAX_HZ. Classic moves the hand independently
     * on each actual RPM sample, never on a speed event carrying cached RPM.
     */
    setValues(speed, rpm, speedOnly, cachedSpeed) {
        if (this.fixed && !speedOnly) this.scene.setRpm(this, rpm);
        const queued = this.pending && !this.pending.speedDone;
        this.pending = { speed: U.speed(speed, this.u), rpm: rpm, speedDone: !!cachedSpeed && !queued };
        this._flush(true);
    }

    setPower(nm, hp) {
        if (this.id8 !== 'id8sport' || !this.sport) return;
        const hide = this.quarantine || this.ready === false;
        this.scene.power(this, hide ? null : nm, hide ? null : hp);
    }

    setGear(text) {
        if (this.msport) this.scene.gear(this, this.quarantine || this.ready === false ? null : text);
    }

    clearRpm() {
        if (this.fixed) this.scene.setRpm(this, null);
    }

    _flush(timed) {
        const p = this.pending, now = this.now();
        if (this.fixed) {
            if (this.quarantine || !Number.isFinite(p.speed) || p.speed < 0) p.speed = null;
            if (this.quarantine || !Number.isFinite(p.rpm) || p.rpm < 0) p.rpm = null;
        }
        // An RPM packet repeats the last road speed. It should not restart
        // the speed limiter and delay the next digit by another 100 ms.
        if (!p.speedDone && (!timed || now - this.lastSpeedSend >= 1000 / MAX_HZ)) {
            this.lastSpeedSend = now;
            if (this.classic || this.id8) this.scene.update(this, 'speed', p.speed);
            this._gauge('speed', p.speed);
            p.speedDone = true;
        }
        if (!p.rpmDone && (!timed || now - this.lastSend >= 1000 / MAX_HZ)) {
            this.lastSend = now;
            this._gauge('rpm', p.rpm);
            p.rpmDone = true;
        }
        if (p.speedDone && p.rpmDone) this.pending = null;
    }

    /** What gauge k shows for the value: { txt, frac, known }. */
    _view(k, value) {
        const g = this.v.gauges[k];
        const known = value != null && value >= 0;
        // the displayed step (whole km/h, 100 rpm), so the bar doesn't move without the number changing
        const q = !known ? 0 : k === 'speed' ? Math.round(value) : Math.round(value / 100) * 100;
        return { txt: k === 'speed' ? L.fmtSpeed(value) : L.fmtRpm(value), frac: Math.max(0, Math.min(1, q / g.max)), known: known };
    }

    _gauge(k, value) {
        const g = this.v.gauges[k], r = this.refs[k];
        if (!g) return false;
        const w = this._view(k, value), key = w.txt;
        if (this.shown[k] === key) return false;
        this.shown[k] = key;
        const red = g.red == null ? 2 : g.red / g.max;
        if (k === 'rpm') this._rpmBar(w, red);
        // 0.8.31: with no value, "Let's Go" replaces the digits and the label
        const idle = !!r.idle && !w.known;
        if (r.idle && this.idleShown !== idle) {
            this.idleShown = idle;
            this.cr.set(r.idle, { visible: idle });
            r.labels.forEach((lb) => this.cr.set(lb, { visible: !idle }));
        }
        if (r.num) this._text(r.num, idle ? '' : w.txt, g.num.align);
        return true;
    }

    _text(ref, txt, align) {
        const e = S.encode(txt);
        this.cr.uniform(ref, 'u_text', e.text);
        this.cr.uniform(ref, 'u_fmt', [e.len, align == null ? 0.5 : align, this.atlas.aspect]);
    }

    /**
     * 0.22.0: a traffic sign (signs.js key) shown left of the speed: it blinks (Sg.BLINK_MS), stays on (Sg.HOLD_MS), then
     * goes away by itself. Its picture (sign_img.js) is sent the first time that sign shows. A new one replaces it.
     */
    showSign(key) {
        const imgs = this.signImgs || (this.signImgs = require('./sign_img'));
        const ban = key === 'no_passing';
        const im = ban ? { w: 2 * SIGN.w, h: 2 * SIGN.h } : imgs[key];
        if (!im) return;
        if (!this.refs.signs) this.refs.signs = {};
        const pos = this.fixed ? this.scene.sign : SIGN;
        // Reuse the two image sizes in Classic even over a long journey.
        const slot = ban ? 'signBan' : 'signRoad';
        let ref = this.fixed ? this.refs[slot] : this.refs.signs[key];
        if (!ref) {
            const opt = { target: 'panel', klass: 'overlay', z: 6, x: pos.x, y: pos.y, w: pos.w, h: pos.h,
                iw: im.w, ih: im.h, fps: this.fixed ? 5 : 1, visible: false };
            if (ban || this.fixed) opt.sampling = 'bilinear';
            ref = this.cr.image(opt);
            if (!ref) return;
            if (this.fixed) this.refs[slot] = ref;
        }
        if (this.refs.signs[key] !== ref || (this.fixed && this[slot] !== key)) {
            const data = ban ? CockpitArt.noPassSign(im.w) : require('zlib').inflateSync(Buffer.from(im.d, 'base64'));
            if (!this.cr.pixels(ref, null, data)) return;
            this.refs.signs[key] = ref;
            if (this.fixed) this[slot] = key;
        }
        if (this.sign && this.sign.key !== key && this.sign.lit) this.cr.set(this.refs.signs[this.sign.key], { visible: false });
        if (this.refs.cockpit) this._cockpitLayer('ban', null);
        this.sign = { key: key, t0: this.now(), lit: this.sign && this.sign.key === key ? this.sign.lit : false };
        this.signStep();
        if (this.timers && !this.signTick) {
            this.signTick = setInterval(() => { try { this.signStep(); } catch (e) { this.log.warn('sign: ' + e); } }, 100);
            if (this.signTick.unref) this.signTick.unref();
        }
    }

    /** Keep the speed limit separate from hazard warnings and the LIM setpoint. */
    setCameraLimit(value, source) {
        const fromBMW = source === 'sli' || source === 'dass';
        const n = this.u.speed === 'km/h' && !this.quarantine && Number.isInteger(value) &&
            value >= (fromBMW ? 5 : 20) && value <= 150 ? value : null;
        if (n === (this.cameraLimit || null) && (!n || this.limitSource === source)) return;
        let ref = this.refs.cameraLimit;
        if (ref) this.cr.set(ref, { visible: false });
        this.cameraLimit = null;
        if (!n) return;
        const pos = this.msport ? this.scene.limits[fromBMW ? 'bmw' : 'camera'] : null;
        if (!ref) {
            ref = this.cr.image({ target: 'panel', klass: 'overlay', z: 6, x: pos ? pos.x : this.fixed ? 1133 : 1458, y: pos ? pos.y : this.fixed ? 350 : 148,
                w: this.fixed ? 76 : 120, h: this.fixed ? 82 : 130, iw: 240, ih: 260, sampling: 'bilinear', visible: false });
            if (!ref) return;
            this.refs.cameraLimit = ref;
        }
        if (!this.cr.pixels(ref, null, this.art.cameraSign(n, this.lang === 'ru', source))) return;
        // The same layer is reused when the source changes, even for equal numbers.
        this.cr.set(ref, pos ? { visible: true, x: pos.x, y: pos.y } : { visible: true });
        this.limitSource = source;
        this.cameraLimit = n;
    }

    /** One step of the sign (the timer, every 100 ms; tests call it). */
    signStep(at) {
        const s = this.sign;
        if (!s) return;
        const lit = Sg.litAt(s.t0, at === undefined ? this.now() : at);
        if (!!lit !== s.lit) { s.lit = !!lit; this.cr.set(this.refs.signs[s.key], { visible: s.lit }); }
        if (lit === null) {
            this.sign = null;
            if (this.signTick) { clearInterval(this.signTick); this.signTick = null; }
        }
    }

    stop() {
        if (this.fixed) this.scene.stopRpm(this);
        if (this.signTick) { clearInterval(this.signTick); this.signTick = null; }
        this._carTimer(false);
        if (this.fadeTick) { clearInterval(this.fadeTick); this.fadeTick = null; }
        this.cr.cutout('panel', null, 2);
        if (this.videoPanel) this.cr.unhost('map');
        this.cr.close();
    }
}

module.exports = { Theme, MAX_HZ };
