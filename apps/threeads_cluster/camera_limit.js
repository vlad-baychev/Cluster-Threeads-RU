'use strict';

/**
 * Brief front-camera observations only. BMW's current, map-fused limit is a
 * different signal. Do not retain, infer, convert or extrapolate restrictions.
 */
const HOLD_MS = 8000;
const END = ['WITHDRAWAL_SPEED_LIMIT_3_DIGITS', 'GENERAL_WITHDRAWAL',
    'SPEED_LIMIT_END', 'END_OF_ALL_RESTRICTIONS'];
const empty = (x) => x == null || x === 'NONE' || x === 'SIGNAL_UNFILLED';

function plain(s) {
    return Number.isInteger(s.value) && s.value >= 20 && s.value <= 150 &&
        empty(s.firstSupplementalType) && empty(s.secondSupplementalType) &&
        (empty(s.additionalInfo) || s.additionalInfo === 'NO_ADDITIONAL_RESTRICTION');
}

class CameraLimit {
    constructor() {
        this.last = -1;
        this.hide();
    }
    hide() {
        this.value = null;
        this.since = 0;
    }
    read(now) {
        if (!Number.isFinite(now) || now < this.since || now - this.since >= HOLD_MS) this.hide();
        return this.value;
    }
    // A broadcast repeats old signs. Never extend the display on a replay.
    // Same-second conflicting readings (including a cancellation) fail closed.
    feed(v, now) {
        if (!v || !Array.isArray(v.trafficSign) || !Number.isFinite(now)) {
            this.hide();
            return null;
        }
        let newest = -1, candidate = null, invalid = false;
        for (const s of v.trafficSign) {
            if (!s || typeof s.type !== 'string') continue;
            const cancels = END.indexOf(s.type) !== -1 ||
                /^(?:WITHDRAWAL_SPEED_LIMIT|END_OF_SPEED_LIMIT|CANCEL_SPEED_LIMIT)(?:_|$)/.test(s.type);
            if (!cancels && s.type !== 'SPEED_LIMIT') continue;
            const stamp = s.timestampSec;
            if (!Number.isInteger(stamp) || stamp < 0 || stamp >= 4294967295) {
                invalid = true;
                continue;
            }
            if (stamp < this.last || stamp < newest) continue;
            const n = cancels || !plain(s) ? null : s.value;
            if (stamp > newest) {
                newest = stamp;
                candidate = n;
            } else if (candidate !== n) candidate = null;
        }
        const rec = v.trafficSignRecognition;
        if (invalid || !rec || rec.speedLimitUnit !== 'KM_H') {
            this.last = Math.max(this.last, newest);
            this.hide();
        } else if (newest > this.last) {
            this.last = newest;
            this.since = now;
            this.value = candidate;
        } else if (newest === this.last && newest !== -1 && candidate !== this.value) {
            this.hide();
        }
        return this.read(now);
    }
}
module.exports = { CameraLimit, HOLD_MS };

