// SPDX-License-Identifier: MIT
'use strict';
// node test/nav_report_ui.test.js
const assert = require('assert');
const Module = require('module');
const app = require('../apps/threeads_cluster/app.json');
const { attach } = require('../apps/threeads_cluster/nav_report_ui');
const HOST = 'nav.example.org';
const REPORT = 'RU test 123456abcdef\ncounts 3,1,1';
const items = app.screens.find((s) => s.name === 'NAV_DIAG').items.map((v) => v[1]);
assert.ok(app.screens.find((s) => s.name === 'MAIN').buttons.some((b) => b[0] === 'BTN_NAV_DIAG'));

function fixture(gpu, host) {
    const s = { running: false, remote: false, host: host, remaining: 0, code: '', delivery: '', reason: 'Сеанс не запущен', info: '' };
    const f = { s: s, clicks: {}, cells: {}, enabled: {}, starts: [], stops: 0, writes: 0 };
    const ui = {
        text(id, text) {
            assert.ok(id === 'NAV_DIAG_TITLE' || items.indexOf(id) >= 0);
            f.writes++;
            f.cells[id] = text;
        },
        enabled(id, yes) { f.enabled[id] = yes; },
        onClick(id, fn) { f.clicks[id] = fn; },
        onVisible(fn) { f.visible = (on) => fn('NAV_DIAG', on); },
        open(id) { f.opened = id; },
    };
    attach({
        spec: app, ui: ui,
        sheet(sh) { if (gpu) f.sheet = sh; return gpu; },
        loop(id, fps, tick) { assert.strictEqual(id, 'NAV_DIAG'); f.tick = tick; },
    }, {
        status() { return Object.assign({}, s); },
        start(remote) {
            f.starts.push(remote);
            Object.assign(s, { running: true, remote: remote, remaining: 900, code: '123456abcdef',
                delivery: remote ? 'Ожидание отправки' : 'Только в машине', reason: 'Нет подключения CarPlay', info: 'Карта 3 с' });
        },
        stop() { f.stops++; s.running = false; s.remote = false; },
        text() { return REPORT; },
    });
    f.draw = () => {
        const lines = [];
        const targets = f.sheet.draw({
            clear() {}, roundRect() {}, strokeRoundRect() {},
            text(line, x, y, size) {
                assert.ok(x > 0 && x < 1600 && y > 45 && y < 520 && size >= 20);
                lines.push(line);
            },
        }, { bg: '#000000', text: '#ffffff', dim: '#cccccc' });
        f.lines = lines.join('\n');
        return targets;
    };
    f.tap = (i) => f.draw()[i].act();
    f.clicks.BTN_NAV_DIAG();
    return f;
}

function test(name, fn) {
    const clock = Date.now;
    let now = 100000;
    Date.now = () => now;
    try { fn((ms) => { now += ms; }); } finally { Date.now = clock; }
    console.log('ok ' + name);
}

test('both menus show the last acknowledged interval, independently of the session timer', () => {
    const n = fixture(false, HOST), g = fixture(true, HOST);
    for (const f of [n, g]) Object.assign(f.s, { running: true, remote: true, remaining: 600,
        delivery: 'Доставлено', deliveredSec: 285 });
    n.visible(true);
    g.draw();
    const expected = 'Доставлено · данные на 4:45 от начала сеанса';
    assert.ok(n.cells.NAV_REASON.includes(expected) && g.lines.includes(expected));
    g.s.delivery = 'Нет связи mgu-uplink';
    g.draw();
    assert.ok(g.lines.includes(g.s.delivery) && !g.lines.includes(expected));
});

test('no destination: both interfaces keep the remote action inactive', (advance) => {
    const n = fixture(false, ''), g = fixture(true, '');
    assert.strictEqual(n.opened, 'NAV_DIAG');
    assert.strictEqual(n.enabled.BTN_NAV_SEND, false);
    assert.ok(n.cells.NAV_REASON.includes('Сервер не настроен'));
    n.clicks.BTN_NAV_SEND(); g.tap(1); advance(2000); n.clicks.BTN_NAV_SEND(); g.tap(1);
    assert.ok(g.lines.includes('Сервер не настроен'));
    assert.deepStrictEqual(n.starts.concat(g.starts), []);
    g.sheet.press();
    assert.deepStrictEqual(g.starts, [false]);
});

test('native status, countdown, summary and stop do not restart a session', () => {
    const f = fixture(false, HOST);
    f.visible(true);
    f.clicks.BTN_NAV_LOCAL();
    f.clicks.BTN_NAV_LOCAL(); f.clicks.BTN_NAV_SEND();
    assert.deepStrictEqual(f.starts, [false]);
    assert.ok(f.cells.NAV_DIAG_TITLE.includes('15:00'));
    assert.ok(f.cells.NAV_DIAG_TITLE.includes('123456abcdef'));
    assert.ok(f.cells.NAV_NOTE.includes('Нет подключения CarPlay'));
    f.s.remaining = 125;
    f.tick();
    assert.ok(f.cells.NAV_DIAG_TITLE.includes('2:05'));
    const writes = f.writes;
    f.tick();
    assert.strictEqual(f.writes, writes);
    f.clicks.BTN_NAV_STOP(); f.clicks.BTN_NAV_STOP();
    assert.strictEqual(f.stops, 1);
    f.clicks.BTN_NAV_RESULT();
    assert.ok(f.cells.NAV_NOTE.includes(f.s.info));
});

test('native remote consent expires, clears on close and rechecks the host', (advance) => {
    const f = fixture(false, HOST);
    const send = f.clicks.BTN_NAV_SEND;
    send();
    assert.ok(f.cells.NAV_NOTE.includes(HOST));
    assert.ok(f.cells.NAV_REASON.includes('Без VIN'));
    send(); advance(31000); send();
    f.visible(false); f.visible(true); advance(2000); send();
    f.s.host = 'new.example.org'; advance(2000); send();
    assert.strictEqual(f.starts.length, 0);
    assert.ok(f.cells.NAV_NOTE.includes(f.s.host));
    advance(2000); send();
    assert.deepStrictEqual(f.starts, [true]);
    assert.ok(f.cells.NAV_REASON.includes('Ожидание отправки'));
});

test('rotary and touch require a separate confirmation and honor cancellation', (advance) => {
    const f = fixture(true, HOST);
    f.sheet.move(1); f.sheet.press(); f.draw();
    assert.ok(f.lines.includes(HOST) && f.lines.includes('Разрешить отправку'));
    advance(2000); f.sheet.press();  // default focus is cancel
    f.tap(1); f.tap(1); advance(2000); f.sheet.back();
    assert.deepStrictEqual(f.starts, []);
    f.tap(1); advance(2000); f.sheet.move(1); f.sheet.press();
    f.tap(0); f.tap(1);
    assert.deepStrictEqual(f.starts, [true]);
    assert.ok(f.lines.includes('123456abcdef'));
    f.sheet.move(-1); f.sheet.press();
    assert.strictEqual(f.stops, 1);
    f.sheet.move(-1);
    assert.ok(f.sheet.top());
    assert.strictEqual(f.sheet.press(), 'close');
    assert.strictEqual(f.sheet.back(), 'close');
});

test('the QR sheet encodes the compact report, independent of the app log', () => {
    const f = fixture(true, HOST);
    f.tap(0); f.tap(2);
    const load = Module._load;
    Module._load = function (id, parent, main) {
        if (id === './kit/qrlog') return require('../kit/runtime/qrlog');
        return load.call(this, id, parent, main);
    };
    try { f.tap(3); } finally { Module._load = load; }
    const pages = f.sheet.contents();
    assert.strictEqual(pages.length, 1);
    assert.strictEqual(pages[0].toString(), 'Threeads NAV ' + app.version + ' 1/1\n' + REPORT);
    assert.deepStrictEqual(f.starts, [false]);
});

test('lane counters appear on both menus and consent keeps its privacy notice', () => {
    const n = fixture(false, HOST), g = fixture(true, HOST);
    const line = 'Полосы    Сообщений 23    Распознано 2    В списках 1    Кадров с полосами 4';
    for (const f of [n, g]) Object.assign(f.s, { code: '123456abcdef', laneInfo: line, info: 'Карта 3/3    Полосы 2' });
    n.visible(true);
    g.draw();
    assert.ok(n.cells.NAV_NOTE.includes(line) && g.lines.includes(line));
    n.clicks.BTN_NAV_RESULT();
    assert.ok(n.cells.NAV_NOTE.includes(n.s.info) && n.cells.NAV_NOTE.includes(line));
    n.clicks.BTN_NAV_SEND();
    g.tap(1);
    g.draw();
    assert.ok(!n.cells.NAV_NOTE.includes(line) && !g.lines.includes(line));
    assert.ok(n.cells.NAV_REASON.includes('Без VIN') && g.lines.includes('Без VIN'));
});
