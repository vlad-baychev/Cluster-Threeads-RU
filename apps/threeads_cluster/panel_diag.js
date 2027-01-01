// SPDX-License-Identifier: MIT
'use strict';
const STALE_MS = require('./bmw_limit').STALE_MS;

// A local, per-session histogram. Only these fixed counters can reach the QR.
// Do not keep metadata, event objects, speeds or per-sample timestamps.
const FIELDS = {
    M: ['menu', 'player', 'empty', 'visible', 'bc', 'warning'],
    L: ['off', 'sli', 'dass', 'camera', 'nonMetric', 'shown'],
    S: ['down', 'stale', 'accepted', 'none', 'end', 'extra', 'unsure', 'unit', 'code', 'data'],
    D: ['down', 'stale', 'accepted', 'none', 'end', 'extra', 'unsure', 'unit', 'code', 'data'],
    V: ['equal', 'plusOne', 'minusOne', 'other', 'missing', 'stale', 'slow', 'range', 'reads'],
    G: ['down', 'waiting', 'actual', 'selection', 'invalid', 'conflict', 'stale', 'drawn'],
    A: ['enabled', 'fresh', 'wheel', 'cruise', 'lim', 'select', 'number', 'scale', 'units', 'dass', 'dassOnly', 'dassWheel']
};
function state(s, now) {
    if (!s || s.failed || !s.ready || s.available === false) return 'down';
    if (!Number.isFinite(s.when) || now < s.when || now - s.when >= STALE_MS) return 'stale';
    if (s.value) return 'accepted';
    return FIELDS.S.indexOf(s.reason) >= 3 ? s.reason : 'data';
}

class PanelDiag {
    constructor() {
        Object.keys(FIELDS).forEach(group => {
            this[group] = {};
            FIELDS[group].forEach(k => { this[group][k] = 0; });
        });
    }
    sample(input, now) {
        const t = input.theme, source = input.source, mode = input.mode;
        this.M[source === 'menu' || source === 'player' ? source : 'empty']++;
        if (t && source !== 'none') {
            if (t.fixed && t.warnIn) this.M.warning++;
            else if (t.fixed ? t.trackShown : t.media && t.media.show && !(t.bcState && t.bcState.mode)) this.M.visible++;
            else if (t.bcState && t.bcState.mode) this.M.bc++;
        }
        this.L[mode === 'sli' || mode === 'dass' ? mode : mode === 'on' ? 'camera' : 'off']++;
        if (!input.metric) this.L.nonMetric++;
        if (t && t.cameraLimit && (t.limitSource === 'sli' || t.limitSource === 'dass')) this.L.shown++;
        this.S[state(input.display, now)]++;
        if (mode === 'dass') this.D[state(input.dass, now)]++;
        if (t && t.msport) {
            this.sport = true;
            if (FIELDS.G.indexOf(input.gear) >= 0) this.G[input.gear]++;
            if (t.sport && t.sport.gear) this.G.drawn++;
            const c = input.cockpit, v = c && c.value, a = this.A;
            if (c && c.enabled && c.mode !== 'report') a.enabled++;
            if (v) a.fresh++;
            if (t.lateralKey) {
                a.wheel++;
                if (input.wheelSource === 'split' || input.wheelSource === 'combined') a.dassWheel++;
            }
            if (['active', 'standby', 'warning'].indexOf(input.lim) >= 0) a.dass++;
            if (t.coKeys && t.coKeys.cruise && t.cockpitView) {
                a.cruise++;
                const row = t.cockpitView;
                if (row.mode !== 'LIM') return;
                a.lim++;
                if (row.state === 'select') a.select++;
                if (row.speed) a.number++;
                else if (!v || !c.hasLdm) a.dassOnly++;
                else if (v.speedRaw !== null && row.state !== 'warning' && row.state !== 'takeover') {
                    if (v.speedMetric) a.scale++;
                    else a.units++;
                }
            }
        }
    }
    // A snapshot read has unknown transport delay. Compare only unsolicited
    // notifications against a recent independent Vehicle2 event while moving.
    // kmh_Digital is a candidate display value, not a confirmed HUD reading.
    compare(kind, event, vehicle, age) {
        const v = this.V;
        if (kind === 'get') { v.reads++; return; }
        if (kind !== 'notify') return;
        const s = event && event.speed;
        if (!s || (s.unitFirstSpeed !== 1 && s.unitFirstSpeed !== 'KMH') ||
            !Number.isInteger(s.kmh_Digital) || s.kmh_Digital < 0 || s.kmh_Digital >= 65535) { v.missing++; return; }
        if (!Number.isFinite(vehicle) || !Number.isFinite(age) || age < 0 || age > 150) { v.stale++; return; }
        if (vehicle < 5) { v.slow++; return; }
        if (s.kmh_Digital > 350 || vehicle > 350) { v.range++; return; }
        const diff = s.kmh_Digital - Math.round(vehicle);
        v[diff === 0 ? 'equal' : diff === 1 ? 'plusOne' : diff === -1 ? 'minusOne' : 'other']++;
    }
    text() {
        return Object.keys(FIELDS).filter(g => (g !== 'D' || this.L.dass) && (this.sport || (g !== 'G' && g !== 'A')))
            .map(g => g + ' ' + FIELDS[g].map(k => Math.min(999999, this[g][k])).join(',')).join('\n');
    }
}
module.exports = PanelDiag;
