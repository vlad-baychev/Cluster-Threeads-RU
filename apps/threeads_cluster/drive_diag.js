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
    return { enabled: data.enabled === true, counts, dass,
        lim: Number.isInteger(data.limRaw) && data.limRaw > 0 && data.limRaw < 65535 ? data.limRaw : null,
        raw: Number.isInteger(data.speedRaw) && data.speedRaw >= 0 && data.speedRaw < 65535 ? data.speedRaw : '—' };
}

// The local QR intentionally contains counts only. No raw fields or vehicle identifiers.
function report(read) {
    const counts = snapshot(read).counts;
    return Object.keys(counts).map(k => k + '=' + counts[k]).join('\n');
}

function raw(s) {
    if (s.dass) return 'LIM · последние коды   BMW  ' + (s.lim || '—') + '     ' + s.dass;
    return s.lim ? 'LIM · последний код BMW   ' + s.lim : 'Круиз · последний код BMW   ' + s.raw;
}

function native(read) {
    const s = snapshot(read), n = s.counts;
    return {
        title: 'Сигналы BMW · ' + (s.enabled ? 'идёт подсчёт' : 'подсчёт выключен'),
        note: [raw(s), 'Круиз ' + n.cruise + '   Цель ' + n.target + '   Деления ' + n.bars,
            'Задание ' + n.speed + '   Стрелки ' + n.arrows + '   Лимит ' + n.next].join('\n'),
        reason: ['Обгон ' + n.noPassing + '   Ремни ' + n.belts + '   Парктроники ' + n.parking,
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
    let focus = 0;
    function select(i) {
        focus = i;
        if (i === 0) return back();
        ctx.sheet(qrSheet(ctx, read));
    }
    return {
        title: 'Сигналы BMW',
        top() { return focus === 0; },
        back,
        move(d) { focus = Math.max(0, Math.min(1, focus + d)); },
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
            line('Сигналы BMW', 56, 93, 37, 600, t.text, false, true);
            line(raw(s), 1544, 93, 29, 780, t.text, true, true);
            line(s.enabled ? 'Идёт подсчёт обновлений. Числа показывают, сколько раз поступали данные.' :
                'Подсчёт выключен. На стоянке выберите «Настройки → Ассистенты BMW → Только диагностика».',
            56, 136, 26, 1488, t.dim);
            COLUMNS.forEach((column, i) => {
                const x = 56 + 502 * i;
                r.roundRect(x, 160, 484, 220, 16, '#111e2e');
                column.forEach((row, j) => {
                    const y = 193 + 42 * j, n = s.counts[row[0]];
                    line(row[1], x + 20, y, 26, 292, '#e1ecf9');
                    line(String(n), x + 464, y, 28, 140, n ? '#8dd8ff' : '#9aabba', true, true);
                });
            });
            line('Данные остаются в машине. В QR-коде только счётчики.', 56, 453, 25, 790, t.dim);
            ['Назад', 'QR-код BMW'].forEach((label, i) => {
                const x = 872 + i * 344, y = 406, w = 328, h = 76;
                r.roundRect(x, y, w, h, 16, focus === i ? '#095e96' : '#1a283a');
                if (focus === i) r.strokeRoundRect(x, y, w, h, 16, 3, '#88d1ff');
                r.text(label, x + w / 2, y + 47, 26, '#ffffff', { literal: true, font: 'bold', align: 'center' });
                targets.push({ x, y, w, h, act: () => select(i) });
            });
            return targets;
        },
    };
}

module.exports = { panel, native, report };
