// SPDX-License-Identifier: MIT
'use strict';

const assert = require('assert');
const { RoadMap } = require('../apps/threeads_cluster/road_map');
const tick = () => new Promise(resolve => setImmediate(resolve));
const blank = { camera: null, light: null };
const result = (c, l) => ({ camera: c ? { kind: 'point', metres: c } : null, light: l ? { metres: l } : null });
const id = '9999999999999999911';
let nanos = 0;
const header = () => ({ projectionId: 7, eventDataQualifier: 0, extendedQualifier: 0,
    timestamp: { sync_state: 0, seconds: 100, nanoseconds: ++nanos } });
const range = (first, last) => ({ first, last });
const light = offset => ({ offset, directionAlongLink: 'BOTH', numberOfTrafficLights: 1 });
const camera = (offset, type) => ({ type, offset, directionAlongLink: 1 });
const road = linkId => ({ linkId, length: 400000, legalTravelDirection: 3 });
const frame = () => Object.assign(header(), {
    links: [road(12), road(id)], projection_origin: { test: 'PRIVATE' },
    linkAttributes: {
        trafficLightsPool: [light(1100), light(51000)], trafficLightsRefs: [range(0,1), range(1,2)],
        warningSignPool: [camera(1300,85), camera(46000, 'SPEED_CAMERA'), camera(80000,86), camera(1200,31)],
        warningSignRefs: [range(0,1),range(1,4)]
    }
});
const fix = patch => Object.assign(header(), {
    mapMatchingStatus: 'ON_ROAD', positionsAndMpp: { positions: [
        Object.assign({ link_matched:id, offset:1000, in_link_direction:true, probability:95,
            coordinates:{ test:'PRIVATE' } }, patch)
    ] }
});
function harness(fail) {
    const proxies = [];
    let now = 100;
    const signals = {
        proxy(iface, instance) {
            assert.strictEqual(iface,'de.bmw.infotainment.navigation.foresight.MapApiLinksSD');
            assert.strictEqual(instance,'1');
            const p = { closed:0, shutdown() { this.closed++; } };
            proxies.push(p);
            return p;
        },
        onAvailable(p,f) { p.available = f; f(true); },
        on(p,k,f) { p[k] = f; if (fail && proxies.length === 1 && k === 'sdMapMatchedPositionAndMPP') throw Error('missing'); }
    };
    const map = new RoadMap(signals, () => now);
    return { proxies, map, read: () => map.sync(true), add: t => { now += t; } };
}
async function run() {
    const h = harness();
    for (const disabled of [undefined, 'on', false, 1]) assert.deepStrictEqual(h.map.sync(disabled),blank);
    assert.strictEqual(h.proxies.length,0);
    h.read(); h.read(); await tick();
    assert.strictEqual(h.proxies.length,1);
    const p = h.proxies[0], links = p.linksFrame, point = p.sdMapMatchedPositionAndMPP;
    function show(map, pos) {
        links(map); point(pos || fix());
        return h.read();
    }
    assert.deepStrictEqual(show(frame()),result(450,500));
    assert.deepStrictEqual(h.read(),result(450,500));
    assert(!JSON.stringify(h.map).includes('PRIVATE'));
    assert(!h.map.status().includes(id));
    point(fix({offset:999}));
    assert.deepStrictEqual(h.read(),result(451,0));
    point(fix({offset:45999}));
    assert.deepStrictEqual(h.read(),result(1,51));
    point(fix({offset:46000}));
    assert.deepStrictEqual(h.read(),result(340,50));
    point(fix({offset:81000}));
    assert.deepStrictEqual(h.read(),blank);
    point(fix({offset:61000,in_link_direction:false}));
    assert.deepStrictEqual(h.read(),result(0,100));
    const back = frame();
    back.linkAttributes.warningSignPool[1].directionAlongLink = 'BACKWARD';
    assert.deepStrictEqual(show(back,fix({offset:61000,in_link_direction:false})),result(150,100));
    const boundary = frame();
    boundary.linkAttributes.warningSignPool[1] = camera(0,85);
    boundary.linkAttributes.warningSignPool[2] = camera(201000,'TRAFFIC_ENFORCEMENT_CAMERA');
    assert.deepStrictEqual(show(boundary),result(2000,500));
    point(fix({offset:999}));
    assert.deepStrictEqual(h.read(),blank);
    console.log('ok SD map explicit opt-in, exact UInt64 link, directional nearest events and inclusive metric limits');

    const inclusive = frame();
    inclusive.linkAttributes.trafficLightsRefs = [range(0,0),range(1,1)];
    inclusive.linkAttributes.warningSignRefs = [range(1,1),range(2,4)];
    assert.deepStrictEqual(show(inclusive),result(450,500));
    const extended = frame();
    extended.linkAttributes = {
        extendedTrafficLightsPool:[{ directionAlongLink:1, offset:11000, numberOfSignalGroups:'ONE', distanceToStopLine:125 }],
        extendedTrafficLightsRefs:[range(65535,65535),range(0,1)]
    };
    assert.deepStrictEqual(show(extended),result(0,100));
    for (const refs of [[range(0,1)], [range(0,2),range(1,2)], [range(0,0),range(2,2)],
        [range(0,1),range(1,4)],[range(0,0),range(65535,65535)], [range(-1,0),range(1,2)]]) {
        const bad = frame();
        bad.linkAttributes.trafficLightsRefs = refs;
        assert.deepStrictEqual(show(bad),blank);
    }
    const duplicate = frame();
    duplicate.links[0].linkId = id;
    assert.deepStrictEqual(show(duplicate),blank);
    const wrong = frame();
    wrong.links[1].legalTravelDirection = 'BACKWARD';
    assert.deepStrictEqual(show(wrong),blank);
    const overflow = frame();
    overflow.linkAttributes.warningSignPool[0].offset = 400001;
    assert.deepStrictEqual(show(overflow),blank);
    console.log('ok SD map strict partition, duplicate and overlapping references, extended signal entries and road direction');

    for (const invalid of [{projectionId:8},{projectionId:null},{mapMatchingStatus:1},{extendedQualifier:1},
        {eventDataQualifier:1},{timestamp:null},{positionsAndMpp:{positions:[{},{}]}}]) {
        assert.deepStrictEqual(show(frame(),Object.assign(fix(),invalid)),blank);
    }
    for (const bad of [{link_matched:Number(id)}, {link_matched:'0'+id}, {link_matched:'18446744073709551616'},
        {link_matched:'9999999999999999912'}, {in_link_direction:1}, {probability:0}, {offset:400001}]) {
        assert.deepStrictEqual(show(frame(),fix(bad)),blank);
    }
    for (const invalid of [{projectionId:8},{extendedQualifier:255},{eventDataQualifier:'EVENT_DATA_AVAILABLE_REDUCED'},
        {timestamp:{sync_state:1,seconds:100,nanoseconds:++nanos}},{links:[]}]) {
        assert.deepStrictEqual(show(Object.assign(frame(),invalid)),blank);
    }
    assert.deepStrictEqual(show(frame()),result(450,500));
    const old = fix();
    point(old); point(old);
    assert.deepStrictEqual(h.read(),blank);
    point(fix()); point(old);
    assert.deepStrictEqual(h.read(),blank);
    const late = fix();
    late.timestamp.seconds += 15;
    point(late);
    assert.deepStrictEqual(h.read(),blank);
    console.log('ok SD map rejects uncertain qualifiers, unmatched projections, ambiguous fixes and replayed timestamps');

    const second = harness();
    second.read(); await tick();
    const q = second.proxies[0], send = () => { q.linksFrame(frame()); q.sdMapMatchedPositionAndMPP(fix()); };
    send(); second.add(2000);
    assert.deepStrictEqual(second.read(),blank);
    q.sdMapMatchedPositionAndMPP(fix());
    assert.deepStrictEqual(second.read(),result(450,500));
    second.add(13000); q.sdMapMatchedPositionAndMPP(fix());
    assert.deepStrictEqual(second.read(),blank);
    send(); q.available(false); q.available(true); q.sdMapMatchedPositionAndMPP(fix());
    assert.deepStrictEqual(second.read(),blank);
    send(); second.add(-1);
    assert.deepStrictEqual(second.read(),blank);
    second.map.stop(); send();
    assert.deepStrictEqual(second.read(),blank);
    await tick();
    assert.strictEqual(q.closed,1);
    const retry = harness(true);
    retry.read(); await tick();
    assert.strictEqual(retry.proxies[0].closed,1);
    retry.add(3000); retry.read(); await tick();
    assert.strictEqual(retry.proxies.length,2);
    retry.map.sync(false); h.map.stop(); second.map.stop();
    const delayed = harness();
    delayed.read(); delayed.map.stop(); await tick();
    assert.strictEqual(delayed.proxies[0].closed,1);
    console.log('ok SD map drops expired results, blackout, clock reversal and late callbacks, retries failed setup');
}
run().catch(e => { console.error(e); process.exitCode = 1; });
