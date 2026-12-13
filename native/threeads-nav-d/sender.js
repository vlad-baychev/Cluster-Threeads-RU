// SPDX-License-Identifier: MIT
'use strict';
// Dedicated optional Store component. Never opens the original telemetry outbox.
// The network process only receives a validated snapshot. It has no read access to OAP files.
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const crypto = require('crypto');
const W = require('./nav_wire');
const ROOT = '/var/opt/public/oap';
const RUNTIME = '/run/threeads-nav-d';
const LEASE = '/run/mgu-uplink/lease.json';
const POST = path.join(__dirname, 'post.js');
const TTL = 22000;
function dir(d) { try { return fs.lstatSync(d).isDirectory(); } catch (e) { return false; } }
function list(root) {
    return fs.readdirSync(root).filter((n) => /^oap_[0-9]+$/.test(n)).map((n) => path.join(root, n, 'data'))
        .filter((d) => dir(path.dirname(d)) && dir(d) && fs.existsSync(path.join(d, W.FILE)));
}
function fresh(d, host, now) {
    // All sender file access is fixed-name. Never pass a path supplied in a report to the filesystem.
    let fd;
    try {
        const f = path.join(d, W.FILE);
        if (!fs.lstatSync(f).isFile()) return null;
        fd = fs.openSync(f, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
        const stat = fs.fstatSync(fd);
        if (!stat.isFile() || stat.nlink !== 1 || stat.size < 1 || stat.size > 4096) return null;
        const b = Buffer.alloc(stat.size);
        if (fs.readSync(fd, b, 0, stat.size, 0) !== b.length) return null;
        const data = JSON.parse(b.toString('utf8'));
        if (!data || !host || data.host !== host || !Number.isSafeInteger(data.until) ||
            data.until <= now || data.until - now > TTL || !W.valid(data.report)) return null;
        return { report: data.report, owner: stat.uid, group: stat.gid };
    } catch (e) { return null; }
    finally { if (fd !== undefined) fs.closeSync(fd); }
}
// The only file written to OAP is a legacy receipt, as the same unprivileged user as the report.
function acknowledge(d, item, state) {
    if (!Number.isInteger(item.owner) || item.owner < 1 || !Number.isInteger(item.group) || item.group < 1) return false;
    const r = item.report;
    const body = JSON.stringify({ code: r.code, sec: r.sec, state: state });
    const child = cp.spawnSync(process.execPath, [path.join(__dirname, 'receipt.js'), d], {
        env: {}, cwd: '/', input: body, stdio: ['pipe', 'ignore', 'ignore'], timeout: 2000, uid: item.owner, gid: item.group
    });
    return !child.error && !child.signal && child.status === 0;
}

// Separate from the POST and OAP permissions. Only the service can replace this
// file. Session binding is a correlation check, never a network credential.
function publishReceipt(root, r, state) {
    if (['ok', 'offline', 'denied', 'failed', 'tls', 'retry', 'invalid', 'uid'].indexOf(state) < 0) return false;
    const d = fs.lstatSync(root);
    if (d.isSymbolicLink() || !d.isDirectory() || d.uid !== 0 ||
        (process.platform !== 'win32' && (d.mode & 0o022))) return false;
    const file = path.join(root, 'receipt.json'), tmp = file + '.tmp';
    const digest = crypto.createHash('sha256').update(r.code + ':' + r.sec + ':' + state).digest('hex');
    let fd;
    try {
        // A crash before rename may have left this fixed temporary file.
        try { fs.unlinkSync(tmp); } catch (e) { if (e.code !== 'ENOENT') throw e; }
        fd = fs.openSync(tmp, 'wx', 0o600);
        fs.writeFileSync(fd, JSON.stringify({ digest: digest, sec: r.sec, state: state }));
        fs.fchmodSync(fd, 0o644);
        fs.closeSync(fd);
        fd = undefined;
        fs.renameSync(tmp, file);
        return true;
    } finally {
        if (fd !== undefined) fs.closeSync(fd);
    }
}
function post(uid, url, report) {
    if (!Number.isInteger(uid) || uid < 1 || !W.host(url) || !W.valid(report)) return Promise.resolve('invalid');
    return new Promise((resolve) => {
        const child = cp.spawn(process.execPath, [POST], { uid: uid, gid: uid, cwd: '/', env: {}, stdio: ['pipe', 'pipe', 'ignore'] });
        const timer = setTimeout(() => child.kill('SIGKILL'), 9500);
        const chunks = [];
        child.stdout.on('data', (b) => chunks.push(b));
        child.stdin.on('error', () => {});
        child.on('error', () => { clearTimeout(timer); resolve('failed'); });
        child.on('close', () => {
            clearTimeout(timer);
            try {
                const r = JSON.parse(Buffer.concat(chunks).toString('utf8'));
                resolve(result(r));
            } catch (e) { resolve('failed'); }
        });
        child.stdin.end(JSON.stringify({ url: url, body: JSON.stringify(report), lease: LEASE, timeoutMs: 7000 }));
    });
}
function result(r) {
    if (r.status === 204) return 'ok';
    if (r.status === 403) return 'denied';
    if (r.status === 400 || r.status === 413) return 'invalid';
    if (r.status === 429) return 'retry';
    if (/certificate|SSL|TLS/i.test(r.error || '')) return 'tls';
    return 'failed';
}
class Sender {
    constructor(opts) {
        this.o = Object.assign({ root: ROOT, runtimeDir: RUNTIME, now: Date.now, ack: acknowledge, send: post,
            log: (msg) => console.warn(msg),
            online: () => fs.existsSync(LEASE), pick: () => require('./uid').pick(),
            endpoint: () => fs.readFileSync(W.CONFIG, 'utf8').trim() }, opts || {});
        this.previous = {};
        this.uid = null;
        this.receiptWarning = '';
    }
    notify(d, item, state) {
        let runtime = false, legacy = false;
        try { runtime = publishReceipt(this.o.runtimeDir, item.report, state); } catch (e) { /* independent fallback */ }
        try { legacy = this.o.ack(d, item, state) !== false; } catch (e) { /* already tried runtime */ }
        const warning = (runtime ? '' : ' runtime') + (legacy ? '' : ' app');
        if (warning && warning !== this.receiptWarning) this.o.log('threeads-nav-d: receipt unavailable:' + warning);
        this.receiptWarning = warning;
    }
    async round() {
        const o = this.o, url = o.endpoint(), host = W.host(url);
        if (!host) return;
        const old = this.previous;
        this.previous = {};
        for (const d of list(o.root)) {
            const item = fresh(d, host, o.now());
            if (!item) continue;
            const r = item.report, key = r.code + '-' + r.sec;
            this.previous[d] = key;
            if (old[d] === key) continue;
            if (!o.online()) { this.notify(d, item, 'offline'); continue; }
            if (!this.uid) {
                try { this.uid = o.pick(); } catch (e) { this.uid = null; }
            }
            if (!Number.isInteger(this.uid) || this.uid < 1) { this.notify(d, item, 'uid'); continue; }
            const check = (allowNewer) => {
                if (o.endpoint() !== url || !dir(path.dirname(d)) || !dir(d)) return false;
                const f = fresh(d, host, o.now());
                return f && f.report.code === r.code && f.owner === item.owner &&
                    (f.report.sec === r.sec || (allowNewer && f.report.sec > r.sec && f.report.sec - r.sec < 30));
            };
            if (!check(false)) continue;
            let state;
            try { state = await o.send(this.uid, url, r); } catch (e) { state = 'failed'; }
            // The app may have replaced its snapshot during the POST. Return
            // the actual completed second only while the same session exists.
            if (check(true)) this.notify(d, item, state);
        }
    }
}
if (require.main === module) {
    const sender = new Sender();
    const tick = () => sender.round().catch(() => {}).then(() => setTimeout(tick, 5000));
    tick();
}
module.exports = { Sender, result, fresh };
