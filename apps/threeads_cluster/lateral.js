'use strict';

// These are BMW *display* fields. Neither navigation arrows nor steering angle
// indicate whether lane centring is active. Never combine competing providers.
const BASE = 'de.bmw.dass.driverassistanceapplications.DisplayDriverAssistanceLateral';
const LSA = 'de.bmw.dass.pad.communication.AssistedDrivingViewLateralFunctionInput';
const FIELDS = { split: ['displaySteeringWheel', 'displayLaneMarkings'], combined: ['driverAssistanceDisplayLateral'],
    lsa: ['lateralFunctionInputAssistedDrivingView'] };
const TTL = 2000;
const MAX_RETRY_MS = 60000;
const WHEEL = ['OFF', 'ACTIVE_GREEN', 'STAND_BY_GREY', 'YELLOW', 'RED', 'YELLOW_DEGRADED_BLINKING', 'RED_DEGRADED_BLINKING'];
const LINE = ['OFF', 'ACTIVE_LINE_GREEN', 'STANDBY_LINE_GREY', 'SEARCH_PHASE_LINE_GREY'];
const COLOR = ['DISPLAY_NON_AVAILABILITY', 'DISPLAY_ACTIVE_GUIDING', 'DISPLAY_REDUCED_AVAILABILITY', 'DISPLAY_WARNING'];
const SHOW = ['NO_DISPLAY', 'DISPLAY'];
const HANDS = ['ANIMATION_OFF', 'ANIMATION_ON'];
// G05 CommunicationTypes.LsaStateEnum. Stopping, evasive manoeuvres,
// emergency stop and lane changes cannot assert normal steering guidance.
const LSA_STATES = ['NOT_EQUIPPED', 'OFF_NOT_READY', 'OFF_READY', 'OFF_SENSOR_BLINDNESS', 'ACTIVE_STANDBY',
    'ACTIVE_CONTROL_STOPPING_FUNCTION', 'STOPPINGFUNCTION_LATERAL_LONGITUDINAL', 'STOPPINGFUNCTION_LONGITUDINAL',
    'STOPPINGFUNCTION_LATERAL', 'STOPPINGFUNCTION_LONGITUDINAL_FORCE_DEACTIVATION', 'ACTIVE_FORCE_DEACTIVATED',
    'NO_TARGET', 'FOLLOW_OBJECT', 'FOLLOW_LANE', 'FOLLOW_LANE_WITH_OBJECT', 'HOO_FOLLOW_LANE', 'HOO_FOLLOW_OBJECT',
    'HOO_FOLLOW_LANE_WITH_OBJECT', 'EMERGENCYSTOPASSISTANT_FOLLOW_LANE', 'EMERGENCYSTOPASSISTANT_FOLLOW_OBJECT',
    'LANECHANGEASSISTANT', 'RGA_LANEBOUNDARY_RIGHT', 'RGA_LANEBOUNDARY_LEFT'];
function code(v, names) {
    if (Number.isInteger(v)) return v >= 0 && v < names.length ? v : -1;
    if (typeof v !== 'string') return -1;
    if (/^(0|[1-9][0-9]?)$/.test(v) && Number(v) < names.length) return Number(v);
    return names.indexOf(v);
}
function object(v) { return v && typeof v === 'object' && !Array.isArray(v); }
function indication(wheel, hands, blink, warning) {
    // The hands pictogram is a request, never evidence of driver contact.
    if (hands || (wheel && (warning || blink))) wheel = wheel === 'red' ? 'red' : 'amber';
    return { wheel, hands, blink: !!wheel && blink };
}
function line(tone, dashed) { return tone ? { tone, dashed } : null; }
function displayLine(value) {
    const n = code(value, LINE);
    return line([null, 'green', 'grey', 'grey'][n], n === 3);
}

/** DisplayDataServer2 only. The older service uses different numeric enums. */
function display(event) {
    const v = event && event.trafficJamAssist;
    if (!object(v)) return null;
    const w = code(v.steeringWheel, WHEEL), h = code(v.handsOn, HANDS);
    if (w < 0 || h < 0) return null;
    return Object.assign(indication([null, 'green', 'grey', 'amber', 'red', 'amber', 'red'][w], h === 1, w >= 5, false),
        { left: displayLine(v.laneMarkingLeft), right: displayLine(v.laneMarkingRight) });
}

/** Only an absent or empty STA record is silent. OFF and malformed data veto fallback. */
function displaySample(event) {
    if (!object(event)) return { invalid: true };
    const v = event.trafficJamAssist;
    if (v === undefined || (object(v) && !Object.keys(v).length)) return null;
    if (!object(v)) return { invalid: true };
    if (v.steeringWheel === undefined) {
        const hands = code(v.handsOn, HANDS);
        if (hands === 1) return indication(null, true, false, false);
        if (hands === 0 && Object.keys(v).length === 1) return null;
        // A lane-only display is useful on its own. Never fill in its wheel.
        if ((hands === 0 || v.handsOn === undefined) &&
            (v.laneMarkingLeft !== undefined || v.laneMarkingRight !== undefined) &&
            [v.laneMarkingLeft, v.laneMarkingRight].every(n => n === undefined || code(n, LINE) >= 0))
            return { wheel: null, left: displayLine(v.laneMarkingLeft), right: displayLine(v.laneMarkingRight) };
    }
    const sample = display(event);
    if (!sample || (sample.wheel === 'green' &&
        [v.laneMarkingLeft, v.laneMarkingRight].some(n => n !== undefined && code(n, LINE) < 0)))
        return { invalid: true };
    return sample;
}

/** Classify the selected BMW indication without retaining sample contents. */
function sampleState(v) {
    if (!v) return 'missing';
    return v.invalid ? 'invalid' : v.hands ? 'hands' : v.wheel ? 'wheel' : v.left || v.right ? 'lines' : 'off';
}
function lsaState(n) {
    if (n < 0) return 'invalid';
    if (n < 4 || n === 10) return 'off';
    if (n === 4) return 'standby';
    if (n === 12 || n === 16) return 'object';
    if (n === 13 || n === 14 || n === 15 || n === 17) return 'lane';
    return 'unhandled';
}
// Source time identifies duplicate and out-of-order broadcasts. Local
// monotonic time limits their lifetime without comparing unrelated clocks.
function lsaSample(prev, event, at) {
    const t = object(event) && event.stdTimestamp;
    if (!Number.isFinite(at) || !object(t) || code(t.sync_state, ['KSTDTIMESTAMPSYNCSTATE_INSYNC']) !== 0 ||
        !Number.isInteger(t.seconds) || t.seconds < 0 || t.seconds > 4294967295 ||
        !Number.isInteger(t.nanoseconds) || t.nanoseconds < 0 || t.nanoseconds >= 1000000000)
        return Object.assign({}, prev, { state: 'invalid', at });
    const version = event.providerVersion;
    const n = object(event.lsaFunctionStates) &&
        (version === undefined || (Number.isInteger(version) && version >= 0 && version <= 255))
        ? code(event.lsaFunctionStates.lsaState, LSA_STATES) : -1;
    if (prev && prev.seconds !== undefined) {
        const delta = t.seconds - prev.seconds || t.nanoseconds - prev.nanoseconds;
        if (delta < 0 || at < prev.at || (delta === 0 && n !== prev.n)) prev.state = 'invalid';
        if (delta <= 0 || at < prev.at) return prev;
    }
    return { at, n, state: lsaState(n), seconds: t.seconds, nanoseconds: t.nanoseconds };
}

function valid(v) {
    return object(v) && code(v.eventDataQualifier, ['EVENT_DATA_AVAILABLE']) === 0;
}
function steering(v) {
    if (!valid(v)) return null;
    const show = code(v.steeringWheelDisplay, SHOW), hands = code(v.handsOnSymbol, SHOW);
    const warn = code(v.displayLateralWarning, ['NO_WARNING', 'WARNING']);
    const blink = code(v.steeringWheelAnimation, ['NO_ANIMATION', 'BLINKING']);
    const tone = code(v.steeringWheelColor, COLOR);
    if (show < 0 || hands < 0 || warn < 0 || blink < 0 || (show && tone < 0)) return null;
    const wheel = show ? ['grey', 'green', 'amber', 'red'][tone] : null;
    return indication(wheel, hands === 1, blink === 1, warn === 1);
}
function markings(v, split) {
    if (!valid(v)) return null;
    if (split && v.laneMarkingDisplayLeft === undefined && v.laneMarkingDisplayRight === undefined) return null;
    const side = (s) => {
        if (code(v['laneMarkingDisplay' + s], SHOW) !== 1) return null;
        const tone = code(v['laneMarkingColor' + s], ['STANDARD', 'REDUCED', 'EMPHASIZED']);
        // The two native structures spell this member differently.
        const type = code(v[(split ? 'laneMarkingCharakter' : 'laneMarkingCharacter') + s],
            ['NO_TRAVERSABLE', 'TRAVERSABLE']);
        if (type < 0 || tone < 0) return null;
        return line(['white', 'grey', 'bright'][tone], type === 1);
    };
    const left = side('Left'), right = side('Right');
    if (split) {
        const bad = (n, parsed) => n !== undefined && !parsed && code(n, SHOW) !== 0;
        if (bad(v.laneMarkingDisplayLeft, left) || bad(v.laneMarkingDisplayRight, right)) return null;
    }
    return { left, right };
}
function close(proxy) {
    if (proxy && proxy.shutdown) Promise.resolve().then(() => proxy.shutdown()).catch(() => {});
}

/** Separate notification freshness for wheel and lines. No raw payloads are retained. */
class Monitor {
    constructor(signals, now) {
        this.signals = signals;
        this.now = now;
        this.stop();
    }
    stop() {
        const s = this.session;
        this.session = null;
        this.lsaState = 'missing';
        this.summary = null;
        if (s) close(s.proxy);
    }
    async start(s) {
        const split = s.mode === 'split';
        try {
            const p = await this.signals.proxy(s.mode === 'lsa' ? LSA : BASE + (split ? 'Coordinated' : ''), '1');
            if (s !== this.session) { close(p); return; }
            s.proxy = p;
            await this.signals.onAvailable(p, (on) => {
                if (s !== this.session || s.failed) return;
                // Older bindings can notify without ever delivering availability.
                // A definite transition starts a new epoch, including the first UP.
                if (on !== true || s.available !== true) s.steering = s.lines = s.sample = null;
                s.available = on === true;
            });
            for (const field of FIELDS[s.mode]) {
                if (s !== this.session) return;
                await this.signals.on(p, field, (event) => {
                    if (s !== this.session || s.failed || s.available === false) return;
                    const at = this.now();
                    s.count++;
                    if (s.mode === 'lsa') {
                        s.sample = lsaSample(s.sample, event, at);
                        return;
                    }
                    if (field !== 'displayLaneMarkings') s.steering = { at, value: steering(event) };
                    if (field !== 'displaySteeringWheel') s.lines = { at, value: markings(event, split) };
                });
            }
            s.ready = true;
        } catch (e) {
            if (s !== this.session) return;
            s.failed = true;
            s.retryAt = this.now() + s.retryDelay;
            s.steering = s.lines = s.sample = null;
            close(s.proxy);
            s.proxy = null;
        }
    }
    sync(mode, shared) {
        if (this.session && this.session.mode !== mode) this.stop();
        this.summary = null;
        if (mode === 'display') {
            if (!shared) return null;
            return this.show(mode, shared.connected, shared.count, shared.connected ? shared.value : null);
        }
        if (mode !== 'combined' && mode !== 'split' && mode !== 'lsa') return null;
        const prev = this.session, now = this.now();
        // A failed subscription must not disable the wheel for the whole
        // drive. Keep only the new proxy's callbacks and availability state.
        if (!prev || (prev.failed && now >= prev.retryAt)) {
            const retryDelay = prev ? Math.min(MAX_RETRY_MS, prev.retryDelay * 2) : TTL;
            this.session = { mode, count: 0, retryDelay };
            this.start(this.session);
        }
        const s = this.session;
        if (mode === 'lsa') {
            const age = s.sample && now - s.sample.at;
            if (s.sample && (!Number.isFinite(age) || age < 0 || age >= TTL)) s.sample.state = 'stale';
            const state = this.lsaState = s.failed || s.available === false ? 'down' :
                !s.ready || !s.sample ? 'missing' : s.sample.state;
            const wheel = state === 'lane' || state === 'object' ? 'green' : state === 'standby' ? 'grey' : null;
            return wheel ? indication(wheel, false, false, false) : null;
        }
        for (const k of ['steering', 'lines']) {
            if (!s[k]) continue;
            const age = now - s[k].at;
            if (!Number.isFinite(age) || age < 0 || age >= TTL) s[k] = null;
        }
        const connected = !!(s.ready && !s.failed && s.available !== false &&
            (s.available === true || s.steering || s.lines));
        const wheel = s.steering && s.steering.value, lines = s.lines && s.lines.value;
        return this.show(mode, connected, s.count, connected && (wheel || lines) ? Object.assign({}, wheel, lines) : null);
    }
    show(mode, connected, count, v) {
        const status = !connected ? 'lost' : !v ? 'empty' : v.invalid ? 'invalid' : v.hands ? 'hands' :
            v.wheel || (v.left || v.right ? 'lines' : 'hidden');
        this.summary = { mode, status, count };
        if (!v || (!v.wheel && !v.left && !v.right)) return null;
        return v;
    }
    status(ru) {
        const s = this.summary;
        if (!s) return '';
        const name = { display: 'BMW', split: 'DASS 1', combined: 'DASS 2' }[s.mode];
        const words = ru ? { lost: 'нет связи', empty: 'нет данных', invalid: 'ошибка данных', hands: 'руки на руль', green: 'зелёный',
            amber: 'жёлтый', red: 'красный', grey: 'серый', lines: 'разметка', hidden: 'выкл.' } : {};
        return (ru ? 'Руль ' : 'Wheel ') + name + ' · ' + (words[s.status] || s.status) + ' · ' + s.count;
    }
}
module.exports = { Monitor, display, displaySample, sampleState, steering, markings, TTL };
