// SPDX-License-Identifier: MIT
'use strict';
const assert = require('assert');
const G = require('../apps/threeads_cluster/msport_gear');
const frame = (stage, gear) => ({ statusActualStageDrive: stage, statusActualGearDrive: gear });
const rows = [['P', 1, 'N_OR_P', 2, 'P'], ['N', 3, 'N_OR_P', 2, 'N'], ['R', 2, 'R', 1, 'R']];
for (let n = 1; n <= 8; n++) rows.push(['D', 4, 'G' + n, n + 2, 'D' + n]);
for (const [stage, s, gear, g, text] of rows) {
    for (const a of [stage, s, String(s)]) for (const b of [gear, g, String(g)]) {
        assert.strictEqual(G.decode(frame(a, b)), text);
    }
}
for (const data of [null, true, 1, 'D2', [], {}, frame('P', 'G1'), frame('R', 'N_OR_P'),
        frame('N', 'R'), frame('D', 'N_OR_P'), frame('D', 'R'), frame(1, 1), frame(3, 5),
        frame('D', 'G9'), frame(4, 12), frame(4, 3.5), frame(['R'], ['R']), frame('S', 5),
        frame('P'), frame(undefined, 2), frame(7, 15), frame(4, 14), frame('INITIALISIERUNG', 2),
        { statusTargetStageDrive: 'P', statusActualGearDrive: 'N_OR_P' },
        { statusGearSelectionDrive: 'P', stage: 'P', gear: 0, speed: 0 }]) {
    assert.strictEqual(G.decode(data), null);
}
for (const q of [null, false, 15, '15', 16, -1, 1.2, [], {}]) {
    assert.strictEqual(G.decode(Object.assign(frame('D', 'G3'), { qualifierStatusActualStageDrive: q })), null);
}
assert.strictEqual(G.decode(Object.assign(frame('N', 2), { qualifierStatusActualStageDrive: 0, statusTargetStageDrive: 'P' })), 'N');
console.log('ok M Sport actual stage and gear, BMW codes, conflicting or missing data hidden');

const later = () => new Promise(resolve => setImmediate(resolve));
async function exercise() {
    let now = 100, availability, notify, closed = 0;
    const provider = { shutdown() { closed++; } };
    const signals = {
        async proxy(iface, id) {
            assert.strictEqual(iface, 'de.bmw.infrastructure.VehicleInformation');
            assert.strictEqual(id, '1');
            return provider;
        },
        async onAvailable(p, cb) { assert.strictEqual(p, provider); availability = cb; },
        async on(p, name, cb) {
            assert.strictEqual(p, provider);
            assert.strictEqual(name, 'statusGearboxDrive');
            notify = cb;
        },
    };
    const watch = G.observe(signals, () => now);
    await later();
    const read = text => assert.strictEqual(watch.current(), text);
    const update = () => notify(frame(4, 6));
    update(); read(null);
    availability(true); read(null);
    update(); read('D4');
    now += G.TTL_MS - 1; read('D4');
    now++; read(null);
    update(); now--; read(null);
    update(); availability(false); read(null);
    update(); availability(true); read(null);
    update(); notify(frame('N', 2)); read('N');
    notify(frame('P', 6)); read(null);
    now = NaN; update(); now = 4000; read(null);
    update(); now = Infinity; read(null);
    now = 5000; update(); read('D4'); watch.reset(); read(null);
    update(); watch.stop(); watch.stop(); availability(true); update(); read(null);
    await later(); assert.strictEqual(closed, 1);
    const late = G.observe(signals, () => now);
    late.stop(); await later(); assert.strictEqual(closed, 2);
    const missing = G.observe({ proxy() { throw new Error('unavailable'); } }, () => now);
    const failed = G.observe(Object.assign({}, signals, { on() { throw new Error('unsupported'); } }), () => now);
    await later();
    assert.strictEqual(missing.current(), null); assert.strictEqual(failed.current(), null);
    assert.strictEqual(closed, 3);
    console.log('ok M Sport notification freshness, loss, resets, late callbacks and missing service');
}
exercise().catch(e => { console.error(e); process.exitCode = 1; });
