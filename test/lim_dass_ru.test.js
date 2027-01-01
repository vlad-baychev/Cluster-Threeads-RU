// SPDX-License-Identifier: MIT
'use strict';
const assert = require('assert');
const { decode, Monitor } = require('../apps/threeads_cluster/lim_dass');

const event = counter => ({
    counter, invalidFlag: 0, activeFuncLongitudinal: 3, DispHDC: 0,
    dispSLD: { dispSLDStatus: 2, dispLIMStatus: 0 },
    dispXCC: { dispXCCStatus: 0, functionActive: false, driverTakeOverRequest: false,
        brakeOnlyModeActive: false, pullOffAlert: false },
    dispRequestedSpeed: { dispRequestedSpeedStatus: 2, unitOfRequestedSpeedValue: true },
    valueRequestedSpeed: 900
});
const active = { mode: 'LIM', state: 'active' };
assert.deepStrictEqual(decode(event(1)), active);
const symbolic = {
    invalidFlag: '0', activeFuncLongitudinal: 'SLD_AKTIV', DispHDC: 'KEINE_HDC_ANZEIGE',
    dispXCC: Object.assign(event(1).dispXCC, { dispXCCStatus: 'NO_DISP_XCC' }),
    dispSLD: { dispSLDStatus: 'SLD_ACTIVE', dispLIMStatus: 'LIM_WARNING' },
    dispRequestedSpeed: { dispRequestedSpeedStatus: 'NO_DISP_OF_REQUESTED_SPEED' }
};
assert.deepStrictEqual(decode(symbolic), { mode: 'LIM', state: 'warning' });
const standby = Object.assign(event(2), {
    activeFuncLongitudinal: 'KEINE_LAENGSDYNAMIKFUNKTION_AKTIV',
    dispSLD: { dispSLDStatus: 'SLD_STANDBY', dispLIMStatus: 'LIM_WARNING_OFF' },
    dispRequestedSpeed: { dispRequestedSpeedStatus: 'DISP_OF_REQUESTED_SPEED_STANDBY' }
});
assert.deepStrictEqual(decode(standby), { mode: 'LIM', state: 'standby' });
assert.deepStrictEqual(decode(Object.assign(event(1), { valueRequestedSpeed: 4095 })), active);
console.log('ok DASS LIM active, warning and standby are distinct and never imply a numeric speed');

for (const v of [undefined, null, [], {}, false, { valueRequestedSpeed: 900 }]) assert.strictEqual(decode(v), null);
for (const x of [undefined, null, true, false, 1, 254, '00', ' 0', []])
    assert.strictEqual(decode(Object.assign(event(1), { invalidFlag: x })), null);
for (const x of [null, 0, 1, 2, 4, '03', 'XCC_AKTIV', 'HDC_AKTIV'])
    assert.strictEqual(decode(Object.assign(event(1), { activeFuncLongitudinal: x })), null);
for (const patch of [
    { dispSLD: null }, { dispXCC: {} }, { dispRequestedSpeed: null }, { DispHDC: 1 }, { DispHDC: 'HDC_AKTIV' },
    { dispSLD: { dispSLDStatus: 0, dispLIMStatus: 0 } }, { dispSLD: { dispSLDStatus: 1, dispLIMStatus: 1 } },
    { dispSLD: { dispSLDStatus: 2, dispLIMStatus: 2 } }, { dispSLD: { dispSLDStatus: 3, dispLIMStatus: 0 } },
    { dispRequestedSpeed: { dispRequestedSpeedStatus: 1 } }, { dispRequestedSpeed: { dispRequestedSpeedStatus: 3 } }
]) assert.strictEqual(decode(Object.assign(event(1), patch)), null);
for (const k of Object.keys(event(1).dispXCC)) {
    const v = event(1);
    v.dispXCC[k] = k === 'dispXCCStatus' ? 1 : true;
    assert.strictEqual(decode(v), null);
}
console.log('ok invalid flags, partial frames, contradictory HDC and XCC indications and unknown enums rejected');

const tick = () => new Promise(resolve => setImmediate(resolve));
async function exercise() {
    let now = 100;
    const proxies = [];
    const signals = {
        proxy(name, id) {
            assert.strictEqual(name, 'de.bmw.dass.driverassistanceapplications.TrafficSignDisplayControl');
            assert.strictEqual(id, '1');
            const p = { closed: 0, shutdown() { this.closed++; } };
            proxies.push(p);
            return p;
        },
        onAvailable(p, callback) { p.available = callback; callback(true); },
        on(p, field, callback) {
            assert.strictEqual(field, 'displayDriverAssistanceLongitudinal');
            p.fire = callback;
            if (proxies.length === 1) throw Error('provider starting');
        }
    };
    const m = new Monitor(signals, () => now);
    assert.strictEqual(m.sync(false), null);
    assert.strictEqual(m.status(), 'off');
    assert.strictEqual(proxies.length, 0);
    m.sync(true);
    await tick();
    assert.strictEqual(m.status(), 'down');
    assert.strictEqual(proxies[0].closed, 1);
    now += 2999;
    m.sync(true);
    assert.strictEqual(proxies.length, 1);
    now++;
    m.sync(true); m.sync(true);
    await tick();
    assert.strictEqual(proxies.length, 2);
    const p = proxies[1];
    assert.strictEqual(m.status(), 'empty');
    p.fire(event(65535));
    p.fire(event(0));
    proxies[0].available(false); proxies[0].fire({});
    assert.deepStrictEqual(m.sync(true), active);
    now += 1999;
    p.fire(event(0));
    assert.deepStrictEqual(m.sync(true), active);
    now++;
    assert.strictEqual(m.sync(true), null);
    assert.strictEqual(m.status(), 'stale');
    p.fire(event(0));
    assert.strictEqual(m.sync(true), null);
    p.fire(event(1));
    assert.deepStrictEqual(m.sync(true), active);
    p.fire(Object.assign(event(2), { invalidFlag: 1 }));
    p.fire(event(1));
    assert.strictEqual(m.status(), 'invalid');
    p.fire(standby);
    assert.strictEqual(m.sync(true), null);
    p.fire(Object.assign({}, standby, { counter: 3 }));
    assert.strictEqual(m.status(), 'standby');
    p.fire(Object.assign(event(4), { activeFuncLongitudinal: 0, dispSLD: { dispSLDStatus: 0, dispLIMStatus: 0 } }));
    assert.strictEqual(m.status(), 'empty');
    assert.strictEqual(m.sync(true), null);
    p.fire(event(5));
    now--;
    assert.strictEqual(m.sync(true), null);
    now++;
    assert.strictEqual(m.sync(true), null);
    console.log('ok DASS LIM backoff, old callbacks, wrap, duplicate, stale and backwards counters, explicit off and clock reversal');

    p.available(false); p.fire(event(6));
    assert.strictEqual(m.status(), 'down');
    p.available(true);
    assert.strictEqual(m.sync(true), null);
    p.fire(event(7));
    assert.deepStrictEqual(m.sync(true), active);
    p.fire(event(-1));
    assert.strictEqual(m.status(), 'invalid');
    m.sync(false); m.stop();
    await tick();
    assert.strictEqual(p.closed, 1);
    p.fire(event(8));
    assert.strictEqual(m.status(), 'off');
    m.sync(true); m.stop();
    await tick();
    assert.strictEqual(proxies[2].closed, 1);
    assert.strictEqual(m.status(), 'off');
    console.log('ok DASS LIM loss clears immediately, fresh recovery, stop and late proxy shutdown');
}
exercise().catch(error => { console.error(error); process.exitCode = 1; });
