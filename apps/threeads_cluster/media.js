'use strict';
/**
 * Now playing (0.8.18): the card with cover art, title, time and progress (Figma 82:376), plus the volume.
 *
 * From the car (av_semnale 0.6-0.7.2, 09.12.2026):
 *   de.bmw.infotainment.hmi.hmimediastate.HmiMediaState, instance HMI_CID (the central display):
 *     mainMenuMetadata { firstLineText, secondLineText, thirdLineText }: music "Artist - Song" / "Song" + the artist,
 *       radio "90.8 MHz" + "MAGIC FM BUCUREST"; no source: "Media/Radio" + "Niciun dispozitiv" ("No device")
 *     playerMetadata { uiType: TWO_LINES (music) / THREE_ROWS_TEXT (radio) / UNDEFINED (nothing), ... }
 *     trackProgress { elapsed, total (seconds), hasProgress }
 *     coverArt: comes empty; the cover is the file /var/cache/mediaramdisk/covers/cover_<source>_<n>.jpg (latest only)
 *   org.genivi.am.commandinterface.CommandControl instance 1, the volumeChanged event { sinkID, volume }
 */
const COVERS = '/var/cache/mediaramdisk/covers';
const T = require('./turn');

const str = (o, k) => (o && typeof o[k] === 'string' ? o[k] : '');
const isCode = (v, name, n) => v === name || v === n || v === String(n);
const noDevice = v => /^(?:niciun dispozitiv|no device|нет (?:подключ[её]нн(?:ого|ых) )?устройства?|устройство не подключено)$/i.test(T.clean(str(v, 'secondLineText')));
const stopped = v => v && isCode(v.uiType, 'UNDEFINED', 0);

function menuMeta(menu, player) {
    const first = T.clean(str(menu, 'firstLineText')), second = T.clean(str(menu, 'secondLineText'));
    const radio = isCode(player && player.uiType, 'THREE_ROWS_TEXT', 2) || /\b\d+([.,]\d+)?\s*(MHz|kHz)\b/i.test(first);
    // 0.8.25: on radio the station name is the first line that isn't just the frequency (Guerilla: "94.8 MHz" on the second,
    // the name on the third); with no name, the frequency
    const third = T.clean(str(menu, 'thirdLineText')), FQ = /^\D{0,20}\d+([.,]\d+)?\s*(MHz|kHz)\s*$/i;
    const station = [second, third].filter((x) => x && !FQ.test(x))[0];
    const title = radio ? (station || second || first) : first;
    const none = !title || stopped(player) || noDevice(menu);
    // 0.8.21: the frequency ("90.8" + "MHz"), for the radio card without a logo
    const fm = radio ? /(\d+(?:[.,]\d+)?)\s*(MHz|kHz)/i.exec(first) : null;
    // 0.8.30: song and artist separately (Figma 112:2): "Artist - Song" + the artist on the second line, song + artist,
    // or just "Artist - Song" (split at the first " - "); otherwise just the title (shows: "S18 E11 | ...")
    let song = title, artist = '';
    if (!radio && !none) {
        const dash = first.indexOf(' - ');
        if (second && first.indexOf(second + ' - ') === 0) { artist = second; song = first.slice(second.length + 3); }
        else if (second && second !== first) { artist = second; song = first; }
        else if (dash > 0) { artist = first.slice(0, dash); song = first.slice(dash + 3); }
    }
    return { song: none ? '' : song.trim(), artist: artist.trim(), show: !none, title: none ? '' : title, radio: radio, freq: fm ? fm[1].replace(',', '.') : '', unit: fm ? (fm[2].toLowerCase() === 'khz' ? 'kHz' : 'MHz') : '' };
}

// G05 HmiMediaStateTypes.MetadataItemType labels each row separately.
// Only TITLE is evidence of a song. ARTIST and ALBUM can also arrive alone.
function playerMeta(p) {
    if (!p || !isCode(p.uiType, 'TWO_LINES', 1)) return null;
    let song = '', artist = '';
    for (const row of ['firstLine', 'secondLine']) {
        const type = p[row + 'Type'], text = T.clean(str(p, row + 'Text'));
        if (isCode(type, 'TITLE', 3) && text) song = text;
        if (isCode(type, 'ARTIST', 1) && text) artist = text;
    }
    if (!song) return null;
    return { song, artist: song === artist ? '' : artist, show: true, title: song, radio: false, freq: '', unit: '' };
}

// Keep Int64 IDs represented as strings exact. An unspecified ID cannot
// establish that a cached row still belongs to the active track.
function id(v) {
    if (Number.isSafeInteger(v)) v = String(v);
    return typeof v === 'string' && /^-?[1-9]\d*$/.test(v) && v !== '-1' ? v : '';
}
function sameTrack(a, b) {
    return !!(a && b && id(a.menuEntry) && id(a.trackId) &&
        id(a.menuEntry) === id(b.menuEntry) && id(a.trackId) === id(b.trackId));
}

const placeholder = title => /^(?:Apple\s+)?CarPlay$/i.test(title || '');

function select(menu, player) {
    const m = menuMeta(menu, player);
    // Keep station preset keys. A tagged title can also correct an
    // artist-only menu line when the two packets belong to one track.
    const p = !m.radio && !noDevice(menu) && playerMeta(player);
    if (p && (!m.show || m.title === p.artist || (placeholder(m.title) && sameTrack(menu, player)))) return { value: p, source: 'player' };
    return { value: m, source: m.show ? 'menu' : 'none' };
}

/** Reconcile the two front HMI fields, which are notified separately.
 * Store at most one pair for a proven common track. A disconnect drops both
 * fields so the previous title cannot reappear when the source comes back.
 */
function createMetadata() {
    let current = menuMeta(null, null);
    const state = { menu: null, player: null, source: 'none', update };
    function update(key, value) {
        if (key !== 'menu' && key !== 'player') return current;
        if (value && value.sink !== undefined && !isCode(value.sink, 'FRONT', 0)) return current;
        if (!value || stopped(value) || (key === 'menu' && noDevice(value))) {
            state.menu = state.player = null;
        } else {
            const other = key === 'menu' ? 'player' : 'menu';
            // HMI_CID can send the layout with empty strings and zero
            // identifiers after the menu. It carries no track change. Keep
            // the front menu, never a cached player, or an identified change.
            const compatible = field => {
                const x = value[field], y = state.menu && state.menu[field];
                if (x === undefined || x === 0 || x === '0') return true;
                return field === 'menuEntry' && id(x) && id(x) === id(y);
            };
            const layoutOnly = key === 'player' && state.source === 'menu' &&
                compatible('menuEntry') && compatible('trackId') &&
                [value.firstLineText, value.secondLineText, value.threeRowText].every(x =>
                    x === undefined || (typeof x === 'string' && !T.clean(x))) &&
                (current.radio ? isCode(value.uiType, 'THREE_ROWS_TEXT', 2) : isCode(value.uiType, 'TWO_LINES', 1));
            if (!layoutOnly && !sameTrack(value, state[other])) state[other] = null;
            state[key] = value;
            // Some sources reuse the same IDs. Conflicting titles invalidate
            // the older packet even if the newer title is later cleared.
            if (state.menu && state.player) {
                const p = playerMeta(state.player), m = menuMeta(state.menu, null);
                if (p && m.show && (m.radio || (!placeholder(m.title) && m.title !== p.artist && m.title !== p.song && m.song !== p.song))) {
                    state[other] = null;
                }
            }
        }
        const selected = select(state.menu, state.player);
        current = selected.value;
        state.source = selected.source;
        return current;
    }
    return state;
}

/** Decode a snapshot when both fields are supplied at once. */
function metaOf(menu, player) {
    return select(menu, player).value;
}

// Shared by the original Threeads card and the M Sport strip. In particular,
// a radio station doesn't have a second artist line and needs no cover.
function displayText(m) {
    const radio = !!(m && m.radio);
    return { show: !!(m && m.show && m.title), radio,
        song: (m && m.song) || (m && m.title) || '', artist: radio ? '' : ((m && m.artist) || '') };
}

/** trackProgress -> { elapsed, total } in seconds (null if there's no progress). */
function progressOf(v) {
    if (!v || typeof v !== 'object' || v.hasProgress === false) return null;
    const e = Number(v.elapsed), t = Number(v.total);
    if (!isFinite(e) || !isFinite(t) || t <= 0) return null;
    return { elapsed: Math.max(0, Math.min(e, t)), total: t };
}

/** 125 -> "2:05", 3725 -> "1:02:05". */
function fmtTime(s) {
    s = Math.max(0, Math.floor(Number(s) || 0));
    const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60;
    const pad = (n) => (n < 10 ? '0' : '') + n;
    return h ? h + ':' + pad(m) + ':' + pad(x) : m + ':' + pad(x);
}

/**
 * The title on at most two lines of width maxW (width(str) = width in pixels): broken between words; whatever
 * doesn't fit on the second line ends with "...". A word too long for one line is cut too.
 */
function wrap2(s, maxW, width) {
    s = String(s || '').replace(/\s+/g, ' ').trim();
    if (!s) return ['', ''];
    if (width(s) <= maxW) return [s, ''];
    const words = s.split(' ');
    let line = '';
    let i = 0;
    for (; i < words.length; i++) {
        const t = line ? line + ' ' + words[i] : words[i];
        if (width(t) > maxW) break;
        line = t;
    }
    if (!line) return [T.fit(words[0], maxW, width), T.fit(words.slice(1).join(' '), maxW, width)];
    return [line, T.fit(words.slice(i).join(' '), maxW, width)];
}

/** The volume from volumeChanged: the number (sinkID 1 only, the front speakers) or null. */
function volumeOf(v) {
    if (!v || typeof v !== 'object') return null;
    if (v.sinkID !== undefined && Number(v.sinkID) !== 1) return null;
    const n = Number(v.volume);
    return isFinite(n) ? Math.round(n) : null;
}

/** The newest jpg (any: any file) in the covers folder: { path, mtime, size } or null. fsMod = require('fs') (or a fake one). */
/**
 * 0.8.25: files in /var/cache/mediaramdisk (up to 2 levels, excluding covers/) newer than since: looking for where
 * iDrive puts the radio station image (shown on the CID, never lands in covers/). [{ path, mtime, size }], newest first.
 */
function newFiles(fsMod, root, since, depth) {
    const out = [];
    (function walk(dir, d) {
        let names;
        try { names = fsMod.readdirSync(dir); } catch (e) { return; }
        names.forEach((n) => {
            const p = dir + '/' + n;
            if (p === COVERS) return;
            try {
                const st = fsMod.statSync(p), t = st.mtime instanceof Date ? st.mtime.getTime() : Number(st.mtimeMs || st.mtime);
                if (st.isDirectory()) { if (d > 0) walk(p, d - 1); } else if (t >= since) out.push({ path: p, mtime: t, size: st.size });
            } catch (e) { /* deleted meanwhile */ }
        });
    })(root, depth == null ? 2 : depth);
    return out.sort((a, b) => b.mtime - a.mtime);
}

function newestCover(fsMod, dir, any) {
    dir = dir || COVERS;
    let names;
    try { names = fsMod.readdirSync(dir); } catch (e) { return null; }
    let best = null;
    names.forEach((n) => {
        if (!any && !/\.(jpe?g|png)$/i.test(n)) return;
        try {
            const st = fsMod.statSync(dir + '/' + n);
            const t = st.mtime instanceof Date ? st.mtime.getTime() : Number(st.mtimeMs || st.mtime);
            if (!best || t > best.mtime) best = { path: dir + '/' + n, mtime: t, size: st.size };
        } catch (e) { /* deleted meanwhile */ }
    });
    return best;
}

/**
 * The cover for the card: w x h, rounded corners (radius r) transparent. img = jpeg.decode(...).
 */
function coverPixels(img, w, h, r, scaleCrop, bg) {
    let px;
    const a = img.width / img.height, t = w / h;
    if (!bg || Math.abs(a / t - 1) < 0.15) px = scaleCrop(img, w, h);
    else {
        // 0.8.21: other aspect ratios (a station logo, usually square): fitted whole, centred, on the bg colour
        const fw = a > t ? w : Math.max(1, Math.round(h * a)), fh = a > t ? Math.max(1, Math.round(w / a)) : h;
        const inner = scaleCrop(img, fw, fh), ox = Math.floor((w - fw) / 2), oy = Math.floor((h - fh) / 2);
        px = Buffer.alloc(w * h * 4);
        for (let i = 0; i < w * h; i++) { px[i * 4] = bg[0]; px[i * 4 + 1] = bg[1]; px[i * 4 + 2] = bg[2]; px[i * 4 + 3] = 255; }
        for (let y = 0; y < fh; y++) inner.copy(px, ((oy + y) * w + ox) * 4, y * fw * 4, (y + 1) * fw * 4);
    }
    roundCorners(px, w, h, r);
    return px;
}

function roundCorners(px, w, h, r) {
    if (!r) return px;
    for (let y = 0; y < r; y++) {
        for (let x = 0; x < r; x++) {
            const dx = r - x - 0.5, dy = r - y - 0.5, d = Math.sqrt(dx * dx + dy * dy);
            const a = Math.max(0, Math.min(1, r - d + 0.5));
            if (a >= 1) continue;
            [[x, y], [w - 1 - x, y], [x, h - 1 - y], [w - 1 - x, h - 1 - y]].forEach((p) => {
                const o = (p[1] * w + p[0]) * 4 + 3;
                px[o] = Math.round(px[o] * a);
            });
        }
    }
    return px;
}

/**
 * The right-hand background: the cover heavily blurred on the black panel, from the M stripes towards the speed, where
 * it turns black (transparency: the black panel is underneath). A small image (iw x ih) stretched to B.w x B.h at B.x, B.y.
 * B = { x, y, w, h, iw, ih, fadeFrom (x where fading starts; default just after the stripes), fadeTo (x from which only
 * floor remains), floor (0 = black), bottom (where it fades downward), dim, alpha, grid ([w, h] the cover is reduced to;
 * default [6, 5] = heavily blurred), soft (how many 3x3 smoothing passes at the reduced resolution) }.
 * edgeX(y) = the right edge of the stripes at height y (layout.slantX).
 */
function blurBg(img, B, edgeX, scaleCrop) {
    // blur: the cover reduced to a few pixels, then scaled up smoothly (bilinear) onto the background image
    const g = B.grid || [6, 5], sw = g[0], sh = g[1], small = scaleCrop(img, sw, sh);
    // 0.8.24: 3x3 smoothing at the reduced resolution (removes the steps of the bilinear upscale)
    for (let n = 0; n < (B.soft || 0); n++) {
        const src = Buffer.from(small);
        for (let y = 0; y < sh; y++) {
            for (let x = 0; x < sw; x++) {
                for (let k = 0; k < 3; k++) {
                    let s = 0, c = 0;
                    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
                        const yy = y + dy, xx = x + dx;
                        if (yy < 0 || yy >= sh || xx < 0 || xx >= sw) continue;
                        const wgt = (dx ? 1 : 2) * (dy ? 1 : 2); s += src[(yy * sw + xx) * 4 + k] * wgt; c += wgt;
                    }
                    small[(y * sw + x) * 4 + k] = Math.round(s / c);
                }
            }
        }
    }
    const out = Buffer.alloc(B.iw * B.ih * 4);
    const fx = B.w / B.iw, fy = B.h / B.ih;
    const smooth = (a, b, t) => { const u = Math.max(0, Math.min(1, (t - a) / (b - a))); return u * u * (3 - 2 * u); };
    for (let j = 0; j < B.ih; j++) {
        const Y = B.y + (j + 0.5) * fy;
        const edge = edgeX(Y);
        const sy = Math.max(0, Math.min(sh - 1, (j + 0.5) / B.ih * sh - 0.5));
        const y0 = Math.floor(sy), y1 = Math.min(y0 + 1, sh - 1), ay = sy - y0;
        const down = 1 - smooth(B.bottom, B.y + B.h, Y);
        for (let i = 0; i < B.iw; i++) {
            const X = B.x + (i + 0.5) * fx;
            const sx = Math.max(0, Math.min(sw - 1, (i + 0.5) / B.iw * sw - 0.5));
            const x0 = Math.floor(sx), x1 = Math.min(x0 + 1, sw - 1), ax = sx - x0;
            const o = (j * B.iw + i) * 4;
            for (let k = 0; k < 3; k++) {
                const p = (yy, xx) => small[(yy * sw + xx) * 4 + k];
                const v = (p(y0, x0) * (1 - ax) + p(y0, x1) * ax) * (1 - ay) + (p(y1, x0) * (1 - ax) + p(y1, x1) * ax) * ay;
                out[o + k] = Math.round(v * B.dim);
            }
            // fades in smoothly after the stripes (no hard edge over the red), fades out towards the speed and downward
            // 0.8.22: fadeFrom (absolute) and floor = how much remains after fadeTo (the cover shows behind the speed too)
            const f0 = B.fadeFrom != null ? B.fadeFrom : edge + 10, fl = B.floor || 0;
            const a = smooth(edge - 4, edge + 26, X) * (1 - (1 - fl) * smooth(f0, B.fadeTo, X)) * down;
            out[o + 3] = Math.round(255 * B.alpha * a);
        }
    }
    return out;
}

/**
 * 0.8.21: a small image (w x h) with a linear gradient, for the radio background without a logo (Figma 94:2).
 * G = { w, h, kx, ky, stops: [[position 0..1, [r, g, b]], ...], win: [x0, y0, x1, y1] }; position = min(1, kx * x + ky * y),
 * x and y in 0..1 over the Figma gradient rectangle; win = the part of it the image covers (default: all).
 */
function gradientImg(G) {
    const data = Buffer.alloc(G.w * G.h * 4), st = G.stops, W = G.win || [0, 0, 1, 1];
    for (let j = 0; j < G.h; j++) {
        for (let i = 0; i < G.w; i++) {
            const x = W[0] + (W[2] - W[0]) * (i + 0.5) / G.w, y = W[1] + (W[3] - W[1]) * (j + 0.5) / G.h;
            const u = Math.max(0, Math.min(1, G.kx * x + G.ky * y));
            let k = 0;
            while (k < st.length - 2 && u > st[k + 1][0]) k++;
            const a = st[k], b = st[k + 1], t = Math.max(0, Math.min(1, (u - a[0]) / (b[0] - a[0] || 1))), o = (j * G.w + i) * 4;
            for (let c = 0; c < 3; c++) data[o + c] = Math.round(a[1][c] + (b[1][c] - a[1][c]) * t);
            data[o + 3] = 255;
        }
    }
    return { width: G.w, height: G.h, data: data };
}

module.exports = { displayText, noDevice, newFiles, gradientImg, COVERS, metaOf, createMetadata, progressOf, fmtTime, wrap2, volumeOf, newestCover, coverPixels, roundCorners, blurBg };
