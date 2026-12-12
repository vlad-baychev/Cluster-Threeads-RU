// SPDX-License-Identifier: MIT
'use strict';
// node native/threeads-telemetry-d/test/test_sender.js: the sender against a local HTTPS-less fake (post is replaced),
// the uid pick on a fake root, and post.js against a local HTTP server's refusal (https only).
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Sender } = require('../sender');
const uid = require('../uid');
const post = require('../post');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ttd-'));
const mk = (p) => { fs.mkdirSync(p, { recursive: true }); return p; };
const tests = [];
const test = (n, f) => tests.push([n, f]);

function setup(name) {
    const root = mk(path.join(tmp, name));
    const out = mk(path.join(root, 'oap', 'oap_12345', 'data', 'telemetry', 'outbox'));
    fs.writeFileSync(path.join(root, 'endpoint.txt'), 'https://example.invalid/v1/report\n');
    fs.writeFileSync(path.join(root, 'lease.json'), '{"dns":["1.1.1.1"]}');
    const report = (at) => JSON.stringify({ schema: 1, id: 'a'.repeat(32), app: 'threeads_cluster', version: '0.13.0', at: at, signs: [], incidents: [] });
    const logs = [];
    const s = new Sender({ oap: path.join(root, 'oap'), lease: path.join(root, 'lease.json'), endpointFile: path.join(root, 'endpoint.txt'),
        pickUid: () => 4242, log: (m) => logs.push(m) });
    return { root, out, report, s, logs };
}

test('sends oldest first and deletes what the server took', async () => {
    const t = setup('ok');
    fs.writeFileSync(path.join(t.out, '2000-2.json'), t.report(2000));
    fs.writeFileSync(path.join(t.out, '1000-1.json'), t.report(1000));
    fs.writeFileSync(path.join(t.out, '3000-3.json.tmp'), 'half');
    const seen = [];
    t.s.post = (url, body) => { seen.push(JSON.parse(body).at); return Promise.resolve({ status: 204, body: '' }); };
    assert.strictEqual(await t.s.round(), 2);
    assert.deepStrictEqual(seen, [1000, 2000]);
    assert.deepStrictEqual(fs.readdirSync(t.out), ['3000-3.json.tmp']);
    assert.strictEqual(t.s.uid, 4242);
});

test('keeps files on network errors and 5xx / 429, drops them on a 4xx refusal', async () => {
    const t = setup('err');
    fs.writeFileSync(path.join(t.out, '1000-1.json'), t.report(1000));
    fs.writeFileSync(path.join(t.out, '2000-2.json'), t.report(2000));
    t.s.post = () => Promise.resolve({ error: 'ECONNRESET' });
    assert.strictEqual(await t.s.round(), 0);
    assert.strictEqual(fs.readdirSync(t.out).length, 2);
    t.s.post = () => Promise.resolve({ status: 503 });
    await t.s.round();
    t.s.post = () => Promise.resolve({ status: 429 });
    await t.s.round();
    assert.strictEqual(fs.readdirSync(t.out).length, 2);
    let n = 0;
    t.s.post = () => Promise.resolve(n++ === 0 ? { status: 400 } : { status: 200 });
    assert.strictEqual(await t.s.round(), 1);
    assert.strictEqual(fs.readdirSync(t.out).length, 0);
    assert.ok(t.logs.some((l) => /refused by the server \(400\)/.test(l)));
    assert.ok(t.logs.every((l) => !/threeads_cluster|signs/.test(l)), 'no report content in the log');
});

test('idle without an endpoint or an uplink; broken files dropped, foreign ones left', async () => {
    const t = setup('idle');
    fs.writeFileSync(path.join(t.out, '1000-1.json'), t.report(1000));
    let posts = 0;
    t.s.post = () => { posts++; return Promise.resolve({ status: 200 }); };
    fs.writeFileSync(path.join(t.root, 'endpoint.txt'), '');
    await t.s.round();
    fs.writeFileSync(path.join(t.root, 'endpoint.txt'), 'http://plain.example/x');
    await t.s.round();
    fs.writeFileSync(path.join(t.root, 'endpoint.txt'), 'https://example.invalid/v1/report');
    fs.unlinkSync(path.join(t.root, 'lease.json'));
    await t.s.round();
    assert.strictEqual(posts, 0);
    assert.ok(t.logs.some((l) => /no endpoint/.test(l)) && t.logs.some((l) => /uplink is not connected/.test(l)));
    fs.writeFileSync(path.join(t.root, 'lease.json'), '{}');
    fs.writeFileSync(path.join(t.out, '0500-0.json'), '{broken');
    fs.writeFileSync(path.join(t.out, '0600-0.json'), JSON.stringify({ schema: 1, app: 'other' }));
    await t.s.round();
    assert.strictEqual(posts, 1);
    assert.deepStrictEqual(fs.readdirSync(t.out).sort(), ['0600-0.json']);
});

test('the internet uid: above MainApp ranges, skips taken ones, kept, written for the uplink', () => {
    const r = mk(path.join(tmp, 'uidroot'));
    mk(path.join(r, 'mainapp', 'config'));
    fs.writeFileSync(path.join(r, 'mainapp', 'config', 'base.json'), JSON.stringify({ usableUidsAndGids: { min: 20000, max: 29999 }, mainAppUids: [12201] }));
    mk(path.join(r, 'etc'));
    fs.writeFileSync(path.join(r, 'etc', 'passwd'), 'root:x:0:0::/root:/bin/sh\nx:x:30000:30000::/:/bin/false\n');
    fs.writeFileSync(path.join(r, 'etc', 'group'), 'root:x:0:\n');
    mk(path.join(r, 'tools', 'mgu-uplink', 'uids.d'));
    fs.writeFileSync(path.join(r, 'tools', 'mgu-uplink', 'uids.d', 'other'), '30001\n');
    mk(path.join(r, 'tools', 'jap-x', 'state'));
    fs.writeFileSync(path.join(r, 'tools', 'jap-x', 'state', 'uids.json'), '{"web":30002}');
    const o = { etc: path.join(r, 'etc'), proc: path.join(r, 'proc'), oap: path.join(r, 'oap'), tools: path.join(r, 'tools'),
        mainapps: [path.join(r, 'mainapp')], state: path.join(r, 'tools', 'threeads-telemetry-d', 'state') };
    mk(path.join(r, 'tools', 'threeads-telemetry-d'));
    assert.strictEqual(uid.pick(o), 30003);
    assert.strictEqual(fs.readFileSync(path.join(r, 'tools', 'mgu-uplink', 'uids.d', 'threeads-telemetry-d'), 'utf8'), '30003\n');
    assert.strictEqual(fs.readFileSync(path.join(o.state, 'internet-uids'), 'utf8'), '30003\n');
    fs.writeFileSync(path.join(r, 'etc', 'passwd'), 'root:x:0:0::/root:/bin/sh\n');
    assert.strictEqual(uid.pick(o), 30003, 'kept while free');
    fs.writeFileSync(path.join(r, 'tools', 'mgu-uplink', 'uids.d', 'other'), '30003\n');
    assert.strictEqual(uid.pick(o), 30000, 'taken by someone else: picked again');
    assert.strictEqual(uid.pick(Object.assign({}, o, { mainapps: [path.join(r, 'none')] })), null);
});

test('post.js: https only, lease servers read', (done) => new Promise((resolve) => {
    fs.writeFileSync(path.join(tmp, 'l.json'), '{"dns":["10.0.0.1","127.0.0.1:5354",3]}');
    assert.deepStrictEqual(post.leaseServers(path.join(tmp, 'l.json')), ['10.0.0.1', '127.0.0.1:5354']);
    assert.deepStrictEqual(post.leaseServers(path.join(tmp, 'none.json')), []);
    post.post({ url: 'http://example.com/' }, (v) => { assert.strictEqual(v.error, 'https only'); resolve(); });
}));

test('the real child: post.js run by the sender (no setuid) reports a connection error, file kept', async () => {
    const t = setup('child');
    fs.writeFileSync(path.join(t.root, 'endpoint.txt'), 'https://127.0.0.1:1/v1/report');
    fs.writeFileSync(path.join(t.out, '1000-1.json'), t.report(1000));
    t.s.o.noSetuid = true;
    t.s.o.timeoutMs = 3000;
    assert.strictEqual(await t.s.round(), 0);
    assert.strictEqual(fs.readdirSync(t.out).length, 1);
    assert.ok(t.logs.some((l) => /send failed: .*ECONNREFUSED/.test(l)), t.logs.join('\n'));
});

test('0.1.2: status in each telemetry folder (state, count, last answer, no content); never through a link', async () => {
    const t = setup('status');
    fs.writeFileSync(path.join(t.out, '1000-1.json'), t.report(1000));
    t.s.post = () => Promise.resolve({ status: 204 });
    await t.s.round();
    const tel = path.dirname(t.out);
    const st = JSON.parse(fs.readFileSync(path.join(tel, 'sender.json'), 'utf8'));
    assert.strictEqual(st.state, 'ok');
    assert.strictEqual(st.sent, 1);
    assert.strictEqual(st.last.status, 204);
    assert.ok(typeof st.at === 'number' && st.v === '0.1.2');
    assert.ok(!/threeads_cluster|aaaa/.test(JSON.stringify(st)), 'nothing of the report');
    await t.s.round();
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(tel, 'sender.json'), 'utf8')).state, 'nothing to send');
    fs.unlinkSync(path.join(t.root, 'lease.json'));
    await t.s.round();
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(tel, 'sender.json'), 'utf8')).state, 'no uplink');
    // an app that makes its telemetry folder a link to a root folder: neither read nor written
    const victim = mk(path.join(t.root, 'victim', 'outbox'));
    fs.writeFileSync(path.join(victim, '5000-1.json'), t.report(5000));
    const bad = mk(path.join(t.root, 'oap', 'oap_999', 'data'));
    fs.symlinkSync(path.dirname(victim), path.join(bad, 'telemetry'));
    fs.writeFileSync(path.join(t.root, 'lease.json'), '{}');
    let posted = 0;
    t.s.post = () => { posted++; return Promise.resolve({ status: 204 }); };
    await t.s.round();
    assert.strictEqual(posted, 0, 'the linked outbox is not read');
    assert.ok(fs.existsSync(path.join(victim, '5000-1.json')), 'nor deleted');
    assert.ok(!fs.existsSync(path.join(t.root, 'victim', 'sender.json')), 'no status written through the link');
    // a planted link in place of the temp file is replaced, not followed
    fs.writeFileSync(path.join(t.root, 'target.txt'), 'keep');
    fs.symlinkSync(path.join(t.root, 'target.txt'), path.join(tel, '.sender.json.tmp'));
    t.s.writeStatus();
    assert.strictEqual(fs.readFileSync(path.join(t.root, 'target.txt'), 'utf8'), 'keep');
});

(async () => {
    let failed = 0;
    for (const [n, f] of tests) {
        try { await f(); } catch (e) { failed++; console.log('FAIL ' + n + '\n  ' + (e && e.stack || e)); }
    }
    fs.rmSync(tmp, { recursive: true, force: true });
    if (failed) { console.log(failed + ' failed'); process.exit(1); }
    console.log(tests.length + ' tests OK');
})();
