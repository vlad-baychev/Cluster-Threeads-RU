// SPDX-License-Identifier: MIT
'use strict';

// No input here is a measured road speed or a traffic sign. Keep observations
// in RAM, separately for the two publishers and for each DASS unit flag.
const active = s => s === 'active' || s === 'standby';
const TTL = 15 * 60 * 1000;
const possible = n => Number.isInteger(n) && n >= 30 && n <= 260;
function candidate(raw) {
    if (possible(raw)) return { scale: 'whole', number: raw };
    if (possible(raw / 10)) return { scale: 'tenths', number: raw / 10 };
    return null;
}

/** Only an explicit confirmation of both remembered settings in km/h
 * selects a scale. Never send these readings to the renderer or the QR. */
class Check {
    constructor(now, settings, parked) {
        this.now = now;
        this.settings = settings;
        this.parked = parked;
        this.clear();
    }
    clear() {
        this.bmw = this.dass = null;
    }
    add(key, sample, raw, unit) {
        const c = candidate(raw);
        if (!c) return;
        const now = this.now(), scale = c.scale + unit;
        let h = this[key];
        if (!h || h.scale !== scale || now < h.last || now - h.last >= TTL) {
            h = this[key] = { scale, a: null, b: null, stamp: 0 };
        }
        if (h.sample === sample) return;
        h.sample = sample;
        h.last = now;
        if (h.b === c.number) return;
        h.a = h.b;
        h.stamp = h.at;
        h.b = c.number;
        h.at = now;
    }
    observe(primary, request, fallback) {
        if (primary && primary.mode === 'LIM' && active(primary.state) && primary.speedMetric) {
            this.add('bmw', primary, primary.speedRaw, '');
        }
        if (request && fallback && fallback.mode === 'LIM' && active(fallback.state) &&
            (request.unit === 1 || request.unit === 0)) this.add('dass', request, request.raw, request.unit);
    }
    // A changed pair, source, setting or vehicle motion invalidates the
    // confirmation displayed on a previous frame. Only save the scale.
    choice() {
        const now = this.now();
        const keys = this.settings.get('msportBar') === 'dass' ? ['dass'] : ['bmw', 'dass'];
        let info = 'LIM · нет данных для сверки скорости';
        for (const key of keys) {
            const h = this[key];
            if (!h || now < h.last || now - h.last >= TTL) continue;
            const setting = key === 'bmw' ? 'setSpeedScale' : 'dassLimScale';
            const name = key === 'bmw' ? 'BMW' : 'DASS';
            if (this.settings.get(setting) !== 'off') {
                info = 'LIM · масштаб ' + name + ' выбран';
                continue;
            }
            if (!h.a || now - h.stamp >= TTL) {
                info = 'LIM · для сверки нужны две разные скорости';
                continue;
            }
            const pair = h.a + ' и ' + h.b;
            const token = [name, h.scale, pair, h.at].join('/');
            const ready = this.parked();
            return { info: ready ? 'Штатный LIM был ' + pair + ' км/ч? Подтвердите только при совпадении.' :
                'LIM · сверка на стоянке', label: 'LIM ' + name + ' · ' + pair, token, ready,
                confirm: () => {
                    const live = this.choice();
                    if (!live.ready || live.token !== token) return false;
                    this.settings.set(setting, h.scale, 'user');
                    return true;
                } };
        }
        return { info };
    }
}

// Replace the complete badge only with an independently valid indication.
// Explicit OFF, other modes, warnings, different states and legacy never qualify.
function fallbackSpeed(view, fallback, direct, source, monitor, preset, metric) {
    if (!view || view.mode !== 'LIM' || view.speed != null || !active(view.state) ||
        !fallback || fallback.mode !== 'LIM' || view.state !== fallback.state || source === 'legacy') return false;
    if (direct && source !== 'dass') return false;
    const n = monitor.selected(fallback, preset, metric);
    if (!possible(n)) return false;
    Object.assign(view, { mode: fallback.mode, state: fallback.state, speed: n,
        speedTone: fallback.state === 'active' ? 'green' : 'grey', speedSource: 'dass' });
    return true;
}

module.exports = { Check, fallbackSpeed };
