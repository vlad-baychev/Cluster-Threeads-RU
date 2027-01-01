// SPDX-License-Identifier: MIT
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const W = require('./nav_wire');
const PanelDiag = require('./panel_diag');

const tri = (x) => x === true ? 1 : x === false ? 0 : -1;
const dim = (x) => Number.isInteger(x) && x >= 0 && x <= 4096 ? x : 0;
const oneOf = (v, a) => a.indexOf(v) >= 0 ? v : a[0];
function capture(st, theme, health, routing, carplay, demo) {
    const t = theme || {}, m = t.mapHost || {};
    const s = {
        cp: health.cp, carplay: health.carplay, cluster: health.cluster, guidance: health.guidance,
        provider: oneOf(health.provider, W.PROVIDERS), phone: tri(carplay), viewKnown: tri(st.viewKnown),
        theme: !!theme, ready: !!(theme && st.ready), texts: !!(theme && st.ready && st.texts),
        cuts: !!(theme && st.ready && st.cuts), blocked: !!st.viewBlocked, route: !!routing,
        mismatch: !!(theme && st.conflict), noCard: !!t.cardOff, intro: !!t.carSt,
        turnLayer: !!(t.refs && t.refs.turn), shown: !!(theme && t.cardVis && st.ready && st.texts),
        distance: !!(theme && st.ready && st.texts && st.hasDistance && t.cardVis),
        eta: !!(theme && st.ready && st.texts && st.hasEta && t.tripVis),
        destination: !!(theme && st.hasDestination), lanes: !!(theme && st.hasLanes),
        source: oneOf(theme && st.turnSource, W.SOURCES),
        // The 0.1.0 sender accepts four families. Keep exact geometry for the wider full-height variant.
        size: t.mapSize === 'full' || t.mapSize === 'frame' ? 'classic' : oneOf(t.mapSize, W.SIZES),
        srcW: dim(m.src_w), srcH: dim(m.src_h), w: dim(m.w), h: dim(m.h),
        mapOpen: !!t.open, placement: !!t.mapIn, live: !!(t.hosting && t.hosting.state === 'live'),
        backing: !!t.backingShown, guard: !!t.quarantine, demo: !!demo,
    };
    return s;
}
function reason(s, c) {
    if (s.demo) return 'Включён режим демо';
    if (!s.theme) return 'Приборка выключена';
    if (s.guard) return 'Защита остановила вывод карты';
    if (!s.ready) return 'Нет связи с cluster-render';
    if (!s.texts || !s.turnLayer) return 'Слой подсказок недоступен';
    if (s.noCard) return 'Показ манёвров выключен';
    if (s.intro) return 'Карточку закрывает изображение автомобиля';
    if (s.mismatch) return 'Два телефона ведут по маршруту';
    if (!s.route) {
        if (s.phone === 0) return 'Нет подключения CarPlay';
        if (s.carplay === 0) return 'Сервис CarPlay недоступен';
        if (s.blocked) return 'Выбери «Вид карты» в BMW';
        return s.cp === 0 ? 'BMW не видит активного маршрута CarPlay' : 'Нет признака активного маршрута';
    }
    if (s.shown) return s.distance ? 'Подсказка передана на отрисовку' : 'Манёвр есть без расстояния';
    if (s.source !== 'none') return 'Манёвр есть, карточка скрыта';
    if (s.blocked) return 'Выбери «Вид карты» в BMW';
    if (s.eta) return 'Есть время прибытия, манёвр не поступил';
    if (c.queryDecoded || c.clusterDecoded || c.shown) return 'Манёвры поступали, сейчас данных нет';
    if (c.queryUnknown) return 'Формат манёвра не распознан';
    if (c.queryEmpty) return 'BMW возвращает пустой список манёвров';
    if (c.queryNoView) return 'В ответе BMW нет списка для экрана';
    if (c.queryError || c.queryFailed) return 'Ошибка запроса списка манёвров';
    return 'Ожидание данных о манёвре';
}
const DELIVERY = {
    ok: 'Доставлено', offline: 'Нет связи mgu-uplink', wait: 'Ожидание приёмника',
    denied: 'Передайте код сеанса для открытия приёма', failed: 'Сервер недоступен', tls: 'Проверь HTTPS',
    retry: 'Повтор отправки', invalid: 'Отчёт отклонён', uid: 'Сервис отправки не готов'
};
function readReceipt(file, report, runtime) {
    let fd;
    try {
        if (runtime) {
            const dir = fs.lstatSync(path.dirname(file));
            if (!dir.isDirectory() || dir.isSymbolicLink() || dir.uid !== 0 ||
                (process.platform !== 'win32' && (dir.mode & 0o022))) return null;
        }
        if (!fs.lstatSync(file).isFile()) return null;
        fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
        const info = fs.fstatSync(fd);
        if (!info.isFile() || info.nlink !== 1 || info.size < 1 || info.size > 256) return null;
        if (runtime && (info.uid !== 0 || (process.platform !== 'win32' && (info.mode & 0o022)))) return null;
        const body = Buffer.alloc(info.size);
        if (fs.readSync(fd, body, 0, info.size, 0) !== body.length) return null;
        const a = JSON.parse(body.toString('utf8'));
        if (!a || Object.keys(a).length !== 3 || !Number.isInteger(a.sec) || a.sec < 0 ||
            a.sec > report.sec || report.sec - a.sec >= 30 ||
            typeof a.state !== 'string' || !Object.prototype.hasOwnProperty.call(DELIVERY, a.state)) return null;
        if (!runtime) return a.code === report.code ? a : null;
        const digest = crypto.createHash('sha256').update(report.code + ':' + a.sec + ':' + a.state).digest('hex');
        return a.digest === digest ? a : null;
    } catch (e) { return null; }
    finally { if (fd !== undefined) { try { fs.closeSync(fd); } catch (e) { /* closed */ } } }
}
function remove(f) { if (f) { try { fs.unlinkSync(f); } catch (e) { /* absent */ } } }
function endpoint() {
    try { return W.host(fs.readFileSync(W.CONFIG, 'utf8').trim()); } catch (e) { return ''; }
}
// At most one replaceable snapshot. No backlog, no VIN reports, no background consent setting.
class Session {
    constructor(opts) {
        this.now = opts.now || Date.now;
        this.mono = opts.mono || (() => process.uptime() * 1000);
        this.sample = opts.sample;
        this.panelSample = opts.panelSample;
        this.projected = opts.projected || (() => -1);
        this.endpoint = opts.endpoint || endpoint;
        this.file = opts.dataDir && path.join(opts.dataDir, W.FILE);
        this.ack = opts.dataDir && path.join(opts.dataDir, W.STATUS);
        this.runtimeAck = path.join(opts.runtimeDir || '/run/threeads-nav-d', 'receipt.json');
        this.running = this.remote = false;
        this.r = null;
        this.delivery = '';
        this.host = this.file ? this.endpoint() : '';
        remove(this.file);
    }
    start(send) {
        if (this.running || (send !== true && send !== false)) return false;
        if (send && (!this.host || this.endpoint() !== this.host)) {
            this.delivery = 'Проверь адрес сервера и перезапусти приложение';
            return false;
        }
        const counts = {};
        W.COUNTS.forEach((k) => { counts[k] = 0; });
        this.r = { v: 2, build: '0.22.25', code: crypto.randomBytes(6).toString('hex'), sec: 0,
            counts: counts, current: null, lastRoute: null };
        // Local QR only. Never put panel observations in the transmitter's report.
        this.panel = this.panelSample ? new PanelDiag() : null;
        this.running = true;
        this.deliveredSec = null;
        this.remote = send;
        this.started = this.now();
        this.origin = this.mono();
        this.next = 0;
        this.nextReceipt = 0;
        this.delivery = send ? 'Ожидание отправки' : 'Отчёт хранится до нового сеанса или перезапуска приложения';
        this.tick();
        if (this.running && !this.timer) {
            this.timer = setInterval(() => this.tick(), 1000);
            if (this.timer.unref) this.timer.unref();
        }
        return this.running;
    }
    elapsed() { return Math.floor(Math.max(this.now() - this.started, this.mono() - this.origin) / 1000); }
    metric(k) {
        if (!this.running || this.elapsed() >= W.SECONDS) return;
        if (k === 'signText' || k === 'signEmpty') {
            if (this.panel) this.panel.N[k]++;
            return;
        }
        if (W.METRICS.indexOf(k) < 0) return;
        const c = this.r.counts;
        if (c[k] < 65535) c[k]++;
    }
    // Only presence flags and fixed categories. A layer event is not physical display feedback.
    frame(lanes, drawn, road, labelled, origin, layer) {
        if (!this.running || this.elapsed() >= W.SECONDS) return;
        const c = this.r.counts;
        if (c.turnFrames >= 65535) return;
        c.turnFrames++;
        if (this.panel) {
            const source = origin === 'events' || origin === 'cluster' || origin === 'sign' ? origin : 'direct';
            this.panel.N[road === true ? source : 'missing']++;
            if (road === true) {
                if (!labelled) this.panel.T.hidden++;
                else if (layer === 'shown') this.panel.T.shown++;
                else if (layer === 'refused') this.panel.T.refused++;
                else this.panel.T.waiting++;
            }
        }
        if (lanes === true) {
            c.laneFrames++;
            if (drawn === true) c.laneDrawn++;
        }
        if (road === true) {
            c.roadFrames++;
            if (labelled === true) c.roadDrawn++;
        }
    }
    tick() {
        if (!this.running) return;
        const r = this.r;
        try {
            const sec = this.elapsed();
            if (sec >= W.SECONDS || this.now() < this.started) { this.stop(); return; }
            r.sec = sec;
            const s = this.sample();
            r.current = s;
            if (s.route) r.lastRoute = s;
            r.counts.samples++;
            const c = r.counts;
            if (s.route) c.routing++;
            if (s.lanes) c.laneSamples++;
            if (s.cp === 1) c.cpRouting++;
            if (s.phone === 1) c.cpPhone++;
            if (s.provider === 'cp') c.cpProvider++;
            if (s.carplay === 1) c.cpService++;
            if (s.mismatch) c.conflicts++;
            const projected = this.projected();
            if (projected === 1) c.projectedReady++;
            if (projected === 0) c.projectedMissing++;
            if (s.source === 'events') c.sourceEvents++;
            if (s.source === 'cluster') c.sourceCluster++;
            if (s.source === 'dart') c.sourceDart++;
            ['shown', 'distance', 'eta', 'mapOpen'].forEach((k) => { if (s[k]) r.counts[k]++; });
            if (!W.valid(r)) throw new Error('schema');
            if (this.panel) this.panel.sample(this.panelSample(), this.mono());
            if (!this.remote) return;
            if (sec >= this.next) {
                this.next = sec + 15;
                if (this.endpoint() !== this.host) { this.stop(); this.delivery = 'Адрес получателя изменился'; return; }
                const file = this.file, tmp = file + '.tmp';
                const data = { report: r, host: this.host, until: Math.min(this.started + W.SECONDS * 1000, this.now() + 22000) };
                remove(tmp);
                fs.writeFileSync(tmp, JSON.stringify(data), { flag: 'wx', mode: 0o600 });
                fs.renameSync(tmp, file);
            }
            if (sec >= this.nextReceipt) {
                this.delivery = this.receipt();
                this.nextReceipt = sec + 3;
            }
        } catch (e) {
            this.stop();
            if (!W.valid(r)) this.r = null;
            this.delivery = 'Не удалось записать отчёт';
        }
    }
    receipt(final) {
        const shared = readReceipt(this.runtimeAck, this.r, true);
        const local = readReceipt(this.ack, this.r, false);
        const latest = shared && (!local || shared.sec >= local.sec) ? shared : local;
        if (latest && this.elapsed() - latest.sec < 30) {
            if (latest.state === 'ok') this.deliveredSec = latest.sec;
            return DELIVERY[latest.state];
        }
        return !final && this.r.sec < 30 ? 'Ожидание отправки' : 'Нет подтверждения от службы. Проверьте QR-отчёт';
    }
    stop() {
        if (!this.running) return;
        clearInterval(this.timer);
        this.timer = null;
        this.running = false;
        if (this.remote) {
            this.delivery = this.receipt(true);
            remove(this.file);
            remove(this.file + '.tmp');
            remove(this.ack);
        }
        this.remote = false;
    }
    status() {
        const r = this.r, c = r && r.counts;
        const prev = r && r.lastRoute && !r.current.route;
        return { running: this.running, remote: this.remote, host: this.host, delivery: this.delivery,
            deliveredSec: this.deliveredSec,
            remaining: this.running ? W.SECONDS - r.sec : 0, code: r ? r.code : '',
            reason: r ? (prev ? 'Последний маршрут. ' : '') + reason(r.lastRoute || r.current, c) : 'Сеанс не запущен',
            info: r ? 'Карта ' + c.mapOpen + '/' + c.samples + '    Маршрут ' + c.routing +
                '    Подсказка ' + c.shown + '    CarPlay ' + c.cpRouting + '    С полосами ' + c.laneSamples : '',
            laneInfo: r ? 'Полосы    Сообщений ' + (c.laneGuidance + c.laneProjected) +
                '    Распознано ' + (c.laneGuidanceDecoded + c.laneProjectedDecoded) +
                '    В списках ' + (c.laneQuery + c.laneCluster) + '    Кадров с полосами ' + c.laneDrawn : '' };
    }
    text() {
        const r = this.r;
        if (!W.valid(r)) return 'Нет отчёта';
        const s = r.lastRoute || r.current;
        return ['RU ' + r.build + ' ' + r.code + ' ' + r.sec + 's ' + (r.lastRoute ? 'route' : 'current'),
            'counts ' + W.LEGACY_COUNTS.map((k) => r.counts[k]).join(','),
            'input ' + W.INPUT.map((k) => r.counts[k]).join(','),
            'frames ' + W.FRAMES.map((k) => r.counts[k]).join(','),
            'samples ' + W.SAMPLES.map((k) => r.counts[k]).join(','),
            'service ' + W.TRI.map((k) => s[k]).join(',') + ' ' + s.provider + ' ' + s.source,
            'flags ' + W.FLAGS.map((k) => Number(s[k])).join(''),
            'map ' + s.size + ' ' + W.GEOMETRY.map((k) => s[k]).join(',')].join('\n') + (this.panel ? '\n' + this.panel.text() : '');
    }
}
module.exports = { Session, capture, reason };
