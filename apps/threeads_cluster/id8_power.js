// SPDX-License-Identifier: MIT
'use strict';

const FES = 'de.bmw.infotainment.drivingexcitement.FES';
const FIELD = 'statusActualValueTorque2';
const AGE_MS = 1000, PAIR_MS = 500, RETRY_MS = 2000;
const WATTS_PER_PS = 75 * 9.80665;
const EMPTY = Object.freeze({ nm: null, hp: null });

// Same positive crankshaft torque as kit/runtime/car.js. Retain the half
// newton-metre for the power calculation. 4095 is the G05 no-value code.
function decode(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
    const raw = data.actualValueTorqueCrankshaft;
    if (!Number.isInteger(raw) || raw < 0 || raw >= 4095) return null;
    return Math.max(0, (raw - 2047) / 2);
}

function close(p) {
    if (p && p.shutdown) Promise.resolve().then(() => p.shutdown()).catch(() => {});
}

/** ID8 Sport only. Pair an FES notification with the existing timestamped
 * CDS crankshaft sample. Neither the speed stream nor a getter refreshes them.
 * The dashboard tick owns expiry, retries and suspension.
 */
function observe(signals, mono) {
    let active = null, next = 0, delay = RETRY_MS, stopped = false;
    function detach() {
        const s = active;
        active = null;
        if (s) close(s.proxy);
    }
    async function connect(s) {
        try {
            const p = await signals.proxy(FES, '1');
            if (s !== active) return close(p);
            s.proxy = p;
            await signals.onAvailable(p, up => {
                if (s !== active) return;
                s.up = up === true;
                if (!s.up) s.sample = null;
            });
            if (s !== active) return;
            await signals.on(p, FIELD, data => {
                // Older providers can start notifications without announcing
                // availability first. Never override an explicit disconnect.
                if (s !== active || s.up === false) return;
                const nm = decode(data), at = mono();
                s.sample = nm !== null && Number.isFinite(at) ? { nm, at } : null;
            });
            if (s === active) delay = RETRY_MS;
        } catch (e) {
            if (s !== active) return;
            detach();
            next = mono() + delay;
            delay = Math.min(60000, delay * 2);
        }
    }
    function update(enabled, rpm, rpmAt) {
        const now = mono();
        if (!enabled || stopped || !Number.isFinite(now)) {
            detach();
            return EMPTY;
        }
        if (!active && now >= next) {
            active = {};
            connect(active);
        }
        const t = active && active.sample;
        if (!t) return EMPTY;
        if (now < t.at || now - t.at >= AGE_MS) {
            active.sample = null;
            return EMPTY;
        }
        // Mechanical power in metric hp (PS), calculated from measured
        // torque and angular velocity. Do not mix samples across a long gap.
        const pair = Number.isFinite(rpm) && rpm >= 0 && rpm < 65535 / 4 &&
            Number.isFinite(rpmAt) && now >= rpmAt && now - rpmAt < AGE_MS &&
            Math.abs(rpmAt - t.at) <= PAIR_MS;
        const hp = pair ? Math.round(t.nm * rpm * 2 * Math.PI / (60 * WATTS_PER_PS)) : null;
        return { nm: Math.round(t.nm), hp };
    }
    function stop() { stopped = true; detach(); }
    return { update, stop };
}

module.exports = { observe, decode };
