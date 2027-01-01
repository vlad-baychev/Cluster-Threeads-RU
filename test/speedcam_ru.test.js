'use strict';
const assert = require('assert');
const { CameraIndex, SpeedCam, event, choose } = require('../apps/threeads_cluster/speedcam');

// Synthetic points cross both sides of tile boundaries. No journey fixture.
function build(points) {
    const rows = new Map();
    for (const c of points) {
        const y = Math.round(c.lat*1e7), x = Math.round(c.lon*1e7);
        const key = (Math.floor(y/500000) + 1800)*7201 + Math.floor(x/500000) + 3600;
        if (!rows.has(key)) rows.set(key, []);
        rows.get(key).push({ y, x, c });
    }
    const b = Buffer.alloc(20 + 8*rows.size + 12*points.length);
    b.write('TSCAM01');
    b.writeUInt32LE(20261231, 8);
    b.writeUInt32LE(rows.size, 12);
    b.writeUInt32LE(points.length, 16);
    let pos = 20, i = 0;
    Array.from(rows.keys()).sort((a,d) => a-d).forEach(key => {
        b.writeUInt32LE(key, pos); b.writeUInt32LE(i, pos + 4); pos += 8;
        for (const { y, x, c } of rows.get(key)) {
            const p = 20 + 8*rows.size + 12*i++;
            b.writeInt32LE(y, p); b.writeInt32LE(x, p + 4);
            b.writeUInt16LE(c.course*100, p + 8);
            b[p + 10] = (c.dir << 4) + c.kind;
            b[p + 11] = c.limit;
        }
    });
    return new CameraIndex(b);
}
const fix = { lat: 54.999, lon: 36.99995, speed: 56, heading: 0 };
const n = (m, o) => Object.assign({ lat: fix.lat + m/111195, lon: fix.lon, dir: 1, kind: 1, limit: 60, course: 0 }, o);
const north = build([n(-20), n(20,{course:180}), n(50,{course:89}), n(150,{lon:37.001}),
    n(200,{dir:3}), n(460), n(325,{course:358,lon:37.00003})]);
const point = north.nearest(fix);
assert.deepStrictEqual(event(point, 70), { source:'speedcam', type:'speed', kind:'point', metres:325, limit:60, over:true });
assert(!event(point,60).over);
assert.strictEqual(north.nearest(Object.assign({},fix,{heading:180})),null);
assert.strictEqual(north.nearest(Object.assign({},fix,{heading:NaN})),null);
assert.strictEqual(north.nearest(Object.assign({},fix,{speed:0})),null);
assert.strictEqual(north.nearest(Object.assign({},fix,{lat:55.004})),null);
assert.strictEqual(build([n(410,{course:180,dir:2})]).nearest(fix).metres,410);
console.log('ok SpeedCAM tile boundaries, nearest aligned point, rear, crossing, side street, wrong heading and two-way cameras');
const far = build([n(625)]);
assert.strictEqual(far.nearest(fix), null);
const fast = Object.assign({},fix,{speed:90});
const detected = far.nearest(fast);
assert.strictEqual(detected.metres,625);
assert.strictEqual(far.nearest(fix,detected).metres,625);
assert.strictEqual(build([n(705)]).nearest(fast), null);
const section = event(build([n(1420,{kind:4,limit:80})]).nearest(fast), 95);
assert.strictEqual(section.kind,'section');
assert(!section.over);
assert.strictEqual(build([n(1510,{kind:4})]).nearest(fast), null);
const stop = event(build([n(499,{kind:2,limit:0})]).nearest(fix),90);
assert.strictEqual(stop.type,'stop');
assert.strictEqual(stop.limit,null);
assert(!stop.over);
console.log('ok SpeedCAM approach ranges, braking, section point without average and missing limits');
const route = {kind:'point',metres:250}, inside = {kind:'inside',metres:null};
assert.strictEqual(choose(route,stop),route);
assert.strictEqual(choose(inside,stop),inside);
assert.strictEqual(choose(null,stop),stop);
assert.strictEqual(choose(section,stop),stop);
assert.strictEqual(choose(route,null),route);
assert.throws(() => new CameraIndex(Buffer.alloc(20)));
assert.throws(() => new CameraIndex(north.data.slice(0,-1)));
console.log('ok no cross-source limit transfer, active CarPlay section wins, malformed index refused');

async function approach() {
    let ms = 100;
    const callbacks = {};
    const cam = new SpeedCam({
        proxy: () => ({ getValue: () => false }),
        onAvailable: (_, f) => { callbacks.up = f; f(true); },
        on: (_, k, f) => { callbacks[k] = f; }
    }, () => ms);
    cam.index = build([n(100), n(250)]);
    cam.read = {};
    const tick = (speed, dt) => { ms += dt || 0; return cam.sync(true, speed); };
    const loc = (metres, fields) => callbacks.currentLocation(Object.assign({
        latitude: n(metres).lat, longitude: fix.lon, heading: 0, coordinatesValid: true, status: 1
    }, fields));
    tick(72);
    await new Promise(resolve => setImmediate(resolve));
    loc(-10); assert.strictEqual(tick(72, 500), null);
    loc(0); assert(tick(72).over);
    return { cam, tick, loc, callbacks };
}

async function run() {
    const { cam, tick, loc } = await approach();
    assert.deepStrictEqual(cam.diagnostics(), {
        loaded: true, failed: false, ready: true, demo: false, speed: true, received: true,
        road: true, valid: true, confirmed: true, stopped: false, hit: true, held: false
    });
    assert(!tick(3, 500).over);
    loc(1); assert.strictEqual(tick(3).metres, 99);
    assert.strictEqual(tick(0, 500).metres, 99);
    for (let second = 1; second <= 29; second++) {
        loc(1);
        const kept = tick(0);
        assert(kept && kept.metres === 99 && !kept.over);
        assert(cam.diagnostics().held);
        tick(0, 1000);
        await new Promise(resolve => setImmediate(resolve));
    }
    loc(1); assert.strictEqual(tick(0), null);
    assert(!cam.diagnostics().held && !cam.diagnostics().hit);
    assert.strictEqual(tick(40), null);
    console.log('ok confirmed camera survives braking and live stationary repeats for less than 30 s, with no overspeed');

    for (const reason of ['no fix', 'no speed', 'demo', 'lost', 'off road', 'reverse', 'heading', 'drift', 'resume', 'old repeat']) {
        const h = await approach();
        h.tick(0, 500); h.loc(0); assert(h.tick(0));
        if (reason === 'no fix') { h.tick(0, 1000); h.tick(0, 1000); }
        if (reason === 'no speed') h.tick(null);
        if (reason === 'demo') h.callbacks.demoModeActive(true);
        if (reason === 'lost') h.callbacks.up(false);
        if (reason === 'off road') h.loc(0, { status: 2 });
        if (reason === 'reverse') h.loc(-5);
        if (reason === 'heading') h.loc(0, { heading: 180 });
        if (reason === 'drift') {
            h.tick(0, 1000); h.loc(-2); assert(h.tick(0));
            h.tick(0, 1000); h.loc(-4);
        }
        if (reason === 'resume') {
            h.tick(0, 1000); h.loc(0); assert(h.tick(0, 1000));
            assert.strictEqual(h.tick(40), null);
        }
        if (reason === 'old repeat') {
            h.tick(0, 1000); h.tick(0, 1000); h.loc(0);
        }
        assert.strictEqual(h.tick(0), null, reason);
        assert(!h.cam.diagnostics().hit, reason);
        h.cam.stop();
        assert(Object.values(h.cam.diagnostics()).every(v => v === false));
    }
    console.log('ok no stale position or speed, disconnect, demo, rollback, direction change or stale data on restart');
    const first = build([n(5), n(95)]), prior = first.nearest(fix);
    const passed = Object.assign({}, fix, { speed: 2, lat: n(6).lat });
    assert.strictEqual(first.nearest(passed, prior), null);
    assert.strictEqual(first.nearest(passed), null);
    assert.strictEqual(first.nearest(Object.assign({}, passed, { speed: 5 })).metres, 89);
    console.log('ok a stop cannot acquire a camera or switch to another one after passing the first');

    const fs = require('fs'), read = fs.readFile, callbacks = [];
    let ms = 0;
    const pending = new SpeedCam({}, () => ms);
    const poll = dt => { ms += dt; assert.strictEqual(pending.sync(true, 50), null); };
    try {
        fs.readFile = (file, done) => {
            assert.strictEqual(require('path').basename(file), 'speedcam.bin');
            callbacks.push(done);
        };
        poll(0);
        callbacks[0](new Error('I/O'));
        assert(pending.diagnostics().failed);
        poll(2999); assert.strictEqual(callbacks.length, 1);
        poll(1); callbacks[1](new Error('I/O'));
        poll(14999); assert.strictEqual(callbacks.length, 2);
        poll(1); callbacks[2](new Error('I/O'));
        poll(60000); assert.strictEqual(callbacks.length, 3);
        pending.stop(); poll(0); pending.stop();
        callbacks[3](new Error('I/O')); assert(!pending.diagnostics().failed);
        poll(0); callbacks[4](null, north.data);
        poll(60000); assert.strictEqual(callbacks.length, 5);
        assert(pending.diagnostics().failed && !pending.diagnostics().loaded);
    } finally { fs.readFile = read; }
    console.log('ok read failures have bounded retries, stale callbacks and invalid database content cannot activate GPS');
}
run().catch(e => { console.error(e); process.exitCode = 1; });
