// SPDX-License-Identifier: MIT
'use strict';

const { Position } = require('./speedcam_position');
const path = require('path');
const fs = require('fs');
const EXPECTED = '315c7164d3fa8f9249c82b26fa0a5f0af1bdad3af61ffb98f77fe70b0c8b8b6a';
const TYPES = ['', 'speed', 'stop', 'red', 'section', 'lane', 'traffic', 'mobile'];
const DEG = Math.PI / 180;
const NORTH = 111195;
const RETRY_MS = [3000, 15000];
const delta = (a, b) => Math.abs((a - b + 540) % 360 - 180);

// Fixed-size rows and a sparse directory of 0.05 degree tiles. No full
// object graph in the display process and no file I/O in the hot path.
class CameraIndex {
    constructor(b) {
        if (!Buffer.isBuffer(b) || b.length < 20 || b.toString('latin1', 0, 8) !== 'TSCAM01\0')
            throw Error('Invalid camera index');
        this.cells = b.readUInt32LE(12);
        this.count = b.readUInt32LE(16);
        this.first = 20 + this.cells * 8;
        if (!this.cells || !this.count || b.length !== this.first + this.count * 12)
            throw Error('Invalid camera directory');
        this.data = b;
    }

    offset(i) {
        return i === this.cells ? this.count : this.data.readUInt32LE(24 + 8*i);
    }

    nearest(fix, previous) {
        if (!fix || ![fix.lat, fix.lon, fix.heading, fix.speed].every(Number.isFinite) ||
            Math.abs(fix.lat) > 85 || Math.abs(fix.lon) > 180 || fix.heading < 0 ||
            fix.heading >= 360 || fix.speed < 0 || (fix.speed < 5 && !previous)) return null;
        const hold = fix.speed < 5;
        const b = this.data;
        const east = NORTH * Math.cos(fix.lat * DEG);
        const sin = Math.sin(fix.heading * DEG), cos = Math.cos(fix.heading * DEG);
        const radius = 1500;
        const x0 = Math.floor((fix.lon - radius/east)*20), x1 = Math.floor((fix.lon + radius/east)*20);
        const y0 = Math.floor((fix.lat - radius/NORTH)*20), y1 = Math.floor((fix.lat + radius/NORTH)*20);
        let best = null, nearest = Infinity;
        for (let y = y0; y <= y1; y++) {
            // The directory is sorted, so one binary search covers each row.
            const base = (y + 1800)*7201 + 3600;
            let l = 0, r = this.cells;
            while (l < r) {
                const mid = (l + r) >>> 1;
                if (b.readUInt32LE(20 + mid*8) < base + x0) l = mid + 1;
                else r = mid;
            }
            for (; l < this.cells && b.readUInt32LE(20 + l*8) <= base + x1; l++) {
                const stop = this.offset(l + 1);
                for (let i = this.offset(l); i < stop; i++) {
                    // While braking to a stop, re-check only the previously
                    // acquired camera, including direction and pass-by.
                    if (hold && i !== previous.id) continue;
                    const p = this.first + 12*i;
                    const dy = (b.readInt32LE(p)/1e7 - fix.lat)*NORTH;
                    const dx = (b.readInt32LE(p+4)/1e7 - fix.lon)*east;
                    const ahead = dy*cos + dx*sin;
                    if (ahead <= 0 || ahead > radius) continue;
                    const side = Math.abs(dx*cos - dy*sin);
                    const dir = b[p+10] >> 4;
                    if (side > Math.min(dir ? 28 : 14, 11 + ahead*0.02) || side > Math.max(8, ahead*0.55)) continue;
                    const type = TYPES[b[p+10] & 15];
                    if (!type || dir > 2) continue;
                    if (dir) {
                        const diff = delta(b.readUInt16LE(p+8)/100, fix.heading);
                        if (diff > 30 && !(dir === 2 && diff >= 150)) continue;
                    }
                    // Keep the original warning range when braking towards an acquired point.
                    const range = type === 'section' ? radius : fix.speed >= 90 ? 700 : 500;
                    const reach = previous && previous.id === i ? Math.max(previous.reach, range) : range;
                    const d = Math.sqrt(dx*dx + dy*dy);
                    if (d > reach || d >= nearest) continue;
                    nearest = d;
                    best = { id: i, reach, type, limit: b[p+11] || null, metres: Math.max(1, Math.round(d)) };
                }
            }
        }
        return best;
    }
}

function event(point, speed) {
    if (!point) return null;
    return { source: 'speedcam', type: point.type, metres: point.metres, limit: point.limit,
        kind: point.type === 'section' ? 'section' : 'point',
        over: speed >= 5 && point.type !== 'section' && point.limit !== null && Math.round(speed) > point.limit };
}

// Never attach a database limit to an unrelated CarPlay event.
function choose(route, local) {
    if (!local || (route && (route.kind === 'inside' || route.metres < local.metres))) return route;
    return local;
}

class SpeedCam {
    constructor(signals, now) {
        this.now = now;
        this.position = new Position(signals, now);
        this.stop();
    }

    stop() {
        this.position.stop();
        this.index = null;
        this.read = null;
        this.retryAt = null;
        this.retries = 0;
        this.failed = false;
        this.clearPoint();
        this.state = '';
    }

    clearPoint() {
        this.active = this.last = this.heading = this.speed = this.closest = null;
    }

    load() {
        const token = this.read = {};
        this.retryAt = null;
        this.state = 'загрузка базы';
        fs.readFile(path.join(__dirname, 'speedcam.bin'), (error, data) => {
            if (token !== this.read) return;
            try {
                if (error || require('crypto').createHash('sha256').update(data).digest('hex') !== EXPECTED)
                    throw Error('Missing or damaged camera data');
                this.index = new CameraIndex(data);
                this.failed = false;
                this.state = 'ожидание GPS';
            } catch (_) {
                this.failed = true;
                if (error && this.retries < RETRY_MS.length) this.retryAt = this.now() + RETRY_MS[this.retries++];
                this.state = 'нет проверенной базы';
            }
        });
    }

    diagnostics() {
        const d = this.position.diagnostics();
        const hit = !!this.active && d.confirmed;
        return Object.assign(d, { loaded: !!this.index, failed: this.failed, hit, held: hit && d.stopped });
    }

    sync(enabled, speed) {
        if (!enabled) {
            if (this.read) this.stop();
            return null;
        }
        if (!this.read || (this.retryAt !== null && this.now() >= this.retryAt)) this.load();
        if (!this.index) return null;
        const fix = this.position.sync(true, speed);
        if (!fix) {
            this.clearPoint();
            this.state = this.position.status();
            return null;
        }
        if (this.last !== fix.at || this.heading !== fix.heading ||
            (this.speed >= 90) !== (speed >= 90) || (this.speed >= 5) !== (speed >= 5)) {
            const point = this.index.nearest(fix, this.active);
            // Bound even cumulative backwards drift across successive fixes.
            if (speed >= 5) this.closest = point && point.metres;
            this.active = speed < 5 && point && point.metres > this.closest + 3 ? null : point;
            if (this.active) this.closest = Math.min(this.closest, this.active.metres);
            this.last = fix.at;
            this.heading = fix.heading;
        }
        this.speed = speed;
        this.state = this.active ? this.active.metres + ' м' : 'GPS есть';
        return event(this.active, speed);
    }
}

module.exports = { CameraIndex, SpeedCam, event, choose };
