// SPDX-License-Identifier: MIT
'use strict';
const assert = require('assert');
const Car = require('../kit/runtime/car');
const { Theme } = require('../apps/threeads_cluster/theme');
const { FakeCR } = require('../apps/threeads_cluster/fake_cr');
const raw = speed => ({ speedVehicleCentreOfGravity: speed * 64 });
const settle = () => new Promise(resolve => setImmediate(resolve));

async function test() {
    let calls = 0, reply = null, valid = true, send;
    const sub = {
        iface: Car.SIGNALS.speed[0], available: true,
        proxy: { getValue(field) {
            assert.strictEqual(field, 'statusCarSpeed2');
            calls++;
            return reply;
        } }
    };
    const car = new Car({
        log: { info() {}, warn(e) { throw Error(e); } },
        spec: {}, settings: { get() { return 'off'; } },
        signals: { watch(iface, id, fields) {
            assert.strictEqual(iface, sub.iface);
            assert.strictEqual(id, '1');
            send = fields.statusCarSpeed2;
            return Promise.resolve(sub);
        } }
    }, ['speed']);
    const samples = [];
    car.onSample(d => samples.push(d.speed));
    await settle();
    const read = () => car.refreshSpeed(() => valid);
    sub.available = false;
    await read();
    sub.available = true;
    car.demoActive = true;
    await read();
    car.demoActive = false;
    assert.strictEqual(calls, 0);
    for (reply of [undefined, {}, {speedVehicleCentreOfGravity:65535}, raw(-1), raw(NaN),
        {speedVehicleCentreOfGravity:'0'}, raw(Infinity), raw(.001)]) await read();
    assert.deepStrictEqual(samples, []);
    reply = raw(0);
    await read();
    assert.deepStrictEqual(samples, [0]);
    assert.strictEqual(car.speedSample.value, 0);
    console.log('ok F90 reads confirmed zero only from a valid Vehicle2 speed response');

    for (const change of ['newer', 'invalid', 'unavailable', 'mode', 'demo', 'failed']) {
        let resolve, reject;
        reply = new Promise((ok, no) => {resolve=ok;reject=no;});
        const start = calls, pending = read();
        await read();
        assert.strictEqual(calls, start + 1);
        if (change === 'newer') send(raw(58));
        if (change === 'invalid') send({speedVehicleCentreOfGravity:65535});
        if (change === 'unavailable') sub.available = false;
        if (change === 'mode') valid = false;
        if (change === 'demo') car.demoActive = true;
        const before = car.speedSample;
        if (change === 'failed') reject(Error('timeout'));
        else resolve(raw(0));
        await pending;
        assert.strictEqual(car.speedSample, before);
        sub.available = valid = true;
        car.demoActive = false;
    }
    assert.deepStrictEqual(samples, [0,58]);
    console.log('ok F90 speed snapshots cannot supersede newer samples or survive invalidation');

    let now = 5000;
    const cr = new FakeCR();
    const t = new Theme(cr, {id8:'f90', f90Navigation:'auto', lang:'ru', now:()=>now, timers:false}).build();
    const u = cr.layers.get(t.sport.ref).uniforms;
    assert(!t.refs.speed.idle);
    assert.strictEqual(t.shown.speed, '--');
    assert.deepStrictEqual(u.u_drive, [0,0]);
    t.setGear('P');
    for(let i=0;i<500;i++) { now+=50; t.setValues(undefined,717,false,true); }
    assert.strictEqual(t.shown.speed, '--');
    t.setValues(0,null,true,false);
    now+=250; t.tick();
    assert.strictEqual(t.shown.speed, '0');
    assert.deepStrictEqual(u.u_drive, [0,1]);
    t.setRouting(true); cr.serviceHost('panel');
    assert(t.open);
    assert.strictEqual(t.shown.speed, '0');
    cr.emit('disconnected');
    assert.strictEqual(t.shown.speed, '--');
    assert.deepStrictEqual(u.u_drive, [0,0]);
    t.stop();
    console.log('ok F90 keeps missing speed separate from 0, including in P and with the map open');
}
test().catch(error => { console.error(error); process.exitCode = 1; });
