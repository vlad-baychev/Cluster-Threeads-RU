// SPDX-License-Identifier: MIT
'use strict';

const SERVICE = 'de.bmw.infotainment.navigation.positioning.Positioning';
const FIX_MS = 2000, START_MS = 10000, READ_MS = 1500, MODE_MS = 15000;
const RETRY_MS = 3000;
const HOLD_MS = 30000;

function clear(s) { s.point = null; s.confirmed = false; s.motion = null; }
function fresh(now, at) { return now >= at && now - at < FIX_MS; }
function consistent(a, b) { return Math.abs((a - b + 540) % 360 - 180) <= 20; }
function canHold(s, now) {
    return s.motion && now >= s.motion.at && now - s.motion.at < HOLD_MS;
}
function recentPoint(s, now) {
    const p = s.point;
    return p && (fresh(now, p.at) ||
        (s.speed === 0 && canHold(s, now) && fresh(now, p.stillAt)));
}
function onRoad(v) {
    return v && (v.status === 'ON_ROAD' || v.status === 1 || v.status === '1');
}
function close(p) {
    if (p && p.shutdown) Promise.resolve().then(() => p.shutdown()).catch(() => {});
}
function valid(v) {
    return v && !Array.isArray(v) && (v.coordinatesValid === true || v.coordinatesValid === 1) &&
        onRoad(v) &&
        Number.isFinite(v.latitude) && Math.abs(v.latitude) <= 90 &&
        Number.isFinite(v.longitude) && Math.abs(v.longitude) <= 180 &&
        (v.latitude !== 0 || v.longitude !== 0) &&
        Number.isFinite(v.heading) && v.heading >= 0 && v.heading <= 360;
}

// currentLocation is a map-matched WGS84 position without a measurement
// timestamp. Never refresh it from a cached getter. Require two different
// live fixes and keep only the latest coordinates, not the address or route.
function receive(s, v, now) {
    s.road = !!onRoad(v);
    s.received = now;
    if (!valid(v) || s.demo !== false || s.speed === null ||
        !(now >= s.tick && now - s.tick < FIX_MS)) return clear(s);
    const p = s.point;
    if (p && now < p.at) return clear(s);
    const recent = recentPoint(s, now);
    if (p && p.lat === v.latitude && p.lon === v.longitude) {
        // A live repeat can corroborate a stop, never establish motion or
        // renew the last distinct position for the next moving search.
        if (!recent || !consistent(v.heading, p.heading)) return clear(s);
        if (s.speed === 0 && s.confirmed && canHold(s, now)) {
            if (!consistent(v.heading, s.motion.heading)) return clear(s);
            p.stillAt = now;
            p.heading = v.heading % 360;
        }
        return;
    }
    s.confirmed = false;
    if (!recent) s.motion = null;
    if (recent) {
        const rad = Math.PI / 180;
        const north = (v.latitude - p.lat) * 111320;
        const east = (v.longitude - p.lon) * 111320 * Math.cos((v.latitude + p.lat) * rad / 2);
        const metres = Math.sqrt(north * north + east * east);
        const travel = Math.max(s.speed, p.stillAt === undefined ? p.speed : 0) *
            (now - (p.stillAt === undefined ? p.at : p.stillAt)) / 3600;
        // Allow small corrections to the road match, reject jumps and a
        // substantial displacement opposite to the reported heading.
        const forward = north * Math.cos(v.heading * rad) + east * Math.sin(v.heading * rad);
        if (now === p.at || metres > 15 + 1.8 * travel || forward < -10) return clear(s);
        if (s.speed < 5 && s.motion && (forward < -3 || !consistent(v.heading, s.motion.heading))) return clear(s);
        s.confirmed = true;
    }
    s.point = { lat: v.latitude, lon: v.longitude, heading: v.heading % 360, speed: s.speed, at: now };
}

/** Read-only M Sport position, driven by the existing dashboard tick. */
class Position {
    constructor(signals, now) {
        this.signals = signals;
        this.now = now;
        this.stop();
    }
    stop() {
        const s = this.session;
        this.session = null;
        this.next = 0;
        this.delay = RETRY_MS;
        if (s) { clear(s); close(s.proxy); }
    }
    fail(s) {
        if (this.session !== s) return;
        const delay = this.delay;
        this.stop();
        this.next = this.now() + delay;
        this.delay = Math.min(60000, delay * 2);
    }
    mode(s, value) {
        if (this.session !== s || s.up === false) return;
        if (value === 1 || value === 0) value = value === 1;
        if (typeof value !== 'boolean') return this.fail(s);
        s.read = null;
        s.modeAt = this.now();
        s.demo = value;
        if (value) clear(s);
    }
    async readMode(s) {
        const token = s.read = { at: this.now() };
        try {
            const value = await s.proxy.getValue('demoModeActive', READ_MS);
            if (this.session !== s || token !== s.read) return;
            const age = this.now() - token.at;
            if (!(age >= 0 && age < READ_MS)) return this.fail(s);
            this.mode(s, value);
        } catch (e) {
            if (token === s.read) this.fail(s);
        }
    }
    async start(s) {
        try {
            const p = await this.signals.proxy(SERVICE, 'Main_Instance');
            if (s !== this.session) return close(p);
            s.proxy = p;
            await this.signals.onAvailable(p, up => {
                if (s !== this.session) return;
                if (up !== true && (s.up || s.ready)) return this.fail(s);
                s.up = up === true;
            });
            if (s !== this.session) return;
            await this.signals.on(p, 'demoModeActive', v => this.mode(s, v));
            if (s !== this.session) return;
            await this.signals.on(p, 'currentLocation', v => {
                if (s === this.session && s.up !== false) receive(s, v, this.now());
            });
            if (s !== this.session) return;
            s.ready = true;
            if (s.up !== false && s.demo === undefined) this.readMode(s);
        } catch (e) { this.fail(s); }
    }
    status() {
        const s = this.session;
        if (!s || s.up === false) return 'нет связи с BMW';
        if (!s.ready || s.demo === undefined) return 'подключение GPS';
        if (s.demo) return 'демо BMW';
        if (s.speed === null) return 'ожидание скорости';
        if (s.received === undefined || this.now() - s.received >= FIX_MS) return 'ожидание позиции BMW';
        if (!s.road) return 'нет привязки к дороге';
        if (!s.point) return 'нет надёжной позиции';
        return s.confirmed ? 'GPS есть' : 'ожидание движения';
    }
    diagnostics() {
        const s = this.session || {}, now = this.now();
        const ready = !!s.ready && s.up !== false && typeof s.demo === 'boolean' &&
            fresh(now, s.tick) && now >= s.modeAt && now - s.modeAt < MODE_MS + READ_MS;
        const speed = Number.isFinite(s.speed) && fresh(now, s.tick);
        const received = fresh(now, s.received);
        const valid = !!(ready && !s.demo && speed && received && recentPoint(s, now));
        return { ready, demo: ready && s.demo, speed, received, road: received && s.road === true,
            valid, confirmed: valid && s.confirmed, stopped: speed && s.speed < 5 };
    }
    sync(enabled, speed) {
        if (enabled !== true) { this.stop(); return null; }
        const now = this.now();
        if (!Number.isFinite(now)) { this.stop(); return null; }
        if (!this.session) {
            if (now < this.next) return null;
            this.session = { start: now, tick: now, speed: null };
            this.start(this.session);
        }
        const s = this.session;
        if (!s || now < s.tick || (s.read && now - s.read.at >= READ_MS) ||
            ((!s.ready || s.up === false) && now - s.start >= START_MS)) {
            if (s) this.fail(s);
            return null;
        }
        s.tick = now;
        s.speed = Number.isFinite(speed) && speed >= 0 && speed < 65535 / 64 ? speed : null;
        if (!s.ready || s.up === false) return null;
        if (!s.read && (s.demo === undefined || now - s.modeAt >= MODE_MS)) this.readMode(s);
        const p = s.point;
        if (s.speed === null || s.demo !== false || !recentPoint(s, now)) {
            clear(s);
            return null;
        }
        if (!s.confirmed) return null;
        if (s.speed >= 5) s.motion = { at: p.at, heading: p.heading };
        else if (!canHold(s, now) || !consistent(p.heading, s.motion.heading)) return null;
        this.delay = RETRY_MS;
        return { lat: p.lat, lon: p.lon, heading: p.heading, speed: s.speed, at: p.at };
    }
}

module.exports = { Position };
