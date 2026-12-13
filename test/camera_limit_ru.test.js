'use strict';
const assert = require('assert');
const { CameraLimit, HOLD_MS } = require('../apps/threeads_cluster/camera_limit');
const { Theme } = require('../apps/threeads_cluster/theme');
const { FakeCR } = require('../apps/threeads_cluster/fake_cr');
const test = (label, run) => { run(); console.log('ok ' + label); };
const ev = (list, units) => ({ trafficSignRecognition: { speedLimitUnit: units || 'KM_H' }, trafficSign: list });
const sign = (stamp, n, extra) => Object.assign({ type: 'SPEED_LIMIT', value: n, timestampSec: stamp,
    firstSupplementalType: 'SIGNAL_UNFILLED', secondSupplementalType: 'SIGNAL_UNFILLED',
    additionalInfo: 'NO_ADDITIONAL_RESTRICTION' }, extra);
test('a repeated list does not keep a sign alive', () => {
    const m = new CameraLimit();
    const list = ev([sign(16, 40), sign(21, 60), { type: 'SIGNAL_UNFILLED', timestampSec: 4294967295 }]);
    assert.strictEqual(m.feed(list, 10), 60);
    assert.strictEqual(m.feed(list, HOLD_MS + 9), 60);
    assert.strictEqual(m.feed(list, HOLD_MS + 10), null);
    assert.strictEqual(m.feed(ev([sign(16, 40)]), 12003), null);
    assert.strictEqual(m.feed(ev([sign(23, 60)]), 12600), 60);
    assert.strictEqual(m.read(100), null);
});
test('withdrawals suppress earlier camera entries', () => {
    for (const type of ['SPEED_LIMIT_END', 'WITHDRAWAL_SPEED_LIMIT_3_DIGITS', 'GENERAL_WITHDRAWAL', 'END_OF_ALL_RESTRICTIONS']) {
        const m = new CameraLimit();
        assert.strictEqual(m.feed(ev([sign(30, 70)]), 0), 70);
        assert.strictEqual(m.feed(ev([sign(30, 70), { type, timestampSec: 40 }]), 4), null);
        assert.strictEqual(m.feed(ev([sign(30, 70)]), 14), null);
    }
});
test('qualified, non-metric, missing and malformed signs are suppressed', () => {
    const entries = [{ firstSupplementalType: 'WET' }, { secondSupplementalType: 'TRUCK' }, { additionalInfo: 'WET' },
        { value: '70' }, { value: 5 }, { value: 70.5 }, { value: 255 }, { timestampSec: 4294967295 }, { timestampSec: null }];
    for (const extra of entries) {
        const m = new CameraLimit();
        assert.strictEqual(m.feed(ev([sign(18, 60), sign(19, 40, extra)]), 20), null);
    }
    for (const v of [ev([sign(1, 50)], 'MPH'), { trafficSign: [sign(1, 50)] }, {}, null, ev([null, ''])]) {
        assert.strictEqual(new CameraLimit().feed(v, 21), null);
    }
});
test('conflicting signs never guess a limit', () => {
    const m = new CameraLimit();
    assert.strictEqual(m.feed(ev([sign(12, 30), sign(12, 50)]), 100), null);
    assert.strictEqual(m.feed(ev([sign(12, 50)]), 200), null);
    assert.strictEqual(m.feed(ev([sign(13, 30)]), 300), 30);
    assert.strictEqual(m.feed(ev([sign(13, 40)]), 400), null);
    assert.strictEqual(m.feed(ev([sign(14, 90), sign(14, 90)]), 500), 90);
    m.hide();
    assert.strictEqual(m.feed(ev([sign(14, 90)]), 600), null);
});
test('warning and limit use two distinct nonoverlapping layers, reuse and clear on reconnect', () => {
    const cr = new FakeCR();
    const t = new Theme(cr, { lang: 'ru', timers: false, now: () => 100 }).build();
    t.setCameraLimit(60);
    const ref = t.refs.cameraLimit, badge = cr.layers.get(ref), first = Buffer.from(badge.pixels);
    assert(badge.opts.visible);
    const bytes = cr.bytes;
    t.setCameraLimit(60);
    assert.strictEqual(cr.bytes, bytes);
    t.showSign('stop');
    t.signStep(3200);
    const warning = cr.layers.get(t.refs.signs.stop);
    assert(warning.opts.visible && badge.opts.visible);
    assert(badge.opts.y + badge.opts.h < warning.opts.y);
    assert(badge.opts.x >= 1412 && badge.opts.x + badge.opts.w < 1623);
    t.setCameraLimit(110);
    assert.strictEqual(t.refs.cameraLimit, ref);
    assert(!first.equals(badge.pixels));
    cr.emit('disconnected');
    assert.strictEqual(badge.opts.visible, false);
    t.setCameraLimit(90);
    cr.emit('quarantine', 'test');
    assert.strictEqual(badge.opts.visible, false);
    t.stop();
});
test('miles mode never mixes a metric camera sign into the cluster', () => {
    const cr = new FakeCR(), th = new Theme(cr, { units: 'uk', timers: false }).build();
    th.setCameraLimit(50);
    assert.strictEqual(th.refs.cameraLimit, undefined);
    th.stop();
});

