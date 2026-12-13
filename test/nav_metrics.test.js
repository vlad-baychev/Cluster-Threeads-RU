'use strict';
const assert = require('assert');
const nav = require('../apps/threeads_cluster/nav');

const secret = 'private-test-data';
const entry = { intersection: { direction: 'RIGHT', uid: 262,
    description: { elements: [{ text: secret }] }, formattedDistance: { distance: '763', unit: 4 } } };
const reply = (events) => ({ viewContent: [{ eventsInView: events }] });
const cluster = (events) => ({ viewsContent: { 'IC.RB.Main': { eventsInView: events } } });
const codes = [];
const client = nav.start({}, null, { onMetric(code) {
    codes.push(Array.prototype.slice.call(arguments));
    if (code === 'queryDecoded') throw new Error('test observer failure');
    if (code === 'clusterDecoded') return Promise.reject(new Error('async test observer failure'));
} });
const emit = client.tap;
const initial = { cp: -1, provider: 'unknown', cluster: -1, carplay: -1, guidance: -1 };
assert.deepStrictEqual(client.health(), initial);
client.health().provider = secret;
assert.deepStrictEqual(client.health(), initial);
emit('cluster', 'viewsChanged', cluster([entry]));
emit('events', 'reply', reply([entry]));
emit('carplay', 'projectedGuidanceActive', 'true');
emit('cluster', 'viewsChanged', { viewsContent: { other: { eventsInView: [entry] } } });
emit('cluster', 'viewsChanged', cluster([]));
emit('cluster', 'viewsChanged', cluster([entry]));
assert.strictEqual(client.view('route').show.src, 'cluster');
emit('events', 'error', secret);
assert.strictEqual(client.queryFailed(), true);
emit('events', 'reply', { GuidanceEventListError: secret });
emit('events', 'reply', { viewContent: [] });
emit('events', 'reply', reply([]));
assert.strictEqual(client.queryFailed(), false);
emit('events', 'reply', reply([{ placeholderElement: {} }]));
emit('events', 'reply', reply([{ newKind: entry.intersection }]));
emit('events', 'reply', reply([entry]));
assert.strictEqual(client.view('route').show.road, secret);
assert.strictEqual(client.view('route').show.src, 'events');
emit('androidauto', 'projectedGuidanceActive', 1);
emit('cluster', 'viewsChanged', cluster([entry]));
assert.strictEqual(client.view('route').mismatch, true);
assert.deepStrictEqual(codes, ['clusterIgnored', 'queryStale', 'cpActive', 'clusterOther', 'clusterEmpty', 'clusterDecoded',
    'queryFailed', 'queryError', 'queryNoView', 'queryEmpty', 'queryUnknown', 'queryUnknown', 'queryDecoded',
    'clusterIgnored'].map((name) => [name]));
console.log('ok only fixed outcome codes, failed observers cannot block a turn or restore conflicting guidance');

for (const pair of [[0, 'none'], ['CAR_PLAY', 'cp'], [1, 'cp'], ['ANDROID_AUTO', 'aa'], [2, 'aa'],
    ['NONE', 'none'], [3, 'other'], [secret, 'other'], [null, 'unknown']]) {
    emit('guidance', 'guidingProvider', pair[0]);
    assert.strictEqual(client.health().provider, pair[1]);
}
for (const pair of [[true, 1], [1, 1], ['true', 1], ['1', 1], [0, 0], [false, 0], ['false', 0], ['0', 0],
    [null, -1], [secret, -1]]) {
    emit('carplay', 'projectedGuidanceActive', pair[0]);
    assert.strictEqual(client.health().cp, pair[1]);
}
emit('guidance', 'guidingProvider', 1);
emit('carplay', 'projectedGuidanceActive', true);
emit('carplay', 'available', false);
emit('guidance', 'available', false);
emit('cluster', 'available', true);
emit('media', 'available', true);
assert.deepStrictEqual(client.health(), { cp: -1, provider: 'unknown', cluster: 1, carplay: 0, guidance: 0 });
client.stop();
console.log('ok health snapshots normalize phone flags and providers, omit unknown keys and clear disconnected fields');

async function watchHealth() {
    const fields = [];
    const live = nav.start({ signals: { watch(iface) {
        if (iface.endsWith('.Guidance')) throw new Error(secret);
        return { available: !iface.endsWith('.CarPlayManager'), shutdown() {} };
    } } }, null, { onField(src, field, value) { fields.push([src, field, value]); } });
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepStrictEqual(live.health(), { cp: -1, provider: 'unknown', cluster: 1, carplay: 0, guidance: 0 });
    assert.deepStrictEqual(fields, [['carplay', 'available', false]]);
    live.tap('carplay', 'available', true);
    live.tap('carplay', 'projectedGuidanceActive', 1);
    live.tap('events', 'reply', reply([entry]));
    assert.strictEqual(live.health().carplay, 1);
    assert.strictEqual(live.view('route').show.dist, '763');
    live.stop();
    console.log('ok initial subscription state, unchanged field notifications and operation without an observer');
}
watchHealth().catch((err) => { console.error(err); process.exitCode = 1; });
