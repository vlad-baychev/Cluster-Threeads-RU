'use strict';
// node test/map_position_ru.test.js
const assert = require('assert');
const L = require('../apps/threeads_cluster/layout');
const { Theme } = require('../apps/threeads_cluster/theme');
const { FakeCR } = require('../apps/threeads_cluster/fake_cr');
const { compose, fakeMap } = require('../apps/threeads_cluster/preview');
const S = require('../apps/threeads_cluster/shaders');
const app = require('../apps/threeads_cluster/app.json');
const controls = require('../apps/threeads_cluster/map_controls');
const ru = require('../kit/runtime/locales/ru.json');
const modes = ['balanced', 'compact', 'classic', 'native', 'full', 'frame'];
const size = app.settings.find((s) => s.key === 'mapsize');
assert.strictEqual(size.default, 'balanced');
assert.deepStrictEqual(size.options.map((o) => o[0]).sort(), modes.slice().sort());
assert.strictEqual(ru[size.options.find((o) => o[0] === 'native')[1]], 'Чёткий 1:1');
assert.strictEqual(ru[size.options.find((o) => o[0] === 'full')[1]], 'Во всю высоту · шире');
assert.strictEqual(new Set(modes.map(L.mapPositionKey)).size, modes.length);
assert.strictEqual(L.mapPositionKey('native'), 'mapPosNative');
for (const bad of [null, 'toString', '__proto__', 'unknown']) {
    assert.deepStrictEqual(L.mapLayout(bad), L.mapLayout('balanced'));
}
const map = fakeMap();
const at = (cv, x, y) => Array.from(cv.d.slice((y * cv.w + x) * 4, (y * cv.w + x) * 4 + 3));
const marker = (h) => [h.x + (544 - h.src_x) * h.w / h.src_w, h.y + (240 - h.src_y) * h.h / h.src_h];
const clock = () => Date.UTC(2026, 11, 12, 12, 0, 0);

for (const mode of modes) {
    const b = L.mapLimits(mode);
    const get = (value) => L.hostOpts(L.mapLayout(mode, value));
    const setting = app.settings.find((s) => s.key === L.mapPositionKey(mode));
    assert.ok(setting.hidden);
    assert.ok(controls.isPositionKey(setting.key));
    assert.strictEqual(setting.default, '0,' + b.bottom);
    const original = get('0,0'), zero = marker(original);
    assert.strictEqual(original.y, 0);
    assert.strictEqual(get().y + get().h, 720);
    assert.strictEqual(get().y, b.bottom);
    for (const bad of [false, null, '', '4,5,6', '80,', '-', '[1,2]', '0x10,2', {}, NaN]) {
        assert.deepStrictEqual(get(bad), get());
    }
    assert.deepStrictEqual(L.mapPosition(mode, '-1000,1234'), { x: b.left, y: b.down });
    for (const step of [4, 20, 40]) {
        const move = (p, cmd) => L.moveMap(mode, p, cmd, step);
        const p = move(move(setting.default, 'left'), 'up');
        assert.strictEqual(p, -step + ',' + (b.bottom - step));
        assert.strictEqual(move(move(p, 'right'), 'down'), setting.default);
        assert.strictEqual(move(p, 'bottom'), -step + ',' + b.bottom);
        assert.strictEqual(move(p, 'top'), -step + ',0');
        assert.strictEqual(move(p, 'reset'), setting.default);
    }
    console.log('ok ' + mode + ': saved defaults, recovery, step sizes, top, bottom and reset');

    for (let x = b.left; x <= b.right; x += 4) {
        for (let y = b.up; y <= b.down; y += 4) {
            const h = get(x + ',' + y);
            for (const n of [h.x, h.y, h.w, h.h, h.src_x, h.src_y, h.src_w, h.src_h]) {
                assert.ok(Number.isInteger(n) && n >= 0 && n % 2 === 0);
            }
            assert.ok(h.w >= 64 && h.h >= 32 && h.src_w >= 64 && h.src_h >= 32);
            assert.ok(h.x + h.w <= L.B8.free.x - 2 && h.y + h.h <= L.PANEL.h);
            assert.ok(h.src_x + h.src_w <= L.MAP_SRC.w && h.src_y + h.src_h <= L.MAP_SRC.h);
            assert.ok(!Object.keys(h).some((k) => k.indexOf('edge_') === 0));
            const car = marker(h);
            if (mode === 'native') {
                assert.strictEqual(h.w, h.src_w);
                assert.strictEqual(h.h, h.src_h);
                assert.strictEqual(h.w % 4, 0, 'WOC rounds hosted widths down to a multiple of four');
                assert.strictEqual(h.x - h.src_x, x);
                assert.strictEqual(h.y - h.src_y, y);
            }
            assert.ok(Math.abs(car[0] - zero[0] - x) <= 1.6 && Math.abs(car[1] - zero[1] - y) <= 1.6,
                'video centre follows position ' + x + ',' + y);
            const ratio = mode === 'full' ? (1184 / 840) / (720 / 480) :
                mode === 'frame' ? (1184 / 1088) / (720 / 480) : 1;
            if (mode === 'frame' && !x && !y) {
                assert.deepStrictEqual([h.x, h.y, h.w, h.h], [0, 0, 1184, 720]);
                assert.deepStrictEqual([h.src_x, h.src_y, h.src_w, h.src_h], [0, 0, 1088, 480]);
            }
            assert.ok(Math.abs(h.w / h.src_w / (h.h / h.src_h) - ratio) < 0.006);
            if (mode === 'full') {
                assert.deepStrictEqual([h.x, h.w, h.src_w], [0, 1184, 840]);
                if (!y) assert.deepStrictEqual([h.y, h.h, h.src_y, h.src_h], [0, 720, 0, 480]);
            }
        }
    }
    console.log('ok ' + mode + ': every reachable position fits the source, panel and 4:2:0 sampling');

    const cr = new FakeCR();
    const th = new Theme(cr, { mapSize: mode, timers: false, now: clock, lang: 'ru' }).build();
    th.setReady(true); th.setPhone(true); cr.serviceHost('panel');
    const old = cr.hosts.get('map').opts;
    const stock = compose(new FakeCR(), null, false);
    const before = cr.msgs.length;
    th.setMapPosition(setting.default);
    assert.strictEqual(before, cr.msgs.length);
    th.setMapPosition('0,-40');
    assert.ok(!th.open);
    th.setMapPosition(setting.default);
    assert.ok(th.open, 'rapid undo without a new placement announcement');
    th.setMapPosition('-40,-20');
    const h = cr.hosts.get('map').opts;
    assert.deepStrictEqual(h, get('-40,-20'));
    const gaps = () => cr.layers.get(th.refs.bg).uniforms.u_gap;
    assert.deepStrictEqual(gaps(), [0, b.bottom + 20]);
    assert.ok(!th.open);
    const placed = (o) => cr.emit('host', 'map', Object.assign({}, o, { shown: 1, into: 'panel' }));
    placed(old);
    assert.ok(!th.open, 'delayed old placement must not open');
    placed(h);
    assert.ok(th.open, 'ownership did not change so no repeated hosting event');
    assert.ok(cr.msgs.slice(before).every((m) => ['uniform', 'host'].indexOf(m.op) >= 0));
    const cv = compose(cr, map, true), fallback = compose(cr, null, false);
    assert.deepStrictEqual(at(cv, 360, 713), [11, 15, 21]);
    assert.deepStrictEqual(at(cv, 300, 240), at(map, h.src_x + Math.floor(300.5 * h.src_w / h.w),
        h.src_y + Math.floor(240.5 * h.src_h / h.h)));
    assert.deepStrictEqual(at(fallback, 400, 690), [11, 15, 21]);
    assert.deepStrictEqual(at(cv, 1300, 690), at(stock, 1300, 690));
    assert.deepStrictEqual(at(cv, 1710, 368), at(fallback, 1710, 368));
    cr.emit('disconnected');
    th.setMapPosition('80,40');
    placed(get('80,40'));
    assert.ok(!th.open);
    cr.serviceHost('panel');
    assert.ok(th.open);
    assert.deepStrictEqual(gaps(), [40, Math.max(0, b.bottom - 40)]);
    // Measure the ETA shade over real video, away from the lower gap.
    th.setMapPosition(setting.default);
    cr.serviceHost('panel');
    assert.deepStrictEqual(gaps(), [b.bottom, 0]);
    th.setTurn({ kind: 'turn', dir: 'RIGHT', dist: '300', unit: 'm', road: 'Лесная улица' }, { travelS: 840, distM: 6200 });
    const shade = () => S.js.bg(cr.layers.get(th.refs.bg).uniforms)(355, 680)[3];
    assert.ok(shade() > 0.6 && shade() < 0.7);
    th.setTurn(null, null);
    assert.strictEqual(shade(), 0);
    th.stop();
    console.log('ok ' + mode + ': live pan, stale host, missing video, speed, gear, reconnect and ETA shade');
}

{
    const cr = new FakeCR();
    const th = new Theme(cr, { mapSize: 'full', timers: false, now: clock, lang: 'ru' }).build();
    th.setReady(true); th.setPhone(true); cr.serviceHost('panel'); cr.cutouts.clear();
    assert.ok(th.open);
    const h = cr.hosts.get('map').opts;
    assert.deepStrictEqual([h.src_x, h.src_y, h.src_w, h.src_h], [72, 0, 840, 480]);
    const cv = compose(cr, map, true), stock = compose(new FakeCR(), null, false);
    for (const y of [0, 1, 16, 110, 239, 240, 460, 704, 719]) {
        for (const x of [260, 360, 530, 710]) {
            assert.deepStrictEqual(at(cv, x, y), at(map, 72 + Math.floor((x + 0.5) * 840 / 1184),
                Math.floor((y + 0.5) * 480 / 720)));
        }
    }
    assert.deepStrictEqual(at(cv, 1300, 690), at(stock, 1300, 690));
    th.setMapPosition('40,0');
    assert.ok(th.open);
    assert.strictEqual(cr.hosts.get('map').opts.src_x, 44);
    const health = { cp: 1, carplay: 1, cluster: 1, guidance: 0 };
    const snapshot = require('../apps/threeads_cluster/nav_report').capture({}, th, health, true, true, false);
    assert.deepStrictEqual([snapshot.size, snapshot.srcW, snapshot.srcH, snapshot.w, snapshot.h],
        ['classic', 840, 480, 1184, 720]);
    th.stop();
    console.log('ok full: scanlines at both edges, stock gear, crop-only move and v1 diagnostics');
}
