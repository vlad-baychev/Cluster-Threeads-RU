// SPDX-License-Identifier: MIT
'use strict';
const assert = require('assert');
const L = require('../apps/threeads_cluster/lateral');
const Sources = require('../apps/threeads_cluster/sport_sources');

const settle = () => new Promise(resolve => setImmediate(resolve));
const pad = 'de.bmw.dass.pad.communication.AssistedDrivingViewLateralFunctionInput';
const broadcast = 'lateralFunctionInputAssistedDrivingView';
const event = (lsaState, seconds, nanoseconds = 0) => ({
    stdTimestamp: { seconds, nanoseconds, sync_state: 0 }, providerVersion: 1, lsaFunctionStates: { lsaState }
});
const primary = trafficJamAssist => L.displaySample({ trafficJamAssist, ldmIconId: 1, ldmIconState: 2 });
const steer = { eventDataQualifier: 0, steeringWheelDisplay: 1, steeringWheelColor: 1,
    steeringWheelAnimation: 0, handsOnSymbol: 0, displayLateralWarning: 0 };
const left = { eventDataQualifier: 0, laneMarkingDisplayLeft: 1, laneMarkingColorLeft: 1,
    laneMarkingCharakterLeft: 0, laneMarkingDisplayRight: 0 };
const lim = { mode: 'LIM', state: 'active' };

assert.strictEqual(primary(undefined), null);
assert.strictEqual(primary({}), null);
assert.strictEqual(primary({ handsOn: 0 }), null);
for (const v of [null, [], false, { steeringWheel: 1 }, { steeringWheel: 9, handsOn: 0 },
    { steeringWheel: 1, handsOn: 0, laneMarkingLeft: 9 }, { steeringWheel: 1, handsOn: null }]) {
    assert.strictEqual(L.sampleState(primary(v)), 'invalid');
    assert(!primary(v).wheel);
}
assert.strictEqual(L.sampleState(primary({ steeringWheel: 0, handsOn: 0 })), 'off');
assert.strictEqual(L.sampleState(primary({ laneMarkingRight: 2 })), 'lines');
assert.strictEqual(primary({ laneMarkingLeft: 3 }).left.dashed, true);
assert.strictEqual(primary({ handsOn: 1 }).wheel, 'amber');
assert.strictEqual(primary({ handsOn: 1, steeringWheel: 4 }).wheel, 'red');
console.log('ok missing STA and empty records permit fallback, explicit OFF and malformed STA block it, lines and warnings stay independent');

function harness() {
    const proxies = [];
    const signals = {
        proxy(iface, id) {
            assert.strictEqual(id, '1');
            const p = { iface, closed: 0, shutdown() { this.closed++; } };
            proxies.push(p);
            return p;
        },
        onAvailable(p, callback) { p.available = callback; },
        on(p, name, callback) { p[name] = callback; }
    };
    const h = { now: 100, proxies, live: iface => proxies.find(p => p.iface === iface && !p.closed) };
    const now = () => h.now;
    h.s = new Sources(signals, now, () => {});
    h.monitor = new L.Monitor(signals, now);
    h.pick = (mode, sample, recording, split) => {
        const shared = { connected: true, count: 1, value: sample };
        const v = h.monitor.sync(split ? 'split' : 'display', shared);
        const result = h.s.pick(mode, shared, h.monitor, v, lim, { hasLdm: true, dassSample: true },
            mode === 'bmw' || mode === 'lsa', recording);
        assert.strictEqual(result.lim, mode === 'legacy' ? null : lim);
        return result.symbol;
    };
    h.stop = async () => {
        h.s.stop();
        h.monitor.stop();
        await settle();
        assert(proxies.every(p => p.closed === 1));
    };
    return h;
}

async function separate() {
    const h = harness();
    const pick = () => h.pick('bmw', primary({}), false, true);
    const name = 'de.bmw.dass.driverassistanceapplications.DisplayDriverAssistanceLateral';
    assert(!pick());
    await settle();
    const pair = h.live(name + 'Coordinated');
    pair.displayLaneMarkings(left);
    assert(pick().left);
    h.now += L.TTL;
    pair.displayLaneMarkings(left);
    assert(pick().left);
    await settle();
    const single = h.live(name);
    single.driverAssistanceDisplayLateral(steer);
    assert.strictEqual(pick().wheel, 'green');
    assert(!pick().left);
    assert.strictEqual(h.s.detail.splitState, 'lines');
    assert.strictEqual(h.s.detail.combinedState, 'wheel');
    assert(h.s.status(true).includes('Руль DASS 2'));
    single.driverAssistanceDisplayLateral(Object.assign({}, steer, { steeringWheelDisplay: 0 }));
    assert(!pick().wheel && pick().left);
    assert.strictEqual(h.s.detail.combinedState, 'off');
    single.driverAssistanceDisplayLateral(steer);
    pair.displaySteeringWheel(Object.assign({}, steer, { steeringWheelDisplay: 0 }));
    assert(!pick().wheel && pick().left);
    await settle();
    assert.strictEqual(single.closed, 1);
    single.driverAssistanceDisplayLateral(steer);
    pair.displaySteeringWheel({ eventDataQualifier: 255 });
    assert(!pick().wheel);
    assert.strictEqual(h.s.detail.splitState, 'invalid');
    h.now += L.TTL;
    pair.displayLaneMarkings({ eventDataQualifier: 0, laneMarkingDisplayLeft: 9 });
    assert(!pick());
    assert.strictEqual(h.s.detail.splitState, 'invalid');
    assert(!h.live(pad));
    assert(!h.pick('legacy', null));
    const old = h.live('de.bmw.infotainment.displaydataserver.DisplayDataServer');
    old.functionalLibraryData({ trafficJamAssist: { steeringWheel: 2, ldmHandsSymbol: 0, laneMarkingLeft: 0,
        laneMarkingRight: 0 } });
    assert.strictEqual(h.pick('legacy', null).wheel, 'green');
    assert.strictEqual(h.s.status(true), 'Руль BMW 1 · есть сигнал');
    await h.stop();
    console.log('ok separate DASS lines cannot mask a silent wheel or attach to another source, OFF and invalid steering stop fallback');
}

async function manual() {
    const h = harness(), pick = sample => h.pick('lsa', sample, false, false);
    const status = () => h.s.detail.lsaState;
    assert(!h.pick('bmw', null, true));
    await settle();
    const diag = h.live(pad);
    diag[broadcast](event('FOLLOW_LANE', 1));
    assert(!h.pick('bmw', null, true));
    assert.strictEqual(status(), 'lane');
    assert(!pick());
    await settle();
    assert.strictEqual(diag.closed, 1);
    diag[broadcast](event('FOLLOW_LANE', 2));
    assert(!pick());
    const p = h.live(pad), emit = p[broadcast];
    let stamp = 10;
    for (const n of [12, '13', 14, 15, 16, 17, 'FOLLOW_LANE_WITH_OBJECT', 'HOO_FOLLOW_OBJECT']) {
        emit(event(n, ++stamp));
        const v = pick();
        assert.strictEqual(v.wheel, 'green');
        assert(!v.left && !v.right && !v.hands);
        assert.strictEqual(h.s.detail.wheelSource, 'lsa');
    }
    emit(event('ACTIVE_STANDBY', ++stamp));
    assert.strictEqual(pick().wheel, 'grey');
    assert.strictEqual(h.s.status(true), 'Руль LSA · ожидание');
    for (const n of [0, 1, 'OFF_READY', 3, 10, 'ACTIVE_FORCE_DEACTIVATED']) {
        emit(event(n, ++stamp));
        assert(!pick());
        assert.strictEqual(status(), 'off');
    }
    for (const n of [5, 6, 7, 8, 9, 11, 18, 19, 'LANECHANGEASSISTANT', 21, 22]) {
        emit(event(n, ++stamp));
        assert(!pick());
        assert.strictEqual(status(), 'unhandled');
    }
    for (const n of [false, null, 23, 255, 'ERROR', '013', 'ACTIVE_GREEN', 14.5, {}, undefined]) {
        emit(event(n, ++stamp));
        assert(!pick());
        assert.strictEqual(status(), 'invalid');
    }
    console.log('ok PAD steering selection requires new data and recognizes only follow or standby, diagnostics cannot enable it');

    for (const jam of [{ steeringWheel: 0, handsOn: 0 }, { steeringWheel: 2, handsOn: 0 }, null, { handsOn: 7 }]) {
        emit(event(13, ++stamp));
        assert(!pick(primary(jam)));
        assert(h.s.detail.lsaConflict);
        assert.strictEqual(h.s.status(true), 'Руль LSA · сигналы расходятся');
        assert(!pick());
    }
    emit(event(13, ++stamp));
    assert.strictEqual(pick(primary({ steeringWheel: 1, handsOn: 1 })).wheel, 'amber');
    assert(h.s.detail.lsaConflict);
    emit(event(13, ++stamp));
    assert.strictEqual(pick(primary({ steeringWheel: 6, handsOn: 0 })).wheel, 'red');
    assert.strictEqual(h.s.status(true), 'Руль LSA · предупреждение BMW');
    assert(!pick());
    emit(event(13, ++stamp));
    assert.strictEqual(pick().wheel, 'green');
    emit(event(2, ++stamp));
    assert(!pick(primary({ steeringWheel: 1, handsOn: 0 })));
    assert.strictEqual(pick(primary({ steeringWheel: 1, handsOn: 1 })).hands, true);
    console.log('ok native warnings outrank PAD, opposed or invalid indications require a new measurement, LIM stays independent');

    emit(event(13, ++stamp));
    assert(pick());
    h.now += L.TTL - 1;
    emit(event(13, stamp));
    assert(pick());
    h.now++;
    assert(!pick());
    assert.strictEqual(status(), 'stale');
    emit(event(13, stamp, 1));
    assert(pick());
    emit(event(4, stamp, 1));
    assert(!pick());
    emit(event(13, ++stamp));
    emit(event(14, stamp));
    assert(!pick());
    emit(event(13, stamp - 1));
    assert(!pick());
    for (const bad of [null, {}, { lsaFunctionStates: { lsaState: 13 } }, event(13, -1), event(13, ++stamp, 1e9),
        Object.assign(event(13, ++stamp), { stdTimestamp: { seconds: stamp, nanoseconds: 0, sync_state: 1 } })]) {
        emit(bad);
        assert(!pick());
        assert.strictEqual(status(), 'invalid');
    }
    emit(event(13, ++stamp));
    assert(pick());
    h.now--;
    assert(!pick());
    h.now++;
    assert(!pick());
    p.available(false);
    emit(event(13, ++stamp));
    assert(!pick());
    assert.strictEqual(status(), 'down');
    p.available(true);
    assert(!pick());
    emit(event('FOLLOW_OBJECT', ++stamp));
    assert(pick());
    assert.strictEqual(status(), 'object');
    assert(!h.pick(null, null, false));
    await settle();
    emit(event(13, ++stamp));
    assert(!h.pick(null, primary({ steeringWheel: 0, handsOn: 0 }), true));
    assert.strictEqual(h.s.detail.primaryState, 'off');
    await settle();
    assert.strictEqual(status(), 'missing');
    h.live(pad)[broadcast](event('FOLLOW_LANE', ++stamp));
    assert(!h.pick(null, null, true));
    assert.strictEqual(status(), 'lane');
    await h.stop();
    console.log('ok PAD freshness rejects duplicates, conflicting stamps, clock rollback, loss, obsolete sessions and unsynchronised timestamps');
}

async function retry() {
    let now = 0;
    const proxies = [];
    const m = new L.Monitor({
        proxy() {
            const p = { closed: 0, shutdown() { this.closed++; } };
            proxies.push(p);
            return p;
        },
        onAvailable(p, callback) { p.available = callback; },
        on(p, name, callback) {
            p[name] = callback;
            if (proxies.length === 1) throw Error('optional broadcast unavailable');
        }
    }, () => now);
    const poll = () => m.sync('lsa');
    poll();
    await settle();
    now = L.TTL - 1;
    assert(!poll());
    assert.strictEqual(m.lsaState, 'down');
    assert.strictEqual(proxies.length, 1);
    now++;
    poll();
    await settle();
    proxies[0][broadcast](event(13, 1));
    assert(!poll());
    proxies[1][broadcast](event(13, 2));
    assert.strictEqual(poll().wheel, 'green');
    proxies[1].available(true);
    assert(!poll());
    proxies[1][broadcast](event(4, 3));
    assert.strictEqual(poll().wheel, 'grey');
    m.stop();
    await settle();
    assert.deepStrictEqual(proxies.map(p => p.closed), [1, 1]);
    console.log('ok optional PAD failure backs off, closes each proxy once and rejects replies from a retired subscription');
}

Promise.all([separate(), manual(), retry()]).catch(e => { console.error(e); process.exitCode = 1; });
