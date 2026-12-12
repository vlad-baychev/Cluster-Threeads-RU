'use strict';
/* node test/hud.test.js - 0.18.0: the turn on the HUD (hud.js, card.js), with a fake cluster-render client. */
const assert = require('assert');
const Hud = require('../apps/threeads_cluster/hud');
const Card = require('../apps/threeads_cluster/card');
const app = require('../apps/threeads_cluster/app.json');

let n = 0;
function test(name, fn) { fn(); n++; console.log('ok ' + name); }

function fakeClient() {
    const calls = [];
    class C {
        constructor(id) { this.id = id; this.targets = 'panel,hud'; this.h = {}; calls.push(['new', id]); C.last = this; }
        on(e, f) { this.h[e] = f; }
        connect() { calls.push(['connect']); }
        image(o) { calls.push(['image', o]); return 7; }
        pixels(ref, rects, px) { calls.push(['pixels', ref, rects, px.length]); return true; }
        set(ref, o) { calls.push(['set', ref, o]); }
        drop(ref) { calls.push(['drop', ref]); }
        close() { calls.push(['close']); }
    }
    C.calls = calls;
    return C;
}
const log = { info() {}, warn() {} };
const M = { kind: 'turn', dir: 'right', dist: '450', unit: 'm', road: 'Strada Exemplu' };

test('placement: bottom right corner, 150 % at most', () => {
    const p1 = Hud.placeOf(0, 0, 1);
    assert.deepStrictEqual(p1, { x: 672 - Card.CW, y: 356 - Card.CH, w: Card.CW, h: Card.CH });
    const p15 = Hud.placeOf(0, 0, 1.5), p2 = Hud.placeOf(0, 0, 2);
    assert.strictEqual(p15.w, Math.round(Card.CW * 1.5));
    assert.deepStrictEqual(p2, p15, '200 % is cut to 150 %');
    assert.strictEqual(Hud.placeOf(0, 0, 0.5).w, Card.CW, 'not under 100 %');
    const far = Hud.placeOf(-9999, -9999, 1);
    assert.ok(far.x >= 0 && far.y >= 0, 'stays in the scene');
});

test('settings: off by default, sizes up to 150 %', () => {
    const s = (k) => app.settings.filter((x) => x.key === k)[0];
    assert.strictEqual(s('hud').default, 'off');
    assert.ok(Math.max.apply(null, s('hudSize').steps) <= 150 && s('hudSize').default <= 150);
    ['hudEta', 'hudX', 'hudY', 'hudPalette'].forEach((k) => assert.ok(s(k), k));
});

test('update: layer made once, then only what changed; nothing to show: layer dropped', () => {
    const C = fakeClient();
    let t = 0;
    const hud = Hud.create(log, { Client: C, now: () => t, place: () => ({ dx: 0, dy: 0, scale: 1.5 }) });
    assert.ok(hud.update(M, { at: '14:35', left: '12 min' }, { palette: 'colour' }));
    assert.strictEqual(C.calls[0][1], Hud.CLIENT_ID);
    const img = C.calls.filter((c) => c[0] === 'image');
    assert.strictEqual(img.length, 1);
    assert.strictEqual(img[0][1].target, 'hud'); assert.strictEqual(img[0][1].w, Math.round(Card.CW * 1.5));
    const px = () => C.calls.filter((c) => c[0] === 'pixels');
    assert.strictEqual(px().length, 1); assert.strictEqual(px()[0][2], null, 'first: whole picture');
    hud.update(M, { at: '14:35', left: '12 min' }, { palette: 'colour' });
    assert.strictEqual(px().length, 1, 'same picture: nothing sent');
    hud.update(Object.assign({}, M, { dist: '300' }), { at: '14:35', left: '12 min' }, { palette: 'colour' });
    assert.strictEqual(px().length, 2); assert.ok(Array.isArray(px()[1][2]), 'then a box');
    assert.ok(hud.status().shown);
    hud.update(null, null, {});
    assert.ok(C.calls.some((c) => c[0] === 'drop'), 'nothing: dropped');
    assert.strictEqual(hud.status().shown, false);
    hud.close();
    assert.strictEqual(C.calls[C.calls.length - 1][0], 'close');
});

test('sample: 10 s even without a route', () => {
    const C = fakeClient();
    let t = 1000;
    const hud = Hud.create(log, { Client: C, now: () => t });
    hud.sample();
    assert.ok(hud.update(null, null, {}), 'the sample is drawn');
    assert.ok(hud.sampling());
    t += Hud.SAMPLE_MS + 1;
    assert.strictEqual(hud.update(null, null, {}), false);
});

test('layer error: dropped and made again after 5 s', () => {
    const C = fakeClient();
    let t = 0;
    const hud = Hud.create(log, { Client: C, now: () => t });
    hud.update(M, null, {});
    C.last.h.layer(7, 'error', 'test');
    hud.update(M, null, {});
    assert.strictEqual(C.calls.filter((c) => c[0] === 'image').length, 1, 'not at once');
    t = 6000; hud.update(M, null, {});
    assert.strictEqual(C.calls.filter((c) => c[0] === 'image').length, 2);
});

test('HUD not found: the target list is not enough; 3 refusals pause it, tried again after ABSENT_RETRY_MS', () => {
    assert.strictEqual(Hud.noHud('panel,map'), true);
    assert.strictEqual(Hud.noHud(['panel', 'hud']), false);
    assert.strictEqual(Hud.noHud('panel hud'), false);
    assert.strictEqual(Hud.noHud(''), false, 'unknown: keep trying');
    assert.strictEqual(Hud.noHud(undefined), false);
    // the hello lists no HUD: still tried (the X5 with a HUD was marked absent by it)
    let C = fakeClient(), t = 0, warns = 0;
    const wlog = { info() {}, warn() { warns++; } };
    let hud = Hud.create(wlog, { Client: C, now: () => t });
    hud.update(M, null, {});
    C.last.targets = 'panel,map'; C.last.h.ready();
    assert.ok(!hud.status().absent);
    const images = () => C.calls.filter((c) => c[0] === 'image').length;
    // the layer refused 3 times in a row
    C = fakeClient(); t = 0; warns = 0;
    hud = Hud.create(wlog, { Client: C, now: () => t });
    for (let i = 0; i < 6; i++) { hud.update(M, null, {}); if (!hud.status().absent) C.last.h.refused('image', 7, 'no such target'); t += 6000; }
    assert.ok(hud.status().absent);
    assert.strictEqual(images(), Hud.MAX_REFUSALS);
    assert.strictEqual(warns, Hud.MAX_REFUSALS * 2, 'each refusal logged, then the last line, then quiet');
    const n0 = images();
    t += Hud.ABSENT_RETRY_MS; hud.update(M, null, {});
    assert.ok(!hud.status().absent, 'tried again later');
    assert.strictEqual(images(), n0 + 1);
});
console.log('\n' + n + ' tests OK');
