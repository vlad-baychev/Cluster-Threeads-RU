// SPDX-License-Identifier: MIT
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const nav = require('../apps/threeads_cluster/nav');
const codes = [];
const secret = 'private-test-field';
const n = nav.start({}, null, { onMetric(code) {
    codes.push(Array.prototype.slice.call(arguments));
    if (code === 'laneProjectedDecoded') throw new Error('test observer failure');
} });
const expect = (list) => assert.deepStrictEqual(codes.splice(0), list.map((name) => [name]));
const lanes = (src, v) => n.tap(src, 'currentLaneGuiding', v);
const row = (cells, index) => ({ rows: [{ lanes: cells, recommendedCarPositionLaneIndex: index }] });
const turn = { intersection: { direction: 'RIGHT', description: { elements: [{ text: secret }] } } };
const query = (list) => n.tap('events', 'reply', { viewContent: [{ eventsInView: list }] });
const cluster = (list) => n.tap('cluster', 'viewsChanged', { content: {
    viewsContent: new Map([['IC.RB.Main', { eventsInView: list }]]) } });

assert.strictEqual(n.projectedAvailable(), -1);
n.tap('phone', 'available', true);
n.tap('phone', 'available', true);
assert.strictEqual(n.projectedAvailable(), 1);
n.tap('phone', 'available', false);
assert.strictEqual(n.projectedAvailable(), 0);
n.tap('carplay', 'entryButtonSetup', '15');
n.tap('carplay', 'entryButtonSetup', 15);
n.tap('carplay', 'projectedGuidanceActive', secret);
n.tap('carplay', 'projectedGuidanceActive', '0');
n.tap('carplay', 'projectedGuidanceActive', 'true');
n.tap('carplay', 'available', false);
n.tap('carplay', 'entryButtonSetup', 0);
n.tap('carplay', 'entryButtonSetup', 15);
n.tap('carplay', 'projectedGuidanceActive', 1);
expect(['laneProjectedUp', 'laneProjectedDown', 'cpConnected', 'cpUnknown', 'cpInactive',
    'cpActive', 'cpDisconnected', 'cpConnected', 'cpActive']);
console.log('ok distinct CarPlay connection, guidance and ProjectedMode availability signals');

for (const src of ['guidance', 'phone']) {
    const key = src === 'guidance' ? 'laneGuidance' : 'laneProjected';
    for (const empty of [{ rows: [] }, row([])]) {
        lanes(src, empty);
        expect([key, key + 'Empty']);
    }
    for (const bad of [null, {}, { rows: [{}] }, row([null, {}, { [secret]: true }], 0),
        row([{ directionToFollow: secret }]), row([{ directionsToFollow: [999] }])]) {
        lanes(src, bad);
        expect([key, key + 'Unknown']);
    }
    for (const rec of [null, '', false, ' ', [], 0.1, 1, 255, -1, secret, undefined]) {
        lanes(src, row([{ otherDirections: [1] }], rec));
        expect([key, key + 'Decoded']);
    }
    for (const rec of [0, '0']) {
        lanes(src, row([{ directionsToFollow: ['RIGHT'] }], rec));
        expect([key, key + 'Decoded', key + 'Recommended']);
    }
    lanes(src, row([{ directionToFollow: 1, isHighlighted: true }], 255));
    lanes(src, { rows: [] });
    expect([key, key + 'Decoded', key + 'Recommended', key, key + 'Empty']);
}
console.log('ok every lane update counted before clearing, unknown rows and invalid recommendations distinguished');

const embedded = { maneuver: { laneGuiding: { privateField: secret } } };
const direct = { laneGuiding: {} };
n.tap('cluster', 'viewsChanged', { viewsContent: { other: { eventsInView: [embedded] } } });
cluster([embedded, turn, direct]);
assert.strictEqual(n.view('route').show, null);
cluster([turn, direct]);
assert.strictEqual(n.view('route').show.src, 'cluster');
query([direct, turn, embedded]);
assert.strictEqual(n.view('route').show.src, 'events');
assert.strictEqual(n.view('route').show.lanes, null);
query([{ laneGuiding: null }, turn]);
lanes('phone', row([{ directionToFollow: 5 }], 0));
assert.strictEqual(n.view('route').show.lanes.lanes[0].follow, 'RIGHT');
expect(['clusterOther', 'laneCluster', 'clusterEmpty', 'laneCluster', 'clusterDecoded',
    'laneQuery', 'queryDecoded', 'queryDecoded', 'laneProjected', 'laneProjectedDecoded', 'laneProjectedRecommended']);
n.tap('carplay', 'projectedGuidanceActive', false);
cluster([direct]);
query([direct]);
assert.strictEqual(n.view('route').show, null);
expect(['cpInactive', 'clusterIgnored', 'queryStale']);
n.stop();
console.log('ok lane events counted once per accepted view without changing turn priority or exposing payloads');

async function replay() {
    const taps = {}, totals = {};
    const live = nav.start({ signals: { watch(iface, inst, handlers) {
        const name = iface.split('.').pop();
        taps[name] = handlers;
        return { available: name !== 'ProjectedModeGuiding', shutdown() {} };
    } } }, null, { onMetric(code) { totals[code] = (totals[code] || 0) + 1; } });
    try {
        await new Promise((resolve) => setImmediate(resolve));
        assert.strictEqual(live.projectedAvailable(), 0);
        assert.strictEqual(totals.laneProjectedDown, 1);
        live.tap('phone', 'available', true);
        assert.strictEqual(live.projectedAvailable(), 1);
        const fixture = fs.readFileSync(path.join(__dirname, '../kit/tools/fixtures/redline-nav-carplay-2026-11-09.txt'), 'utf8');
        const keys = { guidance: 'Guidance', phone: 'ProjectedModeGuiding' };
        fixture.split(/\r?\n/).forEach((line) => {
            const m = / nav: (guidance|phone) currentLaneGuiding = (.*)$/.exec(line);
            if (m) taps[keys[m[1]]].currentLaneGuiding(JSON.parse(m[2]));
        });
        assert.deepStrictEqual([totals.laneGuidance, totals.laneGuidanceDecoded, totals.laneGuidanceEmpty], [122, 117, 5]);
        assert.deepStrictEqual([totals.laneProjected, totals.laneProjectedDecoded, totals.laneProjectedEmpty], [12, 10, 2]);
        assert.ok(totals.laneGuidanceRecommended > 0 && totals.laneProjectedRecommended > 0);
    } finally { live.stop(); }
    console.log('ok 134 recorded CarPlay lane updates across both subscriptions, no polling or sampling required');
}
replay().catch((e) => { console.error(e); process.exitCode = 1; });
