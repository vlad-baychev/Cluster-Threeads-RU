'use strict';

const assert = require('assert');
const { decode, Monitor, TTL } = require('../apps/threeads_cluster/extra');
const tick = () => new Promise(resolve => setImmediate(resolve));
const occupancy = { statusErrorSeatMatDR: 6, statusSeatOccupyingDR: 3, statusBeltBuckleSwitchDR: 0,
    statusSeatOccupyingPS: 'SITZ_BELEGT', statusBeltBuckleSwitchPS: 'SCHALTER_GURTSCHLOSS_GESTECKT',
    statusSeatOccupyingRLH: 0, dummy5: 3, statusBeltBuckleSwitchRM: 0, statusSeatOccupyingRRH: 7 };
const warnings = { qualifierLaneChangeWarning: 9, statusLaneChangeWarning: {
    statusLaneChangeWarningLeft: 'ACUTE_WARNING_LEFT_AND_STEERING', statusLaneChangeWarningRight: 0 } };
const objects = { eventDataQualifier: 0, extendedQualifierObjectList: 'NORMAL_OPERATION_MODE',
    numberOfObjects: 2, objectList: [{ objectID: 456 }, { objectID: 123 }] };
const pdc = { eventDataQualifier: 'EVENT_DATA_AVAILABLE', qualifierExtendedPDCEnum: 10 };
const measured = { qualifierFunctionVehicleDrivingAhead: 1, statusMeasurementVehicleDrivingAhead: 2,
    vehicleTypeVehicleDrivingAhead: 2, gapVehicleDrivingAhead: 192 };
function channels(end) {
    const v = {};
    for (let n = 1; n <= 4; n++) for (const suffix of ['LH', 'RH']) {
        v['gapObstacleSector' + n + 'PDC' + end + 'S' + suffix] = n;
    }
    return v;
}

async function run() {
    for (const bad of [false, null, [], {}, 0, '1']) {
        for (const key of Object.keys(decode)) assert.strictEqual(decode[key](bad), null);
    }
    assert.deepStrictEqual(decode.belts(occupancy), ['open', 'latched', 'empty', null, null]);
    assert.deepStrictEqual(decode.belts(Object.assign({}, occupancy,
        {statusErrorSeatMatDR: 1, statusSeatOccupyingPS: 1, statusSeatOccupyingRRH: 3, statusBeltBuckleSwitchRRH: 3})),
        [null, null, 'empty', null, null]);
    assert.strictEqual(decode.belts({ statusBeltBuckleSwitchPS: 0 }), null);
    assert.deepStrictEqual(decode.sides(warnings), { left: true, right: false });
    assert.strictEqual(decode.sides(Object.assign({}, warnings, { qualifierLaneChangeWarning: 11 })), null);
    assert.deepStrictEqual(decode.sides({qualifierLaneChangeWarning: 'FUNCTION_ACTIVE',
        statusLaneChangeWarning: {statusLaneChangeWarningLeft: 'WARNING_RIGHT', statusLaneChangeWarningRight: 3}}),
        {left: false, right: true});
    assert.strictEqual(decode.sides({qualifierLaneChangeWarning: 9,
        statusLaneChangeWarning: {statusLaneChangeWarningLeft: 0, statusLaneChangeWarningRight: 15}}), null);
    console.log('ok only qualified BMW lane-change warnings and verified occupancy/buckle pairs');

    assert.deepStrictEqual(decode.traffic(objects), { objects: 2 });
    assert.deepStrictEqual(decode.gap(measured), { ahead: true });
    assert.strictEqual(decode.gap(Object.assign({}, measured, { statusMeasurementVehicleDrivingAhead: 4 })), null);
    for (const invalid of [{eventDataQualifier: 1}, {extendedQualifierObjectList: 2},
        {numberOfObjects: 1}, {objectList: {}}, {numberOfObjects: 51, objectList: new Array(51)}]) {
        assert.strictEqual(decode.traffic(Object.assign({}, objects, invalid)), null);
    }
    assert.strictEqual(decode.front(channels('R')), null);
    assert.strictEqual(decode.front(channels('F')), 8);
    assert.strictEqual(decode.rear(Object.assign(channels('R'), {gapObstacleSector4PDCRSRH: 256})), null);
    assert.strictEqual(decode.parking(Object.assign({}, pdc, {eventDataQualifier: 255})), null);
    console.log('ok unknown distance scales and object geometry never become panel readings');

    const hooks = {}, closed = [], addresses = [];
    let now = 100;
    const mock = {
        proxy: async (name, id) => {
            addresses.push([name, id]);
            return { shutdown() { closed.push(name); } };
        },
        onAvailable: async (p, fn) => { p.set = fn; fn(true); },
        on: async (p, key, fn) => { hooks[key] = { receive: fn, available: p.set }; }
    };
    const m = new Monitor(mock, () => now), poll = () => m.sync(true);
    assert.strictEqual(m.sync(false).sides, null);
    assert.strictEqual(addresses.length, 0);
    poll(); await tick();
    assert.strictEqual(addresses.length, 5);
    assert.ok(addresses.every(item => item[1] === '1'));
    const side = hooks.lateralCollisionAvoidanceQualifiers;
    const parking = hooks.statusFunctionPDC2;
    const front = hooks.distanceNotificationPDCFront, rear = hooks.distanceNotificationPDCRear;
    side.receive(warnings);
    hooks.StatusBeltContactSeatOccupying.receive(occupancy);
    hooks.suAARObjectList.receive(objects);
    hooks.GapVehicleDrivingAhead.receive(measured);
    front.receive(channels('F'));
    assert.strictEqual(poll().parking, null);
    parking.receive(pdc);
    assert.strictEqual(poll().parking.front, null);
    front.receive(channels('F'));
    rear.receive(channels('R'));
    const initial = poll();
    assert.deepStrictEqual(initial.counts, {belts:1, sides:1, parking:4, traffic:1, gap:1});
    assert.deepStrictEqual(initial.parking, {active:true, front:8, rear:8});
    assert.deepStrictEqual(initial.traffic, {objects:2});
    assert.strictEqual(initial.gap.ahead, true);
    assert.ok(initial.sides.left);
    now += TTL.sides;
    assert.ok(!poll().sides && !poll().traffic && !poll().gap && poll().belts);
    parking.receive(pdc);
    front.receive(channels('F'));
    now += TTL.parking - TTL.sides;
    assert.deepStrictEqual(poll().parking, {active:true, front:8, rear:null});
    parking.receive({eventDataQualifier:0, qualifierExtendedPDCEnum:2});
    assert.strictEqual(poll().parking, null);
    parking.receive(pdc);
    assert.strictEqual(poll().parking.front, null);
    side.receive(warnings);
    side.available(false);
    side.receive(warnings);
    side.available(true);
    assert.strictEqual(poll().sides, null);
    side.receive(warnings);
    now -= 10;
    assert.strictEqual(poll().sides, null);
    m.stop();
    m.stop();
    await tick();
    assert.strictEqual(closed.length, 5);
    poll(); await tick();
    side.receive(warnings);
    assert.strictEqual(poll().sides, null);
    assert.strictEqual(poll().counts.sides, 0);
    m.sync(false); await tick();
    assert.strictEqual(closed.length, 10);
    console.log('ok independent event expiry, no reused PDC sectors, loss and restart');

    const early = new Monitor(mock, () => now);
    early.sync(true); early.stop(); await tick();
    assert.strictEqual(closed.length, 15);
    const partial = new Monitor(Object.assign({}, mock, { on: async (p, k, f) => {
        if (k === 'distanceNotificationPDCRear') throw new Error('test missing channel');
        hooks[k] = { receive:f };
    }}), () => now);
    partial.sync(true); await tick();
    hooks.lateralCollisionAvoidanceQualifiers.receive(warnings);
    hooks.statusFunctionPDC2.receive(pdc);
    assert.strictEqual(partial.sync(true).parking, null);
    assert.strictEqual(partial.sync(true).sides.left, true);
    partial.stop();
    await tick();
    assert.strictEqual(closed.length, 20);
    console.log('ok delayed proxy lifetime and isolation of a partially missing interface');
}
run().catch(e => { console.error(e); process.exitCode = 1; });
