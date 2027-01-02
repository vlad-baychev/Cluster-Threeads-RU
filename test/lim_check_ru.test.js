// SPDX-License-Identifier: MIT
'use strict';
const assert = require('assert');
const { Check, fallbackSpeed } = require('../apps/threeads_cluster/lim_check');
const { Cockpit } = require('../apps/threeads_cluster/cockpit');
const Ui = require('../apps/threeads_cluster/drive_diag');
const { Monitor } = require('../apps/threeads_cluster/lim_dass');
const values = { msportBar: 'bmw', setSpeedScale: 'off', dassLimScale: 'off' };
let now = 100, parked = false;
const settings = { get: k => values[k], set: (k, v, by) => { assert.strictEqual(by, 'user'); values[k] = v; } };
const c = new Check(() => now, settings, () => parked);
const cockpit = new Cockpit({}, () => now);
cockpit.enable('strip', true);
function feed(n, units) {
    now += 50;
    cockpit.read({ldmIconId:1, ldmIconState:2, ldmSetSpeed:{ldmSetSpeedValue:n,ldmSetSpeedColour:1},
        assistData:{ldmAssistUnit:units || 'KMH'},speed:{unitFirstSpeed:1, kmh_Digital:112}});
    c.observe(cockpit.value);
    return cockpit.view(true,values.setSpeedScale);
}
assert.strictEqual(feed(700).speed,null);
feed(700);
feed(800,'MPH');
assert(!c.choice().ready);
assert.strictEqual(feed(800).speed,null);
assert(!c.choice().ready);
parked = true;
const old = c.choice();
assert(old.ready && old.label.includes('70 и 80'));
feed(700);
assert(!old.confirm());
parked = false;
assert(!c.choice().ready);
assert.strictEqual(values.setSpeedScale, 'off');
console.log('ok two distinct readings required and a stale or moving confirmation cannot change LIM settings');

parked = true;
const read = () => Object.assign(cockpit.report(),{check:c.choice(), music:'Трек · меню BMW'});
const native = Ui.native(read);
assert(native.note.includes('80 и 70') && native.note.includes('Трек · меню BMW'));
assert(!/700|меню BMW|80 и 70/.test(Ui.report(read)));
const overlay = Ui.panel({},read,()=>{});
const drawer = {clear(){}, roundRect(){}, strokeRoundRect(){},text(){}};
const buttons = overlay.draw(drawer,{});
assert.strictEqual(buttons.length,3);
buttons[2].act();
assert.strictEqual(values.setSpeedScale,'tenths');
assert.strictEqual(feed(700).speed,70);
assert.strictEqual(feed(950).speed,95);
assert.strictEqual(feed(950,'MPH').speed,null);
assert.strictEqual(overlay.draw(drawer,{}).length,2);
assert.strictEqual(cockpit.view(false,'tenths').speed,null);
console.log('ok parked confirmation of the displayed pair stores the divisor only and future fresh LIM changes follow BMW');

const active = {mode:'LIM',state:'active'};
const observe = (raw, unit) => c.observe(null,{raw,unit},active);
observe(70,0); observe(80,1);
assert(!c.choice().ready);
observe(70,1);
assert(c.choice().ready);
const early = c.choice();
now += 900001;
assert(!early.confirm());
observe(70,1); observe(80,1);
assert(c.choice().confirm());
assert.strictEqual(values.dassLimScale, 'whole1');
console.log('ok DASS snapshots never cross unit flags and expired codes cannot be confirmed');

const m = new Monitor(null,()=>now);
m.session = { ready:true, sample:{at:now, state:'active',request:{raw:70, unit:1}} };
const replace = (v, src, metric, p) => fallbackSpeed(v, active, src === 'dass', src || 'bmw', m, p || 'whole1', metric !== false);
const row = {mode:'LIM',state:'active',speed:null};
assert(replace(row));
assert.strictEqual(row.speed,70);
assert.strictEqual(row.speedSource,'dass');
for (const v of [{}, {mode:'ACC',state:'active'}, {mode:'LIM',state:'standby'}, {mode:'LIM',state:'warning'},
    {mode:'LIM',state:'select'}, {mode:'LIM',state:'active',speed:75}]) assert(!replace(v));
assert(!replace({...active},'legacy'));
assert(!replace({...active},'bmw',false));
assert(!replace({...active},'bmw',true,'whole0'));
now += 2001;
assert(!replace({...active}));
console.log('ok a fresh calibrated DASS LIM can fill a matching empty badge and cannot override warnings or other modes');

const Drive = require('../apps/threeads_cluster/drive');
const Legacy = require('../apps/threeads_cluster/legacy_assist');
const { hudSpeed } = require('../apps/threeads_cluster/lim_check');

values.msportBar = 'legacy';
values.hudLimScale = 'off';
c.clear();
function hudFrame(raw, patch) {
    const event = Object.assign({ ldmSym: 7, ldmSymColor: 1, statusLimiter: 1, cruiseCtrlSpeedHUD: raw,
        activeCruiseControl: { symbolACC: 0, barsColorACC: 0, accBarsHUD: 0 }, hilDescentControlEnable: 0 }, patch);
    const v = Legacy.decode(event);
    v.hudRaw = Legacy.hudCode(event, v);
    return v;
}
const oldFrame = hudFrame(700);
const byHud = (hud, target = {...active}, metric = true) => hudSpeed(target, hud, values.hudLimScale, metric);
const capture = hud => c.observe(null, null, null, hud);
capture(oldFrame);
assert(!c.choice().ready && !byHud(oldFrame));
for (const patch of [{ statusLimiter: 0 }, { ldmSym: 10 }, { ldmSymColor: 2 },
    { hilDescentControlEnable: 1 }, { hilDescentControlEnable: undefined },
    { activeCruiseControl: undefined }, { activeCruiseControl: {symbolACC:0,barsColorACC:0,accBarsHUD:1} },
    { activeCruiseControl:{symbolACC:1,barsColorACC:0,accBarsHUD:0} }]) {
    const invalid = hudFrame(800, patch);
    assert.strictEqual(invalid.hudRaw, null);
    capture(invalid);
    assert(!c.choice().ready);
}
now += 5000;
capture(hudFrame(800));
const offer = c.choice();
assert(offer.ready && offer.label === 'LIM BMW 1 · 70 и 80');
parked = false;
assert(!offer.confirm());
parked = true;
assert(offer.confirm());
assert.strictEqual(values.hudLimScale,'tenths');
assert.strictEqual(values.dassLimScale,'whole1');
const fresh = {...active};
assert(byHud(hudFrame(700), fresh));
assert.deepStrictEqual([fresh.speed,fresh.speedSource],[70,'hud']);
for (const n of [null, 0, 29, 70, 705, '700', 4095, 65535]) assert(!byHud(hudFrame(n)));
for (const target of [{}, fresh, {mode:'ACC',state:'active'}, {mode:'LIM',state:'warning'},
    {mode:'LIM',state:'standby'}]) assert(!byHud(hudFrame(800),target));
assert(!byHud(oldFrame, {...active}, false));
assert(!byHud(null));
console.log('ok BMW 1 HUD requires two verified LIM settings, complete active status and an independent scale');

c.clear();
capture(hudFrame(70));
for (let i=0; i<16; i++) {
    now += 60000;
    capture(hudFrame(70));
}
assert(!c.choice().ready);
capture(hudFrame(80));
assert(c.choice().ready);
assert.strictEqual(values.hudLimScale,'tenths');
assert(c.choice().confirm());
assert.strictEqual(values.hudLimScale,'whole');
assert(byHud(hudFrame(70)));
c.clear();
capture(hudFrame(700));
now += 900001;
capture(hudFrame(800));
assert(!c.choice().ready);
console.log('ok fresh repeated settings survive long steady drives but expired pairs cannot calibrate BMW 1');

values.msportBar = 'bmw';
c.clear();
observe(700,0); observe(800,0);
const recheck = c.choice();
assert(recheck.ready && recheck.label.includes('DASS'));
assert.strictEqual(values.dassLimScale,'whole1');
values.msportBar = 'dass';
assert(!recheck.confirm());
assert(c.choice().confirm());
assert.strictEqual(values.dassLimScale,'tenths0');
values.msportBar = 'bmw';
feed(70); feed(80);
const primary = c.choice();
assert(primary.ready && primary.label.includes('BMW 2'));
values.setSpeedScale = 'off';
assert(!primary.confirm());
assert(c.choice().confirm());
assert.strictEqual(feed(70).speed,70);
console.log('ok changed DASS flag and BMW 2 scale require a new parked comparison, outdated buttons fail');

const km = {speed:{unitFirstSpeed:'KMH'}};
assert(Drive.compatibleUnits(km));
assert(Drive.compatibleUnits({...km,assistData:{ldmAssistUnit:0}}));
assert(Drive.compatibleUnits({}));
for (const assistData of [[],null,1,{ldmAssistUnit:'MPH'},{ldmAssistUnit:2},{ldmAssistUnit:'?'}])
    assert(!Drive.compatibleUnits({...km,assistData}));
for (const speed of [false,null,[],{unitFirstSpeed:2},{unitFirstSpeed:3}])
    assert(!Drive.compatibleUnits({speed}));
cockpit.read({...km,ldmIconId:1,ldmIconState:2,ldmSetSpeed:{ldmSetSpeedValue:70,ldmSetSpeedColour:1}});
assert(!cockpit.value.speedMetric && cockpit.compatibleUnits);
assert.strictEqual(cockpit.view(true,'whole').speed,null);
console.log('ok missing BMW 2 units do not authorise its own speed or block independent metric DASS');
