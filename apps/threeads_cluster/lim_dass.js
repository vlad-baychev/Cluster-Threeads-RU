// SPDX-License-Identifier: MIT
'use strict';

// G05 TrafficSignDisplayControl, not the older packed FASuS notification.
const IFACE = 'de.bmw.dass.driverassistanceapplications.TrafficSignDisplayControl';
const FIELD = 'displayDriverAssistanceLongitudinal';
const TTL = 2000;
const RETRY = 3000;
const FUNC = ['KEINE_LAENGSDYNAMIKFUNKTION_AKTIV', 'XCC_AKTIV', 'HDC_AKTIV', 'SLD_AKTIV'];
const SLD = ['SLD_OFF', 'SLD_STANDBY', 'SLD_ACTIVE'];
const WARN = ['LIM_WARNING_OFF', 'LIM_WARNING'];
const REQUEST = ['NO_DISP_OF_REQUESTED_SPEED', 'DISP_OF_REQUESTED_SPEED_STANDBY', 'DISP_OF_REQUESTED_SPEED_ACTIVE'];

const record = v => v && typeof v === 'object' && !Array.isArray(v);
function code(v, labels) {
    if (typeof v === 'string') {
        if (!/^[0-3]$/.test(v)) return labels.indexOf(v);
        v = Number(v);
    }
    return Number.isInteger(v) && v >= 0 && v < labels.length ? v : -1;
}

function classify(v) {
    if (!record(v) || (v.invalidFlag !== 0 && v.invalidFlag !== '0') || !record(v.dispSLD)) return 'invalid';
    const func = code(v.activeFuncLongitudinal, FUNC);
    const sld = code(v.dispSLD.dispSLDStatus, SLD);
    const warn = code(v.dispSLD.dispLIMStatus, WARN);
    if (func < 0 || sld < 0 || warn < 0) return 'invalid';
    if (!sld) return func === 3 || warn ? 'invalid' : 'empty';
    if (sld === 2 && func !== 3) return 'invalid';
    if (sld === 1 && (func !== 0 || warn)) return 'invalid';

    // These are members of the same snapshot. Never combine with an XCC
    // or HDC display or infer a speed from the unscaled UInt16 value.
    const x = v.dispXCC;
    if (!record(x) || code(x.dispXCCStatus, ['NO_DISP_XCC']) !== 0 ||
        code(v.DispHDC, ['KEINE_HDC_ANZEIGE']) !== 0) return 'invalid';
    if (x.functionActive !== false || x.driverTakeOverRequest !== false ||
        x.brakeOnlyModeActive !== false || x.pullOffAlert !== false) return 'invalid';
    if (!record(v.dispRequestedSpeed)) return 'invalid';
    const request = code(v.dispRequestedSpeed.dispRequestedSpeedStatus, REQUEST);
    if (request < 0 || (request && request !== sld)) return 'invalid';
    return warn ? 'warning' : sld === 2 ? 'active' : 'standby';
}

// The Boolean unit has no documented polarity. Keep it with its own code,
// never with the primary display's scale. No setpoint from a hidden request.
function requested(v, state) {
    if (state !== 'active' && state !== 'standby') return null;
    const r = v.dispRequestedSpeed, n = v.valueRequestedSpeed;
    if (code(r.dispRequestedSpeedStatus, REQUEST) !== (state === 'active' ? 2 : 1) ||
        typeof r.unitOfRequestedSpeedValue !== 'boolean' || !Number.isInteger(n) ||
        n < 30 || n > 2600) return null;
    return { raw: n, unit: r.unitOfRequestedSpeedValue ? 1 : 0 };
}

function indication(state) {
    return state === 'active' || state === 'standby' || state === 'warning' ? { mode: 'LIM', state } : null;
}
function decode(v) { return indication(classify(v)); }
function close(p) {
    if (p && p.shutdown) Promise.resolve().then(() => p.shutdown()).catch(() => {});
}

/** Notification-only fallback. The caller arbitrates against the BMW display. */
class Monitor {
    constructor(signals, now, trace, changed) {
        this.trace = trace;
        this.changed = changed;
        this.signals = signals;
        this.now = now;
        this.session = null;
    }
    stop() {
        const s = this.session;
        this.session = null;
        if (s) close(s.proxy);
    }
    async start(s) {
        try {
            const p = await this.signals.proxy(IFACE, '1');
            if (s !== this.session) { close(p); return; }
            s.proxy = p;
            await this.signals.onAvailable(p, up => {
                if (s !== this.session || s.failed) return;
                s.up = up === true;
                if (!s.up) s.sample = null;
            });
            if (s !== this.session) return;
            await this.signals.on(p, FIELD, v => {
                if (s !== this.session || s.failed || s.up === false) return;
                const at = this.now(), state = classify(v), count = v && v.counter;
                if (!Number.isFinite(at) || !Number.isInteger(count) || count < 0 || count > 65535) {
                    s.sample = { state: 'invalid', at };
                    return;
                }
                // A repeated frame is not a new measurement. Conflicting
                // content under the same counter clears the badge immediately.
                const prev = s.sample, request = requested(v, state);
                if (prev && prev.count === count) {
                    if (prev.state !== 'stale' && state !== prev.state) prev.state = 'invalid';
                    const old = prev.request;
                    if (old && (!request || request.raw !== old.raw || request.unit !== old.unit)) prev.request = null;
                    return;
                }
                // While the previous UInt16 counter is fresh, reject a
                // backwards step. The provider may restart after a loss.
                if (prev && Number.isInteger(prev.count) && at - prev.at < TTL &&
                    (at < prev.at || ((count - prev.count) & 65535) >= 32768)) {
                    prev.state = 'invalid';
                    return;
                }
                s.sample = { state, at, count, request };
                if (this.trace) this.trace.longitudinal(v, s.sample);
                // Two brief requests can fall between consecutive panel ticks.
                // Run normal source arbitration on changes, never on a repeat.
                const last = prev && prev.request;
                if (this.changed && s.ready && (!prev || state !== prev.state ||
                    !!last !== !!request || (last && request &&
                    (last.raw !== request.raw || last.unit !== request.unit)))) this.changed();
            });
            s.ready = true;
            if (s.sample && this.changed) this.changed();
        } catch (e) {
            if (s !== this.session) return;
            s.failed = true;
            s.retry = this.now() + s.delay;
            s.sample = null;
            close(s.proxy);
            s.proxy = null;
        }
    }
    status() {
        const s = this.session;
        if (!s) return 'off';
        if (!s.ready || s.failed || s.up === false) return 'down';
        if (!s.sample) return 'empty';
        const age = this.now() - s.sample.at;
        if (!Number.isFinite(age) || age < 0 || age >= TTL) s.sample.state = 'stale';
        return s.sample.state;
    }
    // A unit change or a new connection requires a fresh sample. A preset
    // represents the user's two-point check on this source and unit only.
    request() {
        const state = this.status();
        return state === 'active' || state === 'standby' ? this.session.sample.request || null : null;
    }
    selected(panel, preset, metric) {
        const r = this.request();
        if (!metric || !r || !panel || panel.mode !== 'LIM' || panel.state !== this.status()) return null;
        const k = preset === 'whole' + r.unit ? 1 : preset === 'tenths' + r.unit ? 10 : 0;
        const n = k && r.raw / k;
        return Number.isInteger(n) && n >= 30 && n <= 260 ? n : null;
    }
    sync(enabled) {
        if (enabled !== true) { this.stop(); return null; }
        const s = this.session;
        if (!s || (s.failed && this.now() >= s.retry)) {
            this.session = { delay: s ? Math.min(60000, s.delay * 2) : RETRY };
            this.start(this.session);
        }
        return indication(this.status());
    }
}

module.exports = { Monitor, decode };
