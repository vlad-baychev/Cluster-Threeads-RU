'use strict';

// Independent sources. Never mix the camera, an upcoming restriction, cruise
// settings or a navigation app's map with the current BMW indication.
const sources = {
    legacy: ['de.bmw.infotainment.displaydataserver.DisplayDataServer', 'functionalLibraryData'],
    dass: ['de.bmw.dass.TrafficSignRecognition', 'TrafficSignRecognition'],
    sli: ['de.bmw.infotainment.displaydata.DisplayDataServer2', 'functionalLibraryData'],
};
const STALE_MS = 3000;
const POLL_MS = 1500;
const READ_MS = 1000;
const MAX_RETRY_MS = 60000;
const eq = (v, code, name) => v === code || v === name;
const fresh = (s, now) => Number.isFinite(s.when) && now >= s.when && now - s.when < STALE_MS;

function decode(mode, event) {
    if (!event || typeof event !== 'object') return null;
    if (mode === 'dass') {
        // DASS broadcasts bytes. 29 is reserved in the related FASuS
        // class table. A supplemental sign needs context this badge lacks.
        const k = event.presentClassLimitSpeed;
        if (event.unitOfMeasurementSpeedLimit !== 0 || event.presentWithdrawalLimitSpeed !== 1 ||
            event.displaySupplementalSign !== 0 || !Number.isInteger(k) || k < 1 || k === 29 || k > 30) return null;
        return k * 5;
    }
    const s = event.xSpeedLimitAssist;
    if (mode !== 'sli' || !s || !eq(s.sliUnit, 1, 'SU_KMH') || !eq(s.sliSure, 1, 'SURE') ||
        !eq(s.sliSupState, 0, 'NO_DISPLAY') ||
        !(eq(s.sliShape, 1, 'CIRCLE') || eq(s.sliShape, 2, 'CIRCLE_UNIT') ||
          eq(s.sliShape, 3, 'RECTANGLE') || eq(s.sliShape, 4, 'RECTANGLE_UNIT')) ||
        !(eq(s.sliState, 1, 'ACTIVE_SPEED_LIMIT') || eq(s.sliState, 3, 'ACTIVE_SPEED_LIMIT_ANIMATED') ||
          eq(s.sliState, 4, 'ACTIVE_SPEED_LIMIT_ANIMATED_PHASE_2'))) return null;
    // The *display* enum is different, including 29 = LIMIT_145.
    const v = s.sliValue;
    if (Number.isInteger(v)) return v >= 1 && v <= 30 ? v * 5 : null;
    const m = typeof v === 'string' && /^LIMIT_([1-9][0-9]{0,2})$/.exec(v);
    return m && +m[1] <= 150 && +m[1] % 5 === 0 ? +m[1] : null;
}

function close(p) {
    if (p && p.shutdown) Promise.resolve().then(() => p.shutdown()).catch(() => {});
}

// Short, local-only hints for a parked comparison. Never retain the complete
// functionalLibraryData payload or add it to the navigation report.
function reason(mode, v) {
    if (!v) return 'data';
    if (mode === 'dass') {
        if (v.presentWithdrawalLimitSpeed === 2) return 'end';
        if (v.presentWithdrawalLimitSpeed !== 1) return 'none';
        if (v.unitOfMeasurementSpeedLimit !== 0) return 'unit';
        if (v.displaySupplementalSign !== 0) return 'extra';
        return 'code';
    }
    const s = v.xSpeedLimitAssist;
    if (!s) return 'data';
    if (eq(s.sliState, 2, 'ACTIVE_REPEAL_SIGN')) return 'end';
    if (eq(s.sliState, 0, 'NO_DISPLAY') || eq(s.sliShape, 0, 'NO_DISPLAY')) return 'none';
    if (!eq(s.sliUnit, 1, 'SU_KMH')) return 'unit';
    if (!eq(s.sliSure, 1, 'SURE')) return 'unsure';
    if (!eq(s.sliSupState, 0, 'NO_DISPLAY')) return 'extra';
    return 'code';
}
const reasons = {
    end: ['отмена', 'ended'], none: ['нет лимита', 'no limit'], unit: ['нет км/ч', 'no km/h'],
    extra: ['проверить табличку', 'check supplement'], unsure: ['нет уверенности', 'uncertain'],
    code: ['код пропущен', 'unknown code'], data: ['нет поля', 'missing field'],
};

/** Own exactly one read-only subscription, only while the panel is active. */
class BmwLimit {
    constructor(signals, now, changed, extractDisplay, allowGetter) {
        this.allowGetter = allowGetter;
        this.extractDisplay = extractDisplay;
        this.observer = 0;
        this.signals = signals;
        this.now = now;
        this.changed = changed;
        this.session = null;
    }
    stop() {
        const s = this.session;
        this.session = null;
        if (s) close(s.proxy);
    }
    async start(s) {
        const spec = sources[s.mode];
        try {
            const p = await this.signals.proxy(spec[0], '1');
            if (s !== this.session) { close(p); return; }
            s.proxy = p;
            await this.signals.onAvailable(p, (on) => {
                if (s !== this.session || s.failed) return;
                if (!on) {
                    s.pending = null;
                    s.next = 0;
                    s.value = null;
                    s.extra = null;
                    s.when = null;
                }
                s.available = !!on;
                this.changed();
            });
            if (s !== this.session) return;
            try {
                await this.signals.on(p, spec[1], (event) => {
                    if (s === this.session && !s.readOnly && s.available !== false) this.receive(s, event, 'notify');
                });
            } catch (e) {
                // Both display generations have an independent getter. Keep
                // the existing bounded poll when only the subscription failed.
                if (s.mode === 'dass' || !this.allowGetter || !this.allowGetter() ||
                    typeof p.getValue !== 'function') throw e;
                s.readOnly = true;
                s.retryAt = this.now() + s.retryDelay;
            }
            if (s !== this.session) return;
            s.ready = true;
            this.changed();
        } catch (e) {
            if (s !== this.session) return;
            s.failed = true;
            s.retryAt = this.now() + s.retryDelay;
            s.value = null;
            s.extra = null;
            s.pending = null;
            close(s.proxy);
            s.proxy = null;
            this.changed();
        }
    }
    link() {
        const s = this.session;
        if (!s) return 'off';
        if (s.failed) return 'error';
        if (s.available === false) return 'down';
        return s.ready && (s.available === true || fresh(s, this.now())) ? 'ok' : 'waiting';
    }
    receive(s, event, kind) {
        if (s.failed) return;
        s.pending = null;
        s.pollDelay = POLL_MS;
        s.events++;
        s.when = this.now();
        s.next = s.when + POLL_MS;
        // Both views of DisplayDataServer2 share the same subscription and late-read guard.
        if (s.mode !== 'dass' && this.extractDisplay) s.extra = this.extractDisplay(event, kind);
        // The first-generation display has unrelated sign codes. It only
        // supplies the caller's separate steering and limiter snapshot.
        s.value = s.mode === 'legacy' ? null : decode(s.mode, event);
        s.reason = s.value ? null : reason(s.mode, event);
        if (s.value) s.accepted++;
        // A provider can send its initial value before subscribe resolves.
        // start() refreshes once the subscription is confirmed.
        if (s.ready) this.changed();
    }
    // When SLI only reports changes, recheck the current snapshot. A late
    // getter must never restore a sign after a withdrawal or a provider loss.
    snapshot(s, now) {
        if (!s.ready || s.available === false || !s.proxy || !s.proxy.getValue ||
            !Number.isFinite(now) || now < s.next) return;
        // The native timeout can outlive a provider. Retire only that read,
        // then back off if successive calls never settle. Keep notifications live.
        s.pollDelay = s.pending ? Math.min(MAX_RETRY_MS, s.pollDelay * 2) : POLL_MS;
        s.next = now + s.pollDelay;
        const token = s.pending = {}, observer = this.observer;
        Promise.resolve().then(() => {
            if (this.session !== s || token !== s.pending) return;
            return s.proxy.getValue(sources[s.mode][1], READ_MS);
        }).then((event) => {
            if (this.session !== s || token !== s.pending) return;
            s.pending = null;
            const age = this.now() - now;
            // A read already in flight before a local session still belongs to SLI.
            if (age >= 0 && age < READ_MS)
                this.receive(s, event, observer === this.observer ? 'get' : null);
        }).catch(() => { if (token === s.pending) s.pending = null; });
    }
    sync(mode) {
        if (this.session && mode !== this.session.mode) this.stop();
        if (mode !== 'sli' && mode !== 'dass' && mode !== 'legacy') return null;
        const prev = this.session, now = this.now();
        // Retry failed setup on a normal panel tick. A new session prevents a
        // callback retained by the closed proxy from updating its replacement.
        const noAnswer = prev && prev.readOnly && !fresh(prev, now);
        if (!prev || ((prev.failed || noAnswer) && now >= prev.retryAt)) {
            if (noAnswer) this.stop();
            const retryDelay = prev ? Math.min(MAX_RETRY_MS, prev.retryDelay * 2) : STALE_MS;
            this.session = { mode, retryDelay, events: 0, accepted: 0, when: null, next: 0, value: null };
            this.start(this.session);
        }
        const s = this.session;
        if (s.failed || s.available === false) return null;
        if (mode !== 'dass') this.snapshot(s, now);
        if (!fresh(s, now)) {
            s.value = null;
            s.extra = null;
        }
        return s.value;
    }
    displaySnapshot() {
        const s = this.session;
        if (!s || s.mode === 'dass') return null;
        // Older SDKs may deliver data without the availability callback. In
        // that case only a fresh packet can confirm the display connection.
        const recent = fresh(s, this.now());
        const connected = !!s.ready && !s.failed && s.available !== false && (s.available === true || recent);
        return { count: s.events, connected, value: connected && recent ? s.extra : null };
    }
    status(ru) {
        const s = this.session;
        if (!s) return '';
        const name = 'BMW ' + s.mode.toUpperCase() + ' · ';
        const count = s.events + ' / ' + s.accepted;
        if (s.failed || s.available === false) return name + (ru ? 'нет связи' : 'unavailable') + ' · ' + count;
        const detail = !s.events ? (ru ? 'ждём сигнал' : 'waiting') :
            !fresh(s, this.now()) ? (ru ? 'нет обновлений' : 'stale') :
            s.value ? s.value + (ru ? ' км/ч' : ' km/h') :
                (reasons[s.reason] || reasons.none)[ru ? 0 : 1];
        return name + detail + ' · ' + count;
    }
}
module.exports = { BmwLimit, decode, STALE_MS };
