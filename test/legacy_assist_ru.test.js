// SPDX-License-Identifier: MIT
'use strict';
const assert = require('assert');
const { decode } = require('../apps/threeads_cluster/legacy_assist');

const active = { mode: 'LIM', state: 'active' };
const idle = { wheel: null, hands: false, blink: false, left: null, right: null };
const off = Object.freeze({ steeringWheel: 0, ldmHandsSymbol: 0, laneMarkingLeft: 0, laneMarkingRight: 0 });
const sample = Object.freeze({
    ldmSym: 7, ldmSymColor: 1, statusLimiter: 1, cruiseCtrlSpeedHUD: 900,
    activeCruiseControl: Object.freeze({ symbolACC: 'LDM_CAR_OFF', barsColorACC: 'LDM_OFF', accBarsHUD: 0 }),
    trafficJamAssist: off
});
const read = patch => decode(Object.assign({}, sample, patch));
const wheel = patch => read({ trafficJamAssist: Object.assign({}, off, patch) }).lateral;

assert.deepStrictEqual(decode(sample), { lim: active, lateral: idle });
for (const ldmSym of [7, 8, 9, '7', '8', '9', 'LDM_SYM_SLD', 'LDM_SYM_SLD_ASSIST', 'LDM_SYM_SLD_AUTO']) {
    assert.deepStrictEqual(read({ ldmSym, cruiseCtrlSpeedHUD: 65535 }).lim, active);
    for (const ldmSymColor of [2, '4', 'LDM_CRITICAL', 'LDM_UEBERTRETEN']) {
        assert.deepStrictEqual(read({ ldmSym, ldmSymColor, statusLimiter: 'STATUS_ACTIVE' }).lim,
            { mode: 'LIM', state: 'warning' });
    }
    assert.deepStrictEqual(read({ ldmSym, statusLimiter: 'STATUS_INACTIVE', ldmSymColor: 'LDM_STANDBY' }).lim,
        { mode: 'LIM', state: 'standby' });
}
console.log('ok legacy BMW visible SLD states require a matching limiter status and never supply a speed');

for (const event of [null, [], false, undefined, {}, 1, '7', { statusLimiter: 1, cruiseCtrlSpeedHUD: 90 }])
    assert.deepStrictEqual(decode(event), { lim: null, lateral: null });
for (const ldmSym of [0, 1, 2, 3, 4, 5, 6, 10, 11, 12, 13, 16, 35, 67, 255, 'LDM_SYM_SLD_FLASH_OFF',
    'LDM_SYM_SLD_AUTO_FLASH_OFF', 'LDM_SYM_ACC', 'SLD', '07', ' 7', '7.0', undefined, null, true, [7]])
    assert.strictEqual(read({ ldmSym }).lim, null);
for (const patch of [
    { statusLimiter: 0 }, { statusLimiter: 2 }, { statusLimiter: true }, { statusLimiter: undefined },
    { ldmSymColor: 0 }, { ldmSymColor: 3 }, { ldmSymColor: 5 }, { ldmSymColor: '01' },
    { ldmSymColor: 2, statusLimiter: '0' }, { ldmSymColor: 4, statusLimiter: 0 },
    { activeCruiseControl: null }, { activeCruiseControl: {} },
    { activeCruiseControl: { symbolACC: 1, barsColorACC: 0 } },
    { activeCruiseControl: { symbolACC: 0, barsColorACC: 'LDM_ACTIVE' } }
]) assert.deepStrictEqual(read(patch), { lim: null, lateral: idle });
console.log('ok legacy BMW flash-off, other modes, malformed and contradictory indications suppress only LIM');

for (const [steeringWheel, expected] of [[0, null], [1, 'grey'], ['2', 'green'], [4, 'amber'], [8, 'red'],
    ['LDM_STW_OFF', null], ['LDM_STW_GREY', 'grey'], ['LDM_STW_GREEN', 'green'],
    ['LDM_STW_YELLOW', 'amber'], ['LDM_STW_RED', 'red']])
    assert.deepStrictEqual(wheel({ steeringWheel }), Object.assign({}, idle, { wheel: expected }));
assert.deepStrictEqual(wheel({
    steeringWheel: 2, ldmHandsSymbol: 'LDM_HANDS_ON', staESA: 'LDM_ESA_WARNING_OFF',
    laneMarkingLeft: 'LDM_LINE_GREY_CONTINOUS', laneMarkingRight: 'LDM_LINE_GREEN_INTERRUPTED'
}), { wheel: 'amber', hands: true, blink: false, left: { tone: 'grey', dashed: false },
    right: { tone: 'green', dashed: true } });
assert.deepStrictEqual(wheel({ steeringWheel: 8, ldmHandsSymbol: 1, laneMarkingLeft: '2', laneMarkingRight: 3 }),
    { wheel: 'red', hands: true, blink: false, left: { tone: 'grey', dashed: true },
        right: { tone: 'green', dashed: false } });
assert.deepStrictEqual(wheel({ steeringWheel: 0, ldmHandsSymbol: 'LDM_HANDS_OFF', laneMarkingLeft: 1,
    laneMarkingRight: 4 }), Object.assign({}, idle, {
    left: { tone: 'grey', dashed: false }, right: { tone: 'green', dashed: true }
}));
console.log('ok legacy BMW wheel, hands and separate solid or dashed lanes preserve explicit OFF');

for (const trafficJamAssist of [null, [], {}, { steeringWheel: 1, handsOn: 0, laneMarkingLeft: 0, laneMarkingRight: 0 }])
    assert.deepStrictEqual(read({ trafficJamAssist }), { lim: active, lateral: null });
for (const steeringWheel of [3, 5, 6, 7, 9, 255, '02', false, null, undefined, 'ACTIVE_GREEN'])
    assert.strictEqual(wheel({ steeringWheel }), null);
for (const patch of [{ ldmHandsSymbol: 2 }, { laneMarkingLeft: 5 }, { laneMarkingRight: -1 },
    { laneMarkingLeft: 'ACTIVE_LINE_GREEN' }, { laneMarkingRight: undefined }, { staESA: 1 }, { staESA: 2 }])
    assert.strictEqual(wheel(patch), null);
console.log('ok legacy BMW invalid steering, ESA warning and mismatched display generations cannot enable guidance');
