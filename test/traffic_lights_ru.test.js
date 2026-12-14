// SPDX-License-Identifier: MIT
'use strict';
const assert = require('assert');
const { LightStats } = require('../apps/threeads_cluster/traffic_lights');
const { STALE_MS } = require('../apps/threeads_cluster/bmw_limit');
let now = 0;
const stats = new LightStats(() => now);
const empty = stats.snapshot();
const display = vsliSign => ({xSpeedLimitAssist:{vsliSign}});
const dass = dispForesightEvent => ({dispForesightEvent, suppressionTrafficLightPrediction:0});
const control = v => Object.assign(dass(v), {invalidFlag:0});
const fas = targetTypeReasonDeceleration3 => ({targetTypeReasonDeceleration3, displayUCCPriority:0});
const notify = (source, v) => stats.event(source,'notify',v);
const current = key => stats.snapshot()[key];
for (const [source, wrap, red] of [
    ['display',display,11], ['dass',dass,12], ['control',control,12], ['fas',fas,22]
]) {
    for (let offset=-2; offset<=6; offset++) notify(source,wrap(red+offset));
    const s = current(source);
    assert.deepStrictEqual([s.red,s.redYellow,s.yellow,s.green],[1,1,1,1]);
    assert.deepStrictEqual([s.notify,s.colors,s.changes,s.unknown,s.special],[9,4,3,2,3]);
}
stats.reset();
notify('display',display('TRAFFIC_LIGHT_GREEN_ARROW'));
notify('display',display('TRAFFIC_LIGHT_GO_REQUEST'));
notify('display',display('TRAFFIC_LIGHT_GREEN_SIGN'));
notify('dass',dass('15'));
notify('control',control('AMPEL_GRUEN_PULSIEREND'));
notify('fas',fas('15'));
notify('fas',fas('AMPEL_ROT_GELB'));
assert.strictEqual(current('display').special,3);
assert.strictEqual(current('display').colors,0);
assert.strictEqual(current('dass').green,1);
assert.strictEqual(current('control').special,1);
assert.strictEqual(current('fas').colors,1);
assert.strictEqual(current('fas').redYellow,1);
console.log('ok light diagnostics keep four BMW event enums separate from arrows, requests and uncertainty');

stats.reset();
notify('control',{dispForesightEvent:12,suppressionTrafficLightPrediction:0});
notify('control',Object.assign(control(12),{invalidFlag:32}));
notify('dass',{dispForesightEvent:15,suppressionTrafficLightPrediction:'ANZEIGE_UNTERDRUECKEN'});
notify('dass',{dispForesightEvent:15});
notify('fas',{targetTypeReasonDeceleration3:25,displayUCCPriority:'SIGNAL_UNBEFUELLT'});
notify('fas',{targetTypeReasonDeceleration3:25,displayUCCPriority:1});
assert.strictEqual(current('control').invalid,2);
for (const k of ['dass','fas']) {
    assert.strictEqual(current(k).invalid,1);
    assert.strictEqual(current(k).suppressed,1);
    assert.strictEqual(current(k).colors,0);
}
notify('control',{dispForesightEvent:'AMPEL_ROT',invalidFlag:0,
    suppressionTrafficLightPrediction:'ANZEIGE_NICHT_UNTERDRUECKEN'});
assert.strictEqual(current('control').red,1);
console.log('ok invalid flags, suppression and missing qualifiers cannot count as confirmed colors');

stats.reset();
stats.event('display','get',display(11));
assert.strictEqual(current('display').ageMs,null);
notify('display',display('TRAFFIC_LIGHT_RED'));
now+=120;
stats.event('display','get',display(14));
assert.strictEqual(current('display').ageColorMs,120);
assert.strictEqual(current('display').ageMs,120);
assert.strictEqual(current('display').getColors,2);
assert.strictEqual(current('display').colors,1);
notify('display',display(11));
assert.strictEqual(current('display').changes,0);
now+=1;
notify('display',display('14'));
assert.strictEqual(current('display').changes,1);
now+=50;
notify('display',display('SPEED_LIMIT'));
assert.strictEqual(current('display').ageMs,0);
assert.strictEqual(current('display').ageColorMs,50);
notify('display',display(11));
now+=STALE_MS;
notify('display',display(14));
assert.strictEqual(current('display').changes,1);
stats.disconnect('display');
assert.strictEqual(current('display').ageColorMs,null);
assert.strictEqual(current('display').ageMs,null);
notify('display',display(11));
assert.strictEqual(current('display').changes,1);
assert.strictEqual(current('display').red,4);
now-=10;
assert.strictEqual(current('display').ageMs,null);
notify('display',display(14));
assert.strictEqual(current('display').changes,1);
console.log('ok light getters, signal gaps, clock changes and reconnects do not invent color transitions');

stats.event('status','get',{statusTrafficLightAssistance:'AUS',statusUCCTrafficLight:'EIN',
    statusUCCRestartTrafficLight:'NICHT_AKTIVIERBAR'});
assert.deepStrictEqual(current('status'),{notify:0,get:1,ageMs:null,assist:0,ucc:1,restart:2});
notify('status',{statusUCCTrafficLight:3,statusTrafficLightAssistance:'1',statusUCCRestartTrafficLight:4});
assert.deepStrictEqual(current('status'),{notify:1,get:1,ageMs:0,assist:1,ucc:3,restart:null});
stats.disconnect('status');
assert.deepStrictEqual(current('status'),{notify:1,get:1,ageMs:null,assist:null,ucc:null,restart:null});
console.log('ok FAS assistance settings remain distinct from color reports and clear on disconnect');

const camera = {trafficLightID:39,trafficLightPositionX:101,trafficLightPositionY:192,trafficLightPositionZ:215,
    trafficLightColor:15,trafficLightIndicateDirection:7,trafficLightArrow:1,qualityRecognitionTrafficLight:13,
    extra:'PRIVATE'};
notify('camera',camera);
notify('camera',camera);
camera.trafficLightColor = 200;
const copy = current('camera');
assert.deepStrictEqual(copy,{notify:2,get:0,ageMs:0,color:[15],direction:[7],arrow:[1],quality:[13]});
copy.color.push(9);
copy.notify=33;
for (const v of [-1,true,' 2','0x02','3.0',256,NaN,null,{},[]]) notify('camera',{trafficLightColor:v});
assert.deepStrictEqual(current('camera').color,[15]);
for (let i=0;i<256;i++) notify('camera',{trafficLightArrow:i});
assert.strictEqual(current('camera').arrow.length,8);
stats.disconnect('camera');
assert.deepStrictEqual(current('camera').color,[15]);
assert.strictEqual(current('camera').ageMs,null);
assert.strictEqual(current('camera').notify,268);
assert(!JSON.stringify(stats).includes('PRIVATE'));
console.log('ok local camera evidence keeps only distinct bounded bytes without IDs, coordinates or interpretation');

stats.reset();
for (const key of ['__proto__','constructor','toString','other',null]) {
    notify(key,display(11));
    stats.disconnect(key);
    stats.event('display',key,display(11));
}
assert.deepStrictEqual(stats.snapshot(),empty);
for (const v of [null,NaN,'11.0','1.1e1','011',true,{},[11],Infinity,255,'AMPel_ROT']) notify('display',display(v));
notify('display',null);
notify('display',{xSpeedLimitAssist:{vsliValue:11,vsliDistance:14}});
assert.strictEqual(current('display').colors,0);
assert(current('display').unknown>0 && current('display').empty>0);
stats.reset();
assert.deepStrictEqual(stats.snapshot(),empty);
console.log('ok malformed and unrelated light data cannot supply a color, reset clears the entire sample');
