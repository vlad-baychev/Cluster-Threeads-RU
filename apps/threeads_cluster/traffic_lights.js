// SPDX-License-Identifier: MIT
'use strict';

// Local, per-source evidence only. These are BMW display and assistance
// indications, with no lane binding, time to change or common phase clock.
const { STALE_MS } = require('./bmw_limit');
const SOURCES = ['display', 'dass', 'control', 'fas', 'status', 'camera'];
const DISPLAY = [
    'TRAFFIC_LIGHT_WITHOUT_PREDICTION', 'TRAFFIC_LIGHT_UNSURE',
    'TRAFFIC_LIGHT_RED', 'TRAFFIC_LIGHT_RED_YELLOW', 'TRAFFIC_LIGHT_YELLOW', 'TRAFFIC_LIGHT_GREEN',
    'TRAFFIC_LIGHT_GO_REQUEST', 'TRAFFIC_LIGHT_GREEN_SIGN', 'TRAFFIC_LIGHT_GREEN_ARROW'
];
const FORESIGHT = [
    'AMPEL_OHNE_PRAEDIKTION', 'AMPEL_UNSICHER',
    'AMPEL_ROT', 'AMPEL_ROT_GELB', 'AMPEL_GELB', 'AMPEL_GRUEN',
    'AMPEL_GRUEN_PULSIEREND', 'AMPEL_GRUEN_SCHILD_RECHTS_OBEN', 'AMPEL_GRUEN_SCHILD_RECHTS_UNTEN'
];
const BUCKETS = ['unknown', 'unknown', 'red', 'redYellow', 'yellow', 'green', 'special', 'special', 'special'];
const COLORS = ['red', 'redYellow', 'yellow', 'green'];
const SUPPRESSION = ['ANZEIGE_NICHT_UNTERDRUECKEN', 'ANZEIGE_UNTERDRUECKEN'];
const STATUS = ['AUS', 'EIN', 'NICHT_AKTIVIERBAR', 'SIGNAL_UNBEFUELLT'];
const CAMERA = { color:'trafficLightColor', direction:'trafficLightIndicateDirection',
    arrow:'trafficLightArrow', quality:'qualityRecognitionTrafficLight' };
const CAMERA_KEYS = Object.keys(CAMERA);

function record(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
function byte(v) {
    if (typeof v === 'string' && /^(0|[1-9][0-9]{0,2})$/.test(v)) v = Number(v);
    return Number.isInteger(v) && v >= 0 && v <= 255 ? v : null;
}
function code(v, labels) {
    const n = byte(v);
    const index = n === null ? labels.indexOf(v) : n;
    return index >= 0 && index < labels.length ? index : null;
}
function classify(source, v) {
    if (!record(v)) return 'empty';
    const display = source === 'display', fas = source === 'fas';
    const value = display ? (record(v.xSpeedLimitAssist) ? v.xSpeedLimitAssist.vsliSign : null) :
        fas ? v.targetTypeReasonDeceleration3 : v.dispForesightEvent;
    if (value == null || value === '') return 'empty';
    // The same number has different meanings in each enum. E.g. 15 is
    // GO_REQUEST on the display, GREEN on DASS and neither on FASuS.
    const start = display ? 9 : fas ? 20 : 10;
    const n = byte(value);
    const index = n === null ? (display ? DISPLAY : FORESIGHT).indexOf(value) : n - start;
    if (index < 0 || index >= BUCKETS.length) {
        if (value === 'NO_VSLI' || value === 'KEINE_ANZEIGE' || value === 'SPEED_LIMIT' ||
                value === 'GESCHWINDIGKEITSBEGRENZUNG') return 'empty';
        return n !== null && n <= (display ? 29 : fas ? 28 : 26) ? 'empty' : 'unknown';
    }
    if (!display) {
        if (source === 'control' && byte(v.invalidFlag) !== 0) return 'invalid';
        const suppress = code(fas ? v.displayUCCPriority : v.suppressionTrafficLightPrediction, SUPPRESSION);
        if (suppress === 1) return 'suppressed';
        if (suppress !== 0) return 'invalid';
    }
    return BUCKETS[index];
}
function age(now, at) {
    return Number.isFinite(at) && Number.isFinite(now) && now >= at ? Math.floor(now - at) : null;
}
function row(source) {
    const out = { notify:0, get:0 };
    if (source === 'camera') CAMERA_KEYS.forEach(k => { out[k] = []; });
    else if (source === 'status') out.assist = out.ucc = out.restart = null;
    else Object.assign(out, { red:0, redYellow:0, yellow:0, green:0, colors:0, changes:0,
        unknown:0, empty:0, special:0, suppressed:0, invalid:0, getColors:0 });
    return { out, at:null, colorAt:null, last:null };
}

class LightStats {
    constructor(nowFn) {
        this.now = nowFn;
        this.reset();
    }
    reset() {
        this.rows = Object.create(null);
        SOURCES.forEach(source => { this.rows[source] = row(source); });
    }
    disconnect(source) {
        const r = typeof source === 'string' && this.rows[source];
        if (!r) return;
        r.at = r.colorAt = r.last = null;
        if (source === 'status') r.out.assist = r.out.ucc = r.out.restart = null;
    }
    event(source, kind, data) {
        const r = typeof source === 'string' && this.rows[source];
        if (!r || (kind !== 'notify' && kind !== 'get')) return;
        const s = r.out, now = this.now();
        s[kind]++;
        if (kind === 'notify') r.at = Number.isFinite(now) ? now : null;
        if (source === 'status') {
            const v = record(data) ? data : {};
            s.assist = code(v.statusTrafficLightAssistance, STATUS);
            s.ucc = code(v.statusUCCTrafficLight, STATUS);
            s.restart = code(v.statusUCCRestartTrafficLight, STATUS);
            return;
        }
        if (source === 'camera') {
            // No color enum in the camera schema. Retain a bounded sample
            // of distinct bytes, including defaults. Never store IDs or XYZ.
            if (kind === 'notify' && record(data)) CAMERA_KEYS.forEach(k => {
                const n = byte(data[CAMERA[k]]);
                if (n !== null && s[k].length < 8 && s[k].indexOf(n) < 0) s[k].push(n);
            });
            return;
        }
        const key = classify(source, data), color = COLORS.indexOf(key) >= 0;
        if (kind === 'get') {
            // A snapshot can repeat an old indication. It never advances
            // the notification clock or bridges two disconnected series.
            if (color) s.getColors++;
            return;
        }
        s[key]++;
        if (!color) { r.last = null; return; }
        const gap = age(now, r.colorAt);
        if (r.last && r.last !== key && gap !== null && gap < STALE_MS) s.changes++;
        s.colors++;
        r.colorAt = r.at;
        r.last = key;
    }
    snapshot() {
        const now = this.now(), result = {};
        SOURCES.forEach(source => {
            const r = this.rows[source], s = Object.assign({}, r.out, { ageMs:age(now, r.at) });
            if (source === 'camera') CAMERA_KEYS.forEach(k => { s[k] = s[k].slice(); });
            else if (source !== 'status') s.ageColorMs = age(now, r.colorAt);
            result[source] = s;
        });
        return result;
    }
}

module.exports = { LightStats };
