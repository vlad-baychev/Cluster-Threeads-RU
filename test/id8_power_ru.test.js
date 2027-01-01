// SPDX-License-Identifier: MIT
'use strict';
const assert = require('assert');
const Power = require('../apps/threeads_cluster/id8_power');
const spec = require('../apps/threeads_cluster/app.json');
const IFACE = 'de.bmw.infotainment.drivingexcitement.FES';
const FIELD = 'statusActualValueTorque2';
const none = { nm: null, hp: null };
const packet = raw => ({ actualValueTorqueCrankshaft: raw });
const tick = () => new Promise(resolve => setImmediate(resolve));

async function exercise() {
    const config = spec.signals[IFACE];
    assert(config._optional);
    assert.strictEqual(config._instances, '1');
    assert.deepStrictEqual(Object.keys(config).filter(k => k[0] !== '_'), [FIELD]);
    assert.strictEqual(config[FIELD], 's');
    for (const raw of [undefined, null, false, '', '2100', 2047.5, 4095, 65535, -1, NaN, Infinity]) {
        assert.strictEqual(Power.decode(packet(raw)), null);
    }
    assert.strictEqual(Power.decode(packet(1900)), 0);
    assert.strictEqual(Power.decode(packet(2047)), 0);
    assert.strictEqual(Power.decode(packet(2048)), 0.5);
    assert.strictEqual(Power.decode(packet(4094)), 1023.5);
    console.log('ok ID8 Sport reads only crankshaft torque and excludes empty, corrupt and sentinel values');

    let now = 1000, reject = false, pending = null;
    const proxies = [];
    const power = Power.observe({
        proxy(iface, id) {
            const p = { iface, id, shutdown() { this.closed = true; } };
            proxies.push(p);
            return pending || p;
        },
        onAvailable(p, cb) { p.available = cb; },
        on(p, field, cb) {
            p.field = field;
            p.receive = cb;
            if (reject) throw new Error('test refusal');
        }
    }, () => now);
    const read = () => power.update(true, 3000, now);
    assert.deepStrictEqual(power.update(false), none);
    assert.strictEqual(proxies.length, 0);
    assert.deepStrictEqual(read(), none);
    await tick();
    const p = proxies[0];
    assert.deepStrictEqual([p.iface, p.id, p.field], [IFACE, '1', FIELD]);
    p.receive(packet(2948));
    assert.deepStrictEqual(read(), { nm: 451, hp: 192 }); // 450.5 Nm, not rounded until display
    for (const rpm of [null, undefined, '2000', NaN, -100, 65535 / 4]) {
        assert.deepStrictEqual(power.update(true, rpm, now), { nm: 451, hp: null });
    }
    for (const at of [undefined, null, NaN, now + 1, now - 501]) {
        assert.deepStrictEqual(power.update(true, 3000, at), { nm: 451, hp: null });
    }
    now += 900;
    assert.deepStrictEqual(read(), { nm: 451, hp: null });
    now += 100;
    assert.deepStrictEqual(read(), none);
    p.receive(packet(2047));
    assert.deepStrictEqual(read(), { nm: 0, hp: 0 });
    p.receive(packet(4095));
    assert.deepStrictEqual(read(), none);
    console.log('ok ID8 Sport computes metric horsepower only from two recent, near-synchronous readings');

    p.receive(packet(2447));
    p.available(false);
    p.receive(packet(2447));
    p.available(true);
    assert.deepStrictEqual(read(), none);
    p.receive(packet(2447));
    assert.deepStrictEqual(read(), { nm: 200, hp: 85 });
    now -= 10;
    assert.deepStrictEqual(read(), none);
    now += 10;
    assert.deepStrictEqual(read(), none);
    assert.deepStrictEqual(power.update(false), none);
    await tick();
    assert(p.closed);
    reject = true;
    read();
    await tick();
    assert(proxies[1].closed);
    reject = false;
    assert.deepStrictEqual(read(), none);
    assert.strictEqual(proxies.length, 2);
    now += 2000;
    read();
    await tick();
    proxies[1].receive(packet(2447));
    p.receive(packet(2447));
    assert.deepStrictEqual(read(), none);
    proxies[2].receive(packet(2847));
    assert.deepStrictEqual(read(), { nm: 400, hp: 171 });
    power.update(false);
    let resolve;
    pending = new Promise(r => { resolve = r; });
    read();
    power.stop();
    resolve(proxies[3]);
    await tick();
    assert(proxies[2].closed && proxies[3].closed);
    assert.deepStrictEqual(read(), none);
    assert.strictEqual(proxies.length, 4);
    console.log('ok ID8 Sport clears on disconnect or suspension, backs off after faults and retires late FES callbacks');
}
exercise().catch(e => { console.error(e); process.exitCode = 1; });
