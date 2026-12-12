'use strict';
/**
 * telemetry.js - what the theme may share, only after the driver agrees on the app's screen (setting "Data sharing":
 * ask / on / off; nothing is collected while it is "ask" or "off").
 *
 * Collected (0.13.0):
 *   - a random id for this install (not derived from the car), the app version, the units setting;
 *   - the VIN (22 F1 90, read-only diagnostics: kit/runtime/readonly-diag.js) and the control units present
 *     (22 F1 50 to all: address + SGBD index), once per start;
 *   - traffic signs read by the front camera: type, value, supplementary plate, side, position relative to the car
 *     (x ahead, y lateral, metres), the car's speed, the time. No GPS, no location;
 *   - map / theme problems: on every warning or error line of the app's log, the last LINES lines before it (lines
 *     about media, covers, radio and the destination are never kept).
 * Never: destinations, street names, music / radio, contacts, camera images, GPS.
 *
 * The data is written as JSON files in <dataDir>/telemetry/outbox/; the native sender (a separate Store component)
 * sends them and deletes them. Without the sender the outbox is capped (MAX_FILES) and nothing leaves the car.
 *
 * Node 8.
 */
const path = require('path');
const crypto = require('crypto');

const LINES = 200;               // log lines kept before a problem
const MAX_INCIDENTS = 20;        // problems per file
const MAX_SIGNS = 2000;          // signs per file
const MAX_FILES = 50;            // files in the outbox (the oldest go)
const FLUSH_MS = 10 * 60000;     // a file at most every 10 minutes (and when the app stops)
const FIRST_MS = 2 * 60000;      // 0.16.0: the first one 2 minutes after the start (after the VIN, read at 30 s)
const SENDER_STALE_MS = 15 * 60000;   // the sender writes its status every 5 minutes: older = not running
const SIGN_SAME_MS = 2000;       // the same sign again within 2 s: one entry
// log lines that may name what is playing or where the car goes: never kept
const PRIVATE = /^(media|cover|radio|finalDestinationInfo|CarPlay phone)/i;
const VIN_ECUS = [0x40, 0x12, 0x60];   // BDC, DME / DDE, instrument cluster: the first that answers

const r1 = (n) => (typeof n === 'number' && isFinite(n) ? Math.round(n * 10) / 10 : null);

class Telemetry {
    /** o: { dataDir, fs, log, now, version, units: () => id, consent: () => 'ask' | 'on' | 'off' } */
    constructor(o) {
        this.fs = o.fs || require('fs');
        this.log = o.log || { info() {}, warn() {} };
        this.now = o.now || (() => Date.now());
        this.version = o.version || '';
        this.unitsOf = o.units || (() => 'metric');
        this.consentOf = o.consent || (() => 'ask');
        this.dir = o.dataDir ? path.join(o.dataDir, 'telemetry') : null;
        this.ring = [];
        this.incidents = [];
        this.signs = [];
        this.lastSign = {};
        this.car = null;          // { vin, ecus }
        this.flushedAt = this.now() - FLUSH_MS + FIRST_MS;
        this.files = 0;
        this.helloSent = false;   // 0.16.0: one report per start even with nothing else (id, version, units): the way works
    }

    get on() { return this.consentOf() === 'on'; }

    /** The install's id if it was already made (for the status screen: asking for deletion), else null. */
    savedId() {
        if (this._id) return this._id;
        try {
            const id = String(this.fs.readFileSync(path.join(this.dir, 'id'), 'utf8')).trim();
            return /^[0-9a-f]{32}$/.test(id) ? id : null;
        } catch (e) { return null; }
    }

    /** The install's random id (made once, kept in the data folder). */
    id() {
        if (this._id) return this._id;
        let id = null;
        const f = this.dir && path.join(this.dir, 'id');
        try { id = String(this.fs.readFileSync(f, 'utf8')).trim(); } catch (e) { id = null; }
        if (!/^[0-9a-f]{32}$/.test(id || '')) {
            id = crypto.randomBytes(16).toString('hex');
            try { this._mkdir(this.dir); this.fs.writeFileSync(f, id + '\n'); } catch (e) { /* kept in memory */ }
        }
        this._id = id;
        return id;
    }

    /** A line of the app's log (level 'info' / 'warn' / 'error'): kept; a warning or error makes a problem report. */
    line(level, text) {
        if (!this.on) return;
        const t = String(text == null ? '' : text);
        if (PRIVATE.test(t)) return;
        this.ring.push({ t: this.now(), l: level[0], m: t.slice(0, 400) });
        if (this.ring.length > LINES) this.ring.shift();
        if (level === 'warn' || level === 'error') {
            if (this.incidents.length < MAX_INCIDENTS) this.incidents.push({ t: this.now(), level: level, msg: t.slice(0, 400), log: this.ring.slice() });
            this.ring = [];
        }
    }

    /** A camera event (SignRecognitionFrontCamera . TrafficSignRecognitionFrontCamera) and the car's speed (km/h). */
    camera(v, speed) {
        if (!this.on) return;
        const list = v && typeof v === 'object' && Array.isArray(v.trafficSign) ? v.trafficSign : [];
        const now = this.now();
        list.forEach((s) => {
            if (!s || !s.type || s.type === 'SIGNAL_UNFILLED') return;
            const p = s.position || {}, l = s.location || {};
            const key = s.type + '|' + (s.value || '') + '|' + (s.firstSupplementalType || '');
            if (this.lastSign[key] && now - this.lastSign[key] < SIGN_SAME_MS) { this.lastSign[key] = now; return; }
            this.lastSign[key] = now;
            if (this.signs.length >= MAX_SIGNS) return;
            this.signs.push({ t: now, type: String(s.type), value: s.value || 0, sup: s.firstSupplementalType || null,
                sup2: s.secondSupplementalType || null, info: s.additionalInfo || null,
                side: (p.left ? 'L' : '') + (p.right ? 'R' : '') + (p.overhead ? 'up' : ''), x: r1(l.x), y: r1(l.y),
                speed: typeof speed === 'number' && isFinite(speed) ? Math.round(speed) : null });
        });
    }

    /** The VIN and the control units, read once (read-only diagnostics). link: a ReadOnlyDiag (init()ed). */
    async readCar(link) {
        if (!this.on || this.car || this.reading) return this.car;
        this.reading = true;
        const car = { vin: null, vinFrom: null, ecus: [] };
        try {
            for (const ecu of VIN_ECUS) {
                const ok = (u) => u[0] === 0x62 && u[1] === 0xF1 && u[2] === 0x90;
                let u = null;
                try { u = await link.physical(ecu, 0x22, [0xF1, 0x90], 1500, ok); } catch (e) { u = null; }
                if (u && u[0] === 0x62 && u.length >= 3 + 17) {
                    const vin = String.fromCharCode.apply(null, Array.from(u).slice(3, 20));
                    if (/^[0-9A-HJ-NPR-Z]{17}$/.test(vin)) { car.vin = vin; car.vinFrom = ecu; break; }
                }
            }
            try {
                const units = await link.discover();
                if (units && units.forEach) units.forEach((idx, addr) => car.ecus.push({ a: addr, idx: idx || '' }));
            } catch (e) { this.log.warn('telemetry: control units: ' + (e && e.message || e)); }
        } finally { this.reading = false; }
        this.car = car;
        this.log.info('telemetry: car read (VIN ' + (car.vin ? 'yes' : 'no') + ', ' + car.ecus.length + ' control units)');
        return car;
    }

    /** The report waiting to be written, or null when there is nothing new. */
    report() {
        if (!this.on) return null;
        const fresh = this.signs.length || this.incidents.length || (this.car && !this.carSent) || !this.helloSent;
        if (!fresh) return null;
        return { schema: 1, id: this.id(), app: 'threeads_cluster', version: this.version, at: this.now(), units: this.unitsOf(),
            car: this.carSent ? null : this.car, signs: this.signs.slice(), incidents: this.incidents.slice() };
    }

    /** Write the report to the outbox when due (force: now). Returns the file name or null. */
    flush(force) {
        if (!this.on || !this.dir) return null;
        if (!force && this.now() - this.flushedAt < FLUSH_MS) return null;
        this.flushedAt = this.now();
        const r = this.report();
        if (!r) return null;
        const out = path.join(this.dir, 'outbox');
        const name = r.at + '-' + (++this.files) + '.json';
        try {
            this._mkdir(this.dir); this._mkdir(out);
            this.fs.writeFileSync(path.join(out, name + '.tmp'), JSON.stringify(r));
            this.fs.renameSync(path.join(out, name + '.tmp'), path.join(out, name));
        } catch (e) { this.log.warn('telemetry: write: ' + (e && e.message || e)); return null; }
        if (r.car) this.carSent = true;
        this.helloSent = true;
        this.signs = []; this.incidents = [];
        this._cap(out);
        return name;
    }

    /** Consent turned off: what was collected and the outbox are deleted. */
    forget() {
        this.ring = []; this.incidents = []; this.signs = []; this.car = null; this.carSent = false; this.helloSent = false;
        if (!this.dir) return;
        const out = path.join(this.dir, 'outbox');
        try { this.fs.readdirSync(out).forEach((f) => { try { this.fs.unlinkSync(path.join(out, f)); } catch (e) { /* gone */ } }); } catch (e) { /* none */ }
    }

    /** Reports waiting in the outbox (for the status screen). */
    outboxCount() {
        if (!this.dir) return 0;
        try { return this.fs.readdirSync(path.join(this.dir, 'outbox')).filter((f) => /^\d+-\d+\.json$/.test(f)).length; } catch (e) { return 0; }
    }

    /**
     * What the sender tool last wrote in telemetry/sender.json (tool 0.1.2+): { state, sent, last, at }, with
     * stale: true when it is older than SENDER_STALE_MS (the tool is not running). null: no file (not installed, or older).
     */
    senderStatus() {
        if (!this.dir) return null;
        let s;
        try { s = JSON.parse(String(this.fs.readFileSync(path.join(this.dir, 'sender.json'), 'utf8'))); } catch (e) { return null; }
        if (!s || typeof s !== 'object') return null;
        s.stale = !(typeof s.at === 'number' && this.now() - s.at < SENDER_STALE_MS);
        return s;
    }

    _cap(out) {
        let list;
        try { list = this.fs.readdirSync(out).filter((f) => /\.json$/.test(f)).sort(); } catch (e) { return; }
        while (list.length > MAX_FILES) { try { this.fs.unlinkSync(path.join(out, list.shift())); } catch (e) { break; } }
    }

    _mkdir(d) { try { this.fs.mkdirSync(d); } catch (e) { if (e.code !== 'EEXIST') throw e; } }
}

module.exports = { Telemetry, LINES, MAX_FILES, FLUSH_MS, FIRST_MS, SENDER_STALE_MS, PRIVATE, VIN_ECUS };
