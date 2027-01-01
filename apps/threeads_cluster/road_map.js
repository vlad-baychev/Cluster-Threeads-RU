// SPDX-License-Identifier: MIT
'use strict';

// Optional BMW SD map. No projected-route assumptions: only the current
// directed link, never a successor, crossing road, phase or countdown.
const SERVICE = 'de.bmw.infotainment.navigation.foresight.MapApiLinksSD';
const FIX_MS = 2000, FRAME_MS = 15000;
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const uint = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;
const is = (v, n, word) => v === n || v === String(n) || v === word;
const none = () => ({ camera: null, light: null });

function linkKey(v) {
    // Older bindings deliver UInt64 as decimal text. Never round a link ID.
    if (Number.isSafeInteger(v) && v > 0) return String(v);
    if (typeof v !== 'string' || !/^[1-9][0-9]{0,19}$/.test(v)) return null;
    return v.length < 20 || v < '18446744073709551615' ? v : null;
}
function direction(v) {
    return is(v, 1, 'FORWARD') ? 1 : is(v, 2, 'BACKWARD') ? 2 : is(v, 3, 'BOTH') ? 3 : 0;
}
function stamp(v) {
    const t = object(v) && v.timestamp;
    if (!object(t) || !is(t.sync_state, 0, 'KSTDTIMESTAMPSYNCSTATE_INSYNC') ||
        !uint(t.seconds, 4294967294) || !uint(t.nanoseconds, 999999999) || (!t.seconds && !t.nanoseconds)) return null;
    return { sec: t.seconds, ns: t.nanoseconds };
}
const delta = (a, b) => (a.sec - b.sec) * 1000 + (a.ns - b.ns) / 1000000;

// IndexRange has first and last but no stated endpoint convention. Require
// exactly one interpretation accounting for every pool member once, in link
// order. Never assume that first == last denotes one item or an empty range.
function partition(refs, count) {
    let found = null;
    for (const base of [0, 1]) for (const inclusive of [0, 1]) {
        const owners = new Uint16Array(count);
        let cursor = 0, ok = true;
        for (let i = 0; i < refs.length; i++) {
            const r = refs[i];
            if (!object(r) || !uint(r.first, 65535) || !uint(r.last, 65535)) return null;
            if (r.first === r.last && (r.first === 65535 || (base && r.first === 0))) continue;
            const start = r.first - base, end = r.last - base + inclusive;
            if (start !== cursor || end < start || end > count || r.last < r.first) { ok = false; break; }
            while (cursor < end) owners[cursor++] = i;
        }
        if (!ok || cursor !== count) continue;
        if (found) return null;
        found = owners;
    }
    return found;
}

function indexFrame(data) {
    const links = data.links, attrs = data.linkAttributes;
    if (!Array.isArray(links) || !links.length || links.length > 5000 || !object(attrs)) return null;
    const ids = new Set(), roads = new Map();
    for (const link of links) {
        const id = object(link) && linkKey(link.linkId);
        if (!id || ids.has(id)) return null;
        ids.add(id);
    }
    for (const key of ['trafficLights', 'extendedTrafficLights', 'warningSign']) {
        const pool = attrs[key + 'Pool'], refs = attrs[key + 'Refs'];
        if (pool === undefined && refs === undefined) continue;
        if (!Array.isArray(pool) || pool.length > 500) return null;
        if (!pool.length) continue;
        if (!Array.isArray(refs) || refs.length !== links.length) return null;
        const owners = partition(refs, pool.length);
        if (!owners) return null;
        for (let i = 0; i < pool.length; i++) {
            const item = pool[i], link = links[owners[i]];
            if (!object(item) || !uint(link.length, 4294967294) || !link.length ||
                !uint(item.offset, link.length)) return null;
            const camera = key === 'warningSign';
            if (camera && !is(item.type, 85, 'SPEED_CAMERA') && !is(item.type, 86, 'TRAFFIC_ENFORCEMENT_CAMERA')) continue;
            if (key === 'trafficLights' && (!uint(item.numberOfTrafficLights, 254) || item.numberOfTrafficLights === 0)) continue;
            if (key === 'extendedTrafficLights' && is(item.numberOfSignalGroups, 255, 'INVALID')) continue;
            const dir = direction(item.directionAlongLink) & direction(link.legalTravelDirection);
            if (!dir) continue;
            const id = linkKey(link.linkId);
            if (!roads.has(id)) roads.set(id, { length: link.length, points: [] });
            roads.get(id).points.push({ camera, dir, offset: item.offset });
        }
    }
    return roads;
}

// Compile a sparse, transient POI lookup. Never keep raw frames, coordinates,
// the matched link, current offset, travel history or projected map origin.
function position(s, v, time, at) {
    const f = s.frame;
    if (!f) return;
    if (f.projection !== v.projectionId || delta(time, f.time) < 0 || delta(time, f.time) >= FRAME_MS) {
        s.frame = null;
        return;
    }
    const list = object(v.positionsAndMpp) && v.positionsAndMpp.positions;
    if (!is(v.mapMatchingStatus, 0, 'ON_ROAD') || !Array.isArray(list) || list.length !== 1) return;
    const p = list[0], id = object(p) && linkKey(p.link_matched);
    if (!id || typeof p.in_link_direction !== 'boolean' || !uint(p.probability, 254) || !p.probability ||
        !uint(p.offset, 4294967294)) return;
    const road = f.roads.get(id);
    if (road && p.offset > road.length) return;
    const dir = p.in_link_direction ? 1 : 2;
    let camera = 0, light = 0;
    if (road) for (const point of road.points) {
        if (!(point.dir & dir)) continue;
        const cm = p.in_link_direction ? point.offset - p.offset : p.offset - point.offset;
        if (cm <= 0) continue;
        if (point.camera) {
            if (cm <= 200000 && (!camera || cm < camera)) camera = cm;
        } else if (cm <= 50000 && (!light || cm < light)) light = cm;
    }
    s.result = { at, camera: Math.ceil(camera / 100), light: Math.ceil(light / 100) };
}

function clear(s) { s.frame = s.result = null; }
function expire(s, now) {
    if (!Number.isFinite(now) || now < s.last) { clear(s); return false; }
    s.last = now;
    if (s.frame && now - s.frame.at >= FRAME_MS) clear(s);
    if (s.result && now - s.result.at >= FIX_MS) s.result = null;
    return true;
}
function accept(s, frame, v, now) {
    // A replacement invalidates the previous result, including on malformed
    // input. Compare source clocks only with each other, not with local uptime.
    s.result = null;
    if (frame) s.frame = null;
    const time = stamp(v), k = frame ? 'mapClock' : 'fixClock';
    if (!expire(s, now) || !time || (s[k] && delta(time, s[k]) <= 0)) return;
    s[k] = time;
    if (!is(v.eventDataQualifier, 0, 'EVENT_DATA_AVAILABLE') ||
        !is(v.extendedQualifier, 0, 'NORMAL_OPERATION') ||
        !uint(v.projectionId, 4294967294) || !v.projectionId) return;
    if (!frame) return position(s, v, time, now);
    const roads = indexFrame(v);
    if (roads) s.frame = { at: now, time, projection: v.projectionId, roads };
}

function close(p) {
    if (p && p.shutdown) Promise.resolve().then(() => p.shutdown()).catch(() => {});
}

/** Notification-only BMW map fallback, enabled exclusively by an explicit opt-in. */
class RoadMap {
    constructor(signals, now) {
        this.signals = signals;
        this.now = now;
        this.session = null;
    }
    stop() {
        const s = this.session;
        this.session = null;
        if (s) { clear(s); close(s.proxy); }
    }
    async start(s) {
        try {
            const p = await this.signals.proxy(SERVICE, '1');
            if (s !== this.session) { close(p); return; }
            s.proxy = p;
            await this.signals.onAvailable(p, up => {
                if (s !== this.session || s.failed) return;
                s.up = up === true;
                if (!s.up) clear(s);
            });
            for (const name of ['linksFrame', 'sdMapMatchedPositionAndMPP']) {
                if (s !== this.session) return;
                await this.signals.on(p, name, v => {
                    if (s === this.session && !s.failed && s.up !== false) accept(s, name === 'linksFrame', v, this.now());
                });
            }
            s.ready = true;
        } catch (e) {
            if (s !== this.session) return;
            s.failed = true;
            s.retry = this.now() + s.delay;
            clear(s);
            close(s.proxy);
            s.proxy = null;
        }
    }
    sync(enabled) {
        if (enabled !== true) { this.stop(); return none(); }
        const now = this.now(), prev = this.session;
        if (!prev || (prev.failed && now >= prev.retry)) {
            this.session = { delay: prev ? Math.min(60000, prev.delay * 2) : 3000, last: now };
            this.start(this.session);
        }
        const s = this.session;
        if (!expire(s, now) || !s.ready || s.failed || s.up === false || !s.result) return none();
        const r = s.result;
        return { camera: r.camera ? { kind: 'point', metres: r.camera } : null,
            light: r.light ? { metres: r.light } : null };
    }
    diagnostics() {
        const s = this.session;
        if (!s || !s.ready || s.failed || s.up === false || !expire(s, this.now())) return null;
        return { ready: true, frame: !!s.frame, matched: !!s.result,
            camera: !!(s.result && s.result.camera), light: !!(s.result && s.result.light) };
    }
    status() {
        const s = this.session;
        if (s) expire(s, this.now());
        const state = !s ? 'выкл.' : s.failed ? 'недоступна' : s.up === false ? 'нет связи' :
            !s.frame ? 'нет карты' : !s.result ? 'нет привязки' :
                s.result.camera || s.result.light ? 'есть объекты' : 'нет объектов впереди';
        return 'Карта BMW · ' + state;
    }
}

module.exports = { RoadMap };
