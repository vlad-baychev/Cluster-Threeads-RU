// SPDX-License-Identifier: MIT
'use strict';
/**
 * threeads-telemetry-d: sends what the Cluster Threeads app collected, after the driver said yes on its screen.
 *
 * The app writes reports to <its data folder>/telemetry/outbox/<ms>-<n>.json (apps/threeads_cluster/telemetry.js);
 * with "Data sharing" off it writes nothing and deletes the folder. This service (root, so it can read and delete
 * them) looks there every few minutes while the uplink is connected and POSTs each file to the endpoint, oldest
 * first, in a child that runs as its own internet uid (uid.js, post.js). A file goes once the server accepted it
 * (2xx) or refused it for good (4xx other than 408 / 429); otherwise it stays for the next round.
 * The log holds counts and status codes only, never what a report contains.
 */
const cp = require('child_process');
const fs = require('fs');
const path = require('path');
const uid = require('./uid');

const APP = 'threeads_cluster';
const NAME_RE = /^\d+-\d+\.json$/;
const MAX_BYTES = 1 << 20;
const PER_ROUND = 20;
const STATUS = 'sender.json';     // 0.1.2: in each app's telemetry folder, for its status screen
const VERSION = '0.1.2';

/** A real directory, not a link (the app's folders belong to the app's uid: root follows no link it could plant). */
function realDir(p) { try { const st = fs.lstatSync(p); return st.isDirectory() && !st.isSymbolicLink(); } catch (e) { return false; } }

function defaults() {
    const here = __dirname;
    return {
        oap: '/var/opt/public/oap',
        lease: '/run/mgu-uplink/lease.json',
        endpointFile: path.join(here, 'endpoint.txt'),
        node: process.execPath,
        postScript: path.join(here, 'post.js'),
        firstMs: 60 * 1000,
        everyMs: 5 * 60 * 1000,
        timeoutMs: 20000,
        noSetuid: false,
        log: (m) => process.stdout.write(m + '\n'),
    };
}

class Sender {
    constructor(opts) {
        const d = defaults();
        this.o = Object.assign(d, opts || {});
        this.log = this.o.log;
        if (!opts || !opts.pickUid) this.o.pickUid = () => uid.pick({ log: this.log });
        this.uid = null;
        this.said = {};
        this.busy = false;
        this.timer = null;
        this.sent = 0;            // since the start
        this.last = null;         // { at, status } or { at, error }
        this.state = 'started';
    }

    /** The telemetry folders of every Cluster Threeads install (real directories only). */
    dirs() {
        let apps = [];
        try { apps = fs.readdirSync(this.o.oap).filter((n) => /^oap_\d+$/.test(n)); } catch (e) { return []; }
        const out = [];
        apps.forEach((a) => {
            const base = path.join(this.o.oap, a), data = path.join(base, 'data'), tel = path.join(data, 'telemetry');
            if (realDir(base) && realDir(data) && realDir(tel)) out.push(tel);
        });
        return out;
    }

    /**
     * 0.1.2: what the sender is doing, in <telemetry>/sender.json of each install, for the app's status screen:
     * { v, at, state, sent, last }. No content of any report. Written to a new file (O_EXCL: never through a link)
     * and renamed over the old one.
     */
    writeStatus(state) {
        if (state) this.state = state;
        const body = JSON.stringify({ v: VERSION, at: Date.now(), state: this.state, sent: this.sent, last: this.last });
        this.dirs().forEach((d) => {
            const tmp = path.join(d, '.' + STATUS + '.tmp');
            try {
                try { fs.unlinkSync(tmp); } catch (e) { /* none */ }
                const fd = fs.openSync(tmp, 'wx', 0o644);
                try { fs.writeSync(fd, body); } finally { fs.closeSync(fd); }
                fs.renameSync(tmp, path.join(d, STATUS));
            } catch (e) { this.once('status', 'status: ' + e.message); }
        });
    }

    /** Logs a state message only when it changes (no endpoint, no uplink...). */
    once(key, msg) {
        if (this.said[key] === msg) return;
        this.said[key] = msg;
        if (msg) this.log(msg);
    }

    endpoint() {
        let t = '';
        try { t = fs.readFileSync(this.o.endpointFile, 'utf8').trim(); } catch (e) { /* none */ }
        return /^https:\/\/[^\s]+$/.test(t) ? t : '';
    }

    /** The outbox files of every Cluster Threeads install on the unit, oldest first, as full paths. */
    files() {
        const out = [];
        let apps = [];
        try { apps = fs.readdirSync(this.o.oap).filter((n) => /^oap_\d+$/.test(n)); } catch (e) { return out; }
        apps.forEach((a) => {
            const dir = path.join(this.o.oap, a, 'data', 'telemetry', 'outbox');
            if (![path.join(this.o.oap, a), path.join(this.o.oap, a, 'data'), path.dirname(dir), dir].every(realDir)) return;
            let names = [];
            try { names = fs.readdirSync(dir).filter((n) => NAME_RE.test(n)); } catch (e) { return; }
            names.forEach((n) => out.push({ file: path.join(dir, n), at: Number(n.split('-')[0]) }));
        });
        return out.sort((x, y) => x.at - y.at).map((x) => x.file);
    }

    /** The file's text if it is a report to send; null after deleting what can never be sent; false to leave it. */
    load(file) {
        let st;
        try { st = fs.lstatSync(file); } catch (e) { return false; }
        if (!st.isFile()) return false;
        if (st.size > MAX_BYTES) { this.drop(file, 'too big (' + st.size + ' bytes)'); return null; }
        let text, r;
        try { text = fs.readFileSync(file, 'utf8'); r = JSON.parse(text); } catch (e) { this.drop(file, 'not JSON'); return null; }
        if (!r || r.app !== APP || r.schema !== 1) return false;
        return text;
    }

    drop(file, why) {
        try { fs.unlinkSync(file); } catch (e) { /* gone */ }
        if (why) this.log('dropped ' + path.basename(file) + ': ' + why);
    }

    /** One POST in the child as the internet uid: resolves {status, body} or {error}. */
    post(url, body) {
        return new Promise((resolve) => {
            let child;
            try {
                const ids = this.o.noSetuid ? {} : { uid: this.uid, gid: this.uid };
                child = cp.spawn(this.o.node, [this.o.postScript], Object.assign(ids, { cwd: '/', env: {}, stdio: ['pipe', 'pipe', 'ignore'] }));
            } catch (e) { resolve({ error: e.message }); return; }
            const chunks = [];
            let done = false;
            const finish = (v) => { if (done) return; done = true; clearTimeout(t); resolve(v); };
            const t = setTimeout(() => { try { child.kill('SIGKILL'); } catch (e) { /* gone */ } finish({ error: 'timeout' }); }, this.o.timeoutMs + 5000);
            child.on('error', (e) => finish({ error: e.message }));
            child.stdin.on('error', () => {});
            child.stdout.on('data', (c) => chunks.push(c));
            child.on('close', () => {
                let v = null;
                try { v = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { /* none */ }
                finish(v || { error: 'no answer from post.js' });
            });
            child.stdin.end(JSON.stringify({ url: url, body: body, timeoutMs: this.o.timeoutMs, lease: this.o.lease }));
        });
    }

    /** One round. Resolves the number of files sent. */
    async round() {
        if (this.busy) return 0;
        this.busy = true;
        try { return await this._round(); } finally { this.busy = false; this.writeStatus(); }
    }

    async _round() {
        const url = this.endpoint();
        if (!url) { this.state = 'no endpoint'; this.once('state', 'idle: no endpoint configured (endpoint.txt)'); return 0; }
        const files = this.files();
        if (!fs.existsSync(this.o.lease)) { this.state = 'no uplink'; this.once('state', 'waiting: the uplink is not connected (' + this.o.lease + ')'); return 0; }
        if (!files.length) { this.state = 'nothing to send'; this.once('state', ''); return 0; }
        if (this.uid === null) {
            try { this.uid = this.o.pickUid(); } catch (e) { this.uid = null; this.once('uid', 'internet uid: ' + e.message); }
        }
        if (this.uid === null) { this.state = 'no internet uid'; this.once('state', 'waiting: no internet uid'); return 0; }
        this.state = 'sending';
        this.once('state', '');
        let sent = 0, refused = 0;
        for (let i = 0; i < files.length && i < PER_ROUND; i++) {
            const text = this.load(files[i]);
            if (!text) continue;
            const r = await this.post(url, text);
            this.last = r.error ? { at: Date.now(), error: String(r.error).slice(0, 80) } : { at: Date.now(), status: r.status };
            if (r.error) { this.state = 'send failed'; this.once('net', 'send failed: ' + r.error); break; }
            this.once('net', '');
            if (r.status >= 200 && r.status < 300) { this.drop(files[i]); sent++; this.sent++; this.state = 'ok'; continue; }
            if (r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429) {
                this.drop(files[i], 'refused by the server (' + r.status + ')');
                refused++;
                continue;
            }
            this.state = 'server ' + r.status;
            this.once('net', 'server answered ' + r.status + ': trying again later');
            break;
        }
        if (sent || refused) this.log('sent ' + sent + (refused ? ', refused ' + refused : '') + ', left ' + (files.length - sent - refused));
        return sent;
    }

    start() {
        this.log('threeads-telemetry-d ' + VERSION + ': started');
        this.writeStatus('started');
        const loop = (ms) => {
            this.timer = setTimeout(() => {
                this.round().catch((e) => this.log('round: ' + (e && e.message || e))).then(() => loop(this.o.everyMs));
            }, ms);
        };
        loop(this.o.firstMs);
    }

    stop() { clearTimeout(this.timer); }
}

if (require.main === module) {
    const s = new Sender();
    s.start();
    process.on('SIGTERM', () => { s.stop(); process.exit(0); });
}

module.exports = { Sender, APP, NAME_RE, MAX_BYTES, PER_ROUND, STATUS, VERSION };
