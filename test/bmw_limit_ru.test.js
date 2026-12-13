'use strict';
const assert = require('assert');
const { BmwLimit, decode, STALE_MS } = require('../apps/threeads_cluster/bmw_limit');
const later = () => new Promise((resolve) => setImmediate(resolve));
const tsr = (v) => Object.assign({ presentWithdrawalLimitSpeed: 1, unitOfMeasurementSpeedLimit: 0,
    displaySupplementalSign: 0, presentClassLimitSpeed: 12, nextClassLimitSpeed: 18 }, v);
const sli = (v) => ({ xSpeedLimitAssist: Object.assign({ sliState: 'ACTIVE_SPEED_LIMIT', sliUnit: 'SU_KMH',
    sliShape: 'CIRCLE', sliSure: 'SURE', sliSupState: 'NO_DISPLAY', sliValue: 'LIMIT_60', vsliValue: 'LIMIT_90' }, v) });
const ok = (msg) => console.log('ok ' + msg);
assert.strictEqual(decode('dass', tsr()), 60);
assert.strictEqual(decode('dass', tsr({ presentClassLimitSpeed: 2 })), 10);
for (const k of [null, 0, -1, 2.5, '8', 29, 31, 253, 254, 255, undefined])
    assert.strictEqual(decode('dass', tsr({ presentClassLimitSpeed: k })), null);
for (const m of [{ presentWithdrawalLimitSpeed: 2 }, { presentWithdrawalLimitSpeed: 3 },
    { unitOfMeasurementSpeedLimit: 1 }, { unitOfMeasurementSpeedLimit: 2 },
    { displaySupplementalSign: 1 }, { displaySupplementalSign: 15 }, { displaySupplementalSign: undefined }])
    assert.strictEqual(decode('dass', tsr(m)), null);
ok('DASS uses present metric classes only, no future, withdrawal, conditional or reserved values');
assert.strictEqual(decode('sli', sli()), 60);
assert.strictEqual(decode('sli', sli({ sliValue: 12, sliUnit: 1, sliShape: 2, sliState: 3, sliSure: 1, sliSupState: 0 })), 60);
assert.strictEqual(decode('sli', sli({ sliValue: 29, sliState: 4 })), 145);
for (const v of ['LIMIT', 'LIMIT_060', 'LIMIT_61', 'NO_DISPLAY', 'THREE_DASHES', 0, 61, 62, 255, undefined])
    assert.strictEqual(decode('sli', sli({ sliValue: v })), null);
for (const m of [{ sliState: 0 }, { sliState: 'ACTIVE_REPEAL_SIGN' }, { sliState: 5 }, { sliSure: 0 },
    { sliSupState: 'DISPLAY' }, { sliShape: 'NO_DISPLAY' }, { sliUnit: 'SU_MPH' }, { sliUnit: undefined }])
    assert.strictEqual(decode('sli', sli(m)), null);
assert.strictEqual(decode('sli', tsr()), null);
assert.strictEqual(decode('dass', sli()), null);
ok('SLI display enums and numbers, no mph, hidden, unsure or conditional signs');
async function exercise() {
    let now = 100, requests = 0, resolve, mode = 'off', last = null;
    const proxies = [];
    const signals = {
        proxy: async (name, id) => {
            assert.strictEqual(id, '1');
            const p = { name, closed: 0, shutdown() { this.closed++; },
                getValue(key) { assert.strictEqual(key, 'functionalLibraryData'); requests++;
                    return new Promise((done) => { resolve = done; }); } };
            proxies.push(p);
            return p;
        },
        onAvailable: async (p, fn) => { p.availability = fn; fn(true); },
        on: async (p, key, fn) => { p.key = key; p.send = fn; },
    };
    const b = new BmwLimit(signals, () => now, () => { last = b.sync(mode); });
    assert.strictEqual(b.sync(mode), null);
    assert.strictEqual(proxies.length, 0);
    mode = 'dass';
    b.sync(mode);
    await later();
    const d = proxies[0];
    assert.strictEqual(d.key, 'TrafficSignRecognition');
    for (let i = 0; i < 50; i++) { now += 500; d.send(tsr()); assert.strictEqual(last, 60); }
    assert.strictEqual(requests, 0);
    d.send(tsr({ presentClassLimitSpeed: 8 }));
    assert.strictEqual(last, 40);
    d.send(tsr({ presentWithdrawalLimitSpeed: 2 }));
    assert.strictEqual(last, null);
    assert(b.status(true).includes('отмена'));
    d.send(tsr({ displaySupplementalSign: 15 }));
    assert(b.status(true).includes('табличку'));
    assert.strictEqual(last, null);
    d.send(tsr());
    now += STALE_MS;
    assert.strictEqual(b.sync(mode), null);
    d.send(tsr());
    d.availability(false);
    assert.strictEqual(last, null);
    d.send(tsr());
    assert.strictEqual(b.sync(mode), null);
    d.availability(true);
    assert.strictEqual(last, null);
    ok('25 seconds of fresh DASS events, speed change, withdrawal, expiry and provider loss');
    mode = 'sli';
    b.sync(mode);
    await later();
    const p = proxies[1];
    assert.strictEqual(p.key, 'functionalLibraryData');
    assert.strictEqual(d.closed, 1);
    assert.strictEqual(requests, 1);
    d.send(tsr());
    assert.strictEqual(b.sync(mode), null);
    resolve(sli());
    await later();
    assert.strictEqual(last, 60);
    now += 1600;
    b.sync(mode);
    await later();
    assert.strictEqual(requests, 2);
    p.send(sli({ sliState: 2 }));
    resolve(sli());
    await later();
    assert(b.status(true).includes('отмена'));
    assert.strictEqual(last, null);
    assert.strictEqual(b.sync(mode), null);
    p.send(sli({ sliValue: 'LIMIT_90' }));
    assert.strictEqual(last, 90);
    now += 1800;
    b.sync(mode);
    await later();
    p.availability(false);
    resolve(sli());
    await later();
    assert.strictEqual(last, null);
    assert.strictEqual(b.sync(mode), null);
    mode = 'off';
    b.sync(mode);
    p.send(sli());
    await later();
    assert.strictEqual(p.closed, 1);
    assert.strictEqual(b.session, null);
    ok('SLI getter race, delayed messages, source change, availability and shutdown');
    const missing = new BmwLimit({ proxy: async () => { throw Error('missing'); } }, () => now, () => {});
    missing.sync('dass');
    await later();
    assert.strictEqual(missing.sync('dass'), null);
    assert(missing.status(true).includes('нет связи'));
    const delayed = new BmwLimit(signals, () => now, () => {});
    delayed.sync('sli');
    delayed.stop();
    await later();
    assert.strictEqual(proxies[2].closed, 1);
    ok('missing service and delayed setup after stop leave the sign hidden');
}
exercise().catch((e) => { console.error(e); process.exitCode = 1; });
