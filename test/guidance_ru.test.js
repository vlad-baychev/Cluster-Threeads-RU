'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const nav = require('../apps/threeads_cluster/nav');
const { Theme } = require('../apps/threeads_cluster/theme');
const { FakeCR } = require('../apps/threeads_cluster/fake_cr');
const L = require('../apps/threeads_cluster/layout');
const spec = require('../apps/threeads_cluster/app.json');

const examples = fs.readFileSync(path.join(__dirname, '../kit/tools/fixtures/redline-nav-carplay-2026-11-09.txt'), 'utf8')
    .split(/\r?\n/).filter((l) => l.includes(' nav: events = {')).map((l) => JSON.parse(l.slice(l.indexOf('{'))));
assert.ok(examples.length > 100);
const active = (tr, flag, t) => tr.field('carplay', 'projectedGuidanceActive', flag, t);
for (const pair of [[true, false], [1, 0], ['1', '0'], ['true', 'false']]) {
    const tr = nav.Tracker();
    tr.field('guidance', 'guidingProvider', 'CAR_PLAY', 1);
    active(tr, pair[1], 2);
    assert.ok(!tr.routing());
    active(tr, pair[0], 3);
    examples.forEach((v, i) => {
        const t = 10 + i * 1000;
        assert.ok(tr.events(v, t + 5, t).ok);
        const turn = tr.view('route', t + 6).show;
        assert.ok(turn && turn.src === 'events');
    });
    active(tr, pair[1], 200000);
    assert.strictEqual(tr.view('route', 200001).show, null);
}
console.log('ok ' + examples.length + ' recorded Apple Maps events for each CarPlay flag representation');

const entry = (d, turn) => ({ intersection: { direction: turn || 'RIGHT', formattedDistance: { distance: d, unit: 4 },
    description: { elements: [{ text: 'Лесная улица' }] } } });
const box = (events) => ({ content: { viewsContent: { 'IC.RB.Main': { eventsInView: events } } } });
const tr = nav.Tracker();
const send = (payload, t) => tr.field('cluster', 'viewsChanged', payload, t);
const show = (t) => tr.view('route', t).show;
send(box([entry(120)]), 10);
active(tr, true, 20);
assert.strictEqual(show(21), null);
send(box([entry(300)]), 30);
assert.strictEqual(show(31).dist, '300');
assert.strictEqual(show(31).road, 'Лесная улица');
assert.strictEqual(show(31).src, 'cluster');
send({ viewsContent: { 'CID.WidgetRB.Big': { eventsInView: [entry(250, 'LEFT')] } } }, 32);
assert.strictEqual(show(33).dist, '300');
send(box([]), 34);
assert.strictEqual(show(35), null);
send(box([{ placeholderElement: {} }, entry(200)]), 36);
assert.strictEqual(show(37), null);
send({ viewsContent: new Map([['IC.RB.Main', { eventsInView: [entry(180)] }]]) }, 38);
assert.strictEqual(show(39).dist, '180');
send({ viewsContent: [{ key: 'IC.RB.Main', value: { eventsInView: [entry(160)] } }] }, 40);
assert.strictEqual(show(41).dist, '160');
assert.strictEqual(show(41 + nav.STALE_MS), null);
console.log('ok BMW cluster events ignore other views, empty slots, disconnected and stale guidance');

send(box([entry(130)]), 5000);
tr.events({ viewContent: [{ eventsInView: [entry(100, 'LEFT')] }] }, 5100, 5090);
assert.strictEqual(show(5101).dir, 'LEFT');
assert.strictEqual(show(5101).src, 'events');
tr.events({ viewContent: [{ eventsInView: [] }] }, 5200, 5190);
assert.strictEqual(show(5201), null);
send(box([entry(90)]), 5210);
tr.field('androidauto', 'projectedGuidanceActive', 1, 5220);
assert.strictEqual(show(5221), null);
send(box([entry(100)]), 5222);
tr.field('androidauto', 'projectedGuidanceActive', false, 5230);
assert.strictEqual(show(5231), null);
send(box([entry(80)]), 5240);
assert.strictEqual(show(5241).dist, '80');
active(tr, false, 5250);
active(tr, true, 5260);
assert.strictEqual(show(5261), null);
assert.ok(tr.events({ viewContent: [{ eventsInView: [entry(75)] }] }, 5262, 5248).stale);
assert.strictEqual(show(5263), null);
console.log('ok primary guidance has priority and old turns never return after a phone conflict or cancellation');

for (const t of [0, 3, 'ANZEIGE_RADIOBUTTON_AUS_AKTIV', 'ANZEIGE_RADIOBUTTON_FAHRZEUGUMGEBUNG_AKTIV']) {
    assert.ok(nav.viewBlocked({ statusNavigationDisplayType: t }));
}
for (const t of [undefined, 1, 2, 15, 'ANZEIGE_RADIOBUTTON_KARTENANSICHT_AKTIV']) {
    assert.ok(!nav.viewBlocked({ statusNavigationDisplayType: t }));
}
assert.strictEqual(spec.settings.find((s) => s.key === 'turnPosition').default, 'upper');
console.log('ok blocked BMW view detected only from explicit off and assisted driving values');

send(box([entry('300')]), 5300);
const m = show(5301);
for (const pos of ['upper', 'classic']) {
    const cr = new FakeCR();
    const theme = new Theme(cr, { mapSize: 'native', turnPosition: pos, lang: 'ru', timers: false, now: () => 0 }).build();
    const refs = theme.refs.turn;
    theme.setPhone(true); theme.setReady(true); cr.serviceHost('panel');
    const card = theme.setTurn(m, { travelS: 840, distM: 6200 });
    assert.strictEqual(card.dist, '300 м');
    assert.strictEqual(card.road, 'Лесная улица');
    const arrow = cr.layers.get(refs.arrow).opts;
    assert.ok(arrow.y >= L.hoodY(arrow.x) + 8);
    assert.ok(pos === 'upper' ? arrow.y < 160 : arrow.y === 270);
    const dist = cr.layers.get(refs.texts.dist).opts;
    assert.ok(dist.x + dist.w < L.CAMERA[0]);
    const old = [arrow.x, arrow.y, dist.x, dist.y];
    theme.setMapPosition('-120,-40'); cr.serviceHost('panel');
    assert.deepStrictEqual([arrow.x, arrow.y, dist.x, dist.y], old);
    assert.deepStrictEqual(cr.layers.get(theme.refs.bg).uniforms.u_opt.slice(2), [1, 968]);
    theme.setCardOff(true);
    assert.strictEqual(arrow.visible, false);
    assert.deepStrictEqual(cr.layers.get(theme.refs.bg).uniforms.u_opt.slice(2), [0, 968]);
    theme.setCardOff(false);
    assert.strictEqual(arrow.visible, true);
    theme.setTurn(show(9000), null);
    assert.strictEqual(arrow.visible, false);
    assert.strictEqual(dist.visible, false);
    theme.stop();
}
console.log('ok both card positions, fixed Russian text, 1:1 panning, stale turn and ETA cleanup');

// Wire a read-only cluster event through the same subscriptions used on MGU.
async function integration() {
    const watchers = {}, notes = [];
    let closed = 0, wanted = true;
    const client = nav.start({ signals: { watch(iface, instance, handlers) {
        watchers[iface.split('.').pop()] = handlers;
        return { available: true, shutdown() { closed++; } };
    } } }, { info(text) { notes.push(text); } }, { wanted: () => wanted });
    await new Promise((resolve) => setImmediate(resolve));
    const emit = watchers.GuidanceEventList.viewsChanged;
    const values = watchers.CarPlayManager;
    values.projectedGuidanceActive(1);
    emit(box([entry(120)]));
    assert.strictEqual(client.view('route').show.dist, '120');
    assert.ok(notes.every((line) => !line.includes('Лесная улица')));
    values.projectedGuidanceActive(0);
    assert.strictEqual(client.view('route').show, null);
    wanted = false;
    values.projectedGuidanceActive('true');
    emit(box([entry(50)]));
    assert.strictEqual(client.view('route').show, null);
    client.stop();
    assert.strictEqual(closed, Object.keys(watchers).length);
    assert.ok(spec.signals['de.bmw.infotainment.navigation.guiding.GuidanceEventList']._broadcasts.includes('viewsChanged'));
    console.log('ok read-only guidance subscription, route end, privacy and shutdown');
}
integration().catch((err) => { console.error(err); process.exitCode = 1; });
