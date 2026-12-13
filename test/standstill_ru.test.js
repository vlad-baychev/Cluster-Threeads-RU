'use strict';
const assert = require('assert');
const S = require('../apps/threeads_cluster/standstill');
const { Theme } = require('../apps/threeads_cluster/theme');
const { FakeCR } = require('../apps/threeads_cluster/fake_cr');
const ready = { auto: 'ready', parking: false }, held = { auto: 'holding', parking: true };
assert.deepStrictEqual(S.decode({ statusAutoH: 1 }), ready);
assert.deepStrictEqual(S.decode({ statusAutoH: 'AUTOH_AKTIVIERT_UND_HAELT_FAHRZEUG_NICHT' }), ready);
assert.deepStrictEqual(S.decode({ statusAutoH: 'AUTOH_AKTIVIERT_UND_HAELT_FAHRZEUG',
    statusParkingBrake: 'PARKBREMSE_MECHANISCH_FESTGESTELLT' }), held);
assert.deepStrictEqual(S.decode({ statusAutoH: '2', statusParkingBrake: '1' }), held);
assert.deepStrictEqual(S.decode({ statusAutoH: 3, statusParkingBrake: 1 }), { auto: null, parking: true });
for (const v of [null, false, 0, 3, 'SIGNAL_UNBEFUELLT', 4, 13, 14, 15, '', true, {}, ['1']]) {
    assert.strictEqual(S.decode({ statusAutoH: v, statusParkingBrake: v, statusHillholdAssistant: 1, gear: 'P', speed: 0 }), null);
}
assert.strictEqual(S.decode({ statusParkingBrake: 2 }), null);
console.log('ok BMW enum names and codes, parking independent of Auto Hold, no guessed indicators');

const cr = new FakeCR(), th = new Theme(cr, { timers: false, lang: 'ru' }).build();
const refs = th.refs.standstill;
const visible = () => Object.keys(refs).filter(k => cr.layers.get(refs[k]).opts.visible);
const warning = cr.layers.get(th.refs.warn.white).opts;
for (const k of Object.keys(refs)) {
    const l = cr.layers.get(refs[k]), o = l.opts;
    assert(o.y > warning.y + warning.h && o.y + o.h < th.v.free.y);
    assert(o.x >= th.v.free.x + th.v.free.w && o.x + o.w <= th.v.warn.right);
    assert(th.fonts.small.width(l.text, 26) <= o.w);
}
assert.deepStrictEqual(visible(), []);
th.setWarn({ level: 'red', text: 'Тест', fresh: true });
th.setStandstill(ready);
assert.deepStrictEqual(visible(), ['ready']);
const count = cr.msgs.length;
th.setStandstill(ready);
assert.strictEqual(cr.msgs.length, count);
th.setStandstill(held);
assert.deepStrictEqual(visible(), ['holding', 'parking']);
assert(warning.visible);
cr.emit('disconnected');
assert.deepStrictEqual(visible(), []);
th.setStandstill(held);
cr.emit('quarantine', 'test');
th.setStandstill(held);
assert.deepStrictEqual(visible(), []);
th.stop();
console.log('ok standstill band, Check Control, no repeated redraw, blank on renderer loss');

const later = () => new Promise(resolve => setImmediate(resolve));
async function exercise() {
    let now = 0, available, send, closed = 0;
    const provider = { shutdown() { closed++; } };
    const signals = {
        async proxy(iface, id) {
            assert.strictEqual(iface, 'de.bmw.chassis.VehicleStabilizationManagement');
            assert.strictEqual(id, '1');
            return provider;
        },
        async onAvailable(p, cb) { assert.strictEqual(p, provider); available = cb; },
        async on(p, field, cb) { assert.strictEqual(p, provider); assert.strictEqual(field, 'StandStillFunction'); send = cb; },
    };
    const monitor = S.observe(signals, () => now);
    await later();
    const update = () => send({ statusAutoH: 2, statusParkingBrake: 1 });
    update(); assert.strictEqual(monitor.current(), null);
    available(true); update(); assert.deepStrictEqual(monitor.current(), held);
    now += S.TTL_MS; assert.strictEqual(monitor.current(), null);
    update(); now--; assert.strictEqual(monitor.current(), null);
    update(); available(false); available(true); assert.strictEqual(monitor.current(), null);
    update(); send({ statusAutoH: 3 }); assert.strictEqual(monitor.current(), null);
    update(); monitor.reset(); assert.strictEqual(monitor.current(), null);
    update(); monitor.stop(); update(); assert.strictEqual(monitor.current(), null);
    await later(); assert.strictEqual(closed, 1);
    const late = S.observe(signals, () => now);
    late.stop(); await later(); assert.strictEqual(closed, 2);
    const missing = S.observe({ proxy() { throw new Error('not supported'); } }, () => now);
    await later(); assert.strictEqual(missing.current(), null); missing.stop();
    console.log('ok optional notifier loss, timeout, reset, shutdown races and unavailable interface');
}
exercise().catch(e => { console.error(e); process.exitCode = 1; });
