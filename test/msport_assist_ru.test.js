// SPDX-License-Identifier: MIT
'use strict';
const assert = require('assert');
const {Cockpit} = require('../apps/threeads_cluster/cockpit');
const {STALE_MS} = require('../apps/threeads_cluster/bmw_limit');
const Diag = require('../apps/threeads_cluster/drive_diag');
const Panel = require('../apps/threeads_cluster/panel_diag');
let now = 0;
const c = new Cockpit(null, () => now);
const lim = {ldmIconId:1,ldmIconState:2,ldmSetSpeed:{ldmSetSpeedColour:1,ldmSetSpeedValue:90},
    assistData:{ldmAssistUnit:1},speed:{unitFirstSpeed:1,kmh_Digital:78}};
const backup = {mode:'LIM',state:'standby'};
const view = (scale='whole', b=null) => c.view(true,scale,null,b);
assert(c.enable('strip',true));
c.read(lim);
assert.strictEqual(view().mode,'LIM');
assert.strictEqual(view('off').speed,null);
assert.strictEqual(view('tenths').speed,null);
assert.strictEqual(view().speed,90);
assert.strictEqual(view().state,'active');
assert(Diag.native(()=>c.report()).note.includes('LIM · последний код BMW   90'));
assert(!Diag.report(()=>c.report()).includes('90'));
c.read({...lim,ldmIconState:1,assistData:{ldmAssistUnit:'OFF'},
    ldmSetSpeed:{ldmSetSpeedColour:2,ldmSetSpeedValue:900}});
assert.strictEqual(view('tenths').speed,90);
assert.strictEqual(view().speed,null);
assert.strictEqual(view().state,'standby');
for(const change of [{ldmSetSpeed:null},{assistData:null},{assistData:{ldmAssistUnit:2}},
        {speed:{unitFirstSpeed:'MPH'}},{assistData:{ldmAssistUnit:0},speed:null}]) {
    c.read({...lim,...change});
    assert.strictEqual(view().speed,null);
}
console.log('ok LIM setpoint only after unit and scale checks, diagnostics stay local');
const menu = {...lim,ldmIconId:'OFF',ldmIconState:0,assistModeDisplay:{assistModeDisplayStatusIC:'MENU_DISPLAYED_FULLY'},
    assistData:{ldmAssistCursorPos:'MODE_1_SLD',ldmAssistSymbolSLD:'WHITE',ldmAssistText:'GESCHWINDIGKETSBEGRENZER_SLD',ldmAssistUnit:1}};
c.read(menu);
assert.strictEqual(view().mode,'LIM');
assert.strictEqual(view().state,'select');
assert.strictEqual(view().speed,null);
for (const change of [{assistModeDisplay:null},{assistData:{...menu.assistData,ldmAssistText:7}},
    {assistData:{...menu.assistData,ldmAssistSymbolSLD:0}},{assistData:{...menu.assistData,ldmAssistCursorPos:4}}]) {
    c.read({...menu,...change});
    assert.strictEqual(view('whole',backup).mode,null);
}
console.log('ok LIM selection is not activation and cannot carry a previous speed');
c.read({...lim,ldmIconId:6});
assert.strictEqual(view('whole',backup).mode,'ACC');
c.read({ldmIconId:0,ldmIconState:0});
assert.strictEqual(view('whole',backup).mode,null);
c.read({ldmIconId:77});
assert.strictEqual(view('whole',backup).mode,null);
c.read({trafficJamAssist:{}});
assert.deepStrictEqual(view('whole',backup),{mode:'LIM',state:'standby',speed:null});
c.read(lim); now += STALE_MS;
assert.strictEqual(view().mode,undefined);
assert.strictEqual(view('whole',backup).speed,null);
c.read(lim);
assert.strictEqual(c.view(false,'whole',null,null).speed,null);
c.enable('off',true);
assert.strictEqual(view('whole',backup),null);
console.log('ok DASS only fills a missing indication, never crosses sources or overrides an explicit OFF');
const stats = new Panel();
c.enable('strip',true);
c.read(lim);
const theme = {msport:true, sport:{gear:'D4'},coKeys:{cruise:true},lateralKey:'ok',cockpitView:view()};
stats.sample({theme,gear:'selection',cockpit:c,lim:'active'},now);
assert.strictEqual(stats.G.drawn,1);
assert.strictEqual(stats.G.selection,1);
assert.strictEqual(stats.A.wheel,1);
assert.strictEqual(stats.A.number,1);
assert(!/D4|90|78/.test(stats.text()));
theme.cockpitView=view('off');
stats.sample({theme,gear:'actual',cockpit:c},now);
assert.strictEqual(stats.A.scale,1);
assert(!/^[AG] /m.test(new Panel().text()));
console.log('ok M Sport local panel report separates sources, visible gear, wheel and setpoint');

const { Theme } = require('../apps/threeads_cluster/theme');
const { FakeCR } = require('../apps/threeads_cluster/fake_cr');
const renderer = new FakeCR();
const screen = new Theme(renderer, {msport:true,lang:'ru',timers:false,now:()=>now}).build();
screen.setReady(true);
screen.setGear('D4');
screen.setCockpit({mode:'LIM',state:'active',speed:90,speedTone:'green'});
const gauge = screen.v.gauges.speed;
const badge = () => renderer.layers.get(screen.refs.cameraLimit).opts;
screen.setCameraLimit(80,'on');
const ref = screen.refs.cameraLimit;
assert(badge().x > gauge.box.x + gauge.box.w);
for (const source of ['sli','dass']) {
    for (const pair of [[78,80],[126,130]]) {
        screen.setValues(pair[0],2200);
        screen.setCameraLimit(pair[1],source);
        const b = badge();
        assert(b.visible && screen.refs.cameraLimit === ref);
        assert.strictEqual(b.x + b.w/2,gauge.box.x + gauge.box.w/2);
        assert(b.y > Math.max(gauge.num.y+gauge.num.h,gauge.label.y+gauge.label.h));
        const gear = renderer.layers.get(screen.sport.gearRef).opts;
        assert(gauge.num.y >= 234 && gauge.num.y+gauge.num.h < gauge.label.y);
        assert.strictEqual(gauge.num.align,.5);
        assert(gauge.num.w >= 3 * gauge.num.h * screen.atlas.aspect);
        assert(b.y+b.h < gear.y && gear.y+gear.h < 592);
        assert.strictEqual(gear.x+gear.w/2,gauge.num.x+gauge.num.w/2);
        assert.strictEqual(screen.cockpitView.speed,90);
        assert.strictEqual(screen.sport.gear,'D4');
    }
    screen.setCameraLimit(130,'on');
    assert(badge().x > gauge.box.x + gauge.box.w);
    screen.setCameraLimit(null);
    assert.strictEqual(badge().visible,false);
}
screen.stop();
console.log('ok M Sport BMW limit centred below two and three speed digits, same-value camera switch, independent LIM and withdrawal');
