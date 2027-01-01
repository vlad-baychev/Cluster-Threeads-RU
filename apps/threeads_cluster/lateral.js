'use strict';

// These are BMW *display* fields. Neither navigation arrows nor steering angle
// indicate whether lane centring is active. Never combine competing providers.
const BASE = 'de.bmw.dass.driverassistanceapplications.DisplayDriverAssistanceLateral';
const FIELDS = { split: ['displaySteeringWheel', 'displayLaneMarkings'], combined: ['driverAssistanceDisplayLateral'] };
const TTL = 2000;
const MAX_RETRY_MS = 60000;
const WHEEL = ['OFF', 'ACTIVE_GREEN', 'STAND_BY_GREY', 'YELLOW', 'RED', 'YELLOW_DEGRADED_BLINKING', 'RED_DEGRADED_BLINKING'];
const LINE = ['OFF', 'ACTIVE_LINE_GREEN', 'STANDBY_LINE_GREY', 'SEARCH_PHASE_LINE_GREY'];
const COLOR = ['DISPLAY_NON_AVAILABILITY', 'DISPLAY_ACTIVE_GUIDING', 'DISPLAY_REDUCED_AVAILABILITY', 'DISPLAY_WARNING'];
const SHOW = ['NO_DISPLAY', 'DISPLAY'];
function code(v, names) {
    if (Number.isInteger(v)) return v >= 0 && v < names.length ? v : -1;
    if (typeof v !== 'string') return -1;
    if (/^[0-9]$/.test(v) && Number(v) < names.length) return Number(v);
    return names.indexOf(v);
}
function object(v) { return v && typeof v === 'object' && !Array.isArray(v); }
function indication(wheel, hands, blink, warning) {
    // The hands pictogram is a request, never evidence of driver contact.
    if (hands || (wheel && (warning || blink))) wheel = wheel === 'red' ? 'red' : 'amber';
    return { wheel, hands, blink: !!wheel && blink };
}
function line(tone, dashed) { return tone ? { tone, dashed } : null; }

/** DisplayDataServer2 only. The older service uses different numeric enums. */
function display(event) {
    const v = event && event.trafficJamAssist;
    if (!object(v)) return null;
    const w = code(v.steeringWheel, WHEEL), h = code(v.handsOn, ['ANIMATION_OFF', 'ANIMATION_ON']);
    if (w < 0 || h < 0) return null;
    const side = (value) => {
        const n = code(value, LINE);
        return line([null, 'green', 'grey', 'grey'][n], n === 3);
    };
    return Object.assign(indication([null, 'green', 'grey', 'amber', 'red', 'amber', 'red'][w], h === 1, w >= 5, false),
        { left: side(v.laneMarkingLeft), right: side(v.laneMarkingRight) });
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
    const side = (s) => {
        if (code(v['laneMarkingDisplay' + s], SHOW) !== 1) return null;
        const tone = code(v['laneMarkingColor' + s], ['STANDARD', 'REDUCED', 'EMPHASIZED']);
        // The two native structures spell this member differently.
        const type = code(v[(split ? 'laneMarkingCharakter' : 'laneMarkingCharacter') + s],
            ['NO_TRAVERSABLE', 'TRAVERSABLE']);
        if (type < 0 || tone < 0) return null;
        return line(['white', 'grey', 'bright'][tone], type === 1);
    };
    return { left: side('Left'), right: side('Right') };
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
        this.summary = null;
        if (s) close(s.proxy);
    }
    async start(s) {
        const split = s.mode === 'split';
        try {
            const p = await this.signals.proxy(BASE + (split ? 'Coordinated' : ''), '1');
            if (s !== this.session) { close(p); return; }
            s.proxy = p;
            await this.signals.onAvailable(p, (on) => {
                if (s !== this.session || s.failed) return;
                // Older bindings can notify without ever delivering availability.
                // A definite transition starts a new epoch, including the first UP.
                if (on !== true || s.available !== true) s.steering = s.lines = null;
                s.available = on === true;
            });
            for (const field of FIELDS[s.mode]) {
                if (s !== this.session) return;
                await this.signals.on(p, field, (event) => {
                    if (s !== this.session || s.failed || s.available === false) return;
                    const at = this.now();
                    s.count++;
                    if (field !== 'displayLaneMarkings') s.steering = { at, value: steering(event) };
                    if (field !== 'displaySteeringWheel') s.lines = { at, value: markings(event, split) };
                });
            }
            s.ready = true;
        } catch (e) {
            if (s !== this.session) return;
            s.failed = true;
            s.retryAt = this.now() + s.retryDelay;
            s.steering = s.lines = null;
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
        if (mode !== 'combined' && mode !== 'split') return null;
        const prev = this.session, now = this.now();
        // A failed subscription must not disable the wheel for the whole
        // drive. Keep only the new proxy's callbacks and availability state.
        if (!prev || (prev.failed && now >= prev.retryAt)) {
            const retryDelay = prev ? Math.min(MAX_RETRY_MS, prev.retryDelay * 2) : TTL;
            this.session = { mode, count: 0, retryDelay };
            this.start(this.session);
        }
        const s = this.session;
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
        const status = !connected ? 'lost' : !v ? 'empty' : v.hands ? 'hands' :
            v.wheel || (v.left || v.right ? 'lines' : 'hidden');
        this.summary = { mode, status, count };
        if (!v || (!v.wheel && !v.left && !v.right)) return null;
        return v;
    }
    status(ru) {
        const s = this.summary;
        if (!s) return '';
        const name = { display: 'BMW', split: 'DASS 1', combined: 'DASS 2' }[s.mode];
        const words = ru ? { lost: 'нет связи', empty: 'нет данных', hands: 'руки на руль', green: 'зелёный',
            amber: 'жёлтый', red: 'красный', grey: 'серый', lines: 'разметка', hidden: 'выкл.' } : {};
        return (ru ? 'Руль ' : 'Wheel ') + name + ' · ' + (words[s.status] || s.status) + ' · ' + s.count;
    }
}
module.exports = { Monitor, display, steering, markings, TTL };
