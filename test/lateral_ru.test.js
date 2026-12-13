'use strict';

const assert = require('assert');
const L = require('../apps/threeads_cluster/lateral');
const { Theme } = require('../apps/threeads_cluster/theme');
const { FakeCR } = require('../apps/threeads_cluster/fake_cr');
const jam = { steeringWheel: 1, handsOn: 0, laneMarkingLeft: 1, laneMarkingRight: 3 };
const fromDisplay = (v) => L.display({ trafficJamAssist: Object.assign({}, jam, v) });
const steer = { eventDataQualifier: 0, steeringWheelDisplay: 1, steeringWheelColor: 1,
    steeringWheelAnimation: 0, handsOnSymbol: 0, displayLateralWarning: 0 };
const fromWheel = (v) => L.steering(Object.assign({}, steer, v));
const lines = { eventDataQualifier: 0, laneMarkingDisplayLeft: 1, laneMarkingColorLeft: 1,
    laneMarkingCharakterLeft: 1, laneMarkingDisplayRight: 0 };
const settle = () => new Promise(resolve => setImmediate(resolve));

async function run() {
    const active = fromDisplay({});
    assert.deepStrictEqual(active, { wheel: 'green', blink: false, hands: false,
        left: { tone: 'green', dashed: false }, right: { tone: 'grey', dashed: true } });
    assert.deepStrictEqual(fromDisplay({ steeringWheel: 'ACTIVE_GREEN', handsOn: 'ANIMATION_OFF',
        laneMarkingLeft: 'ACTIVE_LINE_GREEN', laneMarkingRight: 'SEARCH_PHASE_LINE_GREY' }), active);
    assert.deepStrictEqual([0, 1, 2, 3, 4, 5, 6].map(steeringWheel => fromDisplay({ steeringWheel }).wheel),
        [null, 'green', 'grey', 'amber', 'red', 'amber', 'red']);
    assert.strictEqual(fromDisplay({ laneMarkingRight: 9 }).right, null);
    for (const bad of [false, null, [], {}, 1.1, -1, 7, '01', 'green', undefined]) {
        assert.strictEqual(fromDisplay({ steeringWheel: bad }), null);
        assert.strictEqual(fromDisplay({ handsOn: bad }), null);
    }
    assert.strictEqual(L.display({ lanes: [1, 1], steeringWheel: 1 }), null);
    console.log('ok display enums, independent lane search, invalid signals and unrelated navigation');

    assert.strictEqual(fromDisplay({ handsOn: 1 }).wheel, 'amber');
    const danger = fromDisplay({ steeringWheel: 'RED_DEGRADED_BLINKING', handsOn: 'ANIMATION_ON' });
    assert.ok(danger.hands && danger.blink && danger.wheel === 'red');
    assert.strictEqual(fromWheel({ displayLateralWarning: 'WARNING' }).wheel, 'amber');
    assert.strictEqual(fromWheel({ steeringWheelDisplay: 0, displayLateralWarning: 1 }).wheel, null);
    assert.strictEqual(fromWheel({ steeringWheelAnimation: 1 }).wheel, 'amber');
    assert.strictEqual(fromWheel({ steeringWheelColor: 3, handsOnSymbol: 1 }).wheel, 'red');
    assert.strictEqual(fromWheel({ steeringWheelColor: 'DISPLAY_ACTIVE_GUIDING' }).wheel, 'green');
    assert.strictEqual(fromWheel({ eventDataQualifier: 1 }), null);
    assert.strictEqual(fromWheel({ steeringWheelColor: 7 }), null);
    assert.strictEqual(fromWheel({ handsOnSymbol: undefined }), null);
    assert.strictEqual(L.markings({ eventDataQualifier: 1 }, true), null);
    assert.deepStrictEqual(L.markings(lines, true), { left: { tone: 'grey', dashed: true }, right: null });
    assert.strictEqual(L.markings(lines, false).left, null);
    assert.deepStrictEqual(L.markings(Object.assign({}, lines, {laneMarkingCharacterLeft: 0}), false).left,
        { tone: 'grey', dashed: false });
    console.log('ok DASS validity, separate layouts, warning and hands take priority over green');

    let now = 0, closed = 0;
    const hooks = {};
    const m = new L.Monitor({
        proxy: async () => ({shutdown() { closed++; }}),
        onAvailable: async (p, fn) => { hooks.available = fn; fn(true); },
        on: async (p, key, fn) => { hooks[key] = fn; }
    }, () => now);
    const poll = () => m.sync('split');
    assert.strictEqual(poll(), null);
    await settle();
    hooks.displaySteeringWheel(steer);
    now = 1100;
    hooks.displayLaneMarkings(lines);
    assert.strictEqual(poll().wheel, 'green');
    assert.ok(poll().left);
    now = L.TTL;
    assert.ok(!poll().wheel && poll().left);
    hooks.displaySteeringWheel(steer);
    hooks.displaySteeringWheel({ eventDataQualifier: 1 });
    assert.ok(!poll().wheel && poll().left);
    now += 1100;
    assert.strictEqual(poll(), null);
    hooks.displaySteeringWheel(steer);
    hooks.available(false);
    hooks.displaySteeringWheel(steer);
    hooks.available(true);
    assert.strictEqual(poll(), null);
    hooks.displaySteeringWheel(steer);
    now -= 100;
    assert.strictEqual(poll(), null);
    assert.strictEqual(m.sync('off'), null);
    await settle();
    hooks.displaySteeringWheel(steer);
    assert.strictEqual(m.status(true), '');
    assert.strictEqual(closed, 1);
    assert.strictEqual(m.sync('display', { connected: false, value: active, count: 4 }), null);
    assert.strictEqual(m.sync('display', { connected: true, value: danger, count: 5 }), danger);
    assert.ok(m.status(true).includes('руки на руль'));
    m.stop();
    console.log('ok independent signal expiry, clock rollback, disconnect and late events');

    const cr = new FakeCR(), t = new Theme(cr, { lang: 'ru', now: () => now, timers: false }).build();
    const idle = cr.layers.get(t.refs.speed.idle);
    t.setValues(null, null);
    assert.strictEqual(idle.text, 'Погнали...');
    assert.ok(idle.opts.visible);
    now += 1000;
    t.setValues(0, 800);
    assert.strictEqual(idle.opts.visible, false);
    assert.strictEqual(cr.layers.get(t.refs.speed.num).uniforms.u_text[0], 0);
    console.log('ok Russian greeting has exactly three dots, replaced even at 0 km/h');

    const art = require('../apps/threeads_cluster/lateral_art');
    assert.ok(Buffer.isBuffer(art.pixels(danger, true, true)));
    t.setCameraLimit(80, 'dass');
    t.setLateral(active);
    const layer = cr.layers.get(t.refs.lateral), sent = cr.bytes;
    assert.ok(layer.opts.visible && layer.pixels.length > 0);
    assert.ok(layer.opts.y + layer.opts.h <= 148);
    t.setLateral(fromDisplay({}));
    assert.strictEqual(cr.bytes, sent);
    t.setLateral(danger);
    const first = layer.pixels;
    now += 500;
    t.setLateral(danger);
    assert.ok(!first.equals(layer.pixels) && layer.opts.visible);
    assert.strictEqual(t.cameraLimit, 80);
    t.setLateral(null);
    assert.strictEqual(layer.opts.visible, false);
    t.setLateral(active);
    cr.emit('disconnected');
    assert.strictEqual(layer.opts.visible, false);
    t.stop();
    console.log('ok one layer, no duplicate upload, warning pulse, sign coexistence and disconnect');
}
run().catch(e => { console.error(e); process.exitCode = 1; });
