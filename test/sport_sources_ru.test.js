// SPDX-License-Identifier: MIT
'use strict';
const assert = require('assert');
const M = require('../apps/threeads_cluster/media');
const Sources = require('../apps/threeads_cluster/sport_sources');
const Panel = require('../apps/threeads_cluster/panel_diag');
const { STALE_MS } = require('../apps/threeads_cluster/bmw_limit');
const { TTL } = require('../apps/threeads_cluster/lateral');

for (const trackId of [undefined, 0, '0']) {
    const m = M.createMetadata();
    const meta = { sink: 'FRONT', menuEntry: '42', trackId, firstLineText: 'Заголовок', secondLineText: 'Группа' };
    const layout = { sink: 'FRONT', menuEntry: '42', trackId, uiType: 1, firstLineText: '', secondLineText: '   ' };
    m.update('menu', meta);
    assert.strictEqual(m.update('player', layout).title, 'Заголовок');
    assert.strictEqual(m.update('player', Object.assign({}, layout, { menuEntry: '43' })).show, false);
    m.update('player', layout);
    assert.strictEqual(m.update('menu', meta).artist, 'Группа');
    assert.strictEqual(m.update('player', { uiType: 0 }).show, false);
    m.update('menu', meta);
    assert.strictEqual(m.update('player', Object.assign({}, layout, { trackId: 55 })).show, false);
}
console.log('ok layout-only HMI rows with zero IDs preserve the title but never override a known switch or stop');

const turn = () => new Promise(resolve => setImmediate(resolve));
async function exercise() {
    let now = 100, pending;
    const subs = [];
    const signals = {
        proxy(iface) {
            const p = { iface, closed: 0, shutdown() { this.closed++; } };
            if (iface.endsWith('DisplayDataServer')) p.getValue = key => {
                assert.strictEqual(key, 'functionalLibraryData');
                return new Promise(resolve => { pending = resolve; });
            };
            subs.push(p);
            return p;
        },
        onAvailable(p, f) { p.available = f; },
        on(p, k, f) { p[k] = f; }
    };
    const s = new Sources(signals, () => now, () => {});
    const split = { session: { mode: 'split' }, summary: { mode: 'split' } };
    const info = { hasLdm: false, dassSample: false };
    const pick = () => s.pick('bmw', null, split, null, null, info, true, false);
    const frame = { ldmSym: 7, ldmSymColor: 1, statusLimiter: 1,
        trafficJamAssist: { steeringWheel: 2, ldmHandsSymbol: 0, laneMarkingLeft: 3, laneMarkingRight: 4 } };
    assert.deepStrictEqual(pick(), { symbol: null, lim: null });
    await turn(); pick(); await turn();
    const old = subs[0];
    assert.strictEqual(old.iface, 'de.bmw.infotainment.displaydataserver.DisplayDataServer');
    old.functionalLibraryData(frame);
    assert.strictEqual(pick().lim.state, 'active');
    info.dassSample = true;
    assert.strictEqual(pick().lim, null);
    info.dassSample = false;
    now += TTL;
    pick(); await turn();
    assert.strictEqual(pick().symbol.wheel, 'green');
    const combined = subs[1];
    assert(combined.iface.endsWith('DisplayDriverAssistanceLateral'));
    combined.driverAssistanceDisplayLateral({ eventDataQualifier: 0, steeringWheelDisplay: 1, steeringWheelColor: 0,
        handsOnSymbol: 0, steeringWheelAnimation: 0, displayLateralWarning: 0 });
    assert.strictEqual(pick().symbol.wheel, 'grey');
    combined.driverAssistanceDisplayLateral({ eventDataQualifier: 0, steeringWheelDisplay: 0, steeringWheelColor: 0,
        handsOnSymbol: 0, steeringWheelAnimation: 0, displayLateralWarning: 0 });
    assert.strictEqual(pick().symbol, null);
    const primary = s.pick('bmw', { value: { wheel: null } }, split, null, null, { hasLdm: true }, true, true);
    assert(!primary.lim && !primary.symbol);
    console.log('ok missing sources can recover independently, explicit off never revives legacy LIM or steering');
    old.available(false);
    pending(frame); await turn();
    assert(!pick().lim && !pick().symbol);
    old.available(true);
    old.functionalLibraryData(frame);
    assert(pick().lim);
    now += STALE_MS;
    assert(!pick().lim && !pick().symbol);
    s.stop();
    old.functionalLibraryData(frame);
    await turn();
    assert.strictEqual(s.detail, null);
    assert(subs.every(p => p.closed === 1));
    console.log('ok late snapshots, loss, expiration and retired callbacks do not restore a legacy indicator');

    const p = new Panel();
    const theme = { msport: true, fixed: true, trackShown: 'Private' };
    p.sample({ theme, source: 'carplay', direct: true, sport: { mode: 'dass', old: true, oldLim: true, primaryWheel: true },
        layers: { track: 'shown', cruise: 'refused', wheel: 'shown' }, lim: 'invalid' }, now);
    p.sample({ theme, source: 'none', layers: { track: 'noText', wheel: 'refused', cruise: 'requested' } }, now);
    assert(!p.text().includes('Private'));
    assert.strictEqual(p.P.title, 1);
    assert.strictEqual(p.P.noText, 1);
    assert.strictEqual(p.R.cruiseShown, 0);
    assert.strictEqual(p.R.wheelRefused, 1);
    assert.strictEqual(p.R.limInvalid, 1);
    assert.strictEqual(p.B.legacyLim, 1);
    console.log('ok panel diagnostics distinguish CarPlay, fresh signals, unsupported text and layer confirmations');
}
exercise().catch(e => { console.error(e); process.exitCode = 1; });
