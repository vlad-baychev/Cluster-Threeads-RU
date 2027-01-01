// SPDX-License-Identifier: MIT
'use strict';
const assert = require('assert');
const app = '../apps/threeads_cluster/';
const N = require(app + 'nav');
const { Theme } = require(app + 'theme');
const { FakeCR } = require(app + 'fake_cr');
const { Session, capture } = require(app + 'nav_report');
const W = require(app + 'nav_wire');

const text = 'МОСКВА';
const id = '9876543210987654321';
const exit = (distance, title, extra) => ({ intersection: Object.assign({
    uid: id, direction: 'SLIGHT_RIGHT', formattedDistance: { distance, unit: 'METER' },
    sourceId: { simpleId: { id: '0' } },
    description: { elements: title ? [{ text: ' \u200e', icon: { text: title, iconHandle: 15 } }] : [] }
}, extra) });
const named = exit(200, text), bare = exit(130);
const box = (...list) => ({ content: { viewsContent: { 'IC.RB.Main': { eventsInView: list } } } });
const reply = (...list) => ({ viewContent: [{ eventsInView: list }] });
const sign = (event, type) => ({ viewId: 'test', viewContent: { associatedEvent: event, type: { contentType: type } } });
const active = () => {
    const t = N.Tracker();
    t.field('carplay', 'projectedGuidanceActive', true, 1);
    return t;
};
const show = (t, now) => t.view('route', now).show;
const cluster = (t, m, now) => t.field('cluster', 'viewsChanged', box({ maneuver: m }), now);
const post = (t, m, now) => t.field('sign', 'viewContentChanged', sign(m, 4), now);
let result;
for (const early of [true, false]) {
    const t = active();
    if (early) cluster(t, named, 10);
    t.events(reply(bare), 1010);
    if (!early) cluster(t, named, 1200);
    result = show(t, 1210);
    assert.deepStrictEqual([result.src, result.dist, result.road, result.roadOrigin, result.t],
        ['events', '130', text, 'cluster', 1010]);
    assert(!JSON.stringify(result).includes(id));
    t.events(reply(exit(100, 'Съезд 2')), 1500);
    assert.strictEqual(show(t, 1510).road, 'Съезд 2');
    t.events(reply(exit(90, '')), 2010);
    assert.strictEqual(show(t, 2020).road, 'Съезд 2');
    t.events(reply(bare), 2200);
    assert.strictEqual(show(t, 2220).road, '');
}
console.log('ok matching cluster text in either delivery order fills only the blank name, live query text wins');

const held = active();
held.events(reply(named), 50);
held.field('phone', 'currentLaneGuiding', { rows: [{ lanes: [{ directionToFollow: 'RIGHT' }] }] }, 100);
for (const now of [1050, 2050, 3050]) {
    held.events(reply(bare), now);
    assert.strictEqual(show(held, now).roadOrigin, 'events');
    assert(show(held, now).lanes);
}
assert.strictEqual(show(held, 51 + N.STALE_MS).road, '');
assert.strictEqual(show(held, 3051 + N.STALE_MS), null);
console.log('ok distance-only updates keep lanes and never extend the age of the last real label or arrow');

// 54 km/h is about 15 metres per second. A named sign at 200 m can
// precede several distance-only updates before the display reads 130 m.
const moving = active();
const progress = (d, dtd) => exit(d, '', { distanceToDestination: dtd });
post(moving, exit(200, text, { distanceToDestination: 77000 }), 10);
for (let i = 1; i <= 11; i++) {
    moving.events(reply(progress(200 - 14 * i, 77000 + i % 3)), 10 + i * 1000);
    const m = show(moving, 10 + i * 1000);
    assert.strictEqual(m.road, i <= 10 ? text : '');
    if (i === 5) assert.strictEqual(m.dist, '130');
}
for (const [changed, at, expected] of [
    [progress(350, 77000), 1010, ''], [progress(130, 76000), 1010, ''],
    [progress(130, null), 1010, text], [progress(130, 77000), 4010, '']
]) {
    const tr = active();
    tr.events(reply(exit(200, text, { distanceToDestination: 77000 })), 10);
    tr.events(reply(changed), at);
    assert.strictEqual(show(tr, at + 1).road, expected);
    tr.events(reply(progress(110, 77000)), 4210);
    assert.strictEqual(show(tr, 4211).road, '');
}
console.log('ok 200 to 130 m countdown needs matching position and continuous progress, never beyond ten seconds');

for (const extra of [{ uid: '9876543210987654320' }, { direction: 'LEFT' }, { detailedGeometry: 'EXIT_RIGHT_TAKE_LEFT' },
    { sourceId: { simpleId: { id: 1 } } }, { unreliable: true }, { uid: undefined }]) {
    const t = active();
    cluster(t, named, 20);
    post(t, named, 21);
    t.events(reply(exit(130, '', extra), named), 25);
    assert.strictEqual(show(t, 26).road, '');
}
for (const uid of [null, 0, '0', '', false, -1, 1.5, '18446744073709551615', Number(id), undefined]) {
    const t = active();
    t.events(reply(exit(150, text, { uid })), 20);
    t.events(reply(exit(130, '', { uid })), 30);
    assert.strictEqual(show(t, 31).road, '');
}
console.log('ok geometry, provider ID, UInt64 precision, unreliable turns, missing IDs and later slots guarded');

for (const action of ['cancel', 'conflict', 'provider', 'empty', 'other']) {
    const t = active();
    t.events(reply(named), 10);
    post(t, named, 11);
    cluster(t, named, 12);
    if (action === 'cancel') {
        t.field('carplay', 'projectedGuidanceActive', false, 21);
        t.field('carplay', 'projectedGuidanceActive', true, 22);
        assert(t.events(reply(named), 23, 19).stale);
    } else if (action === 'conflict') {
        t.field('androidauto', 'projectedGuidanceActive', true, 21);
        post(t, named, 22);
        t.field('androidauto', 'projectedGuidanceActive', false, 23);
    } else if (action === 'provider') t.field('guidance', 'guidingProvider', 'CAR_PLAY', 21);
    else if (action === 'empty') t.events(reply(), 21);
    else t.events(reply(exit(100, '', { uid: 3 })), 21);
    t.events(reply(bare), 30, 29);
    assert.strictEqual(show(t, 31).road, '');
}
console.log('ok no cached turn names across route boundaries, changed turns, cancelled replies or phone conflicts');

const t = active();
post(t, named, 2);
assert.strictEqual(show(t, 3), null);
t.events(reply(bare), 10);
assert.strictEqual(show(t, 11).roadOrigin, 'sign');
t.field('sign', 'available', false, 14);
t.field('sign', 'viewContentChanged', sign(named, 'JUNCTION_VIEW'), 15);
t.field('guidance', 'currentRoad', named.intersection.description, 16);
t.field('guidance', 'nextIntersection', { intersection: named.intersection.description }, 17);
t.field('cluster', 'viewsChanged', box({ placeholderElement: {} }, named), 18);
assert.strictEqual(show(t, 20).road, '');
const branch = (uid, title) => ({ branch: { uid, branchType: 'HIGHWAY_OUT_RIGHT', formattedDistance: { distance: 130, unit: 4 },
    description: { elements: [{ text: title }] } } });
t.events(reply(branch(24, '')), 21);
post(t, branch('24', text), 22);
assert.strictEqual(show(t, 23).road, text);
console.log('ok a sign alone cannot create a turn, no current road or nearby intersection, numeric and string IDs agree');

for (const opts of [{ msport: true }, { classic: true }, {}]) {
    const cr = new FakeCR();
    const theme = new Theme(cr, Object.assign({ lang: 'ru', timers: false }, opts)).build();
    theme.setPhone(true); theme.setReady(true); cr.serviceHost('panel');
    const card = theme.setTurn(result, { travelS: 2940, distM: 77000 });
    assert.deepStrictEqual([card.road, card.dist, card.arrow.angle, card.left, card.km], [text, '130 м', 45, '49 мин', '77 км']);
    const layer = cr.layers.get(theme.refs.turn.texts.road);
    assert(layer.opts.visible && layer.text === text);
    const ref = theme.refs.turn.texts.road;
    cr.ready = true;
    cr.emit('layer', theme.refs.turn.texts.dist, 'shown');
    assert.strictEqual(theme.roadLayerStatus(), 'waiting');
    cr.emit('layer', ref, 'shown');
    assert.strictEqual(theme.roadLayerStatus(), 'shown');
    cr.emit('layer', ref, 'suspended');
    assert.strictEqual(theme.roadLayerStatus(), 'waiting');
    theme.setTurn(null, null);
    cr.emit('layer', ref, 'shown');
    assert.strictEqual(theme.roadLayerStatus(), 'hidden');
    theme.setTurn(result, null);
    assert.strictEqual(theme.roadLayerStatus(), 'waiting');
    cr.emit('refused', 'text', ref, 'test');
    cr.emit('layer', ref, 'shown');
    assert.strictEqual(theme.roadLayerStatus(), 'refused');
    cr.ready = false;
    cr.emit('disconnected');
    cr.emit('layer', ref, 'error');
    cr.ready = true;
    theme.setPhone(true); theme.setReady(true); theme.setTurn(result, null);
    assert.strictEqual(theme.roadLayerStatus(), 'waiting');
    cr.emit('refused', 'font', theme.refs.turn.font_small, 'test');
    assert.strictEqual(theme.roadLayerStatus(), 'refused');
    theme.setTurn(Object.assign({}, result, { road: '' }), null);
    assert.strictEqual(layer.text, '');
    theme.stop();
}
console.log('ok Threeads, Classic and M Sport render and clear the 130 m direction on the existing road layer');

console.log('ok only the road layer confirms display, suspension, hiding, rejection and reconnect stay separate');

async function integration() {
    const taps = {}, log = [];
    let closed = 0;
    const client = N.start({ signals: { watch(iface, inst, handlers) {
        taps[iface.split('.').pop()] = handlers;
        return { available: true, shutdown() { closed++; } };
    } } }, { info(s) { log.push(s); } }, { onMetric: code => session.metric(code) });
    const session = new Session({ sample: () => capture({}, {}, client.health(), client.routing(), true, false),
        panelSample: () => ({ source: 'none' }) });
    try {
        await new Promise(resolve => setImmediate(resolve));
        assert(session.start(false));
        taps.CarPlayManager.projectedGuidanceActive(true);
        assert.deepStrictEqual(Object.keys(taps.GuidanceRenderedContent), ['viewContentChanged']);
        client.tap('events', 'reply', reply(bare));
        taps.GuidanceRenderedContent.viewContentChanged(sign(bare, 4));
        taps.GuidanceRenderedContent.viewContentChanged(sign(named, 'SIGN_POST_INFO'));
        const m = client.view('route').show;
        assert.strictEqual(m.road, text);
        session.frame(false, false, !!m.road, true, m.roadOrigin);
        session.frame(false, false, false, false);
        assert(session.text().includes('N 0,0,0,1,1,1,1'));
        assert(session.text().includes('T 0,1,0,0'));
        session.frame(false, false, true, true, 'events', 'shown');
        session.frame(false, false, true, true, 'cluster', 'refused');
        session.frame(false, false, true, false, null, 'shown');
        assert(session.text().includes('T 1,1,1,1'));
        assert.strictEqual(session.r.counts.roadFrames, 4);
        assert.strictEqual(session.r.counts.roadDrawn, 3);
        assert(W.valid(session.r));
        assert(!JSON.stringify(session.r).includes('signText'));
        assert(!JSON.stringify(session.r).includes('refused'));
        for (const item of [text, id]) assert(!(session.text() + JSON.stringify(log)).includes(item));
    } finally { client.stop(); session.stop(); }
    assert.strictEqual(closed, Object.keys(taps).length);
    console.log('ok notification-only signpost, local QR counters, no road names or IDs logged, wire format preserved');
}
integration().catch(e => { console.error(e); process.exitCode = 1; });
