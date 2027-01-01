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
