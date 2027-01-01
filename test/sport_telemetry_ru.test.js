// SPDX-License-Identifier: MIT
'use strict';
const assert = require('assert');
const { Monitor } = require('../apps/threeads_cluster/lim_dass');
const { Cockpit } = require('../apps/threeads_cluster/cockpit');
const { Theme } = require('../apps/threeads_cluster/theme');
const { FakeCR } = require('../apps/threeads_cluster/fake_cr');
const { cameraText } = require('../apps/threeads_cluster/msport');
const Diag = require('../apps/threeads_cluster/drive_diag');
const Panel = require('../apps/threeads_cluster/panel_diag');
const spec = require('../apps/threeads_cluster/app.json');
const turn = () => new Promise(resolve => setImmediate(resolve));

async function run() {
    let now = 110, notify, available;
    const m = new Monitor({
        proxy: () => ({}), onAvailable(p, f) { available = f; f(true); },
        on(p, field, f) { notify = f; }
    }, () => now);
    const data = (counter, value, unit) => ({
        counter, invalidFlag: 0, activeFuncLongitudinal: 3, DispHDC: 0, valueRequestedSpeed: value,
        dispSLD: { dispSLDStatus: 2, dispLIMStatus: 0 },
        dispXCC: { dispXCCStatus: 0, functionActive: false, driverTakeOverRequest: false,
            brakeOnlyModeActive: false, pullOffAlert: false },
        dispRequestedSpeed: { dispRequestedSpeedStatus: 2, unitOfRequestedSpeedValue: unit }
    });
    m.sync(true);
    await turn();
    const read = preset => m.selected(m.sync(true), preset, true);
    notify(data(1, 900, true));
    assert.deepStrictEqual(m.request(), { raw: 900, unit: 1 });
    assert.strictEqual(read('tenths1'), 90);
    for (const invalid of ['off', 'tenths', 'whole', 'whole1', 'tenths0']) assert.strictEqual(read(invalid), null);
    assert.strictEqual(m.selected(m.sync(true), 'tenths1', false), null);
    assert.strictEqual(m.selected({ mode: 'ACC', state: 'active' }, 'tenths1', true), null);
    assert.strictEqual(m.selected({ mode: 'LIM', state: 'standby' }, 'tenths1', true), null);
    notify(data(1, 950, true));
    assert.strictEqual(read('tenths1'), null);
    notify(data(2, 95, false));
    assert.strictEqual(read('whole0'), 95);
    console.log('ok DASS LIM uses the matching unit, preset, counter and state only');

    const cockpit = new Cockpit({}, () => now);
    cockpit.enable('strip', true);
    cockpit.observeDass(m.request());
    const local = () => cockpit.report();
    assert(Diag.native(local).note.includes('D0  95'));
    assert(!Diag.report(local).includes('95'));
    now += 2000;
    assert.strictEqual(read('whole0'), null);
    assert(Diag.native(local).note.includes('D0  95'));
    available(false); available(true);
    assert.strictEqual(m.request(), null);
    let seq = 3;
    for (const n of [null, 0, '95', 4095, 65535, 29, 901, 2601, Infinity]) {
        notify(data(seq++, n, false));
        assert.strictEqual(read('whole0'), null);
        assert.strictEqual(read('tenths0'), null);
    }
    for (const r of [{ dispRequestedSpeedStatus: 0, unitOfRequestedSpeedValue: false },
        { dispRequestedSpeedStatus: 2 }, { dispRequestedSpeedStatus: 2, unitOfRequestedSpeedValue: 0 }]) {
        notify(Object.assign(data(seq++, 95, false), { dispRequestedSpeed: r }));
        assert.strictEqual(m.request(), null);
    }
    notify(data(seq++, 95, false));
    available(false);
    assert.strictEqual(read('whole0'), null);
    m.stop();
    console.log('ok local LIM history cannot leak to the QR or revive stale, hidden and disconnected setpoints');

    const cam = { kind: 'point', metres: 450 };
    assert.deepStrictEqual(cameraText(cam, true), ['Камера', '450 м']);
    assert.deepStrictEqual(cameraText({ kind:'section', metres:1350 }, true), ['До участка', '1,4 км']);
    assert.deepStrictEqual(cameraText({ kind:'inside', metres:null }, true), ['Контроль', 'На участке']);
    assert.strictEqual(cameraText({ kind:'point', metres:2001 }, true), null);
    for (const opts of [{}, { classic:true }, { msport:true }]) {
        const cr = new FakeCR();
        const t = new Theme(cr, Object.assign({ lang:'ru', timers:false }, opts)).build();
        t.setReady(true); t.setPhone(true);
        const size = cr.layers.size;
        t.setRouteCamera(cam);
        assert.strictEqual(cr.layers.size, size);
        cr.serviceHost('panel');
        assert(t.open);
        t.setRouteCamera(cam);
        if (!t.msport) {
            assert.strictEqual(cr.layers.size, size);
            t.stop(); continue;
        }
        assert(t.sport.cameraKey && t.sport.cameraRef);
        const layer = cr.layers.get(t.sport.cameraRef);
        assert(layer.opts.visible);
        assert.strictEqual(cr.layers.size, size + 1);
        t.setRouteCamera({kind:'point',metres:350});
        assert.strictEqual(cr.layers.size, size + 1);
        t.setWarn({level:'yellow',text:'Low fuel',fresh:true,more:0});
        assert(!layer.opts.visible);
        t.setWarn(null); t.setRouteCamera(cam);
        assert(layer.opts.visible);
        t.setPhone(false);
        assert(!layer.opts.visible);
        t.setPhone(true); t.setRouteCamera(cam);
        cr.emit('disconnected');
        assert(!layer.opts.visible);
        t.stop();
    }
    console.log('ok one live-map camera layer, warning and disconnect priority, untouched default and Classic scenes');

    const stats = { requests:23, replies:22, populated:6, points:5, sections:1, errors:0, fallback:false };
    const panel = new Panel();
    const theme = { msport:true, sport:{} };
    const input = { theme, cameras:stats, camerasOn:true, sport:{ primaryState:'off', splitState:'wheel',
        lsaState:'lane', lsaConflict:true }, dassCode:true };
    panel.sample(input, 0);
    stats.requests++; stats.replies++; stats.populated++; stats.points++;
    theme.sport.cameraKey = 'SECRET';
    panel.sample(input, 1000);
    assert.strictEqual(panel.C.points, 1);
    assert.strictEqual(panel.C.requests, 1);
    assert.strictEqual(panel.C.populated, 1);
    assert.strictEqual(panel.C.drawn, 1);
    assert.strictEqual(panel.H.conflict, 2);
    assert.strictEqual(panel.W.off, 2);
    assert.strictEqual(panel.W.splitWheel, 2);
    assert.strictEqual(panel.Q.dassCode, 2);
    assert(!panel.text().includes('SECRET'));
    for (const key of ['msportCameras','dassLimScale']) {
        const setting = spec.settings.find(s => s.key === key);
        assert.deepStrictEqual(setting.when.clusterStyle, key === 'msportCameras' ?
            ['msport', 'id8map'] : ['msport', 'id8road', 'id8sport', 'id8map', 'f90']);
        assert.strictEqual(setting.default, key === 'msportCameras' ? 'on' : 'off');
    }
    console.log('ok local QR counts start at recording baseline and expose no camera text, raw units or speed');
}
run().catch(e => { console.error(e); process.exitCode = 1; });
