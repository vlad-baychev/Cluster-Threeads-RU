// SPDX-License-Identifier: MIT
'use strict';
// A temporary navigation report has its own consent, independent of Data sharing.
const ACTIONS = ['LOCAL', 'SEND', 'STOP', 'RESULT'];
const BMW = require('./drive_diag');
const Lights = require('./light_diag');
const TITLE = 'Диагностика навигации';
const PRIVACY = 'Только статусы и счётчики. Без VIN, адресов и координат.';
const DURATION = '15 мин';

function heading(s) {
    if (!s.running) return s.code ? 'Сеанс завершён' : 'Диагностика выключена';
    const sec = Math.max(0, Math.ceil(s.remaining));
    return (s.remote ? 'С отправкой' : 'Только в машине') + '   ' + Math.floor(sec / 60) + ':' + ('0' + sec % 60).slice(-2);
}

function reportSheet(session, version) {
    // The kit is bundled under ./kit by the Store. Only load it on the GPU path.
    return require('./kit/qrlog').qrLogSheet({
        plain: true, text: () => session.text(), app: 'Threeads NAV', version: version,
        title: 'Отчёт о навигации',
        help: ['На стоянке отсканируйте код камерой телефона.', 'QR-код содержит только текст отчёта.'],
    });
}

function panel(ctx, session, read, run, cancel, drive, light) {
    let focus = read().running ? 3 : 0;
    function select(i) {
        if (i === -1) return 'close';
        const s = read();
        if (!s.enabled[i]) return;
        focus = i;
        if (i === 5) {
            ctx.sheet(Lights.panel(ctx, light, () => { ctx.sheet(page); }));
            return;
        }
        if (i === 4) {
            ctx.sheet(BMW.panel(ctx, drive, () => { ctx.sheet(page); }));
            return;
        }
        if (i === 3) {
            cancel();
            ctx.sheet(reportSheet(session, ctx.spec.version));
            return;
        }
        run(i);
        // A second press of the rotary knob must never start sharing.
        focus = read().running ? 3 : 0;
    }
    const page = {
        title: TITLE,
        top() { return focus === -1; },
        back() { if (!read().pending) return 'close'; cancel(); focus = 0; },
        move(d) {
            const enabled = read().enabled;
            const step = d < 0 ? -1 : 1;
            for (let n = 0; n < Math.abs(d); n++) {
                let i = focus + step;
                while (i >= 0 && i < enabled.length && !enabled[i]) i += step;
                if (i < -1 || i >= enabled.length) break;
                focus = i;
            }
        },
        press() { return select(focus); },
        draw(r, t) {
            const s = read(), targets = [];
            r.clear(t.bg);
            function line(text, y, size, color, bold) {
                if (!text) return;
                const opts = { literal: true, font: bold ? 'bold' : 'label' };
                if (r.textWidth) {
                    const width = r.textWidth(text, size, opts);
                    if (width > 1470) size = Math.floor(size * 1470 / width);
                }
                r.text(text, 56, y, size, color, opts);
            }
            line(TITLE, 94, 37, t.text, true);
            line(s.pending ? 'Разрешить отправку отчётов на 15 минут?' : s.title, 162, 34, t.text, true);
            line(s.pending ? PRIVACY : s.reason, 213, 29, t.text);
            line(s.pending ? 'Остановить отправку можно в любой момент.' : s.info, 256, 25, t.dim);
            if (!s.pending) line(s.laneInfo, 293, 25, t.text);
            line(s.road ? s.destination + '     ' + s.road : s.destination,
                !s.pending && s.laneInfo ? 328 : 308, 25, s.pending ? t.text : t.dim, s.pending);
            line(s.pending ? 'Для подтверждения ещё раз выберите отправку.' : s.delivery || PRIVACY, !s.pending && s.laneInfo ? 364 : 351, 25, t.dim);
            function button(i, label, x, y, w, h) {
                const enabled = i === -1 || s.enabled[i], on = focus === i;
                r.roundRect(x, y, w, h, 16, !enabled ? '#111923' : on ? '#095e96' : '#1a283a');
                if (on) r.strokeRoundRect(x, y, w, h, 16, 3, '#88d1ff');
                r.text(label, x + w / 2, y + h / 2 + 9, 25, enabled ? '#ffffff' : '#85909f',
                    { align: 'center', font: 'bold', literal: true });
                targets.push({ x: x, y: y, w: w, h: h, act: () => select(i) });
            }
            s.labels.forEach((v, i) => button(i, i === 3 ? 'QR-код отчёта' : v, 56 + 376 * i, 397, 360, 84));
            if (drive) button(4, 'Сигналы BMW', 1044, 52, 260, 58);
            if (light) button(5, 'Светофоры BMW', 734, 52, 290, 58);
            button(-1, 'Готово', 1324, 52, 220, 58);
            return targets;
        },
    };
    return page;
}

function attach(ctx, session, drive, light) {
    if (!(ctx.spec.screens || []).some((s) => s.name === 'NAV_DIAG')) return;
    const ui = ctx.ui;
    let pending = null, summary = false, showingBMW = false, showingLights = false;
    function cancel() { pending = null; }
    function read() {
        const s = session.status();
        if (pending && (s.running || !s.host || s.host !== pending.host || Date.now() >= pending.until)) cancel();
        const ask = !!pending;
        return {
            running: s.running, pending: ask, host: s.host,
            title: heading(s) + (s.code ? '    Код ' + s.code : ''),
            road: !ask && light && light.roadInfo ? light.roadInfo() : '',
            reason: s.reason, info: s.info, laneInfo: s.laneInfo || '',
            delivery: s.delivery === 'Доставлено' && Number.isInteger(s.deliveredSec)
                ? s.delivery + ' · данные на ' + Math.floor(s.deliveredSec / 60) + ':' +
                    ('0' + s.deliveredSec % 60).slice(-2) + ' от начала сеанса' : s.delivery,
            destination: s.host ? 'Сервер   ' + s.host : 'Сервер не настроен. Доступен локальный отчёт.',
            enabled: [!s.running, !s.running && !!s.host, s.running, !ask && !!s.code].concat(light ? [!!drive && !ask, !ask] : drive ? [!ask] : []),
            labels: [ask ? 'Отмена' : 'Локально · ' + DURATION,
                ask ? 'Разрешить отправку' : 'С отправкой · ' + DURATION,
                'Остановить', summary ? 'Скрыть подробности' : 'Показать результат'],
        };
    }
    function run(i) {
        const s = read();
        if (!s.enabled[i]) return;
        if (i === 1) {
            const now = Date.now();
            if (!pending) { pending = { host: s.host, after: now + 1000, until: now + 30000 }; return; }
            // Ignore a double tap on the same button. Consent expires when the host changes or the menu closes.
            if (now < pending.after) return;
            cancel();
            session.start(true);
        } else if (pending) cancel();
        else if (i === 0) session.start(false);
        else if (i === 2) session.stop();
        else summary = !summary;
    }
    // Only update changed HMI cells while the native menu is visible.
    let last = {}, limChoice = null;
    function refresh() {
        const s = read();
        function cell(id, value) {
            if (last[id] !== value) { ui.text(id, value); last[id] = value; }
        }
        const data = showingLights ? Lights.native(light) : showingBMW ? BMW.native(drive) : null;
        limChoice = data && data.check && data.check.ready ? data.check : null;
        const recording = showingLights && light.read().active;
        if (drive) {
            cell('BTN_NAV_BMW', showingLights ? 'К сигналам BMW' : showingBMW ? 'Назад к навигации' : 'Сигналы BMW');
            if (ui.enabled && last.BMW !== !s.pending) { ui.enabled('BTN_NAV_BMW', !s.pending); last.BMW = !s.pending; }
        }
        if (data) {
            cell('NAV_DIAG_TITLE', data.title);
            cell('NAV_NOTE', data.note);
            cell('NAV_REASON', data.reason);
        } else {
            cell('NAV_DIAG_TITLE', s.pending ? 'Разрешить отправку на 15 минут?' : s.title);
            cell('NAV_NOTE', s.pending ? s.destination : [s.reason, summary ? s.info : '', s.laneInfo].filter(Boolean).join('\n'));
            cell('NAV_REASON', s.pending ? PRIVACY : [s.delivery, s.destination, s.road].filter(Boolean).join('\n'));
        }
        ACTIONS.forEach((action, i) => {
            const id = 'BTN_NAV_' + action;
            const openLights = showingBMW && light && i === 3;
            const local = ['Запустить · 15 мин', 'Только локально', 'Остановить', 'Светофоры BMW'];
            const checkLim = i === 0 && limChoice;
            cell(id, checkLim ? limChoice.label : showingLights ? local[i] : openLights ? 'Светофоры BMW' : s.labels[i]);
            const visible = showingLights ? (i === 0 && !recording) || (i === 2 && recording) :
                !!checkLim || !!openLights || ((!showingBMW || i === 2) && s.enabled[i]);
            if (ui.enabled && last[action] !== visible) { ui.enabled(id, visible); last[action] = visible; }
        });
    }
    ACTIONS.forEach((action, i) => ui.onClick('BTN_NAV_' + action, () => {
        if (showingLights) {
            if (i === 0 && !light.read().active) light.start();
            if (i === 2 && light.read().active) light.stop();
            refresh(); return;
        }
        if (showingBMW && i === 0) {
            if (limChoice) limChoice.confirm();
            refresh(); return;
        }
        if (showingBMW && light && i === 3) { showingLights = true; refresh(); return; }
        if (showingBMW && i !== 2) return;
        run(i); refresh();
    }));
    if (drive) ui.onClick('BTN_NAV_BMW', () => {
        if (showingLights) showingLights = false;
        else if (!read().pending) showingBMW = !showingBMW;
        refresh();
    });
    ui.onClick('BTN_NAV_DIAG', () => {
        cancel(); summary = false; showingBMW = false; showingLights = false; last = {};
        if (ctx.sheet && ctx.sheet(panel(ctx, session, read, run, cancel, drive, light))) return;
        refresh();
        return ui.open('NAV_DIAG');
    });
    ui.onVisible((name, on) => {
        if (name !== 'NAV_DIAG') return;
        if (on) refresh();
        else { cancel(); showingBMW = false; showingLights = false; }
    });
    if (ctx.loop) ctx.loop('NAV_DIAG', 1, refresh);
}

module.exports = { attach };
