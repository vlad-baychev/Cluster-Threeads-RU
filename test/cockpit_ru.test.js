'use strict';
const assert = require('assert');
const {Cockpit,cycle,setting} = require('../apps/threeads_cluster/cockpit');
const {Theme} = require('../apps/threeads_cluster/theme');
const {FakeCR} = require('../apps/threeads_cluster/fake_cr');
const Art = require('../apps/threeads_cluster/cockpit_art');
const {STALE_MS} = require('../apps/threeads_cluster/bmw_limit');
let now = 0;
const co = new Cockpit({}, () => now);
let side = null;
co.extra.sync = () => ({ sides: side, counts: { sides: 12 } });
const event = {
    ldmIconId:6, ldmIconState:2, ldmAccBars:4, ldmSetSpeed:{ldmSetSpeedValue:90,ldmSetSpeedColour:1},
    assistData:{ldmAssistUnit:1}, speed:{unitFirstSpeed:1},
    trafficJamAssist:{steeringWheel:1,handsOn:0,arrowLeft:1},
    xSpeedLimitAssist:{sliUnit:1,sliSure:1,sliSupState:0,vsliSign:1,vsliShape:1,vsliDistance:14,vsliValue:12},
    npiData:{npiState:1,npiSure:1,npiLabel:0}
};
assert.strictEqual(co.enable('off',true),false);
co.read(event);
assert.strictEqual(co.view(true,'whole'),null);
co.enable('report', true);
co.read(event); co.engine('rpm',950); co.engine('oil',null);
assert.strictEqual(co.view(true,'whole'),null);
assert.strictEqual(co.report().counts.packets,1);
assert.strictEqual(co.report().counts.rpm,1);
assert.strictEqual(co.report().counts.oil,0);
assert.strictEqual(co.report().counts.sides,12);
assert.strictEqual(co.report().speedRaw,90);
assert.strictEqual(co.report().counts.target,1);
co.enable('panel',true);
const panel = co.view(true,'off');
assert.ok(panel.target && panel.bars===4 && panel.next.metres===300 && panel.noPassing);
assert.strictEqual(panel.speed,null);
assert.strictEqual(co.view(true,'whole').speed,90);
assert.strictEqual(co.view(true,'tenths').speed,null);
assert.strictEqual(setting({speedMetric:true,speedTone:'green',speedRaw:905},'tenths'),null);
assert.strictEqual(setting({speedMetric:false,speedTone:'grey',speedRaw:90},'whole'),null);
assert.strictEqual(setting({speedMetric:true,speedTone:'grey',speedRaw:4095},'whole'),null);
assert.strictEqual(co.view(true,'whole',{hands:true}).arrowLeft,null);
side={left:true};
assert.strictEqual(co.view(true,'whole').arrowLeft,null);
assert.strictEqual(co.view(true,'whole').left,true);
side=null;
console.log('ok only explicitly scaled set speeds, report-only mode and warning priority');

now+=STALE_MS;
assert.ok(!co.view(true,'whole').mode);
co.read(event);
assert.ok(!co.view(false,'whole').mode && !co.view(true,'whole').mode);
co.read(event);
co.enable('panel',false);
assert.ok(!co.view(true,'whole').mode);
co.stop();
assert.strictEqual(co.report().counts.packets,3);
assert.strictEqual(co.report().speedRaw,90);
co.enable('panel',true);
assert.strictEqual(co.report().counts.packets,0);
assert.strictEqual(co.report().speedRaw,null);
assert.ok(!co.view(true,'whole').mode);
co.stop();
console.log('ok stale, lost and switched unit data hidden, counts kept until a new session');

const cr=new FakeCR(), th=new Theme(cr,{lang:'ru',timers:false,now:()=>now}).build();
const shown = key => cr.layers.get(th.refs.cockpit[key]).opts.visible;
th.setCameraLimit(80,'sli');
th.setCockpit(panel);
assert.ok(shown('cruise') && shown('side') && shown('next') && shown('ban'));
const bytes=cr.bytes;
th.setCockpit(Object.assign({},panel));
assert.strictEqual(cr.bytes,bytes);
th.showSign('stop');
assert.ok(!shown('ban'));
th.setCockpit(panel);
assert.ok(!shown('ban') && th.cameraLimit===80);
th.signStep(now+15000);
th.setCockpit(panel);
assert.ok(shown('ban'));
assert.strictEqual(cycle(2,false),3);
assert.strictEqual(cycle(2,true),4);
assert.strictEqual(cycle(4,true),3);
assert.strictEqual(cycle(3,true),0);
th.setBc(4);
assert.ok(shown('bc'));
th.setBc(3);
assert.ok(!shown('bc'));
th.setEngineNumbers(true,94,1520);
const e=th.refs.engineNumbers;
assert.ok(cr.layers.get(e.rpm).text.includes('1520'));
assert.ok(cr.layers.get(e.oil).text.includes('94'));
cr.emit('disconnected');
assert.ok(!cr.layers.get(e.rpm).opts.visible && !cr.layers.get(e.oil).opts.visible);
assert.ok(!shown('cruise') && !shown('next') && !shown('ban') && !shown('side'));
th.stop();
console.log('ok BC page and engine text, priority of camera signs, disconnect clears optional layers');
for (const k of Object.keys(Art.boxes)) {
    const b=Art.boxes[k], value=k==='next'?panel.next:panel;
    const px=Art.pixels(k,value,true);
    assert.ok(Buffer.isBuffer(px));
    assert.strictEqual(px.length,b[2]*b[3]*16);
}
console.log('ok all cockpit textures are valid 2x RGBA buffers');

const decode = require('../apps/threeads_cluster/extra').decode;
const row = {fusionStatus:{invalidFlag:false}, objectProperties:{brakeLight:1},
    objectPrediction:{laneAssignment:2,drivingTubeMapping:3}};
const input = {eventDataQualifier:0,extendedQualifierObjectList:0,numberOfObjects:1,objectList:[row]};
assert.strictEqual(decode.traffic(input).left,true);
row.objectPrediction.laneAssignment=4;
assert.deepStrictEqual(decode.traffic(input),{objects:1});
row.objectPrediction.drivingTubeMapping=4;
assert.strictEqual(decode.traffic(input).right,true);
row.fusionStatus.invalidFlag=true;
assert.deepStrictEqual(decode.traffic(input),{objects:1});
row.fusionStatus.invalidFlag=false;
row.objectProperties.brakeLight=255;
assert.deepStrictEqual(decode.traffic(input),{objects:1});
assert.strictEqual(setting({speedMetric:true,speedTone:'green',speedRaw:900},'tenths'),90);
console.log('ok adjacent symbols need valid side and driving tube, no unqualified objects');
