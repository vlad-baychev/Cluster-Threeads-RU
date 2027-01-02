// SPDX-License-Identifier: MIT
'use strict';

// DisplayDataServer.functionalLibraryData uses different codes from DisplayDataServer2.
// Only visible SLD symbols 7..9 qualify. Codes 10..12 are the FLASH_OFF phase.
const SLD = ['LDM_SYM_SLD', 'LDM_SYM_SLD_ASSIST', 'LDM_SYM_SLD_AUTO'];
const COLOR = ['LDM_OFF', 'LDM_ACTIVE', 'LDM_UEBERTRETEN', 'LDM_STANDBY', 'LDM_CRITICAL', 'LDM_BRAKE_ONLY'];
const STATUS = ['STATUS_INACTIVE', 'STATUS_ACTIVE'];
const WHEEL = ['LDM_STW_OFF', 'LDM_STW_GREY', 'LDM_STW_GREEN', null, 'LDM_STW_YELLOW',
    null, null, null, 'LDM_STW_RED'];
const HANDS = ['LDM_HANDS_OFF', 'LDM_HANDS_ON'];
// CONTINOUS is the spelling used in the BMW LaneMarkingSTA enumeration.
const LINES = ['LDM_LINE_OFF', 'LDM_LINE_GREY_CONTINOUS', 'LDM_LINE_GREY_INTERRUPTED',
    'LDM_LINE_GREEN_CONTINOUS', 'LDM_LINE_GREEN_INTERRUPTED'];

function record(v) { return v && typeof v === 'object' && !Array.isArray(v); }
function code(v, labels, base = 0) {
    if (typeof v === 'string') {
        if (!/^[0-9]$/.test(v)) {
            const i = labels.indexOf(v);
            return i < 0 ? -1 : base + i;
        }
        v = Number(v);
    }
    return Number.isInteger(v) && labels[v - base] ? v : -1;
}

function limiter(v) {
    if (code(v.ldmSym, SLD, 7) < 0) return null;
    const acc = v.activeCruiseControl;
    if (acc !== undefined && (!record(acc) || code(acc.symbolACC, ['LDM_CAR_OFF']) !== 0 ||
        code(acc.barsColorACC, ['LDM_OFF']) !== 0)) return null;
    const status = code(v.statusLimiter, STATUS), color = code(v.ldmSymColor, COLOR);
    if (status === 0 && color === 3) return { mode: 'LIM', state: 'standby' };
    if (status === 1 && color === 1) return { mode: 'LIM', state: 'active' };
    if (status === 1 && (color === 2 || color === 4)) return { mode: 'LIM', state: 'warning' };
    return null;
}

function line(n) {
    return n === 0 ? null : { tone: n <= 2 ? 'grey' : 'green', dashed: n === 2 || n === 4 };
}
function lateral(v) {
    if (!record(v)) return null;
    const w = code(v.steeringWheel, WHEEL), h = code(v.ldmHandsSymbol, HANDS);
    const left = code(v.laneMarkingLeft, LINES), right = code(v.laneMarkingRight, LINES);
    if (w < 0 || h < 0 || left < 0 || right < 0) return null;
    // Do not present normal steering guidance during a separate ESA warning.
    if (v.staESA !== undefined && code(v.staESA, ['LDM_ESA_WARNING_OFF']) !== 0) return null;
    const wheel = w === 8 ? 'red' : h || w === 4 ? 'amber' : w === 2 ? 'green' : w === 1 ? 'grey' : null;
    return { wheel, hands: h === 1, blink: false, left: line(left), right: line(right) };
}

/** Decode one legacy BMW display snapshot. The HUD speed has no verified unit or scale. */
function decode(event) {
    if (!record(event)) return { lim: null, lateral: null };
    return { lim: limiter(event), lateral: lateral(event.trafficJamAssist) };
}

// A HUD code belongs to this notification only. Require an unambiguous,
// active SLD indication, including the ACC and hill-descent fields.
function hudCode(event, row) {
    if (!row.lim || row.lim.state !== 'active' || !event.activeCruiseControl ||
        event.activeCruiseControl.accBarsHUD !== 0 || event.hilDescentControlEnable !== 0) return null;
    const raw = event.cruiseCtrlSpeedHUD;
    return Number.isInteger(raw) && raw > 0 && raw < 65535 ? raw : null;
}
module.exports = { decode, hudCode };
