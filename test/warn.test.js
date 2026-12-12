'use strict';
// 0.9.0: car warnings (Check Control) shown on the theme, discreetly (Figma 119:2). No SDK and no car; Node 8:
//   node test/warn.test.js
const assert = require('assert');
const path = require('path');
const Module = require('module');
const { Warn, HOLD_MS, levelOf } = require('../apps/threeads_cluster/warn');
const { Theme } = require('../apps/threeads_cluster/theme');
const { FakeCR } = require('../apps/threeads_cluster/fake_cr');
const L = require('../apps/threeads_cluster/layout');

let n = 0;
const tests = [];
function test(name, fn) { tests.push([name, fn]); }

// shape from the DTC scanner app (idrive7-apps): basicList with ccmId / activeState, ccList with cCIdentifer / cCColor
const basic = (...ms) => ({ basicList: ms.map(([id, act]) => ({ ccmId: id, activeState: act ? 'AKTIV' : 'PASSIV', requestorDiagAddr: 0x60, reason: 1 })) });
const names = { ccList: [{ cCIdentifer: 34, cCShortName: 'Usa sofer deschisa', cCColor: 'YELLOW' }, { cCIdentifer: 220, cCShortName: 'Presiune ulei motor scazuta', cCColor: 'RED' },
    { cCIdentifer: 35, cCShortName: 'Portbagaj deschis', cCColor: 'YELLOW' }, { cCIdentifer: 50, cCShortName: 'Info', cCColor: 'WHITE' }] };

test('colors: text or number', () => {
    assert.strictEqual(levelOf('RED'), 'red'); assert.strictEqual(levelOf(1), 'red');
    assert.strictEqual(levelOf('YELLOW'), 'yellow'); assert.strictEqual(levelOf(4), 'yellow'); assert.strictEqual(levelOf('ORANGE'), 'yellow');
    assert.strictEqual(levelOf('WHITE'), 'info'); assert.strictEqual(levelOf(undefined), 'info');
});
test('yellow active since startup: gray, permanent; a new message: white for 15 s, then gray with +1', () => {
    let t = 0;
    const w = new Warn({ now: () => t });
    w.ccList(names);
    assert.strictEqual(w.view(), null, 'nothing active');
    w.basicList(basic([34, true]));
    assert.deepStrictEqual(w.view(), { level: 'yellow', text: 'Usa sofer deschisa', fresh: false, more: 0 }, 'old: gray');
    t = 1000; w.basicList(basic([34, true], [35, true]));
    assert.deepStrictEqual(w.view(), { level: 'yellow', text: 'Portbagaj deschis', fresh: true, more: 1 }, 'new: white, +1');
    t = 1000 + HOLD_MS + 1;
    assert.deepStrictEqual(w.view(), { level: 'yellow', text: 'Portbagaj deschis', fresh: false, more: 1 }, 'after 15 s: gray, the newest');
    w.basicList(basic([34, false], [35, false]));
    assert.strictEqual(w.view(), null, 'cleared: the row disappears');
});
test('red active: white while active, above a new yellow', () => {
    let t = 0;
    const w = new Warn({ now: () => t });
    w.ccList(names);
    w.basicList(basic([220, true]));
    t = 60000;
    assert.deepStrictEqual(w.view(), { level: 'red', text: 'Presiune ulei motor scazuta', fresh: true, more: 0 });
    w.basicList(basic([220, true], [34, true]));
    assert.deepStrictEqual(w.view(), { level: 'red', text: 'Presiune ulei motor scazuta', fresh: true, more: 1 }, 'red stays first');
    w.basicList(basic([220, false], [34, true]));
    assert.deepStrictEqual(w.view(), { level: 'yellow', text: 'Usa sofer deschisa', fresh: true, more: 0 }, 'the door is still new');
});
test('info message (white): only while new; newCCMessage without a list', () => {
    let t = 0;
    const w = new Warn({ now: () => t });
    w.ccList(names);
    w.basicList(basic());
    t = 10; w.basicList(basic([50, true]));
    assert.deepStrictEqual(w.view(), { level: 'yellow', text: 'Info', fresh: true, more: 0 });
    t = 10 + HOLD_MS + 1; assert.strictEqual(w.view(), null, 'info does not stay');
    w.newMessage({ cCIdentifer: 77, cCName: '  Verificati   presiunea ', cCColor: 2 });
    assert.deepStrictEqual(w.view(), { level: 'yellow', text: 'Verificati presiunea', fresh: true, more: 0 });
});
test('no name yet: "Warning"; nested name, cCIdentifier spelled correctly', () => {
    const w = new Warn({ now: () => 0 });
    w.basicList(basic([7, true]));
    assert.strictEqual(w.view(), null, 'no color yet: we do not know if it is yellow');
    w.ccList({ list: { items: [{ cCIdentifier: 7, cCColor: 1 }] } });
    assert.deepStrictEqual(w.view(), { level: 'red', text: 'Warning', fresh: true, more: 0 });
    w.ccList({ cCIdentifier: 7, cCName: 'Frana' });
    assert.strictEqual(w.view().text, 'Frana', 'the color stays, the name arrives');
});
test('odd values do not throw', () => {
    const w = new Warn();
    [null, undefined, 3, 'x', [], {}, { basicList: null }, [[{ ccmId: 1 }]]].forEach((v) => { w.basicList(v); w.ccList(v); w.newMessage(v); });
    w.view();
});

// theme: the discreet row, right-aligned, between the date (y 502) and the bottom row (y 656)
test('B8 theme: the warning row (triangle + text + "+N"), hidden without a warning', () => {
    const cr = new FakeCR(), th = new Theme(cr, { now: () => 0 }).build();
    const r = th.refs.warn, K = L.B8.warn;
    const o = (k) => { const l = cr.layers.get(r[k]); return Object.assign({}, l.opts, l.text !== undefined ? { text: l.text } : {}); };
    ['red', 'yellow', 'white', 'dim', 'more'].forEach((k) => assert.strictEqual(o(k).visible, false, k + ' hidden at startup'));
    th.setWarn({ level: 'red', text: 'Presiune ulei motor scăzută', fresh: true, more: 1 });
    assert.strictEqual(o('red').visible, true); assert.strictEqual(o('yellow').visible, false);
    assert.strictEqual(o('white').visible, true); assert.strictEqual(o('dim').visible, false);
    assert.strictEqual(o('white').text, 'Presiune ulei motor scăzută', '0.21.0: with its diacritics (Noto)');
    assert.strictEqual(o('more').text, '+1');
    const f = th.fonts.small, wm = f.width('+1', K.moreEm), wt = f.width(o('white').text, K.em);
    assert.strictEqual(o('more').x, Math.round(K.right - wm), '+1 on the right');
    assert.strictEqual(o('white').x, Math.round(K.right - wm - K.gap - wt), 'text next to +1');
    assert.strictEqual(o('red').x, Math.round(K.right - wm - K.gap - wt - K.gap - K.tri.w), 'triangle left of the text');
    assert.ok(o('red').x >= K.right - K.maxW && o('red').y > 538 && o('red').y + K.tri.h < 656, 'between the date and the bottom row');
    assert.ok(o('red').x >= 1450 || o('red').y + K.tri.h < 660, 'does not enter the free BMW area');
    th.setWarn({ level: 'yellow', text: 'Usa sofer deschisa', fresh: false, more: 0 });
    assert.strictEqual(o('yellow').visible, true); assert.strictEqual(o('red').visible, false);
    assert.strictEqual(o('dim').visible, true); assert.strictEqual(o('white').visible, false); assert.strictEqual(o('more').visible, false);
    th.setWarn({ level: 'yellow', text: 'A very long message that does not fit at all on this discreet little row', fresh: true, more: 3 });
    const tl = o('white').text;
    assert.ok(/\.\.\.$/.test(tl) && o('yellow').x >= K.right - K.maxW - 1, 'cut with ... and fits: ' + tl + ' x ' + o('yellow').x);
    const msgs = cr.msgs.length;
    th.setWarn({ level: 'yellow', text: 'A very long message that does not fit at all on this discreet little row', fresh: true, more: 3 });
    assert.strictEqual(cr.msgs.length, msgs, 'same thing: nothing sent');
    th.setWarn(null);
    ['red', 'yellow', 'white', 'dim', 'more'].forEach((k) => assert.strictEqual(o(k).visible, false, k + ' hidden'));
});
test('triangle: RGBA image with a width that is a multiple of 4, transparent in the corners', () => {
    const A = require('../apps/threeads_cluster/art'), K = L.B8.warn;
    const px = A.warnSign(K.tri.w, K.tri.h, K.red);
    assert.strictEqual(px.length, K.tri.w * K.tri.h * 4);
    assert.strictEqual(K.tri.w % 4, 0);
    assert.strictEqual(px[3], 0, 'transparent corner');
    const mid = ((K.tri.h - 4) * K.tri.w + 4) * 4;
    assert.ok(px[mid + 3] > 0 && px[mid] > 150, 'red base');
});

// the whole app (main.js) on a fake car: signals reach the theme, the theme does not stop
test('main.js: the warning reaches the theme (started before and after), the theme stays running', async () => {
    const ROOT = path.join(__dirname, '..'), APP = path.join(ROOT, 'apps', 'threeads_cluster');
    let impl = null;
    const crs = [];
    class CR extends FakeCR { constructor() { super(); crs.push(this); } }
    const load = Module._load;
    Module._load = function (req, parent, isMain) {
        if (req === './kit/mgu') return { run: (i) => { impl = i; } };
        if (req === './cluster_render_client.js') return { ClusterRender: CR };
        if (req.startsWith('./kit/')) return load.call(this, path.join(ROOT, 'kit', 'runtime', req.slice(6)), parent, isMain);
        return load.call(this, req, parent, isMain);
    };
    try { require(path.join(APP, 'main.js')); } finally { Module._load = load; }
    const handlers = {}, clicks = {}, timers = [];
    const realSI = global.setInterval, realCI = global.clearInterval;
    global.setInterval = (fn) => { timers.push(fn); return timers.length; };
    global.clearInterval = (id) => { if (id) timers[id - 1] = () => {}; };
    const S = { bc: 'off', demo: 'off', telemetry: 'off' };
    const ctx = {
        spec: { id: 'threeads_cluster' },
        log: { info: () => {}, warn: () => {}, error: (e) => { throw new Error(String(e)); } },
        settings: { get: (k) => S[k], onChange: () => {} },
        signals: {
            watch: async (iface, inst, fields) => { handlers[iface] = Object.assign(handlers[iface] || {}, fields); return { shutdown: async () => {} }; },
            proxy: async () => null, call: async () => null,
        },
        ui: { text: () => {}, image: async () => {}, onClick: (k, f) => { clicks[k] = f; }, onVisible: () => {} },
        theme: () => ({ bg: '#000', text: '#fff', dim: '#888' }),
        canvas: () => { const c = { clear: () => c, text: () => c, fillRect: () => c, circle: () => c }; return c; },
        loop: () => ({ kick: () => {} }),
    };
    try {
        impl.start(ctx);
        await new Promise((r) => setTimeout(r, 10));
        const cc = handlers['de.bmw.infotainment.checkcontrol.CheckControlMaster'];
        const k2 = handlers['de.bmw.infotainment.KombiInterface_2'];
        assert.ok(cc && cc.basicList && k2 && k2.ccList && k2.newCCMessage, 'subscribed to Check Control');
        k2.ccList(names);
        cc.basicList(basic([34, true]));            // door open before the theme starts
        clicks.BTN_TOGGLE();
        assert.strictEqual(crs.length, 1, 'theme started');
        const c = crs[0], th = () => c.layers;
        const textOf = (s) => Array.from(th().values()).some((l) => l.kind === 'text' && l.opts.visible && l.text === s);
        assert.ok(textOf('Usa sofer deschisa'), 'the earlier warning appears at startup');
        cc.basicList(basic([34, true], [220, true]));
        assert.ok(textOf('Presiune ulei motor scazuta') && textOf('+1'), 'new red on the theme, with +1');
        assert.strictEqual(c.closed, false, 'the theme does not stop');
        cc.basicList(basic([34, false], [220, false]));
        assert.ok(!textOf('Presiune ulei motor scazuta') && !textOf('Usa sofer deschisa'), 'cleared: the row disappears');
        timers.forEach((f) => f());
        assert.strictEqual(crs.length, 1);
    } finally { global.setInterval = realSI; global.clearInterval = realCI; }
});

// 0.11.0: the platform starts the app by itself (autostart): background() starts the theme without a screen
test('main.js: start with the car (background), the screen attaches to the same theme; setting off = no theme', async () => {
    const ROOT = path.join(__dirname, '..'), APP = path.join(ROOT, 'apps', 'threeads_cluster');
    const crs = [];
    class CR extends FakeCR { constructor() { super(); crs.push(this); } }
    const loadMain = () => {
        let impl = null;
        const load = Module._load;
        Module._load = function (req, parent, isMain) {
            if (req === './kit/mgu') return { run: (i) => { impl = i; } };
            if (req === './cluster_render_client.js') return { ClusterRender: CR };
            if (req.startsWith('./kit/')) return load.call(this, path.join(ROOT, 'kit', 'runtime', req.slice(6)), parent, isMain);
            return load.call(this, req, parent, isMain);
        };
        delete require.cache[require.resolve(path.join(APP, 'main.js'))];
        try { require(path.join(APP, 'main.js')); } finally { Module._load = load; }
        return impl;
    };
    const realSI = global.setInterval, realCI = global.clearInterval;
    global.setInterval = () => 1; global.clearInterval = () => {};
    const bgOf = (S) => ({
        spec: { id: 'threeads_cluster' }, dataDir: '/tmp',
        log: { info: () => {}, warn: () => {}, error: (e) => { throw new Error(String(e)); } },
        settings: { get: (k) => S[k], onChange: () => {} },
        signals: { watch: async () => ({ shutdown: async () => {} }), proxy: async () => null, call: async () => null },
        onPanic: () => {},
    });
    try {
        const S = { bc: 'off', telemetry: 'off' };
        let impl = loadMain();
        const e = await impl.background(bgOf(S));
        assert.strictEqual(crs.length, 1, 'the theme started with the car (default on), no screen');
        assert.strictEqual(e.on(), true);
        const clicks = {}, texts = {};
        const ctx = Object.assign(bgOf(S), {
            background: e,
            ui: { text: (k, v) => { texts[k] = v; }, image: async () => {}, onClick: (k, f) => { clicks[k] = f; }, onVisible: () => {} },
            theme: () => ({ bg: '#000', text: '#fff', dim: '#888' }),
            canvas: () => { const c = { clear: () => c, text: () => c, fillRect: () => c, circle: () => c }; return c; },
            loop: () => ({ kick: () => {} }),
        });
        impl.start(ctx);
        assert.strictEqual(crs.length, 1, 'opening the app keeps the same theme');
        assert.strictEqual(texts.BTN_TOGGLE, 'Stop theme');
        clicks.BTN_TOGGLE();
        assert.strictEqual(e.on(), false, 'Stop theme works on the theme started with the car');
        assert.strictEqual(texts.BTN_TOGGLE, 'Start theme');

        impl = loadMain();
        await impl.background(bgOf(Object.assign({}, S, { autostart: 'off' })));
        assert.strictEqual(crs.length, 1, 'setting off: no theme until Start theme');
    } finally { global.setInterval = realSI; global.clearInterval = realCI; }
});

// 0.13.0: the data sharing question on the app's screen; the theme itself does not wait for the answer
test('main.js: data sharing - asked on the screen (Yes, share / No), the answer is kept, the theme works either way', async () => {
    const ROOT = path.join(__dirname, '..'), APP = path.join(ROOT, 'apps', 'threeads_cluster');
    const crs = [];
    class CR extends FakeCR { constructor() { super(); crs.push(this); } }
    let impl = null;
    const load = Module._load;
    Module._load = function (req, parent, isMain) {
        if (req === './kit/mgu') return { run: (i) => { impl = i; } };
        if (req === './cluster_render_client.js') return { ClusterRender: CR };
        if (req.startsWith('./kit/')) return load.call(this, path.join(ROOT, 'kit', 'runtime', req.slice(6)), parent, isMain);
        return load.call(this, req, parent, isMain);
    };
    delete require.cache[require.resolve(path.join(APP, 'main.js'))];
    try { require(path.join(APP, 'main.js')); } finally { Module._load = load; }
    const realSI = global.setInterval, realST = global.setTimeout;
    global.setInterval = () => ({ unref() {} });
    const S = { bc: 'off' }, changes = [], clicks = {}, texts = {}, drawn = [];
    const settings = { get: (k) => S[k], set: (k, v) => { S[k] = v; changes.forEach((f) => f()); }, onChange: (f) => changes.push(f) };
    const ctx = {
        spec: { id: 'threeads_cluster', version: '0.13.0' }, dataDir: require('fs').mkdtempSync(path.join(require('os').tmpdir(), 'tc-')),
        log: { info: () => {}, warn: () => {}, error: (e) => { throw new Error(String(e)); } }, settings,
        signals: { watch: async () => ({ shutdown: async () => {} }), proxy: async () => null, call: async () => null },
        onPanic: () => {},
        ui: { text: (k, v) => { texts[k] = v; }, image: async () => {}, onClick: (k, f) => { clicks[k] = f; }, onVisible: () => {} },
        theme: () => ({ bg: '#000', text: '#fff', dim: '#888' }),
        canvas: () => { const c = { clear: () => c, text: (s) => { drawn.push(s); return c; }, fillRect: () => c, circle: () => c, roundRect: () => c }; return c; },
        loop: () => ({ kick: () => {} }),
    };
    try {
        const e = await impl.background(ctx);
        assert.strictEqual(e.on(), true, 'the theme starts with the car before any answer');
        impl.start(Object.assign({}, ctx, { background: e }));
        await new Promise((r) => realST(r, 10));
        assert.strictEqual(texts.BTN_TOGGLE, 'Yes, share', 'asked first');
        assert.ok(drawn.indexOf('Help improve Cluster Threeads') >= 0, 'the question on the screen');
        clicks.BTN_TOGGLE();
        assert.strictEqual(S.telemetry, 'on', 'the answer is kept in the settings');
        assert.strictEqual(texts.BTN_TOGGLE, 'Stop theme', 'then the button is the theme\'s again');
        assert.strictEqual(e.on(), true, 'answering does not stop the theme');
        drawn.length = 0;
        ctx.ui.image = async () => {};
        await new Promise((r) => realST(r, 10));
        settings.set('units', 'metric');   // a change redraws the status screen
        await new Promise((r) => realST(r, 10));
        const all = drawn.join(' | ');
        assert.ok(/Check Control: no answer \(list - +names - +new -\)/.test(all), '0.16.0: which Check Control signals answered: ' + all);
        assert.ok(/Data sharing: on .*waiting 0 +sender: none/.test(all), '0.16.0: outbox and sender state: ' + all);
        settings.set('telemetry', 'off');
        assert.strictEqual(e.on(), true);
    } finally { global.setInterval = realSI; }
});

(async () => {
    for (const [name, fn] of tests) { await fn(); n++; console.log('ok  ' + name); }
    console.log('\n' + n + ' tests OK');
    process.exit(0);
})().catch((e) => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
