// SPDX-License-Identifier: MIT
'use strict';

// Local diagnostic counters only. A code is not an instruction to the driver.
const TITLE = 'Светофоры BMW';
const NAMES = ['display', 'dass', 'control', 'fas', 'status', 'camera'];
const LABELS = ['Дисплей BMW', 'DASS', 'Контроль знаков', 'FASuS', 'Статусы BMW', 'Камера'];
const LINKS = { off:'Выкл.', waiting:'Ожидание', ok:'Доступен', down:'Нет связи', error:'Ошибка' };
const COUNTS = ['notify', 'get', 'colors', 'changes', 'red', 'redYellow', 'yellow', 'green',
    'unknown', 'empty', 'special', 'suppressed', 'invalid', 'getColors'];
const STATUS = ['assist', 'ucc', 'restart'];
const CAMERA = ['color', 'direction', 'arrow', 'quality'];
const DASH = '—';

function count(n) {
    if (!Number.isSafeInteger(n) || n < 0) return '0';
    return n > 999999 ? '999999+' : String(n);
}
function snapshot(light) {
    const s = light.read() || {}, links = s.links || {}, stats = s.stats || {};
    const rows = NAMES.map((name, i) => {
        const d = stats[name] || {}, link = links[name];
        const row = { link: typeof link === 'string' && Object.prototype.hasOwnProperty.call(LINKS, link) ? link : 'off' };
        const fields = i < 4 ? COUNTS : ['notify', 'get'];
        fields.forEach(key => { row[key] = count(d[key]); });
        const age = ms => Number.isFinite(ms) && ms >= 0 && ms <= 900000 ? Math.floor(ms / 1000) + ' с' : DASH;
        row.age = age(d.ageMs);
        row.ageColor = age(d.ageColorMs);
        return row;
    });
    const status = stats.status || {}, camera = stats.camera || {};
    const codes = STATUS.map(k => Number.isInteger(status[k]) && status[k] >= 0 && status[k] <= 3 ? String(status[k]) : '-');
    const samples = CAMERA.map(k => {
        const list = Array.isArray(camera[k]) ? camera[k].slice(0, 8) : [];
        return Array.from(new Set(list.filter(v => Number.isInteger(v) && v >= 0 && v <= 255)));
    });
    const left = Number.isFinite(s.left) ? Math.min(900, Math.max(0, Math.ceil(s.left))) : 0;
    const active = s.active === true, started = active || s.started === true;
    const timer = Math.floor(left / 60) + ':' + ('0' + left % 60).slice(-2);
    return { rows, codes, samples, active, started,
        state: active ? 'Осталось ' + timer : started ? 'Сеанс завершён' : 'Диагностика выключена' };
}

// Single page at the kit's default QR size, even with full camera lists.
// Never serialize raw packets, arbitrary object keys, ages or session data.
function report(light) {
    const s = snapshot(light);
    const lines = ['src link n get colors chg R R+Y Y G unk empty spec sup bad getColors'];
    s.rows.forEach((row, i) => {
        const fields = i < 4 ? COUNTS : ['notify', 'get'];
        lines.push(NAMES[i] + ' ' + row.link + ' ' + fields.map(k => row[k]).join(' '));
    });
    lines.push('assist ucc restart ' + s.codes.join(' '));
    CAMERA.forEach((key, i) => lines.push(key + ' ' + (s.samples[i].join(',') || '-')));
    return lines.join('\n');
}

function native(light) {
    const s = snapshot(light);
    const lines = s.rows.map((v, i) => LABELS[i] + ' · ' + LINKS[v.link] + ' · ' + v.notify +
        (i < 4 ? ' сообщ. · с цветом ' + v.colors : ' сообщ.'));
    return { title: TITLE + ' · ' + s.state, note: (!s.started && light.road && light.road()) || lines.slice(0, 3).join('\n'), reason: lines.slice(3).join('\n') };
}

function qrSheet(ctx, light, page) {
    const qr = require('./kit/qrlog').qrLogSheet({
        plain: true, text: () => report(light), app: 'Threeads TL', version: ctx.spec.version,
        title: TITLE,
        help: ['На стоянке сфотографируйте QR-код.', 'В нём только счётчики и коды сигналов.'],
    });
    // The kit replaces sheets instead of stacking them. Both Back actions
    // should return to these local counters without ending the session.
    const back = () => { ctx.sheet(page); };
    const wrap = act => () => { if (act() === 'close') back(); };
    return Object.assign({}, qr, {
        back, press: wrap(qr.press),
        draw(r, t) {
            return qr.draw(r, t).map(v => Object.assign({}, v, { act: wrap(v.act) }));
        },
    });
}

function panel(ctx, light, back) {
    let details = false, focus = 0;
    function leave() {
        if (!details) return back();
        details = false;
        focus = 1;
    }
    function select(i, wasActive) {
        const s = snapshot(light);
        if (i === 0) {
            // A tap on an expired Stop button must not erase the report.
            if (s.active !== wasActive) return;
            if (s.active) light.stop();
            else light.start();
            focus = 1;
        } else if (i === 1) {
            details = !details;
            focus = 1;
        } else if (i === 2 && s.started) {
            focus = 2;
            ctx.sheet(qrSheet(ctx, light, page));
        } else if (i === 3) return back();
    }
    let drawnActive = snapshot(light).active;
    const page = {
        title: TITLE,
        top() { return focus === 0; },
        back: leave,
        move(d) {
            const step = d > 0 ? 1 : -1;
            const started = snapshot(light).started;
            for (let n = 0; n < Math.abs(d); n++) {
                let next = focus + step;
                if (next === 2 && !started) next += step;
                if (next < 0 || next > 3) break;
                focus = next;
            }
        },
        press() { return select(focus, drawnActive); },
        draw(r, t) {
            const s = snapshot(light), targets = [];
            drawnActive = s.active;
            r.clear(t.bg);
            function label(text, x, y, size, width, color, right, bold) {
                const opts = { literal:true, align:right ? 'right' : 'left', font:bold ? 'bold' : 'label' };
                const w = r.textWidth && r.textWidth(text, size, opts);
                if (w > width) size = Math.floor(size * width / w);
                r.text(text, x, y, size, color, opts);
            }
            const blue = '#8dd8ff', white = '#edf5ff', dim = '#a8bed4';
            label(TITLE + (details ? ' · Коды и счётчики' : ''), 56, 88, 37, 920, t.text, false, true);
            label(s.state, 1544, 88, 30, 550, s.active ? blue : t.text, true, true);
            const hint = details ? 'Последний столбец показывает число чтений с цветом. Коды камеры приведены без расшифровки.' :
                !s.started ? 'Запустите проверку на 15 минут. Данные останутся в машине.' :
                s.active ? 'Данные остаются в машине. На стоянке сфотографируйте QR-код после проверки.' :
                'На стоянке сфотографируйте QR-код. Новый запуск очистит эти результаты.';
            const road = !details && !s.started && light.road && light.road();
            label(road || hint, 56, 126, 25, 1488, t.dim);
            const cols = details ?
                [['red','Красный'], ['redYellow','Кр. + жёлт.'], ['yellow','Жёлтый'], ['green','Зелёный'],
                    ['unknown','Неизв.'], ['empty','Пусто'], ['special','Особые'], ['suppressed','Скрыто'],
                    ['invalid','Ошибки'], ['getColors','В чтениях']] :
                [['link','Связь'], ['notify','Сообщений'], ['get','Чтений'], ['colors','С цветом'],
                    ['changes','Смен цвета'], ['age','Давность'], ['ageColor','Давность цвета']];
            const rows = details ? 4 : 6, stride = details ? 31 : 35;
            const width = details ? 126 : 170;
            r.roundRect(56, 143, 1488, details ? 168 : 248, 16, '#111e2e');
            label('Источник', 78, 171, 23, 184, dim);
            cols.forEach((c, i) => {
                const x = 1520 - (cols.length - 1 - i) * width;
                label(c[1], x, 171, 23, width - 12, dim, true);
            });
            for (let i = 0; i < rows; i++) {
                const y = 171 + (i + 1) * stride, row = s.rows[i];
                label(LABELS[i], 78, y, 25, details ? 179 : 233, white, false, true);
                cols.forEach((c, j) => {
                    const x = 1520 - (cols.length - 1 - j) * width, k = c[0];
                    const text = k === 'link' ? LINKS[row.link] : row[k] || DASH;
                    const color = text === DASH || text === '0' ? dim : k === 'link' ?
                        (row.link === 'ok' ? blue : white) : k === 'age' || k === 'ageColor' ? white : blue;
                    label(text, x, y, 25, width - 12, color, true, k !== 'link');
                });
            }
            if (details) {
                label('Коды BMW', 58, 344, 24, 164, white, false, true);
                const codes = s.codes.map(n => n === '-' ? DASH : n);
                label('Ассистент ' + codes[0] + '    UCC ' + codes[1] + '    Перезапуск ' + codes[2],
                    58, 378, 23, 456, dim);
                ['Цвет', 'Направление', 'Стрелка', 'Качество'].forEach((key, i) => {
                    const x = 547 + (i % 2) * 504, y = 344 + Math.floor(i / 2) * 34;
                    label('Камера · ' + key, x, y, 23, 200, white);
                    label(s.samples[i].join(' ') || DASH, x + 485, y, 23, 272, blue, true, true);
                });
            }
            const buttons = [s.active ? 'Стоп' : 'Запустить · 15 мин', details ? 'К каналам' : 'Коды и счётчики', 'QR-код отчёта', 'Назад'];
            buttons.forEach((text, i) => {
                const x = 56 + 376 * i, y = 408, w = 360, h = 76;
                const enabled = i !== 2 || s.started, selected = enabled && focus === i;
                r.roundRect(x, y, w, h, 16, !enabled ? '#111923' : selected ? '#095e96' : '#1a283a');
                if (selected) r.strokeRoundRect(x, y, w, h, 16, 3, '#88d1ff');
                r.text(text, x + w / 2, y + 47, 26, enabled ? '#ffffff' : '#85909f',
                    { literal:true, font:'bold', align:'center' });
                targets.push({x,y,w,h,act: () => enabled && select(i, s.active)});
            });
            return targets;
        },
    };
    return page;
}

module.exports = { panel, native, report };
