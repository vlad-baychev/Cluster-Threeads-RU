'use strict';
// node test/map_window_ru.test.js
const assert = require('assert');
const { Theme } = require('../apps/threeads_cluster/theme');
const { FakeCR } = require('../apps/threeads_cluster/fake_cr');
const { ClusterRender } = require('../apps/threeads_cluster/cluster_render_client');
const { compose, fakeMap } = require('../apps/threeads_cluster/preview');
const L = require('../apps/threeads_cluster/layout');
const app = require('../apps/threeads_cluster/app.json');
const option = app.settings.find((s) => s.key === 'mapsize');
const map = fakeMap();
const at = (cv, x, y) => Array.from(cv.d.slice((y * cv.w + x) * 4, (y * cv.w + x) * 4 + 3));
const stock = compose(new FakeCR(), null, false);
const clock = () => Date.UTC(2026, 11, 12, 12, 0, 0);

function assertWindow(th, expected) {
    assert.strictEqual(th.open, expected);
    assert.strictEqual(th.cr.layers.get(th.refs.bg).uniforms.u_shape[3], Number(expected));
}

for (const mode of ['classic', 'balanced', 'compact', 'native']) {
    const cr = new FakeCR();
    const th = new Theme(cr, { mapSize: mode, now: clock, timers: false, lang: 'ru' }).build();
    const h = cr.hosts.get('map').opts;
    const ref = th.refs.backing;
    const placement = Object.assign({}, h, { shown: 1, into: 'panel' });
    const live = () => cr.emit('hosting', 'map', { state: 'live', into: 'panel' });
    const placed = () => cr.emit('host', 'map', placement);
    const shown = () => cr.emit('layer', ref, 'shown');
    th.setPhone(true);
    th.setReady(true);
    placed(); live();
    assertWindow(th, false);
    shown();
    assertWindow(th, true);

    // Same host, different video states. The app receives NO notification when WOC hides only the video.
    // A renderer may advertise cutouts yet leave video behind the transparent
    // window. Exercise the real layers without the preview's final stock copy.
    cr.cutouts.clear();
    const idle = compose(cr, null, false);
    const visible = compose(cr, map, true);
    const box = L.B8.free, backing = cr.layers.get(ref).opts;
    assert.ok(h.x + h.w <= box.x - 2 && backing.x + backing.w <= box.x - 2);
    assert.ok(h.x + h.w <= backing.x + backing.w);
    for (const cv of [idle, visible]) {
        for (let y = box.y; y < box.y + box.h; y++) {
            const i = (cv.w * y + box.x) * 4, end = i + box.w * 4;
            assert.deepStrictEqual(cv.d.subarray(i, end), stock.d.subarray(i, end), mode + ': gear row ' + y);
        }
        assert.deepStrictEqual(at(cv, 1220, 130), [11, 15, 21], 'no stock gauges beyond the video');
    }
    const clearRight = Math.min(1000, h.x + h.w - th.v.map.vig);
    for (let x = 20; x <= clearRight; x += 37) {
        for (let y = h.y + 16; y < h.y + h.h - 16; y += 17) {
            assert.deepStrictEqual(at(idle, x, y), [11, 15, 21], mode + ': stock behind missing video');
            const sx = h.src_x + Math.floor((x + 0.5) * h.src_w / h.w);
            const sy = h.src_y + Math.floor((y - h.y + 0.5) * h.src_h / h.h);
            assert.deepStrictEqual(at(visible, x, y), at(map, sx, sy), mode + ': video covered');
        }
    }
    for (const cv of [idle, visible]) {
        assert.deepStrictEqual(at(cv, 1300, 700), at(stock, 1300, 700));
        assert.notDeepStrictEqual(at(cv, 340, 685), [0, 0, 0], 'no black bar under ETA');
    }
    assert.strictEqual(h.y + h.h, L.PANEL.h, 'bottom aligned by default');
    assert.deepStrictEqual(at(idle, 340, 685), [11, 15, 21]);
    assert.notDeepStrictEqual(at(visible, 340, 685), at(idle, 340, 685));
    assert.deepStrictEqual(at(idle, 1600, 360), at(visible, 1600, 360));
    assert.ok(h.x + h.w <= L.B8.gauges.speed.num.x && h.y + h.h <= L.PANEL.h);
    assert.ok(h.src_x + h.src_w <= L.MAP_SRC.w && h.src_y + h.src_h <= L.MAP_SRC.h);
    for (const dim of [h.w, h.h, h.src_x, h.src_y, h.src_w, h.src_h]) assert.strictEqual(dim % 2, 0);
    const car = (L.MAP_SRC.w / 2 - h.src_x) * h.w / h.src_w;
    assert.ok(car < L.CAMERA[0]);
    if (mode === 'native') {
        assert.deepStrictEqual([h.x, h.y, h.w, h.h], [0, 240, 1088, 480]);
        assert.deepStrictEqual([h.src_x, h.src_y, h.src_w, h.src_h], [0, 0, 1088, 480]);
        assert.strictEqual(car, h.w / 2);
        assert.deepStrictEqual(cr.layers.get(th.refs.bg).uniforms.u_gap, [240, 0]);
        assert.strictEqual(h.edge_top, undefined);
        for (let y = 0; y < 240; y += 7) {
            for (let x = 8; x < 950; x += 17) {
                assert.deepStrictEqual(at(visible, x, y), [11, 15, 21]);
            }
        }
        // Adjacent source pixels remain adjacent, without sampling a stretched frame.
        const start = ((h.y + 200) * visible.w + 20) * 4;
        const source = (200 * map.w + 20) * 4;
        assert.deepStrictEqual(visible.d.subarray(start, start + 900 * 4), map.d.subarray(source, source + 900 * 4));
    } else assert.ok(Math.abs(car - L.slantX(th.v, h.h / 2) / 2) < 40);
    if (mode !== 'classic') {
        assert.ok(Math.abs(h.w * h.src_h / h.h - h.src_w) <= 1, 'right crop rounded to the closest even source column');
        assert.ok(h.h < L.TURN_CARD.trip.y && h.src_w > L.hostOpts(L.B8).src_w);
        assert.strictEqual(h.w, mode === 'native' ? L.MAP_SRC.w : L.MAP_RIGHT);
    } else assert.deepStrictEqual(h, L.hostOpts(L.B8));
    if (mode === 'compact') assert.strictEqual(h.src_x, 0);
    console.log('ok ' + mode + ': uncovered fallback, active map, cutout, scale, camera and ETA');

    cr.emit('hosting', 'map', { state: 'waiting', reason: 'another host' });
    assertWindow(th, false);
    live(); assertWindow(th, true);
    cr.emit('host', 'map', Object.assign({}, placement, { x: 8 }));
    assertWindow(th, false);
    placed(); assertWindow(th, true);
    cr.emit('layer', ref, 'suspended');
    assertWindow(th, false);
    shown(); assertWindow(th, true);
    cr.emit('disconnected');
    assertWindow(th, false);
    cr.emit('ready'); shown(); live();
    assertWindow(th, false);
    placed(); assertWindow(th, true);
    cr.emit('refused', 'layer', ref, 'pixel memory full');
    assertWindow(th, false);
    shown(); assertWindow(th, true);
    cr.emit('refused', 'host', 0, 'not available');
    assertWindow(th, false);
    placed(); assertWindow(th, true);
    cr.emit('quarantine', 'temporarily held');
    assertWindow(th, false);
    cr.emit('quarantine', '');
    assertWindow(th, false);
    th.stop();
    console.log('ok ' + mode + ': waiting, ownership, lost layer, reconnect, refusal and quarantine');
}

// Use the production encoder and event parser over an in-memory wire. A disconnected
// session must not replay an open mask while its new backing has no pixels.
const actual = new ClusterRender(app.id);
const theme = new Theme(actual, { now: clock, timers: false, lang: 'ru' }).build();
const wire = [];
actual.sock = { write: (msg) => { wire.push(msg); return true; }, destroy() {} };
actual.connected = true;
const event = (ev) => {
    const body = Buffer.from(JSON.stringify(ev));
    const packet = Buffer.alloc(body.length + 5);
    packet.writeUInt32LE(body.length + 1, 0);
    packet[4] = 0x4a;
    body.copy(packet, 5);
    actual._data(packet.slice(0, 6));
    actual._data(packet.slice(6));
};
const hello = () => {
    actual._replay(false);
    event({ ev: 'hello', backend: 'id7', host_layers: 1, cutout: 1, text: 1 });
};
hello();
const messages = () => wire.filter((m) => m[4] === 0x4a).map((m) => JSON.parse(m.slice(5).toString()));
const backing = messages().find((m) => m.op === 'layer' && m.ref === theme.refs.backing);
assert.ok(backing.exclusive === 1 && backing.class === 'ambient' && backing.z === -1000);
const host = messages().find((m) => m.op === 'host');
assert.strictEqual(host.w, L.hostOpts(L.mapLayout(option.default)).w);
function verifyOrder() {
    const ops = messages().map((m) => m.op);
    assert.ok(ops.indexOf('cutout') >= 0 && ops.indexOf('cutout') < ops.indexOf('host'));
    assert.ok(messages().filter((m) => m.op === 'host').every((m) => m.x + m.w < L.B8.free.x));
}
verifyOrder();
const imageFrame = wire.find((m) => m[4] === 0x46);
assert.strictEqual(imageFrame.readUInt32LE(5), backing.ref);
assert.strictEqual(imageFrame.length - 19, 64);
for (let i = 22; i < imageFrame.length; i += 4) assert.strictEqual(imageFrame[i], 255);
event({ ev: 'layer', ref: backing.ref, state: 'shown' });
event({ ev: 'hosting', target: 'map', state: 'live', into: 'panel' });
event(Object.assign({ ev: 'host' }, host));
assert.ok(theme.open);
actual.connected = actual.ready = false;
actual.emit('disconnected');
wire.length = 0;
actual.connected = true;
hello();
verifyOrder();
const mask = messages().find((m) => m.op === 'uniform' && m.ref === theme.refs.bg && m.name === 'u_shape');
assert.strictEqual(mask.v.split(' ')[3], '0');
assert.ok(wire.some((m) => m[4] === 0x46 && m.readUInt32LE(5) === backing.ref));
theme.stop();
console.log('ok actual client: exclusive backing, video placement and closed mask on reconnect');
