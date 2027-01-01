// SPDX-License-Identifier: MIT
'use strict';

// DisplayDataTypes.VSLISign / VSLIDistance. Only ordinary traffic light
// indications with an explicit metric distance in the SAME snapshot qualify.
// No direction-specific arrows, requests to start or assumed signal phase.
const LIGHTS = [9, 11, 12, 13, 14];
const NAMES = LIGHTS.map((n, i) => 'TRAFFIC_LIGHT_' +
    ['WITHOUT_PREDICTION', 'RED', 'RED_YELLOW', 'YELLOW', 'GREEN'][i]);
const DIST = [''];
for (let i = 1; i <= 18; ++i) DIST.push('VSLI_DIST_' + metres(i) + '_M');
function metres(i) { return i <= 10 ? i * 10 : 100 + (i - 10) * 50; }
function number(v) { return typeof v === 'string' && /^[1-9][0-9]?$/.test(v) ? Number(v) : v; }
function lightDistance(event) {
    const s = event && event.xSpeedLimitAssist;
    if (!s || Array.isArray(s)) return null;
    if (LIGHTS.indexOf(number(s.vsliSign)) < 0 && NAMES.indexOf(s.vsliSign) < 0) return null;
    const value = number(s.vsliDistance);
    const i = Number.isInteger(value) ? value : DIST.indexOf(value);
    return i > 0 && i < DIST.length ? metres(i) : null;
}

// Settings are evaluated on every tick so disabling alerts tears down both
// subscriptions. Unknown values never enable an additional source.
function mode(value) { return value === 'on' ? 'combined' : value; }
function sources(mode) {
    const gps = mode === 'speedcam' || mode === 'combined';
    const map = mode === 'map' || mode === 'combined';
    return { gps, map, enabled: mode === 'phone' || gps || map };
}

function status(mode, metric, state) {
    const active = sources(mode);
    if (!active.enabled) return 'Камеры и светофоры выключены';
    if (!metric) return 'Камеры и светофоры · нужны км/ч';
    if (!active.gps) return (active.map ? 'CarPlay и карта BMW' : 'CarPlay и дисплей BMW') + ' · база SpeedCAM выключена';
    return 'SpeedCAM · ' + (state || 'ожидание запуска');
}

class RoadAlerts {
    constructor(now) { this.now = now; this.clear(); }
    clear() { this.sample = null; this.received = false; }
    display(kind, event) {
        const m = lightDistance(event);
        // A cached getter may clear a conflicting reading but cannot renew it.
        if (kind === 'notify') {
            this.received = true;
            this.sample = m ? { m, at: this.now() } : null;
        } else if (this.sample && this.sample.m !== m) this.sample = null;
    }
    current(connected) {
        if (!connected) this.clear();
        if (!this.sample) return null;
        const age = this.now() - this.sample.at;
        if (!(age >= 0 && age < 2500)) { this.sample = null; return null; }
        return { metres: this.sample.m };
    }
    status() {
        return 'Светофор BMW · ' + (this.current(true) ? 'получен' :
            this.received ? 'нет дистанции' : 'нет уведомлений');
    }
}
module.exports = { RoadAlerts, lightDistance, mode, sources, status };
