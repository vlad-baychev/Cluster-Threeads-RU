// SPDX-License-Identifier: MIT
'use strict';

const Lateral = require('./lateral');
const { BmwLimit } = require('./bmw_limit');
const Legacy = require('./legacy_assist');

// A fresh primary OFF must not be filled from an unrelated display. Direct
// DASS and legacy modes never carry over a speed from the regular cruise panel.
function visible(v) {
    return v && (v.hands || v.wheel || v.left || v.right) ? v : null;
}
function state(s) {
    if (!s || (!s.steering && !s.lines)) return 'missing';
    const w = s.steering && s.steering.value, l = s.lines && s.lines.value;
    if ((s.steering && !w) || (s.lines && !l)) return 'invalid';
    return Lateral.sampleState(w && (w.hands || w.wheel) ? w : l || w);
}
function alert(v) {
    return v && (v.hands || v.wheel === 'amber' || v.wheel === 'red');
}
function legacySample(event) {
    const value = Legacy.decode(event);
    value.hudRaw = Legacy.hudCode(event, value);
    value.invalid = !value.lateral && !!event && event.trafficJamAssist !== undefined;
    return value;
}

class SportSources {
    constructor(signals, now, changed, trace) {
        this.now = now;
        this.legacy = new BmwLimit(signals, now, changed, event => {
            const row = legacySample(event);
            if (trace) trace.legacy(event, row);
            return row;
        }, () => true);
        this.combined = new Lateral.Monitor(signals, now);
        this.lsa = new Lateral.Monitor(signals, now);
        this.stop();
    }
    stop() {
        this.legacy.stop();
        this.combined.stop();
        this.lsa.stop();
        this.since = null;
        this.detail = null;
    }
    /** Describe the active override on the app screen. The default monitor owns all other modes. */
    status(ru) {
        const d = this.detail;
        if (!d) return '';
        if (d.mode === 'lsa') {
            const s = d.nativeWarning ? 'warning' : d.lsaConflict ? 'conflict' : d.lsaState;
            const words = ru ? { warning: 'предупреждение BMW', conflict: 'сигналы расходятся', missing: 'нет данных',
                invalid: 'ошибка данных', off: 'выкл.', standby: 'ожидание', lane: 'по полосе', object: 'за объектом',
                unhandled: 'особый режим', stale: 'нет обновлений', down: 'нет связи' } : {};
            return (ru ? 'Руль LSA · ' : 'Wheel LSA · ') + (words[s] || s);
        }
        if (d.wheelSource === 'legacy') {
            const words = ru ? { missing: 'нет данных', invalid: 'ошибка данных', off: 'выкл.', hands: 'руки на руль',
                lines: 'разметка', wheel: 'есть сигнал' } : {};
            return (ru ? 'Руль BMW 1 · ' : 'Wheel BMW 1 · ') + (words[d.legacyState] || d.legacyState);
        }
        return d.wheelSource === 'combined' ? this.combined.status(ru) : '';
    }
    // Called at panel tick and on primary display changes. Never start a
    // second subscription to the main display or mix two sets of lane lines.
    pick(mode, shared, lateral, symbol, lim, info, automatic, recording) {
        if (!mode) {
            if (this.detail && (this.detail.mode || !recording)) this.stop();
            // The diagnostic mode must never route this sample to the display.
            this.legacy.sync(info && info.diagnose ? 'legacy' : 'off');
            if (recording) {
                this.lsa.sync('lsa');
                const session = lateral.session;
                this.detail = { mode: null, lsaState: this.lsa.lsaState,
                    primaryState: Lateral.sampleState(shared && shared.value),
                    wheelSource: lateral.summary && lateral.summary.mode,
                    splitState: state(session && session.mode === 'split' && session),
                    combinedState: state(session && session.mode === 'combined' && session) };
            }
            return { symbol, lim };
        }
        // A diagnostic sample taken before manual selection cannot enable the wheel.
        if (mode === 'lsa' && this.detail && this.detail.mode !== mode) this.lsa.stop();
        const lsa = this.lsa.sync(mode === 'lsa' || recording ? 'lsa' : 'off');
        const now = this.now(), direct = mode === 'legacy' || mode === 'dass';
        const needWheel = automatic && !(shared && shared.value);
        const needLim = !info.hasLdm;
        const split = lateral.session && lateral.session.mode === 'split' ? lateral.session : null;
        // Lane notifications can continue indefinitely without the separate
        // steering notifier. A valid lane packet cannot answer a wheel query.
        const silent = !!split && !split.steering && (!split.lines || !!split.lines.value);
        if (!silent || (!needWheel && mode !== 'dass')) this.since = null;
        else if (this.since === null || now < this.since) this.since = now;
        const combined = this.since !== null && now - this.since >= Lateral.TTL;
        let wheelSource = lateral.summary && lateral.summary.mode;
        if (combined) {
            const candidate = this.combined.sync('combined');
            // Keep the entire split indication while waiting. A combined
            // wheel replaces it as a unit, never borrowing the split lines.
            if (!split.lines || (candidate && candidate.wheel)) {
                symbol = candidate;
                wheelSource = 'combined';
            }
        }
        else if (this.combined.session) this.combined.stop();

        const fallback = !direct && (needLim || needWheel);
        this.legacy.sync(mode === 'legacy' || recording || fallback ? 'legacy' : 'off');
        const snap = this.legacy.displaySnapshot(), old = snap && snap.value;
        const other = this.combined.session;
        const oldWheel = visible(old && old.lateral), oldLim = old && old.lim;
        this.detail = { mode, wheelSource, old: !!old, oldLim: !!oldLim, oldWheel: !!oldWheel,
            primaryLdm: !!(info && info.hasLdm), primaryWheel: !!(shared && shared.value),
            primaryState: Lateral.sampleState(shared && shared.value), splitState: state(split),
            legacyState: old && old.invalid ? 'invalid' : Lateral.sampleState(old && old.lateral),
            combinedState: state(other || (lateral.session && lateral.session.mode === 'combined' && lateral.session)),
            lsaState: this.lsa.lsaState, lsaConflict: false,
            split: !!(split && (split.lines || split.steering)), combined: !!(other && (other.steering || other.lines)) };
        if (mode === 'legacy') {
            this.detail.wheelSource = 'legacy';
            return { symbol: oldWheel, lim: oldLim, direct };
        }
        if (mode === 'dass') return { symbol, lim, direct };
        // A fresh but empty or invalid DASS sample is authoritative. Only
        // fall through if that notifier was unavailable or timed out.
        if (needLim && !lim && !info.dassSample) lim = oldLim;
        const useLegacy = needWheel && combined && !split.lines && other && !other.lines && !other.steering;
        if (useLegacy && !symbol && oldWheel) {
            symbol = oldWheel;
            this.detail.wheelSource = 'legacy';
        }
        if (mode === 'lsa') {
            // The PAD state is not a request for lane markings. A fresh BMW
            // display warning always wins. Explicit OFF, bad data and opposing
            // wheel colours prevent a positive indication from PAD.
            const primary = shared && shared.value;
            const dass = (split && split.steering) || (other && other.steering);
            const legacy = !primary && !dass && old && (old.lateral || old.invalid);
            const native = primary || (dass && dass.value) || legacy;
            const malformed = this.detail.splitState === 'invalid' || this.detail.combinedState === 'invalid';
            const sample = this.lsa.session.sample;
            // After a conflict, losing the competing source is insufficient.
            // Require a new PAD measurement before restoring the wheel.
            if (lsa && (malformed || (native && native.wheel !== lsa.wheel))) sample.blocked = true;
            this.detail.lsaConflict = !!(lsa && sample.blocked);
            if (alert(legacy)) {
                symbol = legacy;
                this.detail.wheelSource = 'legacy';
            }
            this.detail.nativeWarning = !!alert(symbol);
            if (!this.detail.nativeWarning) {
                symbol = this.detail.lsaConflict ? null : lsa;
                this.detail.wheelSource = symbol ? 'lsa' : null;
            }
        }
        return { symbol, lim };
    }
}

module.exports = SportSources;
