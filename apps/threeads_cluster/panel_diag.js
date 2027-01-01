// SPDX-License-Identifier: MIT
'use strict';
const STALE_MS = require('./bmw_limit').STALE_MS;

// A local, per-session histogram. Only these fixed counters can reach the QR.
// Do not keep metadata, event objects, speeds or per-sample timestamps.
const FIELDS = {
    T: ['shown', 'waiting', 'refused', 'hidden'],
    N: ['direct', 'events', 'cluster', 'sign', 'missing', 'signText', 'signEmpty'],
    P: ['active', 'title', 'noText', 'trackShown', 'trackRefused'],
    B: ['display', 'wheelField', 'ldmField', 'split', 'combined', 'legacy', 'legacyWheel', 'legacyLim', 'directDass', 'directLegacy'],
    R: ['wheelShown', 'wheelRefused', 'cruiseShown', 'cruiseRefused', 'limInvalid', 'limStale'],
    C: ['enabled', 'requests', 'replies', 'populated', 'points', 'sections', 'errors', 'fallback', 'drawn', 'refused'],
    // Local counts only. No fixes, map/link IDs, headings, speeds or point IDs.
    X: ['off', 'on', 'map', 'speedcam', 'combined', 'open', 'metric', 'permitted'],
    Y: ['loaded', 'failed', 'ready', 'demo', 'speed', 'received', 'road', 'valid', 'confirmed', 'stopped', 'hit', 'held'],
    Z: ['ready', 'frame', 'matched', 'camera', 'light', 'display', 'lightShown'],
    W: ['missing', 'invalid', 'off', 'lines', 'wheel', 'hands', 'splitWheel', 'combinedWheel'],
    H: ['missing', 'invalid', 'off', 'standby', 'lane', 'object', 'unhandled', 'stale', 'down', 'conflict', 'used'],
    Q: ['primaryCode', 'dassCode', 'primaryShown', 'dassShown'],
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
    cameraSample(stats, on, s) {
        if (!stats) return;
        if (on) this.C.enabled++;
        const prev = this.lastCamera;
        this.lastCamera = {};
        for (const k of ['requests', 'replies', 'populated', 'points', 'sections', 'errors']) {
            const n = stats[k];
            if (!Number.isSafeInteger(n) || n < 0) continue;
            if (prev && n >= prev[k]) this.C[k] += n - prev[k];
            this.lastCamera[k] = n;
        }
        if (on && stats.fallback) this.C.fallback++;
        if (s && s.cameraKey) this.C.drawn++;
        if (s && s.cameraFailed) this.C.refused++;
    }
    roadSample(road, sport) {
        if (!road) return;
        const x = this.X;
        // Preserve the QR field order: X[1] still means phone + BMW display.
        const mode = road.mode === 'phone' ? 'on' : road.mode;
        if (typeof mode === 'string' && FIELDS.X.slice(0, 5).indexOf(mode) >= 0) x[mode]++;
        if (road.open) x.open++;
        if (road.metric) x.metric++;
        if (road.permitted) x.permitted++;
        for (const k of FIELDS.Y) if (road.gps && road.gps[k] === true) this.Y[k]++;
        for (const k of FIELDS.Z.slice(0, 5)) if (road.map && road.map[k] === true) this.Z[k]++;
        if (road.display) this.Z.display++;
        if (sport && sport.lightKey) this.Z.lightShown++;
    }
    sample(input, now) {
        const t = input.theme, source = input.source, mode = input.mode;
        this.M[source === 'menu' || source === 'player' ? source : source === 'carplay' || source === 'list' ? 'player' : 'empty']++;
        if (t && source !== 'none') {
            if (t.fixed && t.warnIn && !t.trackShown) this.M.warning++;
            else if (t.fixed ? t.trackShown : t.media && t.media.show && !(t.bcState && t.bcState.mode)) this.M.visible++;
            else if (t.bcState && t.bcState.mode) this.M.bc++;
        }
        this.L[mode === 'sli' || mode === 'dass' ? mode : mode === 'on' ? 'camera' : 'off']++;
        if (!input.metric) this.L.nonMetric++;
        if (t && t.cameraLimit && (t.limitSource === 'sli' || t.limitSource === 'dass')) this.L.shown++;
        this.S[state(input.display, now)]++;
        if (mode === 'dass') this.D[state(input.dass, now)]++;
        if (t && (input.road || t.msport)) {
            const cards = t.roadCards || t.sport;
            this.cameraSample(input.cameras, input.camerasOn, cards);
            this.roadSample(input.road, cards);
        }
        if (t && t.msport) {
            this.sport = true;
            const layers = input.layers || {}, links = input.sport || {};
            if (FIELDS.W.slice(0, 6).indexOf(links.primaryState) >= 0) this.W[links.primaryState]++;
            if (links.splitState === 'wheel' || links.splitState === 'hands') this.W.splitWheel++;
            if (links.combinedState === 'wheel' || links.combinedState === 'hands') this.W.combinedWheel++;
            if (FIELDS.H.slice(0, 9).indexOf(links.lsaState) >= 0) this.H[links.lsaState]++;
            if (links.lsaConflict) this.H.conflict++;
            if (links.wheelSource === 'lsa') this.H.used++;
            if (input.dassCode) this.Q.dassCode++;
            if (input.direct) this.P.active++;
            if (source === 'carplay') this.P.title++;
            if (layers.track === 'noText') this.P.noText++;
            if (layers.track === 'shown') this.P.trackShown++;
            if (layers.track === 'refused') this.P.trackRefused++;
            if (links.mode === 'bmw') this.B.display++;
            if (links.primaryWheel) this.B.wheelField++;
            if (links.primaryLdm) this.B.ldmField++;
            if (links.split) this.B.split++;
            if (links.combined) this.B.combined++;
            if (links.old) this.B.legacy++;
            if (links.oldWheel) this.B.legacyWheel++;
            if (links.oldLim) this.B.legacyLim++;
            if (links.mode === 'dass') this.B.directDass++;
            if (links.mode === 'legacy') this.B.directLegacy++;
            if (layers.wheel === 'shown') this.R.wheelShown++;
            if (layers.wheel === 'refused') this.R.wheelRefused++;
            if (layers.cruise === 'shown') this.R.cruiseShown++;
            if (layers.cruise === 'refused') this.R.cruiseRefused++;
            if (input.lim === 'invalid') this.R.limInvalid++;
            if (input.lim === 'stale') this.R.limStale++;
            if (FIELDS.G.indexOf(input.gear) >= 0) this.G[input.gear]++;
            if (t.sport && t.sport.gear) this.G.drawn++;
            const c = input.cockpit, v = c && c.value, a = this.A;
            if (c && c.enabled && c.mode !== 'report') a.enabled++;
            if (v) a.fresh++;
            if (v && v.mode === 'LIM' && v.speedMetric) this.Q.primaryCode++;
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
                if (row.speed) {
                    a.number++;
                    if (row.speedSource === 'dass' || links.mode === 'dass' || !v || !c.hasLdm) this.Q.dassShown++;
                    else this.Q.primaryShown++;
                }
                else if (links.mode === 'legacy') return;
                else if (links.mode === 'dass' || !v || !c.hasLdm) {
                    if (input.lim === row.state) a.dassOnly++;
                }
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
        return Object.keys(FIELDS).filter(g => ('NTCWHQXYZ'.indexOf(g) < 0 || FIELDS[g].some(k => this[g][k])) &&
            (g !== 'D' || this.L.dass) && (this.sport || 'GAPBRWHQ'.indexOf(g) < 0))
            .map(g => g + ' ' + FIELDS[g].map(k => Math.min(999999, this[g][k])).join(',')).join('\n');
    }
}
module.exports = PanelDiag;
