// SPDX-License-Identifier: MIT
'use strict';

const { LightStats } = require('./traffic_lights');
const SESSION_MS = 15 * 60 * 1000;
const READ_MS = 1000;
// Instance 1. Only FASuS has getters here. The dashboard owns DisplayDataServer2.
const SERVICES = [
    ['de.bmw.dass.DisplayForesight', [['dass', 'displayForesight']]],
    ['de.bmw.dass.driverassistanceapplications.TrafficSignDisplayControl', [['control', 'displayForesight']]],
    ['de.bmw.infotainment.fasus.FASuS', [['fas', 'displayForesight2', 2000], ['status', 'statusIDriveFASExtended', 10000]]],
    ['de.bmw.environmentalmodel.TrafficLightRecognitionFrontCameraLegacy', [['camera', 'RecognitionTrafficLightCamera']]]
];
function links(state) {
    return { display: state, dass: state, control: state, fas: state, status: state, camera: state };
}
function close(p) {
    if (p) Promise.resolve().then(() => p.shutdown()).catch(() => {});
}

/** Manual, in-memory diagnostic session. Never controls the car or publishes a signal. */
class LightMonitor {
    constructor(signals, now, changed) {
        this.signals = signals;
        this.now = () => {
            try { return now(); } catch (e) { return NaN; }
        };
        this.changed = changed;
        this.stats = new LightStats(this.now);
        this.links = links('off');
        this.run = null;
        this.result = null;
    }
    change(active) {
        try {
            if (this.changed) Promise.resolve(this.changed(active)).catch(() => {});
        } catch (e) { /* isolate dashboard updates */ }
    }
    active() {
        const s = this.run;
        if (!s) return false;
        const t = this.now();
        if (!Number.isFinite(t) || t < s.last || t >= s.end) {
            this.stop();
            return false;
        }
        s.last = t;
        return true;
    }
    live(s) { return s === this.run && this.active(); }
    start() {
        if (this.active()) return false;
        const t = this.now();
        if (!Number.isFinite(t)) return false;
        this.stats.reset();
        this.links = links('waiting');
        this.result = null;
        const s = this.run = { last: t, end: t + SESSION_MS, groups: [] };
        s.timer = setTimeout(() => { if (this.run === s) this.stop(); }, SESSION_MS);
        s.poll = setInterval(() => { if (this.live(s)) this.poll(s); }, READ_MS);
        if (s.timer.unref) s.timer.unref();
        if (s.poll.unref) s.poll.unref();
        this.change(true);
        for (const spec of SERVICES) {
            if (!this.live(s)) break;
            const fields = spec[1].map(f => ({ key: f[0], name: f[1], period: f[2], next: t }));
            const group = { fields };
            s.groups.push(group);
            this.open(s, group, spec[0]);
        }
        return true;
    }
    stop() {
        const s = this.run;
        if (!s) return false;
        this.run = null;
        clearTimeout(s.timer);
        clearInterval(s.poll);
        for (const group of s.groups) close(group.proxy);
        this.result = this.stats.snapshot();
        this.change(false);
        return true;
    }
    read() {
        const active = this.active();
        return { active, started: active || !!this.result,
            left: active ? Math.ceil((this.run.end - this.run.last) / 1000) : 0,
            links: Object.assign({}, this.links), stats: this.result || this.stats.snapshot() };
    }
    link(key, value) {
        if (this.links[key] === value) return;
        this.links[key] = value;
        // Waiting for availability is not a disconnect. A notification can
        // precede the callback, and older bindings may never invoke it.
        if (value === 'down' || value === 'error' || value === 'off') this.stats.disconnect(key);
    }
    displayLink(value) {
        if (this.active() && ['ok', 'down', 'waiting', 'error', 'off'].indexOf(value) >= 0)
            this.link('display', value);
    }
    display(kind, data) {
        if (!this.active() || (kind !== 'notify' && kind !== 'get')) return;
        if (this.links.display !== 'waiting' && this.links.display !== 'ok') return;
        this.link('display', 'ok');
        this.stats.event('display', kind, data);
    }
    async open(s, group, name) {
        try {
            const p = await this.signals.proxy(name, '1');
            if (!this.live(s)) { close(p); return; }
            group.proxy = p;
            await this.signals.onAvailable(p, on => {
                if (!this.live(s) || !group.proxy) return;
                group.up = on === true;
                for (const f of group.fields) {
                    if (f.failed) continue;
                    if (!group.up) { f.pending = null; f.next = s.last; }
                    this.link(f.key, group.up ? (f.ready ? 'ok' : 'waiting') : 'down');
                }
            });
            if (!this.live(s)) return;
            await Promise.all(group.fields.map(f => this.subscribe(s, group, f)));
            if (!this.live(s)) return;
            if (group.fields.some(f => f.ready)) {
                if (group.fields.some(f => f.period)) this.poll(s);
                return;
            }
        } catch (e) {
            if (!this.live(s)) return;
            for (const f of group.fields) this.link(f.key, 'error');
        }
        close(group.proxy);
        group.proxy = null;
    }
    async subscribe(s, group, f) {
        try {
            await this.signals.on(group.proxy, f.name, data => {
                if (!this.live(s) || f.failed || group.up === false) return;
                // Older providers may report an event before any availability callback.
                f.pending = null;
                if (f.period) f.next = s.last + f.period;
                this.link(f.key, 'ok');
                this.stats.event(f.key, 'notify', data);
            });
            if (!this.live(s)) return;
            f.ready = true;
            if (group.up) this.link(f.key, 'ok');
        } catch (e) {
            if (!this.live(s)) return;
            f.failed = true;
            this.link(f.key, 'error');
        }
    }
    poll(s) {
        for (const group of s.groups) {
            if (!group.up || !group.proxy || !group.proxy.getValue) continue;
            for (const f of group.fields) {
                if (!f.period || !f.ready || f.pending || s.last < f.next) continue;
                f.next = s.last + f.period;
                this.fetch(s, group.proxy, f);
            }
        }
    }
    async fetch(s, proxy, f) {
        // A notification or provider loss invalidates this exact read, even after reconnection.
        const token = f.pending = {};
        const at = s.last;
        try {
            const data = await proxy.getValue(f.name, READ_MS);
            if (this.live(s) && f.pending === token && s.last - at < READ_MS)
                this.stats.event(f.key, 'get', data);
        } catch (e) { /* an optional getter failure must not disable notifications */ }
        if (f.pending === token) f.pending = null;
    }
}
module.exports = { LightMonitor };
