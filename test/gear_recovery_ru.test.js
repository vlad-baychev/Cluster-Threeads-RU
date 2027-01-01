// SPDX-License-Identifier: MIT
'use strict';
const assert = require('assert');
const G = require('../apps/threeads_cluster/msport_gear');

const turn = () => new Promise(resolve => setImmediate(resolve));
const box = 'statusGearboxDrive', train = 'DataPowerTrain2';
const d4 = { statusActualStageDrive: 4, statusActualGearDrive: 6 };
const select = value => ({ statusGearSelectionDrive: value });

function fixture(bad, failProxy) {
    let now = 0;
    const proxies = [];
    const signals = {
        async proxy() {
            if (failProxy) { failProxy = false; throw new Error('not ready'); }
            const p = { callbacks: {}, closes: 0, shutdown() { this.closes++; } };
            proxies.push(p);
            return p;
        },
        async onAvailable(p, cb) { p.available = cb; cb(true); },
        on(p, name, cb) {
            (p.callbacks[name] = p.callbacks[name] || []).push(cb);
            if (bad === name) { bad = null; throw new Error('one notifier unavailable'); }
        }
    };
    const g = G.observe(signals, () => now, true);
    const check = (v, status) => {
        assert.strictEqual(g.current(), v);
        assert.strictEqual(g.status(), status);
    };
    return { proxies, g, check, advance(delta) { now += delta; } };
}

async function test() {
    const { proxies, g, check, advance } = fixture();
    await turn();
    assert.strictEqual(proxies.length, 1);
    const p = proxies[0], a = p.callbacks[box][0], b = p.callbacks[train][0];
    check(null, 'waiting');
    for (const [v, text] of [[1, 'N'], ['N', 'N'], [2, 'R'], ['R', 'R'], [3, 'P'], ['P', 'P']]) {
        b(select(v)); check(text, 'selection');
    }
    for (let n = 1; n <= 8; n++) for (const v of ['_' + n, n + 4, String(n + 4)]) {
        b(select(v)); check('D' + n, 'selection');
    }
    for (const v of [0, 4, 'NP', '4', 13, '_9', 15, 'G4', 'D4', '_0', '8.0', 'SIGNAL_UNGUELTIG', null, ['_4']]) {
        b(select(v)); check(null, 'invalid');
    }
    b({ statusTargetStageDrive: 4, statusActualGearDrive: 6 }); check(null, 'invalid');
    b(select('_4')); advance(G.TTL_MS - 1); check('D4', 'selection');
    advance(1); check(null, 'stale');
    assert.strictEqual(p.callbacks[train].length, 1);
    console.log('ok G05 independent DataPowerTrain2 enum, no NP guesses, notification-only two-second TTL');

    a(d4); check('D4', 'actual');
    b(select('_3')); check(null, 'conflict');
    b(select(0)); check(null, 'invalid');
    a(d4); check('D4', 'actual');
    b(select('NP')); check(null, 'conflict');
    a({ statusActualStageDrive: 1, statusActualGearDrive: 2 }); check('P', 'actual');
    g.reset(); check(null, 'waiting');
    a(d4); advance(1800); b(select('_3')); check(null, 'conflict');
    advance(300); check(null, 'conflict');
    b(select('_3')); check('D3', 'selection');
    advance(1900); a({}); check('D3', 'selection');
    advance(100); check(null, 'stale');
    b(select('_4')); p.available(false); check(null, 'down');
    b(select('_5')); p.available(true); check(null, 'waiting');
    a(d4); check('D4', 'actual');
    g.stop(); b(select('P')); check(null, 'down');
    await turn(); assert.strictEqual(p.closes, 1);
    console.log('ok agreement, contradiction, stale peer, reset, availability and late selection events');

    for (const bad of [box, train]) {
        const f = fixture(bad);
        await turn();
        const q = f.proxies[0], good = bad === box ? train : box;
        q.callbacks[good][0](good === train ? select('_4') : d4);
        f.check('D4', good === train ? 'selection' : 'actual');
        f.advance(2100); f.check(null, 'stale'); await turn();
        assert.strictEqual(q.callbacks[bad].length, 2);
        assert.strictEqual(q.callbacks[good].length, 1);
        assert.strictEqual(q.closes, 0);
        assert.strictEqual(f.proxies.length, 1);
        q.callbacks[bad][0](bad === train ? select('_4') : d4);
        f.check(null, 'stale');
        q.callbacks[bad][1](bad === train ? select('_4') : d4);
        f.check('D4', bad === train ? 'selection' : 'actual');
        f.g.stop(); await turn(); assert.strictEqual(q.closes, 1);
    }
    console.log('ok failed notifier retries alone, no duplicate good subscription or obsolete callback');

    const f = fixture(null, true);
    await turn(); f.check(null, 'down');
    f.advance(2100); f.g.current(); await turn();
    assert.strictEqual(f.proxies.length, 1);
    f.proxies[0].callbacks[train][0](select(8));
    f.check('D4', 'selection');
    f.g.stop(); await turn();
    assert.strictEqual(f.proxies[0].closes, 1);
    console.log('ok a failed VehicleInformation connection recovers without switching themes');
}
test().catch(error => { console.error(error); process.exitCode = 1; });
