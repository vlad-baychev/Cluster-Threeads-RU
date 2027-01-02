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
assert(Buffer.byteLength(layer(t.refs.bg).opts.fs)<=4096);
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
assert(empty(532,317)[3]>.95&&empty(1388,317)[3]>.95);
for(let i=0;i<=11;i++){
    const v=i*30, rpm=Math.min(5000,500*i);
    const render=fresh(v,rpm);
    for(const tach of [false,true]){
        const x=tach?1388:532, a=(tach?180:126)+234*(tach?rpm/5000:v/330);
        assert.strictEqual(at(empty,x,397,263,a)[3],0);
        const col=at(render,x,397,263,a);
        assert(col[0]>.7&&col[0]>col[2]&&col[3]>.97,'needle at '+v+' / '+rpm);
        assert.strictEqual(at(render,x,397,263,a+3)[3],0);
    }
}
t.setTemps(4,105); t.setTank(67);
assert.deepStrictEqual(u.u_aux,[.5,.67]);
assert(at(F.sample(u),198,552,72,128+104*.67)[3]>.99);
assert(at(F.sample(u),1722,552,72,0)[3]>.99);
t.setTank(null); t.setTemps(null,255); assert.deepStrictEqual(u.u_aux,[-1,-1]);
assert.strictEqual(at(F.sample(u),1722,552,72,0)[3],0);
console.log('ok F90 analogue scale calibration, needle geometry, independent fuel and oil data');

// The oil gauge is clamped below 50 C. The amber band's lower bound
// continues to move there, even when the needle itself does not move.
assert(Buffer.byteLength(F.FS)<=4096);
for (const [oil,lower] of [[-40,1500],[30,1500],[40,1900],[50,2300],[60,2700],[70,3100],[90,3900],[110,3900]]) {
    t.setTemps(null,oil);
    assert.strictEqual(F.warmupStart(oil),lower);
    const render=F.sample(u);
    const arc=rpm=>at(render,1388,397,280,180+234*rpm/5000);
    assert(arc(lower-30)[3]===0 && arc(lower+30)[3]>.95);
    assert(arc(4370)[1]>.62 && arc(4430)[3]===0);
}
for (const oil of [null,NaN,255,-41,201]) {
    t.setTemps(null,oil);
    assert.strictEqual(u.u_band[2],0);
}
for (let tank=0;tank<=100;tank++) {
    t.setTank(tank);
    const render=F.sample(u);
    for(const [x,y,w,h] of [[165,475,21,21],[159,541,45,22],[160,607,21,20]]) {
        for(let i=x;i<x+w;i++)for(let j=y;j<y+h;j++)
            assert.strictEqual(render(i,j-80)[3],0,'fuel pointer must not cover the scale digits');
    }
}
t.setTank(null);
console.log('ok F90 cold and warm band limits, missing oil and clear side labels');

// The fuel readout and unit must fit entirely inside the side bezel. Check
// the stored pixels as well as visibility when the navigation cue takes over.
const box=id=>layer(id).opts;
const range=t.refs.range,tail=t.refs.tail;
assert(!visible(tail)&&!visible(range));
assert(box(range).x+box(range).w<300 && box(range).y+box(range).h<=660);
assert(box(t.refs.temps.ext).x>1700 && box(t.refs.temps.ext).y>665);
for (const [km,green] of [[1200,250],[100,250],[99,204],[50,204],[49,52],[0,52]]) {
    t.setRange(km);
    assert(visible(range));
    const data=layer(range).pixels;
    let ink=0;
    for(let i=3;i<data.length;i+=4) if (data[i]>210) {
        ink++;
        assert(Math.abs(data[i-2]-green)<=2,'range colour at '+km);
    }
    assert(ink>30);
}
t.setRange(null); assert(!visible(range));
t.setAvgSpeed(39); assert(visible(tail));
t.setTank(67);t.setCons(8.7);
const panel=layer(tail).pixels;
t.setTank(67.1); assert.strictEqual(panel,layer(tail).pixels);
t.setTurn({kind:'turn',dir:'RIGHT',dist:'130',unit:'m',road:'Лесная улица'},null);
assert(visible(tail)&&box(tail).y>=640);
assert(!layer(tail).pixels.equals(panel));
for(let y=0;y<box(tail).h;y++)for(let x=box(t.refs.clock).x-box(tail).x;x<box(tail).w;x++)
    assert.strictEqual(layer(tail).pixels[4*(y*box(tail).w+x)+3],0,'clock must be clear');
t.setTurn(null,null);
assert(box(tail).y>=140&&box(tail).y+box(tail).h<300);
assert(layer(tail).pixels.equals(panel));
t.setAvgSpeed(null);t.setTank(null);t.setCons(null);
assert(!visible(tail));
console.log('ok F90 trip readings, low range, empty state and navigation handoff');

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
    if(mode===1||mode===2) {
        const card=t.v.bc.card;
        if(mode===2)assert.strictEqual(layer(t.refs.bc.t[2].consU).text,'ср. л/100 км');
        assert(card.x>=832 && card.x+card.w<=1088);
        for(const ref of Object.values(t.refs.bc.t[mode])) {
            const o=box(ref);
            assert(o.x>=card.x && o.x+o.w<=card.x+card.w);
        }
    }
    assert.strictEqual(visible(s.gearRef),main);
    assert.strictEqual(box(t.refs.lateral).y,main?496:575);
    assert.strictEqual(box(t.refs.cockpit.cruise).y,main?407:170);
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
assert.strictEqual(box(t.refs.lateral).y,565);
assert.strictEqual(box(t.refs.cockpit.cruise).y,407);
// Both warnings, cruise and steering must fit in the central lane without
// touching the dials. Also cover a single traffic light and a single camera.
const cruise=box(t.refs.cockpit.cruise), wheel=box(t.refs.lateral), cards=box(s.cameraRef);
assert(visible(t.refs.cockpit.cruise)&&visible(t.refs.lateral));
assert(box(t.refs.track).y+box(t.refs.track).h<=76);
assert(box(s.gearRef).y+box(s.gearRef).h<cruise.y);
assert(cruise.y+cruise.h<cards.y && cards.y+cards.h<wheel.y);
assert(wheel.y+wheel.h<box(s.meter).y);
for(const o of [wheel,cruise]) assert(o.x>=836 && o.x+o.w<=1084);
t.setRouteCamera(null,{metres:420},false);
assert(box(t.refs.lateral).y>cards.y+cards.h);
t.setRouteCamera({kind:'point',metres:320},null,false);
assert(box(t.refs.lateral).y>cards.y+cards.h);
// Compare with the actual preview underlay, including both edges. Removing
// hardware cutout support must leave all 260 x 60 native pixels intact.
const {compose}=require('../apps/threeads_cluster/preview');
const stock=compose(new FakeCR(),null,false,'D4');
const hardware=compose(c,null,false,'D4');
c.cutout('panel',null,2);
const software=compose(c,null,false,'D4');
c.cutout('panel',t.v.free,2);
for(let y=660;y<720;y++) {
    const start=4*(1920*y+1190),end=start+260*4;
    for(const frame of [hardware,software]) {
        assert.deepStrictEqual(frame.d.subarray(start,end),stock.d.subarray(start,end));
        assert.deepStrictEqual(frame.d.subarray(start-4,start),stock.d.subarray(start,start+4));
        assert.deepStrictEqual(frame.d.subarray(end,end+4),stock.d.subarray(end-4,end));
    }
}
console.log('ok F90 clear assist rows, continuous footer and transparent stock mode with or without renderer cutout');
t.setWarn({level:'yellow',fresh:true,text:'Проверка',more:1});
assert.strictEqual(box(t.refs.lateral).y,496);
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
assert(!visible(range)&&!visible(tail));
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
