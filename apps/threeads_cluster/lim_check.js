// SPDX-License-Identifier: MIT
'use strict';

// No input here is a measured road speed or a traffic sign. Keep observations
// in RAM, separately for each publisher and for each DASS unit flag.
const sources = {
    bmw: ['BMW 2', 'setSpeedScale'],
    dass: ['DASS', 'dassLimScale'],
    hud: ['BMW 1', 'hudLimScale']
};
const active = s => s === 'active' || s === 'standby';
const TTL = 15 * 60 * 1000;
const possible = n => Number.isInteger(n) && n >= 30 && n <= 260;
function candidate(raw) {
    if (!Number.isInteger(raw)) return null;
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
        this.bmw = this.dass = this.hud = null;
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
        const previous = h.last;
        h.last = now;
        if (h.b === c.number) return;
        h.a = h.b;
        // A setting held for an entire trip was still seen just before the change.
        h.stamp = previous;
        h.b = c.number;
        h.at = now;
    }
    observe(primary, request, fallback, hud) {
        if (hud && hud.lim && hud.lim.mode === 'LIM' && hud.lim.state === 'active') this.add('hud', hud, hud.hudRaw, '');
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
        const mode = this.settings.get('msportBar');
        const keys = mode === 'dass' ? ['dass'] : mode === 'legacy' ? ['hud'] : ['bmw', 'dass', 'hud'];
        let info, last = -Infinity;
        for (const key of keys) {
            const h = this[key];
            if (!h || now < h.last || now - h.last >= TTL) continue;
            const [name, setting] = sources[key], selected = this.settings.get(setting);
            if (selected === h.scale || !h.a || now - h.stamp >= TTL) {
                if (h.last > last) {
                    last = h.last;
                    const reason = selected === h.scale ? 'масштаб подтверждён' :
                        'для сверки нужны два разных значения. Получено одно.';
                    info = 'LIM · ' + name + ' · ' + reason;
                }
                continue;
            }
            const pair = h.a + ' и ' + h.b;
            const token = [name, mode, selected, h.scale, pair, h.at].join('/');
            const ready = this.parked();
            return { info: ready ? 'Штатный LIM был ' + pair + ' км/ч? Подтвердите только при совпадении.' :
                'LIM · сверка на стоянке', label: 'LIM ' + name + ' · ' + pair, token, ready,
                confirm: () => {
                    const live = this.choice();
                    if (this[key] !== h || !live.ready || live.token !== token) return false;
                    this.settings.set(setting, h.scale, 'user');
                    return true;
                } };
        }
        return { info: info || 'LIM · нет данных для сверки скорости' };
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

// Use only the chosen live BMW 1 sample, not the last diagnostic code.
// Even a confirmed scale is only valid on the same active HUD source.
function hudSpeed(view, hud, preset, metric) {
    if (!metric || !view || view.mode !== 'LIM' || view.state !== 'active' || view.speed != null ||
        !hud || !hud.lim || hud.lim.mode !== 'LIM' || hud.lim.state !== 'active') return false;
    const c = candidate(hud.hudRaw);
    if (!c || c.scale !== preset) return false;
    Object.assign(view, { speed: c.number, speedTone: 'green', speedSource: 'hud' });
    return true;
}

module.exports = { Check, fallbackSpeed, hudSpeed };
