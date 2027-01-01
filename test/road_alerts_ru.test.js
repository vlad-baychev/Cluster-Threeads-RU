// SPDX-License-Identifier: MIT
'use strict';
const assert = require('assert');
const { RoadAlerts, lightDistance } = require('../apps/threeads_cluster/road_alerts');
const { Theme } = require('../apps/threeads_cluster/theme');
const { FakeCR } = require('../apps/threeads_cluster/fake_cr');
const diag = require('../apps/threeads_cluster/light_diag');
const event = (sign, distance) => ({xSpeedLimitAssist:{vsliSign:sign,vsliDistance:distance}});
for (const sign of [9,'11',12,13,14,'TRAFFIC_LIGHT_WITHOUT_PREDICTION','TRAFFIC_LIGHT_GREEN']) {
    assert.strictEqual(lightDistance(event(sign,1)),10);
    assert.strictEqual(lightDistance(event(sign,'10')),100);
    assert.strictEqual(lightDistance(event(sign,11)),150);
    assert.strictEqual(lightDistance(event(sign,18)),500);
    assert.strictEqual(lightDistance(event(sign,'VSLI_DIST_500_M')),500);
}
for (const sign of [1,3,10,15,16,17,'TRAFFIC_LIGHT_UNSURE','TRAFFIC_LIGHT_GREEN_ARROW',true,null,{}])
    assert.strictEqual(lightDistance(event(sign,18)),null);
for (const d of [null,undefined,0,19,34,500,'VSLI_DIST_550_M','500 м','018',{},[18],1.2])
    assert.strictEqual(lightDistance(event(11,d)),null);
assert.strictEqual(lightDistance({vsliDistance:18,xSpeedLimitAssist:{vsliSign:11}}),null);
console.log('ok only a complete metric light pair up to 500 m, never a turn, sign or uncertain direction');

let t=10;
const alerts = new RoadAlerts(()=>t), sample=event(14,18);
alerts.display('get',sample);
assert.strictEqual(alerts.current(true),null);
alerts.display('notify',sample);
assert.deepStrictEqual(alerts.current(true),{metres:500});
t+=2499;
alerts.display('get',sample);
assert.deepStrictEqual(alerts.current(true),{metres:500});
t++;
assert.strictEqual(alerts.current(true),null);
for (const invalidate of [()=>alerts.display('notify',{}),()=>alerts.display('get',event(12,1)),
    ()=>alerts.current(false),()=>alerts.clear(),()=>t--]) {
    alerts.display('notify',sample);
    invalidate();
    assert.strictEqual(alerts.current(true),null);
}
console.log('ok repeated getter cannot renew a light after disconnect, invalidation, clock reversal or expiry');

const camera={kind:'point',metres:450};
const light={metres:500,color:'green',seconds:43};
for (const options of [{},{classic:true},{msport:true}]) {
    const cr=new FakeCR(), theme=new Theme(cr,Object.assign({lang:'ru',timers:false},options)).build();
    theme.setReady(true); theme.setPhone(true); cr.serviceHost('panel');
    const before=cr.layers.size;
    theme.setRouteCamera(camera,light);
    if (!options.msport) {
        assert.strictEqual(cr.layers.size,before);
        theme.stop(); continue;
    }
    const s=theme.sport, layer=cr.layers.get(s.cameraRef);
    assert.strictEqual(cr.layers.size,before+1);
    assert.strictEqual(s.cameraKey,'Камера|450 м');
    assert.strictEqual(s.lightKey,'Светофор|500 м');
    assert(layer.opts.visible);
    theme.setRouteCamera(null,light);
    assert.strictEqual(s.cameraKey,null);
    assert(s.lightKey && layer.opts.visible);
    theme.setRouteCamera(null,{metres:501});
    assert(!layer.opts.visible);
    theme.setRouteCamera(camera,{metres:0});
    assert(s.cameraKey && !s.lightKey);
    theme.setRouteCamera(camera,light);
    theme.setWarn({level:'yellow',text:'Low fuel',fresh:true,more:0});
    theme.setRouteCamera(camera,light);
    assert(!layer.opts.visible && !s.cameraKey && !s.lightKey);
    theme.setWarn(null); theme.setRouteCamera(null,light);
    assert(layer.opts.visible);
    theme.setPhone(false);
    assert(!layer.opts.visible);
    theme.setPhone(true); theme.setRouteCamera(camera,light);
    cr.emit('disconnected');
    assert(!layer.opts.visible);
    theme.stop();
}
console.log('ok separate distances share a single M Sport layer with no invented phase or time, priority given to BMW warnings');
const panel={read:()=>({}), road:()=> 'LOCAL_ONLY'};
assert(diag.native(panel).note.includes('LOCAL_ONLY'));
assert(!diag.report(panel).includes('LOCAL_ONLY'));
console.log('ok road availability is local and excluded from the traffic light QR');
