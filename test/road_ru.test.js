'use strict';
const assert = require('assert');
const N = require('../apps/threeads_cluster/nav');
const T = require('../apps/threeads_cluster/turn');
const { Theme } = require('../apps/threeads_cluster/theme');
const { FakeCR } = require('../apps/threeads_cluster/fake_cr');
const L = require('../apps/threeads_cluster/layout');

const text = '3-е кольцо';
const shield = { icon: { text: 'М1', iconHandle: 12345 } };
const event = (id, parts) => ({ intersection: { uid: String(id), direction: 'SLIGHT_RIGHT',
    description: { elements: parts }, formattedDistance: { distance: '1,7', unit: 1 } } });
const decode = (parts) => N.decodeEvent(event(10, parts)).road;
assert.strictEqual(decode([shield, { spacer: 4 }, { text }]), 'М1 / ' + text);
assert.strictEqual(decode([shield, { spacer: 'SLASH' }, { text }]), 'М1 / ' + text);
assert.strictEqual(decode([{ spacer: 4 }, shield, { text: 'М1' }, { spacer: 'NEW_LINE' }, { text: 'Лесная\n улица\u0000' }]), 'М1 Лесная улица');
assert.strictEqual(decode([null, {}, false, { icon: { text: 9, iconHandle: 12345 } }, { text: [text] }]), '');
assert.strictEqual(decode([{ text: 'Трасса М-4' }]), 'Трасса М-4');
const maneuver = event(10, [shield, { spacer: 'SMALL' }, { text }]);
const reply = (list) => ({ viewContent: [{ eventsInView: list }] });
const box = (list) => ({ viewsContent: { 'IC.RB.Main': { eventsInView: list } } });
const fallback = N.Tracker();
fallback.field('carplay', 'projectedGuidanceActive', true, 1);
fallback.field('cluster', 'viewsChanged', box([maneuver]), 10);
assert.strictEqual(fallback.view('route', 15).show.road, 'М1 ' + text);
fallback.field('cluster', 'viewsChanged', box([{ placeholderElement: {} }, maneuver]), 20);
assert.strictEqual(fallback.view('route', 25).show, null);
assert.strictEqual(N.decodeDart({ maneuver }).road, 'М1 ' + text);
console.log('ok shield and next road from the current event only, text, spacing, malformed data and empty slot');

const start = Date.UTC(2026, 11, 13, 11, 22);
const tr = N.Tracker();
let time = 0;
const dest = T.destinationTracker(tr, () => time);
tr.field('carplay', 'projectedGuidanceActive', true, 1);
const id = tr.generation();
assert(id > 0);
dest.feed({ travelTime: 3240, remainingDistance: 45000 });
tr.field('carplay', 'projectedGuidanceActive', 1, 2);
assert.strictEqual(tr.generation(), id);
tr.events(reply([maneuver, event(11, [{ text: 'Позже' }])]), 5, 3);
const lanes = Array.from({ length: 6 }, (_, i) => i < 4 ? { otherDirections: [1] } :
    { directionToFollow: 'RIGHT', isHighlighted: true });
tr.field('phone', 'currentLaneGuiding', { rows: [{ lanes }] }, 7);
const v = tr.view('route', 8);
assert.strictEqual(N.metres(v.show), 1700);
assert(!N.describe(v.show).includes(text));
assert(!N.describe(v.show).includes('М1'));
for (const pos of ['upper', 'classic']) {
    const cr = new FakeCR();
    const theme = new Theme(cr, { lang: 'ru', turnPosition: pos, mapSize: 'full', timers: false, now: () => start }).build();
    T.setCarClock(() => 180);
    theme.setPhone(true);
    theme.setReady(true);
    cr.serviceHost('panel');
    const card = theme.setTurn(v.show, dest.current(v));
    assert.deepStrictEqual([card.dist, card.arrow.angle, card.road, card.eta, card.left, card.km],
        ['1,7 км', 45, 'М1 ' + text, '15:16', '54 мин', '45 км']);
    assert.strictEqual(card.lanes.n, 6);
    assert.deepStrictEqual(card.lanes.codes.slice(0, 6), [0, 0, 0, 0, 16, 16]);
    const road = cr.layers.get(theme.refs.turn.texts.road);
    assert(road.opts.visible && road.text === 'М1 ' + text);
    const long = 'Очень длинное название улицы за поворотом для проверки';
    const wide = theme.setTurn(Object.assign({}, v.show, { road: long }), dest.current(v));
    assert(wide.road.endsWith('...') && road.opts.x + road.opts.w < L.CAMERA[0]);
    assert(theme.fonts.small.width(wide.road, theme.C.texts.road.em) <= theme.C.texts.road.w);
    theme.setTurn(null, dest.current(v));
    assert(!road.opts.visible && theme.tripVis);
    theme.stop();
}
console.log('ok Russian 1.7 km, six lanes, arrival, long next road, both positions clear of the cutout');
tr.events(reply([event(12, []), maneuver]), 10, 9);
assert.strictEqual(tr.view('route', 11).show.road, '');
assert.strictEqual(tr.view('route', 11 + N.STALE_MS).show, null);
time = 4000;
tr.field('androidauto', 'projectedGuidanceActive', 1, time);
tr.field('androidauto', 'projectedGuidanceActive', 0, time + 1);
assert.strictEqual(dest.current(tr.view('route', time + 2)), null);
dest.feed({ travelTime: 600 });
tr.field('carplay', 'entryButtonSetup', 0, time + 3);
assert(!tr.routing());
tr.field('carplay', 'entryButtonSetup', 15, time + 4);
tr.field('guidance', 'guidingProvider', 'CAR_PLAY', time + 5);
assert(!tr.routing());
tr.field('carplay', 'projectedGuidanceActive', true, time + 6);
assert.strictEqual(dest.current(tr.view('route', time + 7)), null);
for (const early of [false, true]) {
    const t = N.Tracker();
    if (early) t.field('carplay', 'projectedGuidanceActive', false, 1);
    t.field('guidance', 'guidingProvider', 'CAR_PLAY', 2);
    if (!early) t.field('carplay', 'projectedGuidanceActive', false, 3);
    assert(!t.routing());
    assert(t.events(reply([maneuver]), 5, 4).stale);
}
console.log('ok no borrowed street or ETA across conflict, disconnected phone and both cancellation orders');

