// SPDX-License-Identifier: MIT
'use strict';
const assert = require('assert');
const fs = require('fs'), path = require('path');
const { Recorder, play } = require('../kit/runtime/record');
const { Canvas } = require('../kit/runtime/canvas');
const Trace = require('../apps/threeads_cluster/lim_trace');
const { Monitor } = require('../apps/threeads_cluster/lim_dass');
const { BmwLimit } = require('../apps/threeads_cluster/bmw_limit');
const Sources = require('../apps/threeads_cluster/sport_sources');
const { Check } = require('../apps/threeads_cluster/lim_check');
const BMW = require('../apps/threeads_cluster/drive_diag');
const spec = require('../apps/threeads_cluster/app.json');

const tick = () => new Promise(resolve => setImmediate(resolve));
const frame = (counter, value, status) => ({
    counter, invalidFlag: 0, activeFuncLongitudinal: 3, DispHDC: 0,
    dispSLD: { dispSLDStatus: 2, dispLIMStatus: 0 },
    dispXCC: { dispXCCStatus: 0, functionActive: false, driverTakeOverRequest: false,
        brakeOnlyModeActive: false, pullOffAlert: false },
    dispRequestedSpeed: { dispRequestedSpeedStatus: status, unitOfRequestedSpeedValue: true },
    valueRequestedSpeed: value
});
const hud = { ldmSym: 7, ldmSymColor: 1, statusLimiter: 1, cruiseCtrlSpeedHUD: 700,
    activeCruiseControl: { symbolACC: 0, barsColorACC: 0, accBarsHUD: 0 }, hilDescentControlEnable: 0 };
async function exercise() {
    let now = 100;
    const time = () => now, trace = new Trace(time), proxies = [];
    const signals = {
        proxy(iface) {
            const p = { iface, shutdown() { this.closed = true; } };
            proxies.push(p);
            return p;
        },
        onAvailable(p, f) { p.available = f; f(true); },
        on(p, name, f) { p.fire = f; }
    };
    const sport = new Sources(signals, time, () => {}, trace);
    const primary = new BmwLimit(signals, time, () => {});
    const check = new Check(time, { get: () => 'off' }, () => true);
    const monitor = new Monitor(signals, time, trace, () => {
        check.observe(null, monitor.request(), monitor.sync(true));
    });
    const read = () => ({ enabled: true, channels: trace.lines(primary, monitor, sport.legacy),
        check: check.choice(), music: 'CarPlay · нет названия',
        counts: { rpm: 1738, gap: 3251, oil: 369, belts: 976 } });
    const inspect = () => sport.pick(null, null, {}, null, null, { diagnose: true }, false, false);
    primary.sync('sli');
    monitor.sync(true);
    inspect(); await tick();
    const [regular, dass, legacy] = proxies;
    regular.available(false);
    legacy.fire(hud);
    dass.fire(frame(1, 715, 0));
    assert.deepStrictEqual(inspect(), { symbol: null, lim: null });
    assert.strictEqual(monitor.request(), null);
    assert.deepStrictEqual(read().channels, ['BMW 2 · нет связи', 'DASS · LIM · число скрыто · код 715', 'BMW 1 · LIM · код HUD 700']);
    assert(!check.choice().ready);
    assert(BMW.native(read).reason.includes('код HUD 700'));
    assert(!/700|715|DASS|HUD|CarPlay/.test(BMW.report(read)));
    assert(BMW.report(read).includes('packets=0'));
    assert.strictEqual(BMW.report(read).split('\n').length, 15);
    console.log('ok zero BMW 2 messages coexist with separate DASS and HUD evidence, no guessed speed, QR still counts only');

    const page = BMW.panel({spec}, read, () => {});
    const paint = name => {
        const r = new Recorder(1600,520);
        const text = r.text.bind(r);
        r.text = (s,x,y,sz,c,opt) => {
            const w = r.textWidth(s,sz,opt);
            const left = opt.align === 'right' ? x-w : opt.align === 'center' ? x-w/2 : x;
            assert(left >= 0 && left+w <= 1600 && sz >= 19, s);
            return text(s,x,y,sz,c,opt);
        };
        const buttons = page.draw(r, {bg:'#090f18',text:'#ffffff',dim:'#abc3d9'});
        if (process.env.RU_PREVIEW_DIR) {
            const cv = new Canvas(1600,520);
            play(r.words(),cv);
            fs.writeFileSync(path.join(process.env.RU_PREVIEW_DIR, name+'.png'),cv.png());
        }
        return buttons.length;
    };
    assert.strictEqual(paint('signals-lim-hidden'), 2);
    legacy.fire(Object.assign({}, hud, { activeCruiseControl: undefined }));
    assert(!read().channels[2].includes('700'));
    legacy.fire(Object.assign({},hud,{statusLimiter:0,cruiseCtrlSpeedHUD:711}));
    assert(!read().channels[2].includes('711'));
    legacy.fire(hud);
    dass.fire(frame(2,700,2));
    dass.fire(frame(3,800,2));
    assert(check.choice().label.includes('70 и 80'));
    assert.strictEqual(paint('signals-lim-pair'),3);
    trace.display({mode:'LIM',speedMetric:true,speedRaw:770});
    assert(read().channels[0].includes('код 770'));
    trace.display({mode:'ACC',speedMetric:true,speedRaw:780});
    assert(!read().channels[0].includes('780'));
    assert(!BMW.report(read).includes('770'));
    assert(!/700|800/.test(BMW.report(read)));
    dass.fire(frame(3,950,2));
    assert(!monitor.request() && !read().channels[1].includes('950'));
    dass.available(false);
    assert(!monitor.request());
    assert(read().channels[1].includes('800'));
    now += 900001;
    assert(!check.choice().ready);
    assert(!read().channels.join(' ').match(/800|700/));
    monitor.stop(); sport.stop(); primary.stop(); trace.clear();
    legacy.fire(hud); dass.fire(frame(4,700,2));
    assert(!read().channels.join(' ').includes('700'));
    console.log('ok short DASS changes before a panel tick reach parked comparison, inactive or stale codes never feed it');
    console.log('ok local LIM transport evidence survives a stop, expires and fits the two button layouts');
}

async function getter() {
    let now = 10, result, reads = 0, attempts = 0;
    const proxies = [];
    const signals = {
        proxy() {
            const p = { getValue(k) {
                assert.strictEqual(k,'functionalLibraryData');
                reads++;
                return new Promise(resolve => { result = resolve; });
            }, shutdown() { this.closed = true; }};
            proxies.push(p);
            return p;
        },
        onAvailable(p,f) { p.avail = f; f(true); },
        on(p,k,f) { attempts++; p.fire = f; throw Error('notifications unavailable'); }
    };
    const events = [];
    const display = new BmwLimit(signals, () => now, () => display.sync('sli'),
        (e, k) => events.push([e,k]), () => true);
    display.sync('sli'); await tick();
    assert.strictEqual(reads,1);
    proxies[0].fire('late');
    result('snapshot'); await tick();
    assert.deepStrictEqual(events,[['snapshot','get']]);
    now += 1500; display.sync('sli'); await tick();
    proxies[0].avail(false); result('late'); await tick();
    assert.strictEqual(events.length,1);
    now += 1501; display.sync('sli'); await tick();
    assert(proxies[0].closed && attempts===2);
    display.stop(); result('late'); await tick();
    assert.strictEqual(events.length,1);
    const old = new BmwLimit(signals, () => now, () => {});
    old.sync('sli'); await tick();
    assert.strictEqual(old.link(),'error');
    old.stop();
    console.log('ok M Sport display fallback reads a snapshot after rejected subscription, drops retired replies and retries on silence');
}
exercise().then(getter).catch(e => { console.error(e); process.exitCode = 1; });
