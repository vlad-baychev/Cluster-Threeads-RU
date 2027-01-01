// SPDX-License-Identifier: MIT
'use strict';

// These stay on the head unit. The navigation session and its sender never see them.
const COLUMNS = [
    [['cruise', 'Круиз-контроль'], ['target', 'Цель ACC'], ['bars', 'Деления дистанции'],
        ['speed', 'Задание скорости'], ['arrows', 'Стрелки смены полосы']],
    [['next', 'Следующий лимит'], ['noPassing', 'Запрет обгона'], ['belts', 'Ремни'],
        ['parking', 'Парктроники'], ['sides', 'Сигналы зеркал']],
    [['traffic', 'Объекты вокруг'], ['gap', 'Дистанция впереди'], ['rpm', 'Обороты'],
        ['oil', 'Масло'], ['packets', 'Пакеты дисплея BMW']],
];

function snapshot(read) {
    const data = read() || {}, counts = {}, src = data.counts || {};
    COLUMNS.forEach(column => column.forEach(row => {
        const k = row[0];
        counts[k] = Number.isSafeInteger(src[k]) && src[k] >= 0 ? src[k] : 0;
    }));
    const d = data.dassCode;
    const dass = d && (d.unit === 1 || d.unit === 0) && Number.isInteger(d.raw) && d.raw >= 30 && d.raw <= 2600 ?
        'D' + d.unit + '  ' + d.raw : null;
    return { enabled: data.enabled === true, counts, dass, check: data.check, music: data.music, channels: data.channels,
        lim: Number.isInteger(data.limRaw) && data.limRaw > 0 && data.limRaw < 65535 ? data.limRaw : null,
        raw: Number.isInteger(data.speedRaw) && data.speedRaw >= 0 && data.speedRaw < 65535 ? data.speedRaw : '—' };
}

// The local QR intentionally contains counts only. No raw fields or vehicle identifiers.
function report(read) {
    const counts = snapshot(read).counts;
    return Object.keys(counts).map(k => k + '=' + counts[k]).join('\n');
}

function raw(s) {
    if (s.channels) return 'Последние данные LIM за 15 мин';
    if (s.dass) return 'LIM · последние коды   BMW  ' + (s.lim || '—') + '     ' + s.dass;
    return s.lim ? 'LIM · последний код BMW   ' + s.lim : 'Круиз · последний код BMW   ' + s.raw;
}

function native(read) {
    const s = snapshot(read), n = s.counts;
    if (s.channels) return {
        title: 'Сигналы BMW · ' + (s.enabled ? 'последние данные LIM' : 'подсчёт выключен'),
        check: s.check,
        note: [raw(s), s.check ? s.check.info : 'Круиз ' + n.cruise + '   Задание ' + n.speed, s.music].join('\n'),
        reason: s.channels.join('\n')
    };
    return {
        title: 'Сигналы BMW · ' + (s.enabled ? 'идёт подсчёт' : 'подсчёт выключен'),
        check: s.check,
        note: s.check ? [raw(s), s.check.info, s.music].join('\n') : [raw(s), 'Круиз ' + n.cruise + '   Цель ' + n.target + '   Деления ' + n.bars,
            'Задание ' + n.speed + '   Стрелки ' + n.arrows + '   Лимит ' + n.next].join('\n'),
        reason: [s.check ? 'Круиз ' + n.cruise + '   Задание ' + n.speed + '   Цель ACC ' + n.target + '   Лимит ' + n.next :
            'Обгон ' + n.noPassing + '   Ремни ' + n.belts + '   Парктроники ' + n.parking,
            'Зеркала ' + n.sides + '   Объекты ' + n.traffic + '   Дистанция ' + n.gap,
            'Обороты ' + n.rpm + '   Масло ' + n.oil + '   Пакеты ' + n.packets].join('\n'),
    };
}

function qrSheet(ctx, read) {
    return require('./kit/qrlog').qrLogSheet({
        plain: true, text: () => report(read), app: 'Threeads BMW', version: ctx.spec.version,
        title: 'Сигналы BMW',
        help: ['На стоянке отсканируйте код камерой телефона.', 'В QR-коде только счётчики сигналов.'],
    });
}

function panel(ctx, read, back) {
    let focus = 0, choice = null;
    function select(i) {
        focus = i;
        if (i === 0) return back();
        if (i === 2) {
            if (choice && choice.ready) choice.confirm();
            focus = 0;
            return;
        }
        ctx.sheet(qrSheet(ctx, read));
    }
    return {
        title: 'Сигналы BMW',
        top() { return focus === 0; },
        back,
        move(d) { focus = Math.max(0, Math.min(choice && choice.ready ? 2 : 1, focus + d)); },
        press() { return select(focus); },
        draw(r, t) {
            const s = snapshot(read), targets = [];
            r.clear(t.bg);
            function line(text, x, y, size, width, color, right, bold) {
                const opts = { literal: true, align: right ? 'right' : 'left', font: bold ? 'bold' : 'label' };
                const w = r.textWidth && r.textWidth(text, size, opts);
                if (w > width) size = Math.floor(size * width / w);
                r.text(text, x, y, size, color, opts);
            }
            const channels = s.channels;
            const title = channels && ctx.spec ? 'Сигналы BMW · ' + ctx.spec.version : 'Сигналы BMW';
            line(title, 56, 93, 37, 600, t.text, false, true);
            line(raw(s), 1544, 93, 29, 780, t.text, true, true);
            choice = s.check;
            if (channels && s.enabled) line(choice ? choice.info : 'Коды только для диагностики',
                56, 133, 25, 1488, t.dim);
            else if (choice) line(choice.info, 56, 136, 26, 1488, t.dim);
            else line(s.enabled ? 'Идёт подсчёт обновлений. Числа показывают, сколько раз поступали данные.' :
                'Подсчёт выключен. На стоянке выберите «Настройки → Ассистенты BMW → Только диагностика».',
            56, 136, 26, 1488, t.dim);
            const names = { cruise: 'Круиз BMW 2', speed: 'Задание BMW 2', packets: 'Пакеты BMW 2' };
            COLUMNS.forEach((column, i) => {
                const x = 56 + 502 * i;
                if (channels) line(channels[i], x + 4, 174, 27, 478, '#8dd8ff', false, true);
                r.roundRect(x, channels ? 192 : 160, 484, channels ? 194 : 220, 16, '#111e2e');
                column.forEach((row, j) => {
                    const y = channels ? 221 + 36 * j : 193 + 42 * j, n = s.counts[row[0]];
                    line(channels && names[row[0]] || row[1], x + 20, y, 26, 292, '#e1ecf9');
                    line(String(n), x + 464, y, 28, 140, n ? '#8dd8ff' : '#9aabba', true, true);
                });
            });
            const canCheck = choice && choice.ready;
            const labels = ['Назад', 'QR-код BMW'];
            if (canCheck) labels.push(choice.label);
            else if (focus === 2) focus = 0;
            line(s.music || 'Данные остаются в машине. В QR-коде только счётчики.', 56, 453, 25, canCheck ? 470 : 790, t.dim);
            labels.forEach((label, i) => {
                const x = (canCheck ? 540 : 872) + i * 344, y = 406, w = 328, h = 76;
                r.roundRect(x, y, w, h, 16, focus === i ? '#095e96' : '#1a283a');
                if (focus === i) r.strokeRoundRect(x, y, w, h, 16, 3, '#88d1ff');
                r.text(label, x + w / 2, y + 47, i === 2 ? 22 : 26, '#ffffff', { literal: true, font: 'bold', align: 'center' });
                targets.push({ x, y, w, h, act: () => select(i) });
            });
            return targets;
        },
    };
}

module.exports = { panel, native, report };
