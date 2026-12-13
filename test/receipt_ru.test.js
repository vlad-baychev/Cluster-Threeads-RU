// SPDX-License-Identifier: MIT
'use strict';
// Offline only. Real temporary files for both directions, a stub for every POST.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { Sender, result } = require('../native/threeads-nav-d/sender');
const { Session, capture } = require('../apps/threeads_cluster/nav_report');
const W = require('../apps/threeads_cluster/nav_wire');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'threeads-receipt-'));
const runtimeDir = path.join(work, 'run');
const dataDir = path.join(work, 'oap_12345', 'data');
const ack = path.join(dataDir, W.STATUS), snapshot = path.join(dataDir, W.FILE);
const shared = path.join(runtimeDir, 'receipt.json');
const host = 'nav.example.org';
const config = 'https://' + host + W.PATH;
let t = 1000000, posts = 0, legacy = 0;
const warnings = [];
const sample = () => capture({ texts: true, ready: true }, { refs: { turn: {} } },
    { cp: 1, cluster: 1, guidance: 1, carplay: 1, provider: 'cp' }, true, true, false);
const session = new Session({ dataDir, runtimeDir, sample, now: () => t, mono: () => t, endpoint: () => host });
const base = { root: work, runtimeDir, now: () => t, endpoint: () => config, online: () => true,
    pick: () => 12345, send: async () => { posts++; return result({ status: 204 }); },
    ack: () => { legacy++; return false; }, log: (msg) => warnings.push(msg) };
function tick(sec) { t += sec * 1000; session.tick(); }
function local(sec, state) {
    fs.writeFileSync(ack, JSON.stringify({ code: session.r.code, sec, state }));
}
function read() { return JSON.parse(fs.readFileSync(shared, 'utf8')); }
async function run() {
    fs.mkdirSync(path.dirname(dataDir));
    fs.mkdirSync(dataDir);
    fs.mkdirSync(runtimeDir, 0o755);
    const sender = new Sender(base);
    assert(session.start(false));
    await sender.round();
    assert(!posts && !fs.existsSync(snapshot) && !fs.existsSync(shared));
    session.stop();
    assert(session.start(true));
    await sender.round();
    await sender.round();
    assert.strictEqual(posts, 1);
    assert.strictEqual(legacy, 1);
    assert.strictEqual(warnings.length, 1);
    assert.deepStrictEqual(fs.readdirSync(runtimeDir), ['receipt.json']);
    const first = read();
    assert.deepStrictEqual(Object.keys(first).sort(), ['digest', 'sec', 'state']);
    assert.strictEqual(first.digest, crypto.createHash('sha256').update(session.r.code + ':0:ok').digest('hex'));
    assert(!JSON.stringify(first).includes(session.r.code));
    if (process.platform !== 'win32') assert.strictEqual(fs.statSync(shared).mode & 0o777, 0o644);
    tick(4); // skipped second 3
    assert.strictEqual(session.delivery, 'Доставлено');
    console.log('ok consent, real runtime receipt, missed timer boundary, no plaintext code, no duplicate POST');
    local(4, 'offline');
    assert.strictEqual(session.receipt(), 'Нет связи mgu-uplink');
    tick(11);
    sender.o.send = async () => { posts++; return result({ status: 403 }); };
    sender.o.ack = () => { throw Error('legacy unavailable'); };
    await sender.round();
    assert(session.receipt().includes('код сеанса'));
    session.stop();
    assert(session.delivery.includes('код сеанса'));
    assert(!fs.existsSync(ack) && !fs.existsSync(snapshot));
    assert(session.start(true));
    assert.strictEqual(session.delivery, 'Ожидание отправки');
    tick(16);
    assert.strictEqual(session.receipt(), 'Ожидание отправки');
    await sender.round();
    const good = read();
    for (const bad of [Object.assign({}, good, { state: 'ok' }), Object.assign({}, good, { sec: 1 }),
        Object.assign({}, good, { digest: '0'.repeat(64) }), Object.assign({}, good, { code: 'extra' })]) {
        fs.writeFileSync(shared, JSON.stringify(bad));
        assert.strictEqual(session.receipt(), 'Ожидание отправки');
    }
    fs.writeFileSync(shared, JSON.stringify(good));
    assert(session.receipt().includes('код сеанса'));
    tick(30);
    assert(session.delivery.includes('QR-отчёт'));
    console.log('ok most recent wins, manual stop, 403, other sessions, tampering and stale receipts');

    // Simulate 0.1.0 writing only a local receipt even if runtime storage is absent.
    const unavailable = path.join(work, 'unavailable');
    const old = new Sender(Object.assign({}, base, { runtimeDir: unavailable,
        ack: (d, item, state) => local(item.report.sec, state) }));
    await old.round();
    assert.strictEqual(session.receipt(), 'Доставлено');
    const count = posts;
    await old.round();
    assert.strictEqual(posts, count);
    tick(15);
    const neither = new Sender(Object.assign({}, base, { runtimeDir: unavailable }));
    await neither.round();
    await neither.round();
    assert.strictEqual(posts, count + 1);
    assert(warnings.some((m) => /runtime app/.test(m)));
    tick(16);
    assert(session.receipt().includes('QR-отчёт'));
    console.log('ok legacy fallback and failure of both return paths without repeat submission');

    const linked = path.join(work, 'linked');
    fs.symlinkSync(runtimeDir, linked, process.platform === 'win32' ? 'junction' : 'dir');
    const previous = fs.readFileSync(shared);
    const refused = new Sender(Object.assign({}, base, { runtimeDir: linked }));
    await refused.round();
    assert.deepStrictEqual(fs.readFileSync(shared), previous);
    fs.unlinkSync(linked);
    sender.o.online = () => false;
    await sender.round();
    assert.strictEqual(session.receipt(), 'Нет связи mgu-uplink');
    sender.o.online = () => true;
    tick(15);
    sender.o.pick = () => { throw Error('unavailable'); };
    sender.uid = null;
    await sender.round();
    assert.strictEqual(session.receipt(), 'Сервис отправки не готов');
    console.log('ok symlink runtime rejected, offline and UID states reach the app');

    tick(15);
    const slow = new Sender(Object.assign({}, base, { send: async () => { tick(15); return 'ok'; } }));
    const sec = session.r.sec;
    await slow.round();
    assert.strictEqual(read().sec, sec);
    assert.strictEqual(session.receipt(), 'Доставлено');
    const other = new Sender(Object.assign({}, base, { send: async () => {
        session.stop(); assert(session.start(true)); return 'failed';
    } }));
    const before = fs.readFileSync(shared);
    await other.round();
    assert.deepStrictEqual(fs.readFileSync(shared), before);
    assert.strictEqual(session.receipt(), 'Ожидание отправки');
    tick(899);
    await sender.round();
    tick(1);
    assert(!session.running && !fs.existsSync(snapshot));
    assert.strictEqual(session.delivery, 'Сервис отправки не готов');
    console.log('ok in-flight replacement, late completion after restart ignored, timed stop reads final receipt');
    assert(session.start(true));
    const direct = new Sender({ runtimeDir, log: () => {} });
    direct.notify(dataDir, { report: session.r, owner: 12345, group: 0 }, 'ok');
    assert.strictEqual(session.receipt(), 'Доставлено');
    assert(!fs.existsSync(ack));
    t += 32000;
    session.stop();
    assert(session.delivery.includes('QR-отчёт'));
    console.log('ok runtime is independent of group zero and sleep before stop expires old receipts');
}
run().catch((e) => { console.error(e); process.exitCode = 1; }).then(() => {
    session.stop();
    const tmp = fs.realpathSync(work);
    assert.strictEqual(path.dirname(tmp), fs.realpathSync(os.tmpdir()));
    assert(path.basename(tmp).startsWith('threeads-receipt-'));
    fs.rmSync(tmp, { recursive: true, force: true });
});
