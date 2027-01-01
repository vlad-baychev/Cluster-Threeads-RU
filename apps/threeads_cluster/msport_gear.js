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

// G05 DataPowerTrain2 is a separate notification group. Its numbers are
// different from statusActualGearDrive: 8 means _4 here, G6 above.
function selection(v) {
    if (matches(v, 1, 'N')) return 'N';
    if (matches(v, 2, 'R')) return 'R';
    if (matches(v, 3, 'P')) return 'P';
    for (let n = 1; n <= 8; n++) if (matches(v, n + 4, '_' + n)) return 'D' + n;
    return null;
}

function close(p) {
    if (p && p.shutdown) Promise.resolve().then(() => p.shutdown()).catch(() => {});
}

const RETRY_MS = 2000, MAX_RETRY_MS = 60000;
function retry(x, now) {
    x.next = now + x.delay;
    x.delay = Math.min(MAX_RETRY_MS, 2 * x.delay);
}

/** Both G05 fields are notify-only. One proxy, one freshness clock per
 * notifier. Only an event can restore a blank indication, never a timer.
 */
function observe(signals, mono, withSelection) {
    const actual = { field: 'statusGearboxDrive' }, other = { field: 'DataPowerTrain2' };
    const fields = withSelection ? [other, actual] : [actual];
    const connection = { next: 0, delay: RETRY_MS };
    let active = null, stopped = false, shown = null, state = 'waiting';
    function reset() {
        actual.sample = other.sample = shown = null;
        state = 'waiting';
    }
    function stop() {
        stopped = true;
        reset();
        const s = active;
        active = null;
        if (s) close(s.proxy);
    }
    function fail(s) {
        if (active !== s) return;
        active = null;
        reset();
        close(s.proxy);
        retry(connection, mono());
    }
    function fresh(row, now) {
        return row && now >= row.at && now - row.at < TTL_MS;
    }
    function receive(field, data) {
        const now = mono();
        if (!Number.isFinite(now)) return reset();
        const raw = field === other && data && data.statusGearSelectionDrive;
        const value = field === actual ? decode(data) : selection(raw);
        const row = { value, at: now, np: matches(raw, 4, 'NP') };
        field.sample = row;
        const peer = (field === actual ? other : actual).sample;
        shown = null;
        state = 'invalid';
        if (fresh(peer, now)) {
            const conflict = (value && peer.value && value !== peer.value) ||
                ((row.np || peer.np) && /^[DR]/.test(value || peer.value || ''));
            if (conflict) {
                peer.confirmed = false;
                state = 'conflict';
                return;
            }
        }
        // Never promote a previously contradicted value on a bad packet.
        // An unavailable channel may not suppress a valid independent one.
        if (value) shown = row;
        else if (fresh(peer, now) && peer.value && peer.confirmed) shown = peer;
        if (shown) {
            shown.confirmed = true;
            state = shown === actual.sample ? 'actual' : 'selection';
        }
    }
    async function listen(s, field) {
        const token = field.token = {};
        try {
            // A synchronous error on the first field must not close the
            // proxy before the other listener has claimed its token.
            await Promise.resolve();
            if (active !== s || field.token !== token) return;
            await signals.on(s.proxy, field.field, data => {
                if (active !== s || field.token !== token) return;
                // Some MGUs deliver events before any availability callback.
                // An explicit disconnect still blocks every notifier.
                if (withSelection && s.ready && s.available === undefined) s.available = true;
                if (s.available) receive(field, data);
            });
            if (active !== s || field.token !== token) return;
            field.delay = connection.delay = RETRY_MS;
        } catch (e) {
            if (active !== s || field.token !== token) return;
            field.token = null;
            if (shown && shown === field.sample) reset();
            field.sample = null;
            retry(field, mono());
            if (!fields.some(f => f.token)) fail(s);
        }
    }
    async function connect() {
        const s = active = { available: undefined, ready: false };
        try {
            const p = await signals.proxy(IFACE, '1');
            if (active !== s) return close(p);
            s.proxy = p;
            await signals.onAvailable(p, yes => {
                if (active !== s) return;
                s.available = yes === true;
                if (!s.available) reset();
            });
            if (active !== s) return;
            s.ready = true;
            fields.forEach(f => { f.delay = RETRY_MS; listen(s, f); });
        } catch (e) { fail(s); }
    }
    function status() {
        if (!active || !active.available) return 'down';
        if (shown && !fresh(shown, mono())) {
            reset();
            state = 'stale';
        }
        return state;
    }
    function current() {
        if (stopped) return null;
        const now = mono();
        if (!active) {
            if (now >= connection.next) connect();
            return null;
        }
        // Retry only failed fields while the other subscription stays live.
        if (active.ready) fields.forEach(f => {
            if (!f.token && now >= f.next) listen(active, f);
        });
        status();
        return shown && shown.value;
    }
    connect();
    return { current, status, reset, stop };
}

module.exports = { observe, decode, TTL_MS };
