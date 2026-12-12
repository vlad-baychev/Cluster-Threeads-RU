'use strict';
/**
 * trip.js (0.20.0) - the last drive, shown under the car picture when the engine stops (Figma 137:585).
 *
 * A drive = from "ready to drive" (VehicleCondition 8 / 10) to not ready. The distance is the speed integrated over time
 * (the car sends it a few times a second; a gap over MAX_GAP_MS counts as MAX_GAP_MS), the time is the drive's length.
 * The consumption shown is the trip computer's average, read at the end.
 *
 *   const t = new Trip();
 *   t.ready(true, now); t.speed(kmh, now) ...; t.ready(false, now);
 *   t.last   // null or { km, min }
 */
const MAX_GAP_MS = 2000;
const MIN_KM = 0.2;     // shorter: nothing to show (moved in the parking lot)

class Trip {
    constructor() { this.cur = null; this.last = null; }

    ready(on, now) {
        if (on === true && !this.cur) this.cur = { t0: now, at: now, km: 0, kmh: 0 };
        else if (on === false && this.cur) {
            const c = this.cur;
            this.speed(c.kmh, now);
            this.cur = null;
            this.last = c.km >= MIN_KM ? { km: c.km, min: Math.max(1, Math.round((now - c.t0) / 60000)) } : null;
        }
    }

    speed(kmh, now) {
        const c = this.cur;
        if (!c) return;
        const dt = Math.min(MAX_GAP_MS, Math.max(0, now - c.at));
        c.km += (c.kmh || 0) * dt / 3600000;
        c.at = now;
        c.kmh = typeof kmh === 'number' && kmh > 0 && kmh < 400 ? kmh : 0;
    }
}

module.exports = { Trip, MAX_GAP_MS, MIN_KM };
