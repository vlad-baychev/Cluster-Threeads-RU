'use strict';

// The renderer owns placement. Maps on cluster owns video. Never use a
// navigation hint or a producer status to open a hole in the panel.
const RETRY = [1500, 5000, 15000];
const STATUS = '/run/waze-on-cluster/status.json';
const STATES = {
    off: 'Вывод на приборку выключен',
    unsupported: 'Источник не поддерживается',
    frozen: 'Видеопоток завис',
    idle: 'Нет видеопотока',
    starting: 'Ожидание видеопотока',
    error: 'Ошибка источника карты',
    showing: 'Источник показывает карту'
};

// The file changes only on status transitions. Its age says nothing about
// the last video frame. Do not retain or show arbitrary page/reason text.
function sourceStatus(raw) {
    if (typeof raw !== 'string' || raw.length > 4096) return '';
    let d;
    try { d = JSON.parse(raw); } catch (_) { return ''; }
    if (!d || d.ev !== 'status' || typeof d.state !== 'string' ||
        !Object.prototype.hasOwnProperty.call(STATES, d.state)) return '';
    if (d.state === 'unsupported') return d.state;
    if (d.cluster === 0) return 'off';
    if (d.cluster !== 1) return '';
    if (d.state === 'showing' && (d.hosted !== 1 || d.target !== 'panel')) return '';
    return d.state;
}

class MapRecovery {
    constructor(theme, now, fs) {
        this.t = theme;
        this.now = now;
        this.fs = fs;
        this.cooldown = 0;
        this.reset();
        const cr = theme.cr;
        cr.on('disconnected', () => this.reset());
        cr.on('quarantine', () => this.clearSource());
        cr.on('target', (name, state, holder, reason, guideDisabled, disabled) => {
            if (name === 'panel' || name === 'map') this.disabled[name] = !!disabled;
        });
        cr.on('host', (target, ev) => {
            // Placement is broadcast to all clients, including hidden hosts.
            if (target === 'map') this.otherHost = !!ev.into && !theme.mapIn;
        });
        cr.on('refused', (op) => {
            if (op === 'host') {
                this.due = null;
                this.clearSource();
            }
        });
        theme.on('window', (open) => {
            this.clearSource();
            if (open) { this.tries = 0; this.due = null; this.reopen = false; }
        });
    }

    reset() {
        this.otherHost = false;
        this.disabled = { panel: false, map: false };
        this.due = null;
        this.tries = 0;
        this.reopen = false;
        this.clearSource();
    }

    clearSource() {
        this.source = '';
        this.nextRead = 0;
        this.pending = null;
    }

    // Only poll from the visible settings page. Neither absence of the
    // service file nor a late callback can initiate actions on the renderer.
    status(visible) {
        const t = this.t, cr = t.cr, now = this.now();
        if (t.quarantine || cr.quarantine) return 'Остановлено службой';
        if (!cr.ready) return 'Ожидание подключения';
        if (t.videoPanel === false && t.phone !== true) return 'Авто · ожидание телефона';
        if (t.videoPanel === false) return 'Авто · ожидание маршрута';
        if (!cr.hostLayers) return 'Нет поддержки окна карты';
        if (this.disabled.panel || this.disabled.map) return 'Вывод карты отключён';
        if (t.phone === false) return 'Ожидание телефона';
        if (t.ready === false || t.bcCentered || t.carSt) return 'Окно скрыто';
        if (!t.backingShown) return 'Ожидание фона карты';
        if (this.waiting()) return 'Окно в очереди';
        if (!t.open) {
            if (this.reopen) return 'Повторное открытие';
            if (this.tries) return 'Повтор открытия ' + this.tries + '/' + RETRY.length;
            return 'Ожидание размещения карты';
        }
        if (visible !== false && !this.pending && now >= this.nextRead) {
            const ticket = this.pending = {};
            this.nextRead = now + 2000;
            this.fs.readFile(STATUS, 'utf8', (err, raw) => {
                if (this.pending !== ticket) return;
                this.pending = null;
                this.source = err ? '' : sourceStatus(raw);
            });
        }
        return STATES[this.source] || 'Окно открыто · видео неизвестно';
    }

    waiting() {
        const t = this.t;
        return this.otherHost || !!(t.hosting && t.hosting.state !== 'live');
    }

    eligible() {
        const t = this.t, cr = t.cr;
        return t.msport && t.videoPanel !== false && cr.ready && cr.hostLayers && !t.quarantine && !cr.quarantine &&
            !this.disabled.map && !this.disabled.panel && t.backingShown && !this.waiting() &&
            !t.bcCentered && !t.carSt && t.ready !== false && t.phone !== false;
    }

    canRetry() {
        return !this.reopen && this.now() >= this.cooldown && this.eligible();
    }

    // Called only on an explicit press with a fresh standstill sample.
    // Close the mask before releasing our own host. Give the service one
    // render cycle to end it, then use the same guarded placement path.
    retry() {
        if (!this.canRetry()) return;
        const t = this.t, now = this.now();
        this.cooldown = now + 10000;
        this.tries = 0;
        this.reopen = true;
        this.due = now + 500;
        if (t.hosting && t.hosting.state === 'live') {
            t.hosting = null;
            t.placement = null;
            t.tick();
            t.cr.unhost('map');
        }
    }

    // Called by the existing 250 ms theme loop. The client forgets a refused
    // host, but already replays normal registrations on reconnect. A waiting
    // host belongs to the service queue and must not be reasserted.
    tick(enabled) {
        const t = this.t, now = this.now();
        // Auto mode releases the host when no source needs it. A delayed
        // manual retry from the previous route must not reclaim it.
        if (t.videoPanel === false) {
            this.reopen = false;
            this.tries = 0;
            this.due = null;
            return;
        }
        if (!enabled || !this.eligible() || t.open || t.hosting) {
            this.due = null;
            return;
        }
        if (!this.reopen && this.tries >= RETRY.length) return;
        if (this.due === null) {
            const registered = t.cr.layerHosts && t.cr.layerHosts.has('map');
            const wait = this.reopen ? 500 : Math.max(registered ? 5000 : 0, RETRY[this.tries]);
            this.due = now + wait;
        }
        if (now < this.due) return;
        if (!this.reopen) this.tries++;
        this.reopen = false;
        this.due = null;
        t.cr.host('panel', t.mapHost);
    }
}

module.exports = { MapRecovery, sourceStatus };
