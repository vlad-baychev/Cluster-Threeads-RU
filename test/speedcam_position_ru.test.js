// SPDX-License-Identifier: MIT
'use strict';
const assert = require('assert');
const { Position } = require('../apps/threeads_cluster/speedcam_position');
const turn = () => new Promise(resolve => setImmediate(resolve));
const point = (i, fields) => Object.assign({
    latitude: 50 + i / 10000, longitude: 30, heading: 0,
    coordinatesValid: true, status: 'ON_ROAD', textDescription: 'DO_NOT_KEEP'
}, fields);

function harness(options) {
    const o = options || {}, proxies = [];
    let time = 100;
    const position = new Position({
        proxy(service, instance) {
            assert.strictEqual(service, 'de.bmw.infotainment.navigation.positioning.Positioning');
            assert.strictEqual(instance, 'Main_Instance');
            const p = {
                closed: 0, reads: [],
                shutdown() { ++p.closed; },
                getValue(key) { p.reads.push(key); return o.get ? o.get() : false; }
            };
            proxies.push(p);
            return o.open ? o.open(p) : p;
        },
        onAvailable(p, f) { p.up = f; f(o.up !== false); },
        on(p, k, f) {
            assert(!p[k]);
            if (o.fail === k) throw Error('unavailable');
            p[k] = f;
        }
    }, () => time);
    return {
        proxies, position, tick: (speed = 40) => position.sync(true, speed),
        add(ms) { time += ms; },
        async start() { assert.strictEqual(this.tick(), null); await turn(); return proxies[proxies.length - 1]; },
        fix(i, fields) {
            this.add(1000);
            this.tick();
            proxies[proxies.length - 1].currentLocation(point(i, fields));
            return this.tick();
        }
    };
}

async function run() {
    const h = harness();
    for (const off of [false, null, undefined, 'on', 1]) assert.strictEqual(h.position.sync(off, 40), null);
    assert.strictEqual(h.proxies.length, 0);
    const p = await h.start();
    assert.deepStrictEqual(p.reads, ['demoModeActive']);
    assert.strictEqual(h.fix(0), null);
    const f = h.fix(1, { status: 1 });
    assert.deepStrictEqual(f, { lat: 50.0001, lon: 30, heading: 0, at: 2100, speed: 40 });
    f.lon = 15;
    assert.strictEqual(h.tick(52).lon, 30);
    assert.strictEqual(h.tick(52).speed, 52);
    assert(!JSON.stringify(h.position.session).includes('DO_NOT_KEEP'));
    assert.strictEqual(h.fix(1).at, 2100);
    h.add(1000);
    assert.strictEqual(h.tick(), null);
    assert.strictEqual(h.position.session.point, null);
    assert.strictEqual(h.fix(2), null);
    assert(h.fix(3, { status: '1' }));
    assert.strictEqual(h.proxies.length, 1);
    assert.strictEqual(h.position.sync(false, 40), null);
    h.position.stop();
    p.currentLocation(point(4));
    await turn();
    assert.strictEqual(p.closed, 1);
    assert.strictEqual(h.position.session, null);
    console.log('ok opt-in only, one BMW proxy, minimal snapshot, duplicate expiry and clean shutdown');

    const geo = harness({ get: () => 0 });
    const demo = await geo.start();
    assert.strictEqual(geo.position.status(), 'ожидание позиции BMW');
    assert.strictEqual(geo.fix(0, { status: 2 }), null);
    assert.strictEqual(geo.position.status(), 'нет привязки к дороге');
    assert.strictEqual(geo.fix(1, { coordinatesValid: 1 }), null);
    assert.strictEqual(geo.fix(2, { coordinatesValid: 1, heading: 360 }).heading, 0);
    assert.strictEqual(geo.position.status(), 'GPS есть');
    demo.demoModeActive(1);
    assert.strictEqual(geo.tick(), null);
    assert.strictEqual(geo.position.status(), 'демо BMW');
    geo.position.stop();
    console.log('ok explicit BMW road, demo and position states, numeric flags, 360 degree north');
    const k = harness();
    const q = await k.start();
    for (const patch of [
        { status: 0 }, { status: 2 }, { status: 'OFF_ROAD' }, { coordinatesValid: 0 }, { coordinatesValid: '1' },
        { latitude: -91 }, { latitude: '50' }, { longitude: 181 }, { latitude: 0, longitude: 0 },
        { heading: null }, { heading: -1 }, { heading: 361 }, { heading: NaN }, { longitude: Infinity },
        { latitude: 51 }, { heading: 180 }
    ]) {
        assert.strictEqual(k.fix(0), null); await turn();
        assert(k.fix(1)); await turn();
        assert.strictEqual(k.fix(2, patch), null);
        await turn();
    }
    for (const bad of [null, NaN, -1, Infinity, '40', 65535 / 64]) {
        k.fix(0); await turn(); assert(k.fix(1)); await turn();
        assert.strictEqual(k.tick(bad), null);
        q.currentLocation(point(2));
        assert.strictEqual(k.tick(), null);
    }
    k.fix(0); await turn(); assert(k.fix(1)); await turn();
    k.add(4000); q.currentLocation(point(2)); assert.strictEqual(k.tick(), null); await turn();
    k.fix(0); assert(k.fix(1));
    q.demoModeActive(true); assert.strictEqual(k.tick(), null);
    assert.strictEqual(k.fix(2), null);
    q.demoModeActive(false);
    assert.strictEqual(k.fix(3), null); assert(k.fix(4));
    k.add(-1); assert.strictEqual(k.tick(), null);
    await turn(); assert.strictEqual(q.closed, 1);
    console.log('ok invalid fields, road match, jumps, wrong direction, missing speed, demo, delay and clock reset');

    let resolve;
    const opts = { get: () => new Promise(res => { resolve = res; }) };
    const b = harness(opts), old = await b.start();
    old.demoModeActive(true); resolve(false); await turn();
    assert.strictEqual(b.fix(0), null); assert.strictEqual(b.fix(1), null);
    old.demoModeActive(false); b.fix(2); assert(b.fix(3));
    old.up(false); old.currentLocation(point(4)); old.up(true);
    assert.strictEqual(b.tick(), null);
    await turn(); assert.strictEqual(old.closed, 1);
    b.add(2999); b.tick(); assert.strictEqual(b.proxies.length, 1);
    b.add(1); const next = await b.start();
    assert.strictEqual(b.proxies.length, 2);
    b.add(1500); resolve(false); await turn();
    assert.strictEqual(next.closed, 1);
    opts.get = () => false;
    b.add(3000); b.tick(); assert.strictEqual(b.proxies.length, 2);
    b.add(3000); await b.start(); assert.strictEqual(b.proxies.length, 3);
    assert.strictEqual(b.fix(4), null); assert(b.fix(5));
    old.demoModeActive(true); old.currentLocation(point(60)); assert(b.tick());
    console.log('ok demo notification wins, provider loss, retry delay and late reads never revive a location');

    const c = { fail: 'currentLocation' }, broken = harness(c);
    const failed = await broken.start();
    assert.strictEqual(failed.closed, 1);
    c.fail = null; broken.add(3000); await broken.start();
    broken.fix(0); assert(broken.fix(1));
    const waiting = harness({ up: false }), w = await waiting.start();
    assert.strictEqual(w.reads.length, 0);
    w.up(true); waiting.tick(); await turn();
    waiting.fix(0); assert(waiting.fix(1));
    const late = harness({ open: proxy => new Promise(r => { resolve = () => r(proxy); }) });
    const pending = await late.start();
    late.position.stop(); resolve(); await turn();
    assert.strictEqual(pending.closed, 1);
    assert.strictEqual(pending.currentLocation, undefined);
    console.log('ok partial setup failure, initial unavailability and shutdown during async proxy setup');
}
run().catch(e => { console.error(e); process.exitCode = 1; });
