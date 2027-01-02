'use strict';

// DisplayDataServer2.functionalLibraryData. Each result describes one complete
// snapshot only. The subscription owner discards stale snapshots on timeout.
const ICONS = ['OFF', 'SLD', 'HDC', 'DCC', 'DCC_DEGRADED', 'ACC_WITHOUT_TARGET_OBJECT', 'ACC_WITH_TARGET_OBJECT'];
const STATES = ['OFF', 'STANDBY', 'ACTIVE', 'OVERRIDE', 'GO_REQUEST', 'BRAKE_ONLY', 'TAKE_OVER_REQUEST', 'WARNING_FOR_SLD'];
const MODES = [null, 'LIM', 'HDC', 'DCC', 'DCC', 'ACC', 'ACC'];
const STATUS = [null, 'standby', 'active', 'override', 'go', 'brake', 'takeover', 'warning'];
const GAPS = ['NO_DISPLAY', 'DISTANCE_1', 'DISTANCE_2', 'DISTANCE_3', 'DISTANCE_4_RUEKO'];
const ARROWS = ['OFF', 'ACTIVE_ARROW_GREEN', 'STANDBY_ARROW_GREY'];
const SPEED_UNIT = ['OFF', 'KMH', 'MPH'];
const TONES = ['OFF', 'ACTIVE_GREEN', 'INACTIVE_GREY'];
const LIMITS = ['NO_DISPLAY'];
const DISTANCES = ['VSLI_DIST_NO_DISPLAY'];
const METRES = [0];
for (let i = 1; i <= 60; i++) LIMITS.push('LIMIT_' + i * 5);
// Only codes 1..33 are metric. Beyond 100 m the increments become 50 m,
// then 100 m from 1 km. Code 34 starts a separate series in yards.
for (let i = 1; i <= 33; i++) {
    const m = i <= 10 ? i * 10 : i <= 27 ? 100 + (i - 10) * 50 : 1000 + (i - 28) * 100;
    METRES.push(m);
    DISTANCES.push('VSLI_DIST_' + (m < 1000 ? m + '_M' : '1_P_' + (i - 28) + '_KM'));
}
function code(v, labels) {
    if (typeof v === 'string') {
        if (!/^(0|[1-9][0-9]?)$/.test(v)) return labels.indexOf(v);
        v = Number(v);
    }
    return Number.isInteger(v) && v >= 0 && v < labels.length ? v : -1;
}
function record(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
function sure(v) { return code(v, ['UNSURE', 'SURE']) === 1; }

function upcoming(s, metric) {
    if (!metric || code(s.vsliSign, ['NO_VSLI', 'SPEED_LIMIT']) !== 1 ||
        code(s.sliUnit, ['SU_OFF', 'SU_KMH', 'SU_MPH']) !== 1 || !sure(s.sliSure) ||
        code(s.sliSupState, ['NO_DISPLAY', 'DISPLAY']) !== 0 ||
        code(s.vsliShape, ['RECTANGLE', 'ROUND']) < 0) return null;
    const value = code(s.vsliValue, LIMITS), distance = code(s.vsliDistance, DISTANCES);
    return value > 0 && distance > 0 ? { limit: value * 5, metres: METRES[distance] } : null;
}

function arrow(v, jam) {
    if (code(jam.handsOn, ['ANIMATION_OFF', 'ANIMATION_ON']) !== 0) return null;
    const wheel = code(jam.steeringWheel, ['OFF', 'ACTIVE_GREEN', 'STAND_BY_GREY']);
    const side = code(v, ARROWS);
    if (wheel === 1 && side === 1) return 'green';
    return wheel > 0 && side === 2 ? 'grey' : null;
}

/** Decode BMW indications. Never derive cruise states from speed or road signs. */
function decode(data, metric) {
    const f = record(data);
    const id = code(f.ldmIconId, ICONS), status = code(f.ldmIconState, STATES);
    const valid = id > 0 && status > 0 && !(status === 7 && id !== 1);
    const assist = record(f.assistData);
    // A cursor in the open IC menu is not evidence that the limiter is active.
    const selecting = id === 0 && status === 0 &&
        code(record(f.assistModeDisplay).assistModeDisplayStatusIC, ['MENU_NOT_DISPLAYED', 'MENU_DISPLAYED_FULLY']) === 1 &&
        code(assist.ldmAssistCursorPos, ['OFF', 'MODE_1_SLD']) === 1 &&
        code(assist.ldmAssistSymbolSLD, ['OFF', 'GREEN', 'GREY', 'WHITE']) > 0 &&
        (assist.ldmAssistText === 5 || assist.ldmAssistText === '5' || assist.ldmAssistText === 'GESCHWINDIGKETSBEGRENZER_SLD');
    const mode = valid ? MODES[id] : selecting ? 'LIM' : null;
    // Keep an explicit takeover request; do not promote degraded DCC to active.
    const state = selecting ? 'select' : !valid ? null : id === 4 && status !== 6 ? 'warning' : STATUS[status];
    const target = mode === 'ACC' ? id === 6 : null;
    const gap = code(f.ldmAccBars, GAPS);
    const bars = mode === 'ACC' && gap > 0 ? gap : null;

    // The local G05 schema defines UInt16 without a scale. Expose a raw
    // diagnostic reading, never an assumed set speed or a fallback to car speed.
    const set = record(f.ldmSetSpeed), raw = set.ldmSetSpeedValue;
    const colour = code(set.ldmSetSpeedColour, TONES);
    const speedRaw = valid && colour > 0 && Number.isInteger(raw) && raw > 0 && raw < 65535 ? raw : null;
    const speedTone = speedRaw === null ? null : colour === 1 && state === 'active' ? 'green' : 'grey';
    const unit = record(f.speed).unitFirstSpeed;
    const assistUnit = code(assist.ldmAssistUnit, SPEED_UNIT), first = code(unit, SPEED_UNIT);
    const speedMetric = speedRaw !== null && metric === true &&
        ((assistUnit === 1 && (unit === undefined || first === 1)) ||
         (mode === 'LIM' && assistUnit === 0 && first === 1));

    const jam = record(f.trafficJamAssist);
    const arrowLeft = arrow(jam.arrowLeft, jam), arrowRight = arrow(jam.arrowRight, jam);
    const next = upcoming(record(f.xSpeedLimitAssist), metric === true);
    const npi = record(f.npiData);
    // ECE prohibition only. Repeal, three dashes, regional variants and
    // NO_TURN_ON_RED are not a current European no-overtaking sign.
    const noPassing = code(npi.npiState, ['NO_DISPLAY', 'DISPLAY']) === 1 && sure(npi.npiSure) &&
        code(npi.npiLabel, ['ECE_RIGHT_HAND_TRAFFIC', 'ECE_LEFT_HAND_TRAFFIC']) >= 0;
    return {
        mode, state, target, bars, speed: null, speedRaw, speedTone, speedMetric,
        arrowLeft, arrowRight, next, noPassing,
        seen: { cruise: valid, target: target !== null, bars: bars !== null, speed: speedRaw !== null,
            arrows: !!(arrowLeft || arrowRight), next: next !== null, noPassing }
    };
}

// A missing BMW 2 unit can suppress that display's own number without
// vetoing a separately calibrated, matching DASS indication.
function compatibleUnits(event) {
    const f = record(event);
    function valid(block, field) {
        if (block === undefined) return true;
        if (block !== record(block)) return false;
        const unit = block[field];
        if (unit === undefined) return true;
        const n = code(unit, SPEED_UNIT);
        return n === 0 || n === 1;
    }
    return valid(f.assistData, 'ldmAssistUnit') && valid(f.speed, 'unitFirstSpeed');
}
module.exports = { decode, compatibleUnits };
