// SPDX-License-Identifier: MIT
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Module = require('module');
const { Recorder, play } = require('../kit/runtime/record');
const { Canvas } = require('../kit/runtime/canvas');
const { attach } = require('../apps/threeads_cluster/nav_report_ui');
const BMW = require('../apps/threeads_cluster/drive_diag');
const spec = require('../apps/threeads_cluster/app.json');

const example = { enabled: true, speedRaw: 847, other: 'PRIVATE', counts: {
    cruise: 142, target: 101, bars: 107, speed: 117, arrows: 4, next: 15, noPassing: 2,
    belts: 124, parking: 0, sides: 27, traffic: 628, gap: 352, rpm: 414, oil: 62, packets: 152,
    other: 'PRIVATE',
} };
const read = () => example;
const report = BMW.report(read);
assert.strictEqual(report.split('\n').length, 15);
Object.keys(example.counts).filter(k => k !== 'other').forEach(k => {
    assert.ok(report.split('\n').includes(k + '=' + example.counts[k]));
});
assert.ok(!/847|PRIVATE|speedRaw/.test(report));
assert.strictEqual(BMW.report(() => ({ counts: { next: -1, oil: 'PRIVATE', speed: NaN } })),
    BMW.report(() => null));
assert.ok(BMW.native(() => ({ speedRaw: 65535 })).note.includes('—'));
console.log('ok BMW report has only allowlisted numeric counters, no raw speed or unknown fields');

function menu(gpu) {
    const m = { clicks: {}, cells: {}, enabled: {}, starts: 0 };
    const ui = {
        text(id, v) { m.cells[id] = v; },
        enabled(id, v) { m.enabled[id] = v; },
        onClick(id, fn) { m.clicks[id] = fn; },
        onVisible(fn) { m.visible = on => fn('NAV_DIAG', on); },
        open(id) { assert.strictEqual(id, 'NAV_DIAG'); },
    };
    attach({ spec, ui, sheet(sh) { if (gpu) m.sheet = sh; return gpu; },
        loop(id, fps, fn) { m.tick = fn; } }, {
        status() { return { host: 'nav.example.org', reason: 'НАВИГАЦИЯ' }; },
        start() { m.starts++; }, text() { throw new Error('unexpected navigation report'); },
    }, read);
    m.clicks.BTN_NAV_DIAG();
    return m;
}
const n = menu(false);
n.clicks.BTN_NAV_BMW();
assert.ok(n.cells.NAV_NOTE.includes('код BMW   847'));
assert.ok(n.cells.NAV_REASON.includes('Масло 62'));
assert.strictEqual(n.enabled.BTN_NAV_SEND, false);
n.clicks.BTN_NAV_SEND();
n.clicks.BTN_NAV_LOCAL();
assert.strictEqual(n.starts, 0);
example.enabled = false;
n.tick();
assert.ok(n.cells.NAV_DIAG_TITLE.includes('выключен') && n.cells.NAV_NOTE.includes('Круиз 142'));
n.clicks.BTN_NAV_BMW();
assert.ok(n.cells.NAV_NOTE.includes('НАВИГАЦИЯ'));
n.clicks.BTN_NAV_SEND();
n.clicks.BTN_NAV_BMW();
assert.ok(n.cells.NAV_REASON.includes('Без VIN') && !n.enabled.BTN_NAV_BMW);
n.visible(false); n.visible(true);
assert.ok(n.cells.NAV_NOTE.includes('НАВИГАЦИЯ'));
console.log('ok BMW native counter page keeps local values and cannot start navigation or bypass consent');

function paint(sheet, file) {
    const r = new Recorder(1600, 520), text = [];
    const draw = r.text.bind(r);
    r.text = (s, x, y, size, color, opts) => {
        const w = r.textWidth(s, size, opts), align = opts && opts.align;
        const left = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
        assert.ok(left >= 0 && left + w <= 1600 && y > 45 && y < 520, String(s));
        text.push(s);
        return draw(s, x, y, size, color, opts);
    };
    const targets = sheet.draw(r, { bg: '#090f18', text: '#ffffff', dim: '#abc3d9' });
    targets.forEach((v, i) => {
        assert.ok(v.x >= 0 && v.y >= 0 && v.x + v.w <= 1600 && v.y + v.h <= 520);
        targets.slice(0, i).forEach(b => assert.ok(v.x + v.w <= b.x || b.x + b.w <= v.x ||
            v.y + v.h <= b.y || b.y + b.h <= v.y));
    });
    if (file && process.env.RU_PREVIEW_DIR) {
        const cv = new Canvas(1600, 520);
        play(r.words(), cv);
        fs.writeFileSync(path.join(process.env.RU_PREVIEW_DIR, file + '.png'), cv.png());
    }
    return { targets, text: text.join('\n') };
}
const g = menu(true), nav = g.sheet;
assert.strictEqual(paint(nav).targets.length, 6);
paint(nav).targets[1].act();
paint(nav).targets[4].act();
assert.strictEqual(g.sheet, nav);
nav.back();
nav.move(2);
nav.press();
const page = g.sheet;
assert.notStrictEqual(page, nav);
assert.ok(paint(page).text.includes('Ассистенты BMW'));
example.enabled = true;
assert.ok(paint(page, 'diagnostics-bmw').text.includes('код BMW   847'));
assert.ok(page.top());
page.press();
assert.strictEqual(g.sheet, nav);
paint(nav).targets[4].act();
g.sheet.move(1);
const old = Module._load;
Module._load = function (id, parent, main) {
    if (id === './kit/qrlog') return require('../kit/runtime/qrlog');
    return old.call(this, id, parent, main);
};
try { g.sheet.press(); } finally { Module._load = old; }
const pages = g.sheet.contents();
assert.strictEqual(pages.length, 1);
assert.strictEqual(pages[0].toString(), 'Threeads BMW ' + spec.version + ' 1/1\n' + report);
assert.strictEqual(g.starts, 0);
console.log('ok BMW touch and iDrive pages, activation hint, single local QR and unchanged navigation consent');
