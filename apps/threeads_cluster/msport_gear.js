// SPDX-License-Identifier: MIT
'use strict';

const IFACE = 'de.bmw.infrastructure.VehicleInformation';
const TTL_MS = 2000;
const matches = (v, n, name) => v === n || v === String(n) || v === name;

/** Match both actual fields of a single BMW StatusGearboxDriveWrapper.
 * The target stage, shift suggestions, and RPM-based estimates are not evidence.
 * The G05 catalogue gives no S/M program in this notification.
 */
function decode(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
    const stage = data.statusActualStageDrive, gear = data.statusActualGearDrive;
    // The optional four-bit qualifier's default is 15. Do not assign named
    // states to its other codes (the catalogue only gives a UInt8).
    const q = data.qualifierStatusActualStageDrive;
    if (q !== undefined && !(Number.isInteger(q) && q >= 0 && q < 15) &&
            !(typeof q === 'string' && /^(?:[0-9]|1[0-4])$/.test(q))) return null;
    if (matches(gear, 2, 'N_OR_P')) {
        if (matches(stage, 1, 'P')) return 'P';
        if (matches(stage, 3, 'N')) return 'N';
    }
    if (matches(stage, 2, 'R') && matches(gear, 1, 'R')) return 'R';
    if (matches(stage, 4, 'D')) {
        for (let n = 1; n <= 8; n++) if (matches(gear, n + 2, 'G' + n)) return 'D' + n;
    }
    return null;
}

/** One notifier while M Sport runs. Only new samples can restore a cleared readout. */
function observe(signals, mono) {
    let proxy = null, available = false, stopped = false, value = null, at = 0;
    function reset() { value = null; }
    function stop() {
        stopped = true;
        reset();
        const p = proxy;
        proxy = null;
        if (p && p.shutdown) Promise.resolve().then(() => p.shutdown()).catch(() => {});
    }
    function current() {
        if (value === null) return null;
        const now = mono();
        if (!Number.isFinite(now) || now < at || now - at >= TTL_MS) reset();
        return value;
    }
    async function subscribe() {
        proxy = await signals.proxy(IFACE, '1');
        if (stopped) return stop();
        await signals.onAvailable(proxy, (yes) => {
            available = !stopped && yes === true;
            if (!available) reset();
        });
        if (stopped) return;
        await signals.on(proxy, 'statusGearboxDrive', (v) => {
            if (!available || stopped) return;
            at = mono();
            value = Number.isFinite(at) ? decode(v) : null;
        });
    }
    subscribe().catch(stop);
    return { current, reset, stop };
}

module.exports = { observe, decode, TTL_MS };
