'use strict';
/**
 * signs.js - 0.22.0: some traffic signs read by the front camera, shown for a few seconds on the cluster (the user,
 * 11.12.2026, Figma "6 · Semne de circulatie"): stop, give way, roundabout, no overtaking, pedestrian crossing; 0.22.2
 * (the user's second set): road works, speed bump, end of all restrictions, no stopping; 0.22.3: motorway entry. Not
 * permanent: the camera does not report when a no-overtaking zone ends (seen in the car), so each sign blinks for
 * BLINK_MS, stays on for HOLD_MS and goes away by itself.
 *
 * de.bmw.environmentalmodel.SignRecognitionFrontCamera . TrafficSignRecognitionFrontCamera (layout.js limitOf): a list
 * of the signs the camera sees (20 slots, empty ones 'SIGNAL_UNFILLED'), the same sign again in the next events with
 * the same timestampSec. In the data so far the camera reports them about 7-34 m ahead (1-3 s before the sign).
 *
 *   new Signs()
 *   feed(v, now)   -> the key of a sign to show now ('stop', 'give_way', ...), or null
 *   KEYS, TYPES, BLINK_MS, HOLD_MS, PERIOD_MS, AGAIN_MS
 *
 * One sign at a time. A new one replaces the one shown unless that one is more important and still showing
 * (TYPES order). The same type again within AGAIN_MS: not shown again.
 */
// the camera's names (all seen in the shared data, 11.12.2026); DS_GIVE_WAY_ROUNDABOUT = warning of a roundabout ahead
const TYPES = ['STOP_SIGN', 'GIVE_WAY', 'ROUNDABOUT_SIGN', 'DS_GIVE_WAY_ROUNDABOUT', 'NO_PASSING_SIGN', 'DS_PEDESTRIAN_CROSSING',
    'DS_ROAD_WORKS', 'DS_ONE_BUMP', 'DS_TWO_BUMP', 'GENERAL_WITHDRAWAL', 'NO_STANDING_ANYTIME', 'MOTORWAY_START_OF'];
const KEYS = { STOP_SIGN: 'stop', GIVE_WAY: 'give_way', ROUNDABOUT_SIGN: 'roundabout', DS_GIVE_WAY_ROUNDABOUT: 'roundabout', NO_PASSING_SIGN: 'no_passing',
    DS_PEDESTRIAN_CROSSING: 'pedestrian', DS_ROAD_WORKS: 'road_works', DS_ONE_BUMP: 'bump', DS_TWO_BUMP: 'bump',
    GENERAL_WITHDRAWAL: 'end_restrictions', NO_STANDING_ANYTIME: 'no_stopping', MOTORWAY_START_OF: 'motorway' };
const BLINK_MS = 3000, HOLD_MS = 5000, PERIOD_MS = 1000, AGAIN_MS = 30000, SEEN_MS = 5 * 60000;

class Signs {
    constructor() { this.cur = null; this.last = {}; this.seen = {}; }

    feed(v, now) {
        const list = v && typeof v === 'object' && Array.isArray(v.trafficSign) ? v.trafficSign : [];
        let best = -1;
        list.forEach((s) => {
            if (!s || typeof s !== 'object') return;
            const i = TYPES.indexOf(String(s.type));
            if (i < 0) return;
            const id = s.type + '|' + s.timestampSec + '|' + s.timestamp;
            if (this.seen[id]) return;
            this.seen[id] = now;
            if (this.last[s.type] !== undefined && now - this.last[s.type] < AGAIN_MS) return;
            if (best < 0 || i < best) best = i;
        });
        Object.keys(this.seen).forEach((k) => { if (now - this.seen[k] > SEEN_MS) delete this.seen[k]; });
        if (best < 0) return null;
        const c = this.cur;
        if (c && now - c.t0 < BLINK_MS + HOLD_MS && TYPES.indexOf(c.type) < best) return null;
        const type = TYPES[best];
        this.cur = { type: type, t0: now };
        this.last[type] = now;
        return KEYS[type];
    }
}

/** Whether a sign shown at t0 is lit at now: true / false while it blinks or holds, null once it is over. */
function litAt(t0, now) {
    const e = now - t0;
    if (e < 0 || e >= BLINK_MS + HOLD_MS) return null;
    return e >= BLINK_MS || (e % PERIOD_MS) < PERIOD_MS / 2;
}

module.exports = { Signs, litAt, KEYS, TYPES, BLINK_MS, HOLD_MS, PERIOD_MS, AGAIN_MS };
