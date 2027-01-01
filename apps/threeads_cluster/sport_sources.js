// SPDX-License-Identifier: MIT
'use strict';

const Lateral = require('./lateral');
const { BmwLimit } = require('./bmw_limit');
const Legacy = require('./legacy_assist');

// A fresh primary OFF must not be filled from an unrelated display. Direct
// modes use one selected provider for the entire top row, with no speed
// conversion or carry-over from the normal cruise panel.
function visible(v) {
    return v && (v.hands || v.wheel || v.left || v.right) ? v : null;
}

class SportSources {
    constructor(signals, now, changed) {
        this.now = now;
        this.legacy = new BmwLimit(signals, now, changed, Legacy.decode);
        this.combined = new Lateral.Monitor(signals, now);
        this.stop();
    }
    stop() {
        this.legacy.stop();
        this.combined.stop();
        this.since = null;
        this.detail = null;
    }
    // Called at panel tick and on primary display changes. Never start a
    // second subscription to the main display or mix two sets of lane lines.
    pick(mode, shared, lateral, symbol, lim, info, automatic, recording) {
        if (!mode) {
            if (this.detail) this.stop();
            return { symbol, lim };
        }
        const now = this.now(), direct = mode === 'legacy' || mode === 'dass';
        const needWheel = automatic && !(shared && shared.value);
        const needLim = !info.hasLdm;
        const split = lateral.session && lateral.session.mode === 'split' ? lateral.session : null;
        const silent = !!split && !split.steering && !split.lines;
        if (!silent || (!automatic && mode !== 'dass')) this.since = null;
        else if (this.since === null || now < this.since) this.since = now;
        const combined = this.since !== null && now - this.since >= Lateral.TTL;
        if (combined) symbol = this.combined.sync('combined');
        else if (this.combined.session) this.combined.stop();

        const fallback = !direct && (needLim || needWheel);
        this.legacy.sync(mode === 'legacy' || recording || fallback ? 'legacy' : 'off');
        const snap = this.legacy.displaySnapshot(), old = snap && snap.value;
        const other = this.combined.session;
        const oldWheel = visible(old && old.lateral), oldLim = old && old.lim;
        const wheelSource = combined ? 'combined' : lateral.summary && lateral.summary.mode;
        this.detail = { mode, wheelSource, old: !!old, oldLim: !!oldLim, oldWheel: !!oldWheel,
            primaryLdm: !!(info && info.hasLdm), primaryWheel: !!(shared && shared.value),
            split: !!(split && (split.lines || split.steering)), combined: !!(other && (other.steering || other.lines)) };
        if (mode === 'legacy') {
            this.detail.wheelSource = 'legacy';
            return { symbol: oldWheel, lim: oldLim, direct };
        }
        if (mode === 'dass') return { symbol, lim, direct };
        // A fresh but empty or invalid DASS sample is authoritative. Only
        // fall through if that notifier was unavailable or timed out.
        if (needLim && !lim && !info.dassSample) lim = oldLim;
        if (needWheel && combined && !symbol && other && !other.lines && !other.steering && oldWheel) {
            symbol = oldWheel;
            this.detail.wheelSource = 'legacy';
        }
        return { symbol, lim };
    }
}

module.exports = SportSources;
