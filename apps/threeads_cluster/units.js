'use strict';
/**
 * units.js - the units the theme shows (0.12.0, setting "Units"). The car sends metric values (km/h, km, deg C,
 * l/100 km, bar); here they are converted for the display only. No signal for the car's own unit setting is known
 * yet, so it is a setting: metric (default), UK (mph, miles, deg C, mpg UK, psi) or US (mph, miles, deg F, mpg US, psi).
 * The camera's speed limit is the number on the sign, already in the country's unit: it is not converted.
 *
 * Node 8.
 */
const MI = 1.609344;          // km in a mile
const PSI = 14.5037738;       // psi in a bar
const UNITS = {
    metric: { id: 'metric', speed: 'km/h', dist: 'km', near: 'm', temp: 'C', cons: 'l', consLabel: 'l/100 km average', press: 'bar', gal: null },
    uk: { id: 'uk', speed: 'mph', dist: 'mi', near: 'yd', temp: 'C', cons: 'mpg', consLabel: 'mpg average', press: 'psi', gal: 4.54609 },
    us: { id: 'us', speed: 'mph', dist: 'mi', near: 'ft', temp: 'F', cons: 'mpg', consLabel: 'mpg average', press: 'psi', gal: 3.785411784 },
};
const IDS = Object.keys(UNITS);

const PRESS = ['bar', 'psi', 'kpa'];
/**
 * The units for a setting value; metric for anything unknown. 0.22.5: `press` (setting "Tyre pressure unit": 'bar',
 * 'psi' or 'kpa'; 'auto' / anything else = the one of the units) changes the pressure alone (a user's request, 11.12.2026).
 */
function of(id, press) {
    const u = UNITS[id] || UNITS.metric;
    return PRESS.indexOf(press) >= 0 && press !== u.press ? Object.assign({}, u, { press: press }) : u;
}

const num = (x) => typeof x === 'number' && isFinite(x);
/** km/h -> the unit's speed (null stays null). */
function speed(kmh, u) { return !num(kmh) ? kmh : u.speed === 'mph' ? kmh / MI : kmh; }
/** km -> the unit's distance. */
function dist(km, u) { return !num(km) ? km : u.dist === 'mi' ? km / MI : km; }
/** deg C -> the unit's temperature. */
function temp(c, u) { return !num(c) ? c : u.temp === 'F' ? c * 9 / 5 + 32 : c; }
/** l/100 km -> l/100 km or mpg (0 / unknown = null). */
function cons(l100, u) {
    if (!num(l100)) return l100;
    if (!u.gal) return l100;
    return l100 > 0 ? 100 * u.gal / MI / l100 : null;
}
/** bar -> the unit's pressure. */
function press(bar, u) { return !num(bar) ? bar : u.press === 'psi' ? bar * PSI : u.press === 'kpa' ? bar * 100 : bar; }
/** Instant consumption ({ n, u: 'l/100' | 'l/h' }, layout.instCons) in the unit: mpg when moving, gal/h when standing. */
function inst(c, u) {
    if (!c || !u.gal) return c;
    if (c.u === 'l/h') return { n: c.n / u.gal, u: 'gal/h' };
    const m = cons(c.n, u);
    return m == null ? null : { n: Math.min(m, 999), u: 'mpg' };
}
/** Pressure text: "2.4" (bar, one decimal), "35" (psi, whole) or "240" (kPa, whole). */
function pressText(bar, u) {
    if (!num(bar)) return '--';
    const p = press(bar, u);
    return u.press === 'psi' || u.press === 'kpa' ? String(Math.round(p)) : (Math.round(p * 10) / 10).toFixed(1);
}
/** Metres to go: "650 m" / "8.4 km" / "18 km", or "500 ft" / "0.4 mi" / "12 mi" (yards in the UK). */
function fmtDist(m, u) {
    if (m == null || !(m >= 0)) return '';
    if (u.dist !== 'mi') {
        if (m < 1000) return Math.round(m / 10) * 10 + ' m';
        if (m < 10000) return (Math.round(m / 100) / 10).toFixed(1) + ' km';
        return Math.round(m / 1000) + ' km';
    }
    const mi = m / 1000 / MI;
    if (mi < 0.1) {
        const n = u.near === 'yd' ? m / 0.9144 : m / 0.3048;
        return Math.round(n / 10) * 10 + ' ' + u.near;
    }
    if (mi < 10) return (Math.round(mi * 10) / 10).toFixed(1) + ' mi';
    return Math.round(mi) + ' mi';
}

/** A copy of the variant with the unit labels ("km/h" under the speed, " °C" after the outside temperature). */
function labels(v, u) {
    if (u.id === 'metric') return v;
    const out = Object.assign({}, v);
    if (v.gauges) {
        out.gauges = {};
        Object.keys(v.gauges).forEach((k) => {
            const g = v.gauges[k];
            out.gauges[k] = g && g.label && g.label.text === 'km/h' ? Object.assign({}, g, { label: Object.assign({}, g.label, { text: u.speed }) }) : g;
        });
    }
    if (v.temps && v.temps.ext && v.temps.ext.unit && u.temp === 'F') {
        out.temps = Object.assign({}, v.temps, { ext: Object.assign({}, v.temps.ext, { unit: v.temps.ext.unit.replace('C', 'F') }) });
    }
    return out;
}

module.exports = { UNITS, IDS, of, speed, dist, temp, cons, press, inst, pressText, fmtDist, labels };
