// SPDX-License-Identifier: MIT
'use strict';
const assert = require('assert');
const { LightMonitor } = require('../apps/threeads_cluster/light_monitor');
const ok = name => console.log('ok ' + name);
const tick = () => new Promise(resolve => setImmediate(resolve));
const disp = vsliSign => ({ xSpeedLimitAssist: { vsliSign } });
const foresight = dispForesightEvent => ({ dispForesightEvent, invalidFlag: 0, suppressionTrafficLightPrediction: 0 });
const fas = targetTypeReasonDeceleration3 => ({ targetTypeReasonDeceleration3, displayUCCPriority: 0 });
const status = statusTrafficLightAssistance => ({ statusTrafficLightAssistance });

function bus() {
    const proxies = [];
    return {
        proxies,
        proxy(name, instance) {
            const p = { name, instance, closed: 0, handlers: {}, gets: [],
                shutdown() { this.closed++; },
                getValue(field, ms) {
                    return new Promise((resolve, reject) => this.gets.push({ field, ms, resolve, reject }));
                } };
            proxies.push(p);
            return p;
        },
        onAvailable(p, callback) { p.available = callback; callback(true); },
        on(p, field, callback) { p.handlers[field] = callback; },
        source(name) { return proxies.find(p => p.name === name); }
    };
}

async function exercise() {
    let now = 100;
    const b = bus(), changes = [];
    const m = new LightMonitor(b, () => now, active => changes.push([active, m.active()]));
    m.displayLink('ok');
    m.display('notify', disp(11));
    assert(!m.read().started && !m.active() && !m.stop());
    assert.strictEqual(m.read().stats.display.notify, 0);
    assert.strictEqual(b.proxies.length, 0);
    assert(m.start());
    await tick();
    const d = b.source('de.bmw.dass.DisplayForesight');
    const c = b.source('de.bmw.dass.driverassistanceapplications.TrafficSignDisplayControl');
    const f = b.source('de.bmw.infotainment.fasus.FASuS');
    const cam = b.source('de.bmw.environmentalmodel.TrafficLightRecognitionFrontCameraLegacy');
    assert(d && c && f && cam && b.proxies.every(p => p.instance === '1'));
    assert.strictEqual(b.proxies.length, 4);
    assert.strictEqual(m.read().left, 900);
    now += 1000;
    assert(!m.start());
    assert.strictEqual(m.read().left, 899);
    assert.strictEqual(b.proxies.length, 4);
    assert.deepStrictEqual(changes, [[true, true]]);
    ok('manual start, no duplicate display proxy, four optional providers and idempotent start');

    m.displayLink('ok');
    m.display('notify', disp(11));
    m.display('get', disp(14));
    d.handlers.displayForesight(foresight(15));
    c.handlers.displayForesight(foresight(13));
    cam.handlers.RecognitionTrafficLightCamera({ trafficLightColor: 7 });
    f.handlers.displayForesight2(fas(24));
    let snap = m.read();
    assert(Object.keys(snap.links).every(k => snap.links[k] === 'ok'));
    assert.deepStrictEqual([snap.stats.display.red, snap.stats.dass.green, snap.stats.control.redYellow, snap.stats.fas.yellow],
        [1, 1, 1, 1]);
    assert.deepStrictEqual(snap.stats.camera.color, [7]);
    assert.strictEqual(snap.stats.display.getColors, 1);
    assert.strictEqual(d.gets.length + c.gets.length + cam.gets.length, 0);
    m.displayLink('down');
    m.display('notify', disp(14));
    assert.strictEqual(m.read().stats.display.ageMs, null);
    m.displayLink('ok');
    m.display('notify', disp(14));
    assert.strictEqual(m.read().stats.display.changes, 0);
    assert.strictEqual(m.read().stats.display.green, 1);
    m.displayLink('waiting');
    m.display('notify', disp(13));
    assert.strictEqual(m.read().stats.display.changes, 1);
    d.available(false);
    d.handlers.displayForesight(foresight(12));
    assert.strictEqual(m.read().stats.dass.red, 0);
    assert.strictEqual(m.read().links.dass, 'down');
    assert.strictEqual(m.read().links.control, 'ok');
    ok('independent typed notifications, broadcast without reads and explicit display disconnect');

    const poll = timers.find(t => t.repeat).call;
    const deadline = timers.find(t => !t.repeat);
    assert.strictEqual(deadline.ms, 900000);
    assert.deepStrictEqual(f.gets.map(r => r.field).sort(), ['displayForesight2', 'statusIDriveFASExtended']);
    f.gets.find(r => r.field === 'displayForesight2').resolve(fas(25));
    f.gets.find(r => r.field === 'statusIDriveFASExtended').resolve(status(1));
    await tick();
    assert.strictEqual(m.read().stats.fas.get, 0);
    assert.strictEqual(m.read().stats.status.get, 0);
    now += 10000;
    poll();
    poll();
    assert.strictEqual(f.gets.length, 4);
    f.gets[2].resolve(fas(22));
    f.gets[3].resolve(status(1));
    await tick();
    assert.strictEqual(m.read().stats.fas.getColors, 1);
    assert.strictEqual(m.read().stats.status.assist, 1);
    assert.strictEqual(m.read().stats.fas.notify, 1);
    now += 10000;
    poll();
    assert.strictEqual(f.gets.length, 6);
    f.handlers.displayForesight2(fas(25));
    f.gets[4].resolve(fas(22));
    f.gets[5].reject(new Error('timeout'));
    await tick();
    assert.strictEqual(m.read().stats.fas.get, 1);
    assert.strictEqual(m.read().stats.fas.green, 1);
    assert.strictEqual(m.read().links.status, 'ok');
    now += 10000;
    poll();
    f.available(false);
    assert.strictEqual(m.read().links.status, 'down');
    assert.strictEqual(m.read().stats.status.assist, null);
    f.available(true);
    f.gets[6].resolve(fas(22));
    f.gets[7].resolve(status(1));
    await tick();
    assert.strictEqual(m.read().stats.fas.get, 1);
    assert.strictEqual(m.read().stats.status.assist, null);
    ok('FASuS getter cadence, timeout, notification precedence, disconnect and stale responses');

    poll();
    assert.strictEqual(f.gets.length, 10);
    assert(m.stop());
    assert(!m.stop());
    snap = m.read();
    assert(!snap.active && snap.started && snap.left === 0);
    assert.deepStrictEqual(changes, [[true, true], [false, false]]);
    assert(timers.every(t => t.closed));
    now += 1000;
    f.handlers.displayForesight2(fas(24));
    m.display('notify', disp(14));
    poll();
    await tick();
    assert.deepStrictEqual(m.read(), snap);
    assert(b.proxies.every(p => p.closed === 1));
    assert(m.start());
    await tick();
    f.gets[8].resolve(fas(22));
    f.gets[9].resolve(status(1));
    d.available(true);
    d.handlers.displayForesight(foresight(12));
    deadline.call();
    await tick();
    assert(m.active());
    assert.deepStrictEqual(m.read().stats, new LightMonitor(b, () => now).read().stats);
    timers.find(t => !t.closed && !t.repeat).call();
    await tick();
    assert(!m.active() && b.proxies.every(p => p.closed === 1));
    assert(timers.every(t => t.closed));
    ok('stop freezes the result, closes timers and rejects old callbacks across restart and timeout');

    const slow = bus(), create = slow.proxy;
    const wait = [];
    slow.proxy = (name, id) => new Promise(resolve => wait.push(() => resolve(create(name, id))));
    const delayed = new LightMonitor(slow, () => now);
    delayed.start();
    now += 900000;
    delayed.display('notify', disp(11));
    wait.forEach(resolve => resolve());
    await tick();
    assert(!delayed.active() && !delayed.read().stats.display.notify);
    assert(slow.proxies.length === 4 && slow.proxies.every(p => p.closed === 1 && !p.available));
    delayed.start();
    now -= 1;
    assert(!delayed.active());
    wait.slice(4).forEach(resolve => resolve());
    await tick();
    assert(slow.proxies.every(p => p.closed === 1));
    assert(timers.every(t => t.closed));
    ok('monotonic expiry and clock rollback reject late proxy startup without polling');

    const limited = bus(), register = limited.on;
    limited.onAvailable = (p, fn) => {
        if (p.name.endsWith('TrafficSignDisplayControl')) return Promise.reject(new Error('unavailable'));
        if (!p.name.endsWith('FrontCameraLegacy')) fn(true);
    };
    limited.on = (p, field, fn) => {
        if (field === 'displayForesight2') throw Error('field missing');
        register(p, field, fn);
    };
    const observer = new LightMonitor(limited, () => now, () => { throw Error('UI'); });
    observer.start();
    await tick();
    limited.source(cam.name).handlers.RecognitionTrafficLightCamera({ trafficLightArrow: 9 });
    const good = limited.source(f.name);
    assert.strictEqual(good.gets.length, 1);
    good.handlers.statusIDriveFASExtended(status(2));
    snap = observer.read();
    assert.deepStrictEqual(snap.links, { display: 'waiting', dass: 'ok', control: 'error', fas: 'error',
        status: 'ok', camera: 'ok' });
    assert.strictEqual(snap.stats.status.assist, 2);
    assert.deepStrictEqual(snap.stats.camera.arrow, [9]);
    assert.strictEqual(limited.source(c.name).closed, 1);
    good.shutdown = function () { this.closed++; throw Error('already gone'); };
    observer.stop();
    const missing = new LightMonitor({}, () => now);
    missing.start();
    await tick();
    assert.strictEqual(missing.read().links.camera, 'error');
    missing.stop();
    assert(limited.proxies.every(p => p.closed === 1));
    assert(timers.every(t => t.closed));
    ok('optional provider errors, partial FASuS, old availability binding and shutdown isolation');

    const opening = bus(), pending = [];
    opening.onAvailable = (p, fn) => new Promise(resolve => pending.push(() => { fn(true); resolve(); }));
    let badClock = false;
    const guard = new LightMonitor(opening, () => {
        if (badClock) throw Error('missing monotonic time');
        return now;
    }, () => Promise.reject(new Error('lost UI')));
    guard.start();
    await tick();
    badClock = true;
    assert(!guard.active());
    pending.forEach(resume => resume());
    await tick();
    assert(!guard.start());
    assert(opening.proxies.every(p => p.closed === 1 && Object.keys(p.handlers).length === 0));
    assert(timers.every(t => t.closed));
    ok('clock failure during setup aborts subscriptions and tolerates late availability callbacks');
}

// Manual timers avoid a 15 minute test and also exercise queued callbacks after clear.
const timers = [];
const saved = { setTimeout, setInterval, clearTimeout, clearInterval };
function schedule(repeat) {
    return (call, ms) => {
        const timer = { call, ms, repeat, closed: false };
        timers.push(timer);
        return timer;
    };
}
global.setTimeout = schedule(false);
global.setInterval = schedule(true);
global.clearInterval = global.clearTimeout = t => { t.closed = true; };
function restore() { Object.assign(global, saved); }
exercise().then(restore, err => { restore(); console.error(err); process.exitCode = 1; });
