'use strict';
const assert = require('assert');
const { BmwLimit, STALE_MS } = require('../apps/threeads_cluster/bmw_limit');
const tick = () => new Promise(resolve => setImmediate(resolve));
const sli = value => ({ xSpeedLimitAssist: {
    sliUnit: 1, sliSure: 1, sliSupState: 0, sliShape: 1, sliState: 1, sliValue: value / 5
} });
const dass = { presentClassLimitSpeed: 12, unitOfMeasurementSpeedLimit: 0,
    presentWithdrawalLimitSpeed: 1, displaySupplementalSign: 0 };

function harness(mode, fail) {
    const h = { mode, now: 0, proxies: [], reads: [], shared: [] };
    const signals = {
        proxy(name) {
            const p = {
                name, closed: 0,
                getValue(key, timeout) {
                    assert.strictEqual(key, 'functionalLibraryData');
                    assert.strictEqual(timeout, 1000);
                    return new Promise((resolve, reject) => h.reads.push({ resolve, reject }));
                },
                shutdown() { this.closed++; }
            };
            h.proxies.push(p);
            return p;
        },
        onAvailable(p, callback) { p.available = callback; callback(true); },
        on(p, name, callback) {
            p.notify = callback;
            if (h.proxies.length <= fail) throw Error('temporary subscription failure');
        }
    };
    h.sync = () => { h.value = h.limit.sync(h.mode); };
    h.limit = new BmwLimit(signals, () => h.now, h.sync, (event, kind) => {
        h.shared.push(kind);
        return 'active';
    });
    h.sync();
    return h;
}

async function retry() {
    const h = harness('dass', 2);
    await tick();
    assert.strictEqual(h.limit.link(), 'error');
    assert.strictEqual(h.proxies[0].closed, 1);
    h.now = 2999; h.sync(); await tick();
    assert.strictEqual(h.proxies.length, 1);
    h.now++; h.sync(); h.sync(); await tick();
    assert.strictEqual(h.proxies.length, 2);
    h.now = 8999; h.sync(); await tick();
    assert.strictEqual(h.proxies.length, 2);
    h.now++; h.sync(); await tick();
    assert.strictEqual(h.proxies.length, 3);
    const current = h.proxies[2];
    assert.strictEqual(h.value, null);
    current.notify(dass);
    h.proxies[0].available(false);
    h.proxies[1].notify({});
    assert.strictEqual(h.value, 60);
    assert.strictEqual(h.reads.length, 0);
    h.now += STALE_MS;
    assert(h.limit.status(true).includes('нет обновлений'));
    h.sync();
    assert.strictEqual(h.value, null);
    h.mode = 'off'; h.sync(); await tick();
    assert.deepStrictEqual(h.proxies.map(p => p.closed), [1, 1, 1]);
    console.log('ok DASS retries failed subscriptions with backoff and rejects callbacks from retired proxies');
}

async function reconnect() {
    const h = harness('sli', 0);
    await tick();
    const p = h.proxies[0];
    assert.strictEqual(h.reads.length, 1);
    h.now = 120; p.available(false); p.available(true); await tick();
    assert.strictEqual(h.value, null);
    assert.strictEqual(h.reads.length, 2);
    h.reads[0].resolve(sli(120)); await tick();
    assert.deepStrictEqual(h.shared, []);
    h.reads[1].resolve(sli(60)); await tick();
    assert.strictEqual(h.value, 60);
    assert.deepStrictEqual(h.shared, ['get']);
    p.available(false);
    assert.strictEqual(h.value, null);
    assert.strictEqual(h.limit.displaySnapshot().value, null);
    p.notify(sli(90));
    assert.strictEqual(h.value, null);
    p.available(true); await tick();
    p.notify({ xSpeedLimitAssist: { sliState: 2 } });
    h.reads[2].resolve(sli(80)); await tick();
    assert.strictEqual(h.value, null);
    assert(h.limit.status(true).includes('отмена'));
    assert.deepStrictEqual(h.shared, ['get', 'notify']);
    h.limit.stop();
    console.log('ok SLI reconnect refreshes immediately and ignores previous reads and withdrawn limits');
}

async function stalled() {
    const h = harness('sli', 0);
    await tick();
    h.reads[0].resolve(sli(80)); await tick();
    assert.strictEqual(h.value, 80);
    h.now = 1500; h.sync(); await tick();
    assert.strictEqual(h.reads.length, 2);
    h.now = STALE_MS;
    assert.strictEqual(h.limit.displaySnapshot().value, null);
    h.sync(); h.sync(); await tick();
    assert.strictEqual(h.value, null);
    assert.strictEqual(h.reads.length, 3);
    h.reads[1].reject(Error('late')); await tick();
    h.now += 100; h.sync(); await tick();
    assert.strictEqual(h.reads.length, 3);
    h.reads[2].resolve(sli(50)); await tick();
    assert.strictEqual(h.value, 50);
    assert.strictEqual(h.proxies.length, 1);
    h.now += 1500; h.sync(); await tick();
    h.mode = 'off'; h.sync(); await tick();
    h.reads[3].resolve(sli(40)); await tick();
    assert.deepStrictEqual(h.shared, ['get', 'get']);
    assert.strictEqual(h.value, null);
    console.log('ok SLI polling recovers from a stalled read without extending the stale timeout or reviving stopped sessions');
}

Promise.all([retry(), reconnect(), stalled()]).catch(e => { console.error(e); process.exitCode = 1; });
