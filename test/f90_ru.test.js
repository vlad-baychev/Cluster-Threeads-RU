// SPDX-License-Identifier: MIT
'use strict';
const assert=require('assert');
const { Theme }=require('../apps/threeads_cluster/theme');
const { FakeCR }=require('../apps/threeads_cluster/fake_cr');
const { ClusterRender }=require('../apps/threeads_cluster/cluster_render_client');
const F=require('../apps/threeads_cluster/f90');
const signs=require('../apps/threeads_cluster/sign_img');
let now=3000;
const opts={id8:'f90',lang:'ru',timers:false,now:()=>now,mono:()=>now};
const c=new FakeCR(), t=new Theme(c,opts).build(),s=t.sport;
const layer=id=>c.layers.get(id), visible=id=>!!id&&layer(id).opts.visible!==false;
const u=layer(s.ref).uniforms;
assert.strictEqual(layer(s.ref).opts.fs,F.FS);
assert.strictEqual(t.v.gauges.rpm.max,5000);
assert.strictEqual(t.v.gauges.speed.max,330);
assert.deepStrictEqual(layer(t.refs.bg).uniforms.u_hole2,[1190,660,260,60]);
assert(!t.videoPanel&&!t.open&&!c.hosts.has('map'));
t.setReady(true); t.setPhone(true);
function at(render,x,y,r,degrees) {
    const a=degrees*Math.PI/180;
    return render(x+r*Math.cos(a),y-80+r*Math.sin(a));
}
function fresh(speed,rpm) {
    now+=200; t.setValues(speed,rpm); now+=300; t.scene.rpmStep(t);
    return F.sample(u);
}
const empty=F.sample(u);
assert.deepStrictEqual(u.u_drive,[0,0]); assert.deepStrictEqual(u.u_rev,[0,0]);
assert(empty(530,310)[3]>.95&&empty(1390,310)[3]>.95);
for(let i=0;i<=11;i++){
    const v=i*30, rpm=Math.min(5000,500*i);
    const render=fresh(v,rpm);
    for(const tach of [false,true]){
        const x=tach?1390:530, a=(tach?180:126)+234*(tach?rpm/5000:v/330);
        assert.strictEqual(at(empty,x,390,263,a)[3],0);
        const col=at(render,x,390,263,a);
        assert(col[0]>.7&&col[0]>col[2]&&col[3]>.97,'needle at '+v+' / '+rpm);
        assert.strictEqual(at(render,x,390,263,a+3)[3],0);
    }
}
t.setTemps(4,105); t.setTank(67);
assert.deepStrictEqual(u.u_aux,[.5,.67]);
assert(at(F.sample(u),198,541,72,128+104*.67)[3]>.99);
assert(at(F.sample(u),1722,541,72,0)[3]>.99);
t.setTank(null); t.setTemps(null,255); assert.deepStrictEqual(u.u_aux,[-1,-1]);
assert.strictEqual(at(F.sample(u),1722,541,72,0)[3],0);
console.log('ok F90 analogue scale calibration, needle geometry, independent fuel and oil data');

t.setGear('D4'); assert.strictEqual(s.gear,'D4');
assert(visible(s.gearRef));
t.setInstCons({n:13.5,u:'l/100'}); assert(visible(s.meter));
const orig=layer(s.meter).pixels;
t.setInstCons({n:13.5,u:'l/100'}); assert.strictEqual(layer(s.meter).pixels,orig);
t.setInstCons({n:.8,u:'l/h'}); assert(!layer(s.meter).pixels.equals(orig));
for(const invalid of [{n:NaN,u:'l/h'},{n:6,u:'x'},null,{n:-1,u:'l/100'}]){
    t.setInstCons(invalid); assert(!visible(s.meter));
}
t.setInstCons({n:0,u:'l/100'});assert(visible(s.meter));
t.setMedia({show:true,title:'Музыка',artist:'Радио'});
t.setTurn({kind:'turn',dir:'RIGHT',dist:'130',unit:'m',road:'Лесная улица'},{travelS:840,distM:6200});
assert(visible(t.refs.turn.trip)&&visible(t.refs.turn.arrow)&&!visible(s.meter));
assert(layer(t.refs.turn.strip).opts.y+layer(t.refs.turn.strip).opts.h<=layer(s.gearRef).opts.y);
t.setCockpit({mode:'ACC',state:'active',target:70,bars:3,next:{limit:60,metres:250},noPassing:true,right:true,left:true});
t.setTyres([2.4,2.1,2.2,2.3],[2.5,2.5,2.5,2.5]);
for(const mode of [1,2,4,0,3,0]){
    t.setBc(mode); now+=500; t.fadeStep(now);
    const main=mode===0||mode===3;
    assert.strictEqual(visible(s.gearRef),main);
    assert.strictEqual(layer(t.refs.lateral).opts.x,main?884:343);
    assert.strictEqual(layer(t.refs.cockpit.cruise).opts.y,main?405:48);
    assert.strictEqual(visible(t.refs.turn.arrow),main);
    assert.strictEqual(visible(t.refs.track),mode!==3);
    assert(!t.open&&!visible(s.meter));
}
t.setTurn(null,null);assert(visible(s.meter));
t.setStandstill({auto:'holding',parking:true}); t.setEngineNumbers(true,105,1820);
t.setLateral({wheel:'green',left:{tone:'green'},right:{tone:'green'}});
t.setCameraLimit(80,'sli');t.setRange(512);t.setCons(8.7);
t.setRouteCamera({kind:'point',metres:420}, {metres:500}, false);
assert(visible(t.roadCards.cameraRef));
assert.strictEqual(layer(t.refs.lateral).opts.x,343);
assert.strictEqual(layer(t.refs.cockpit.cruise).opts.y,48);
t.setWarn({level:'yellow',fresh:true,text:'Проверка',more:1});
assert(!visible(t.roadCards.cameraRef));
assert(!visible(t.refs.track)&&visible(t.refs.warn.white));
for(const key of Object.keys(signs).concat('no_passing'))t.showSign(key);
let bytes=0,layers=0,assets=0;
for(const l of c.layers.values()){
    const o=l.opts;
    if(l.kind==='asset'||l.kind==='image')bytes+=2*(o.iw||o.w)*(o.ih||o.h)*(o.format==='r8'?1:4);
    if(l.kind==='asset'){assets++;continue;}
    if(l.kind==='font')continue;
    layers++;
    if(l===layer(t.refs.bg))continue;
    assert(o.x>=0&&o.y>=0&&o.x+o.w<=1920&&o.y+o.h<=720);
    assert(o.y+o.h<=660||o.x+o.w<=1190||o.x>=1450);
}
assert(layers<=64&&assets<=16&&bytes<16*1024*1024,[layers,assets,bytes].join('/'));
console.log('ok F90 BC, media, consumption and BMW aperture, '+layers+' layers, '+assets+' assets, '+bytes+' bytes double buffered');
c.emit('quarantine','test');
assert(!visible(s.gearRef)&&!visible(s.meter)&&!s.gear);
assert.deepStrictEqual(u.u_drive,[0,0]);assert.deepStrictEqual(u.u_rev,[0,0]);
c.emit('quarantine',''); t.setGear('P'); t.setInstCons({n:.9,u:'l/h'});
assert(visible(s.meter)); c.emit('disconnected');
assert(!s.gear&&!visible(s.meter)); t.stop();
const client=new ClusterRender('threeads_cluster','unused');
client._write=()=>{};
const r=new Theme(client,Object.assign({},opts,{units:'us'})).build();
try{
    client.ready=true; r.timers=true; r.setValues(160.9344,0); now+=100; r.setValues(160.9344,5000);
    assert.strictEqual(r.sport.speed,100);
    const fx=client.layers.get(r.sport.ref);
    assert.strictEqual(fx.anims.get(r.sport.anim).name,'u_rev');
    r.setInstCons({n:10,u:'l/100'});assert(r.sport.meterKey.endsWith('|mpg'));
    client.emit('refused','animate',r.sport.ref);now+=350;r.scene.rpmStep(r);
    assert(r.sport.local&&r.sport.rev===1);
} finally { r.stop(); }
console.log('ok F90 disconnect, unit conversion and native RPM protocol fallback');
