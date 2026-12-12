'use strict';
/* node test/car.test.js - 0.19.0: the car picture (car.js, theme.js), with the fake cluster-render client. */
const assert = require('assert');
const Car = require('../apps/threeads_cluster/car');
const { Theme } = require('../apps/threeads_cluster/theme');
const { FakeCR } = require('../apps/threeads_cluster/fake_cr');
const L = require('../apps/threeads_cluster/layout');
const app = require('../apps/threeads_cluster/app.json');
const { Trip } = require('../apps/threeads_cluster/trip');

let n = 0;
function test(name, fn) { fn(); n++; console.log('ok ' + name); }
const quiet = { info() {}, warn() {} };

test('type code from the VIN, the picture only for a known code', () => {
    assert.strictEqual(Car.codeOf('WBAJU8100X0A12345'), 'JU81');
    assert.strictEqual(Car.codeOf('wbaju8100x0a12345'), 'JU81');
    assert.strictEqual(Car.codeOf('short'), '');
    assert.strictEqual(Car.codeOf('WBAJU81O0X0A12345'), '', 'O is not in a VIN');
    const p = Car.pick('JU81');
    assert.ok(p && p.w === 1100 && p.h > 400 && p.jpg.length > 10000 && p.alpha.length > 1000);
    assert.strictEqual(Car.pick('ZZ99'), null);
    assert.strictEqual(Car.pick(''), null);
});

test('entry: from the right to its place, opaque, never over the M edge; 75 %, centred in the visible map', () => {
    const a = Car.entryAt(0), b = Car.entryAt(1000), c = Car.entryAt(5000);
    assert.ok(a.dx > 0 && a.op === 0);
    assert.ok(b.dx < 0, 'brakes a little past its place');
    assert.deepStrictEqual(c, { dx: 0, op: 1 });
    const win = L.B8.map, right = L.slantX(L.B8, 360), p = Car.placeIn(win, { w: 1100, h: 534 }, right);
    assert.strictEqual(p.w, 825);
    assert.ok(Math.abs(p.x + p.w / 2 - right / 2) <= 1, 'centred');
    assert.ok(Math.abs(p.y + p.h / 2 - 360) <= 1);
    const q = Car.placeIn(win, { w: 1100, h: 522 }, right);
    assert.ok(q.x + q.w + a.dx <= L.slantX(L.B8, q.y + q.h), 'the first frame ends left of the stripes');
});

function rig(pic) {
    let t = 0;
    const cr = new FakeCR(), th = new Theme(cr, { now: () => t, car: pic, timers: false, log: quiet }).build();
    return { cr, th, at: (ms) => { t = ms; th.carStep(); th.tick(); } };
}

test('engine off: car over the black panel, window closed, guidance hidden; stays; engine on: fades out, dropped', () => {
    const r = rig(Car.pick('JU81'));
    r.th.setReady(false);
    const s = r.th.carSt;
    assert.ok(s && s.mode === 'stopped');
    const car = r.cr.layers.get(s.refs.car);
    assert.strictEqual(car.opts.klass, 'overlay');
    assert.ok(!r.th.open, 'black panel behind it');
    r.at(1000); r.at(2500); r.at(60000);
    assert.ok(r.th.carSt, 'stays while the engine is off');
    assert.strictEqual(car.opts.opacity, 1);
    r.th.setReady(true);
    r.at(60000 + 200);
    assert.ok(r.th.carSt && car.opts.opacity < 1, 'fading');
    r.at(60000 + 500);
    assert.strictEqual(r.th.carSt, null);
    assert.ok(!r.cr.layers.has(s.refs.car), 'layer dropped');
});

test('guidance hidden while the car shows, back when it goes', () => {
    const r = rig(Car.pick('JU81'));
    const m = { kind: 'turn', dir: 'RIGHT', dist: '10', unit: 'm', road: 'Exit' };
    assert.ok(r.th.setTurn(m, { travelS: 960, distM: 6700 }), 'card while driving');
    r.th.setReady(false);
    assert.strictEqual(r.th.turnShown.visible, false, 'engine off: card hidden at once');
    assert.strictEqual(r.th.setTurn(m, { travelS: 960, distM: 6700 }), null, 'and stays hidden');
    r.th.setReady(true); r.at(Car.FADE_MS + 50);
    assert.strictEqual(r.th.carSt, null);
    assert.strictEqual(r.th.turnShown.visible, true, 'back after the car goes');
});

test('engine start: the entry once, then it goes and the window is the map\'s again', () => {
    const r = rig(Car.pick('JU81'));
    r.th.setReady(true);
    assert.ok(r.th.carSt && r.th.carSt.mode === 'intro');
    r.at(1000); assert.ok(r.th.carSt);
    r.at(Car.INTRO_HOLD_MS + Car.FADE_MS + 50);
    assert.strictEqual(r.th.carSt, null);
    assert.strictEqual(r.th.open, false, 'no map yet: closed');
    r.th.setReady(undefined); r.th.setReady(true);
    assert.strictEqual(r.th.carSt, null, 'once per start of the theme');
});

test('no picture (other car or setting off): nothing changes', () => {
    const r = rig(null);
    r.th.setReady(false); r.th.setReady(true);
    assert.strictEqual(r.th.carSt, null);
    r.th.setReady(false);
    r.th.setCar(Car.pick('JU81'));
    assert.ok(r.th.carSt, 'the code came later, engine off: shown');
    r.th.setCar(null);
    assert.strictEqual(r.th.carSt, null);
    // 0.22.1: the picture is off (cluster-render's pixel memory), its setting gone
    assert.ok(!app.settings.some((x) => x.key === 'carPic'));
});

test('the last drive: measured from ready to not ready, written under the car', () => {
    const tp = new Trip();
    tp.speed(50, 0); assert.strictEqual(tp.cur, null, 'not driving: nothing');
    tp.ready(true, 0);
    for (let t = 0; t <= 600000; t += 250) tp.speed(60, t);   // 10 min at 60 km/h
    tp.ready(false, 600250);
    assert.ok(Math.abs(tp.last.km - 10) < 0.05 && tp.last.min === 10, JSON.stringify(tp.last));
    tp.ready(true, 700000); tp.speed(5, 700000); tp.ready(false, 760000);
    assert.strictEqual(tp.last, null, 'moved in the parking lot: nothing');
    tp.ready(true, 0); tp.speed(100, 0); tp.speed(100, 60000);
    tp.ready(false, 60000);
    assert.strictEqual(tp.last, null, 'a 60 s gap counts as 2 s: 0.06 km, nothing');
    const r = rig(Car.pick('JU81'));
    r.th.setTrip({ km: 18.2, min: 26, cons: 7.4 });
    r.th.setReady(false);
    const ref = r.th.carSt.refs.trip, lay = r.cr.layers.get(ref);
    assert.ok(lay && /18 km   26 min   7.4 l\/100 km/.test(lay.text), lay && lay.text);
    r.at(2000);
    assert.strictEqual(lay.opts.opacity, 1, 'with the car');
    r.th.setReady(true); r.at(2000 + Car.FADE_MS + 50);
    assert.ok(!r.cr.layers.has(ref), 'goes with the car');
});

test('open door, engine off: written centered under the car (yellow), not on the warning row', () => {
    const r = rig(Car.pick('JU81'));
    r.th.setTrip({ km: 18.2, min: 26, cons: 7.4 });
    const w = { level: 'yellow', text: 'Usa sofer deschisa', fresh: true, more: 0, door: true };
    r.th.setWarn(w); r.th.setDoorText('Usa sofer deschisa');
    assert.ok(r.th.warnShown.key, 'driving: on the row');
    r.th.setReady(false); r.at(2000);
    const s = r.th.carSt, door = r.cr.layers.get(s.refs.door);
    assert.ok(door && door.text === 'Usa sofer deschisa' && door.opts.opacity === 1);
    assert.ok(!s.refs.trip || r.cr.layers.get(s.refs.trip).opts.visible === false, 'in place of the last drive');
    assert.strictEqual(r.th.warnShown.key, '', 'not on the row too');
    r.th.setDoorText(''); r.th.setWarn(null);
    assert.strictEqual(door.opts.visible, false);
    assert.ok(r.cr.layers.get(s.refs.trip).opts.visible !== false, 'the last drive again');
    r.th.setDoorText('Usa sofer deschisa'); r.th.setWarn(w);
    r.th.setReady(true); r.at(2000 + Car.FADE_MS + 50);
    assert.ok(r.th.warnShown.key, 'engine on: back on the row');
});

console.log('\n' + n + ' tests OK');
