'use strict';

const Drive = require('./drive');
const Extra = require('./extra');
const { STALE_MS } = require('./bmw_limit');

// Only whole km/h with explicit units and a scale verified on this car.
function setting(v, scale) {
    if (!v.speedMetric || !v.speedTone || !Number.isInteger(v.speedRaw)) return null;
    const k = scale === 'whole' ? 1 : scale === 'tenths' ? 10 : 0;
    const n = k && v.speedRaw / k;
    return Number.isInteger(n) && n >= 30 && n <= 260 ? n : null;
}

function cycle(mode, panel) {
    const order = panel ? [0, 1, 2, 4, 3] : [0, 1, 2, 3];
    return order[(order.indexOf(mode) + 1) % order.length];
}

/** Counts live in memory only. They are never appended to the navigation wire format. */
class Cockpit {
    constructor(signals, now) {
        this.now = now;
        this.extra = new Extra.Monitor(signals, now);
        this.counts = {};
        this.speedRaw = null;
        this.stop();
    }
    stop() {
        this.enabled = false;
        this.value = null;
        this.extra.stop();
    }
    enable(mode, metric) {
        if (mode !== 'report' && mode !== 'panel') {
            if (this.enabled) this.stop();
            return false;
        }
        if (!this.enabled) {
            this.counts = { packets: 0, rpm: 0, oil: 0 };
            this.speedRaw = null;
            this.enabled = true;
        }
        if (metric !== this.metric) this.value = null;
        this.metric = metric;
        this.mode = mode;
        return true;
    }
    engine(key, value) {
        if (this.enabled && Number.isFinite(value)) this.counts[key]++;
    }
    read(data) {
        if (!this.enabled) return;
        const v = Drive.decode(data, this.metric);
        this.at = this.now();
        this.counts.packets++;
        for (const key of Object.keys(v.seen)) {
            if (v.seen[key]) this.counts[key] = (this.counts[key] || 0) + 1;
        }
        if (v.speedRaw !== null) this.speedRaw = v.speedRaw;
        this.value = v;
    }
    report() {
        return { enabled: this.enabled, counts: Object.assign({}, this.counts), speedRaw: this.speedRaw };
    }
    view(connected, scale, lateral) {
        if (!this.enabled) return null;
        const age = this.now() - this.at;
        if (!connected || !Number.isFinite(age) || age < 0 || age >= STALE_MS) this.value = null;
        const extra = this.extra.sync(true);
        Object.assign(this.counts, extra.counts);
        if (this.mode !== 'panel') return null;
        const v = this.value || {};
        const alert = lateral && (lateral.hands || lateral.wheel === 'amber' || lateral.wheel === 'red');
        const sides = extra.sides || {};
        return {
            mode: v.mode, state: v.state, bars: v.bars, target: v.target,
            speed: setting(v, scale), speedTone: v.speedTone,
            arrowLeft: alert || sides.left ? null : v.arrowLeft,
            arrowRight: alert || sides.right ? null : v.arrowRight,
            left: !!sides.left, right: !!sides.right, hands: !!(lateral && lateral.hands),
            noPassing: !!v.noPassing, next: v.next,
            nearLeft: !!(extra.traffic && extra.traffic.left), nearRight: !!(extra.traffic && extra.traffic.right),
            belts: extra.belts, parking: extra.parking, lateral: lateral || null
        };
    }
}
module.exports = { Cockpit, setting, cycle };
