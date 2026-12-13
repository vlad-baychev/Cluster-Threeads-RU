'use strict';

const assert = require('assert');
const { decode } = require('../apps/threeads_cluster/drive');

const event = {
    ldmIconId: 6, ldmIconState: 2, ldmAccBars: 3,
    ldmSetSpeed: { ldmSetSpeedValue: 90, ldmSetSpeedColour: 1 },
    assistData: { ldmAssistUnit: 1 },
    speed: { unitFirstSpeed: 1, kmh_Digital: 55 },
    trafficJamAssist: { arrowLeft: 1, arrowRight: 0, steeringWheel: 1, handsOn: 0 },
    xSpeedLimitAssist: { sliUnit: 1, sliSure: 1, sliSupState: 0, vsliSign: 1, vsliShape: 1,
        vsliValue: 12, vsliDistance: 14, sliValue: 16 },
    npiData: { npiState: 1, npiLabel: 0, npiSure: 1 }
};
const read = changes => decode(Object.assign({}, event, changes), true);
const patch = (key, changes) => read({ [key]: Object.assign({}, event[key], changes) });
const result = read({});
assert.deepStrictEqual(result, {
    mode: 'ACC', state: 'active', target: true, bars: 3,
    speed: null, speedRaw: 90, speedMetric: true, speedTone: 'green',
    arrowLeft: 'green', arrowRight: null, next: { limit: 60, metres: 300 }, noPassing: true,
    seen: { cruise: true, target: true, bars: true, speed: true, arrows: true, next: true, noPassing: true }
});
assert.deepStrictEqual(decode({
    ldmIconId: 'ACC_WITH_TARGET_OBJECT', ldmIconState: 'ACTIVE', ldmAccBars: 'DISTANCE_3',
    ldmSetSpeed: { ldmSetSpeedValue: 90, ldmSetSpeedColour: 'ACTIVE_GREEN' },
    assistData: { ldmAssistUnit: 'KMH' },
    speed: { unitFirstSpeed: 'KMH' },
    trafficJamAssist: { steeringWheel: 'ACTIVE_GREEN', handsOn: 'ANIMATION_OFF', arrowLeft: 'ACTIVE_ARROW_GREEN', arrowRight: 'OFF' },
    xSpeedLimitAssist: { sliUnit: 'SU_KMH', sliSure: 'SURE', sliSupState: 'NO_DISPLAY',
        vsliSign: 'SPEED_LIMIT', vsliShape: 'ROUND', vsliValue: 'LIMIT_60', vsliDistance: 'VSLI_DIST_300_M' },
    npiData: { npiState: 'DISPLAY', npiLabel: 'ECE_RIGHT_HAND_TRAFFIC', npiSure: 'SURE' }
}, true), result);
assert.deepStrictEqual(read({ ldmIconId: '6', ldmIconState: '2', ldmAccBars: '3' }), result);
console.log('ok G05 library snapshot, numeric and symbolic enums');

assert.deepStrictEqual([0, 1, 2, 3, 4, 5, 6].map(ldmIconId => read({ ldmIconId }).mode),
    [null, 'LIM', 'HDC', 'DCC', 'DCC', 'ACC', 'ACC']);
assert.deepStrictEqual([0, 1, 2, 3, 4, 5, 6, 7].map(ldmIconState => read({ ldmIconState }).state),
    [null, 'standby', 'active', 'override', 'go', 'brake', 'takeover', null]);
assert.strictEqual(read({ ldmIconId: 'SLD', ldmIconState: 'WARNING_FOR_SLD' }).state, 'warning');
assert.strictEqual(read({ ldmIconId: 'DCC_DEGRADED' }).state, 'warning');
assert.strictEqual(read({ ldmIconId: 4, ldmIconState: 6 }).state, 'takeover');
assert.strictEqual(read({ ldmIconId: 4 }).speedTone, 'grey');
assert.strictEqual(read({ ldmIconState: 'TAKE_OVER_REQUEST' }).speedTone, 'grey');
assert.strictEqual(read({ ldmIconId: 'ACC_WITHOUT_TARGET_OBJECT' }).target, false);
assert.strictEqual(read({ ldmIconId: 5 }).seen.target, true);
assert.strictEqual(read({ ldmIconId: 3 }).target, null);
assert.strictEqual(read({ ldmIconId: 3 }).bars, null);
assert.strictEqual(read({ ldmAccBars: 'DISTANCE_4_RUEKO' }).bars, 4);
for (const ldmAccBars of [5, 0, null, false, '1.0', 'DISTANCE_4']) {
    assert.strictEqual(read({ ldmAccBars }).bars, null);
}
for (const value of [false, null, undefined, 'true', [], {}, '02', ' 2', 255, -1, 2.5, 0]) {
    for (const key of ['ldmIconId', 'ldmIconState']) {
        const blank = read({ [key]: value });
        assert.strictEqual(blank.mode, null);
        assert.strictEqual(blank.target, null);
        assert.strictEqual(blank.speedRaw, null);
        assert.strictEqual(blank.bars, null);
        assert.strictEqual(blank.seen.cruise, false);
        assert.strictEqual(blank.noPassing, true);
    }
}
console.log('ok cruise states, explicit target only, four selectable gap bars and degraded DCC');

for (const ldmSetSpeedValue of [null, undefined, false, '90', 0, 1.5, -1, 65535, 65536, Infinity]) {
    const bad = patch('ldmSetSpeed', { ldmSetSpeedValue });
    assert.strictEqual(bad.speedRaw, null);
    assert.strictEqual(bad.speedTone, null);
    assert.strictEqual(bad.seen.speed, false);
}
assert.strictEqual(patch('ldmSetSpeed', { ldmSetSpeedColour: 0 }).speedRaw, null);
assert.strictEqual(patch('ldmSetSpeed', { ldmSetSpeedColour: 2 }).speedTone, 'grey');
assert.strictEqual(patch('ldmSetSpeed', { ldmSetSpeedValue: 900 }).speed, null);
assert.strictEqual(read({ ldmSetSpeed: null }).speed, null);
assert.strictEqual(read({ assistData: null }).speedMetric, false);
assert.strictEqual(patch('assistData', { ldmAssistUnit: 'MPH' }).speedMetric, false);
assert.strictEqual(patch('speed', { unitFirstSpeed: 2 }).speedMetric, false);
assert.strictEqual(decode(event, false).speedMetric, false);
console.log('ok raw speed is diagnostic only without calibration, no speedometer fallback or mixed units');

const jam = changes => patch('trafficJamAssist', changes);
assert.strictEqual(jam({ arrowRight: 2 }).arrowRight, 'grey');
assert.strictEqual(jam({ arrowRight: 'STANDBY_ARROW_GREY', steeringWheel: 2 }).arrowRight, 'grey');
for (const steeringWheel of [0, 2, 3, 4, 5, 6, 7, null, undefined]) {
    assert.strictEqual(jam({ steeringWheel }).arrowLeft, null);
}
assert.strictEqual(jam({ handsOn: 1 }).arrowLeft, null);
assert.strictEqual(jam({ arrowLeft: 'LEFT' }).arrowLeft, null);
assert.strictEqual(read({ trafficJamAssist: { direction: 'LEFT' } }).seen.arrows, false);
console.log('ok BMW arrows require valid steering state and disappear during hands-on requests');

const next = changes => patch('xSpeedLimitAssist', changes).next;
const distances = [[1, 10], [10, 100], [11, 150], [15, 350], [27, 950], [28, 1000],
    [33, 1500], ['VSLI_DIST_1_P_3_KM', 1300], ['VSLI_DIST_950_M', 950]];
for (const pair of distances) assert.strictEqual(next({ vsliDistance: pair[0] }).metres, pair[1]);
assert.strictEqual(next({ vsliValue: 29 }).limit, 145);
assert.strictEqual(next({ vsliValue: 'LIMIT_100', vsliShape: 0 }).limit, 100);
assert.strictEqual(decode(event, false).next, null);
for (const change of [{ vsliValue: 0 }, { vsliValue: 61 }, { vsliValue: 'LIMIT_61' }, { vsliSign: 'STOP' },
    { vsliSign: 2 }, { vsliDistance: 'VSLI_DIST_100_YARD' }, { vsliDistance: 34 }, { vsliDistance: 0 },
    { vsliDistance: 60 }, { vsliShape: 3 }, { sliSure: 0 }, { sliSupState: 1 }, { sliUnit: 'SU_MPH' }]) {
    assert.strictEqual(next(change), null);
}
for (const npiLabel of [2, 3, 4, 5, 6, 7, 8, 9, 10, 'NPI_REPEAL_ECE', 'THREE_DASHES', 'NO_TURN_ON_RED', null, false]) {
    assert.strictEqual(patch('npiData', { npiLabel }).noPassing, false);
}
assert.strictEqual(patch('npiData', { npiSure: 0 }).noPassing, false);
assert.strictEqual(patch('npiData', { npiState: 0 }).noPassing, false);
assert.strictEqual(patch('npiData', { npiLabel: 'ECE_LEFT_HAND_TRAFFIC' }).noPassing, true);
console.log('ok upcoming signs are separate from current, metric distances, no passing or withdrawal');

for (const v of [[], 42, true, 'ACC', null, undefined, {}, { speed: event.speed, xSpeedLimitAssist: { sliValue: 12 } }]) {
    const empty = decode(v, true);
    assert.ok(Object.keys(empty.seen).every(k => empty.seen[k] === false));
    assert.deepStrictEqual(empty, decode(null, true));
}
console.log('ok every decode replaces previous fields, no stale indications on empty data');
