'use strict';

// G05 ChassisTypes.StandStillFunctionWrapper. This optional field is notifier-only.
const IFACE = 'de.bmw.chassis.VehicleStabilizationManagement';
const TTL_MS = 2000;
function matches(v, n, name) { return v === n || v === String(n) || v === name; }

/** No inference from speed, gear, switch LEDs or hill-start assist. */
function decode(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
    const a = v.statusAutoH;
    const auto = matches(a, 2, 'AUTOH_AKTIVIERT_UND_HAELT_FAHRZEUG') ? 'holding' :
        matches(a, 1, 'AUTOH_AKTIVIERT_UND_HAELT_FAHRZEUG_NICHT') ? 'ready' : null;
    const parking = matches(v.statusParkingBrake, 1, 'PARKBREMSE_MECHANISCH_FESTGESTELLT');
    return auto || parking ? { auto, parking } : null;
}

/** One listener per theme lifetime. Retain only the display state and its monotonic timestamp. */
function observe(signals, mono) {
    let proxy = null, stopped = false, available = false, value = null, at = 0;
    function reset() { value = null; }
    function close() {
        const p = proxy;
        proxy = null;
        if (p && p.shutdown) Promise.resolve().then(() => p.shutdown()).catch(() => {});
    }
    function stop() { stopped = true; reset(); close(); }
    async function subscribe() {
        proxy = await signals.proxy(IFACE, '1');
        if (stopped) return close();
        await signals.onAvailable(proxy, (yes) => {
            if (stopped) return;
            available = yes === true;
            if (!available) reset();
        });
        if (stopped) return;
        await signals.on(proxy, 'StandStillFunction', (v) => {
            if (stopped || !available) return;
            value = decode(v);
            at = mono();
        });
    }
    subscribe().catch(stop);
    return {
        current() {
            if (!value) return null;
            const age = mono() - at;
            if (!Number.isFinite(age) || age < 0 || age >= TTL_MS) reset();
            return value;
        },
        reset, stop,
    };
}
module.exports = { observe, decode, TTL_MS };
