'use strict';
const assert = require('assert');
const fs = require('fs'), path = require('path');
const T = require('../apps/threeads_cluster/turn');
const N = require('../apps/threeads_cluster/nav');
const { Theme } = require('../apps/threeads_cluster/theme');
const { FakeCR } = require('../apps/threeads_cluster/fake_cr');
T.setLang('ru');
const info = (fields) => T.destinationOf(Object.assign({ travelTime: 840 }, fields));
const direct = (distance, unit) => info({ formattedDistance: { distance, unit, rawDistance: 1 } }).distM;
assert.strictEqual(direct('6,2 км', 1), 6200);
assert.strictEqual(direct('820 м', 'METER'), 820);
assert.strictEqual(direct('2.5', 'KM'), 2500);
assert.strictEqual(direct('1 mi', 2), 1609.344);
assert.strictEqual(direct('1', 3), 1609.344);
assert.strictEqual(direct(100, 5), 91.44);
assert.strictEqual(direct(1000, 6), 304.8);
for (const v of [null, '', '  ', '3 km?', false, -1, 0, '10xxx', 4294967295, NaN, Infinity]) {
    assert.strictEqual(direct(v, 4), null, String(v));
    assert.strictEqual(info({ distanceFromCurrentToFinalDestination: v }).distM, null);
}
assert.strictEqual(info({ distanceFromCurrentToFinalDestination: 7840.2 }).distM, 7840.2);
assert.strictEqual(info({ formattedDistance: { distance: 45, unit: 1 }, distanceFromCurrentToFinalDestination: 45 }).distM, 45000);
assert.strictEqual(info({ formattedDistance: { distance: 0, unit: 4 }, distanceFromCurrentToFinalDestination: 850 }).distM, 850);
assert.strictEqual(info({ formattedDistance: { distance: 700, unit: 0, rawDistance: 800 } }).distM, null);
assert.strictEqual(info({ travelTime: 4294967295, distance: 1500 }).distM, null);
console.log('ok G05 final destination, units, Cyrillic, unknowns, no-route and placeholder values');

const log = fs.readFileSync(path.join(__dirname, '../kit/tools/fixtures/redline-nav-carplay-2026-11-09.txt'), 'utf8');
const steps = log.split(/\r?\n/).filter(s => s.includes('nav: events = '))
    .map(s => JSON.parse(s.split('nav: events = ')[1]).viewContent[0].eventsInView[0])
    .filter(x => x && x.branch && x.branch.uid === '4').map(N.decodeEvent);
const km = (m, d) => T.cardView(m, d || info({}), 0).km;
const far = steps.find(m => N.metres(m) === 5100), near = steps.find(m => N.metres(m) === 150);
assert(far && near && Math.abs(far.dtd - near.dtd) < 10);
assert.strictEqual(km(far), '8.6 км');
assert.strictEqual(km(near), '3.7 км');
assert.strictEqual(km(far, info({ distanceFromCurrentToFinalDestination: 8550 })), '8.6 км');
const m = { kind: 'turn', dist: '1,7', unit: 'km', dtd: 4500 };
assert.strictEqual(km(m), '6.2 км');
assert.strictEqual(km(m, info({ formattedDistance: { distance: '7,1', unit: 'KM' } })), '7.1 км');
assert.strictEqual(km(Object.assign({}, m, { unreliable: true })), '');
assert.strictEqual(km(Object.assign({}, m, { dist: null })), '');
for (const dtd of [null, '', false, -5, ' ', 4294967295, Infinity, 0]) {
    const event = N.decodeEvent({ intersection: { formattedDistance: { distance: 300, unit: 4 }, distanceToDestination: dtd } });
    assert.strictEqual(km(event), '');
}
const stop = { kind: 'destination', dist: '1,3', unit: 'km', flag: false };
assert.strictEqual(km(stop), '');
assert.strictEqual(km(Object.assign({}, stop, { dtd: 2700 })), '4.0 км');
assert.strictEqual(km(Object.assign({}, stop, { dtd: 2700, flag: true })), '1.3 км');
console.log('ok recorded CarPlay turn, both legs, no double count, intermediate and final stops');

const cr = new FakeCR();
const theme = new Theme(cr, { lang: 'ru', timers: false, now: () => 0 }).build();
const row = () => cr.layers.get(theme.refs.turn.trip).text;
const dest = info({ formattedDistance: { distance: '6,2', unit: 'KM' } });
assert.strictEqual(theme.setTurn(m, dest).dist, '1,7 км');
assert(row().endsWith('6.2 км') && row().includes('14 мин'));
theme.setTurn(null, dest);
assert(row().endsWith('6.2 км'));
theme.setTurn(near, info({}));
assert(row().endsWith('3.7 км'));
theme.setTurn(null, null);
assert(!cr.layers.get(theme.refs.turn.trip).opts.visible);
theme.stop();
console.log('ok lower trip row with and without a turn and on route end');
