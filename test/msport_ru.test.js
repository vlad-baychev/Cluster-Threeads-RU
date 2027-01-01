'use strict';
const assert = require('assert');
const { Theme } = require('../apps/threeads_cluster/theme');
const { FakeCR } = require('../apps/threeads_cluster/fake_cr');
const { ClusterRender } = require('../apps/threeads_cluster/cluster_render_client');
const C = require('../apps/threeads_cluster/classic');
const M = require('../apps/threeads_cluster/msport');
const L = require('../apps/threeads_cluster/layout');
const signs = require('../apps/threeads_cluster/sign_img');
let now=5000;
const opts={msport:true,lang:'ru',now:()=>now,mono:()=>now,timers:false};
const c=new FakeCR(), t=new Theme(c,opts).build(), s=t.sport;
const layer=id=>c.layers.get(id), uniforms=layer(s.ref).uniforms;
const visible=id=>layer(id).opts.visible!==false;
const rev=()=>uniforms.u_rev;
assert.strictEqual(t.classic,false);
assert.deepStrictEqual(t.mapHost,{target:'map',x:8,y:138,w:864,h:480,src_x:168,src_y:0,src_w:864,src_h:480,shown:true});
assert.deepStrictEqual(layer(t.refs.bg).uniforms.u_hole2,[1190,660,260,60]);
assert(t.v.gauges.speed.num.y>140 && layer(s.gearRef).opts.y>140);
assert.strictEqual(t.v.gauges.rpm.max,5000);
assert.deepStrictEqual(rev(),[0,0]);
assert.deepStrictEqual(uniforms.u_aux,[-1,-1]);
t.setPhone(false); t.setReady(true); t.setInstCons({n:1.5,u:'l/h'}); t.setAvgSpeed(39); t.setCons(8.7);
assert(visible(s.glass) && visible(s.trip) && !t.open && s.tripKey.includes('1.5|л/ч'));
t.setPhone(true); assert(!t.open);
c.serviceHost('panel');
assert(t.open && !visible(s.glass) && !visible(s.trip));
t.setTurn({kind:'turn',dir:'RIGHT',dist:'300',unit:'m',road:'Лесная улица'},{travelS:840,distM:6200});
assert(visible(t.refs.turn.trip) && visible(t.refs.turn.arrow));
t.setTyres([2.4,2.4,2.6,2.6],[2.4,2.4,2.6,2.6]);
for(const mode of [1,2,4,0,3,0]) {
    t.setBc(mode); now+=400; t.fadeStep(now);
    assert.strictEqual(t.open,mode===0||mode===3);
    assert.strictEqual(visible(s.glass),!t.open);
    assert.strictEqual(visible(t.refs.turn.arrow),t.open);
    assert.strictEqual(visible(s.trip),false);
}
t.setPhone(false); assert(!t.open && visible(s.trip) && visible(s.glass));
t.setPhone(true); assert(t.open && !visible(s.trip) && !visible(s.glass));
console.log('ok M Sport 1:1 video, original BMW aperture, trip fallback, BC and phone recovery');
const glyphs=layer(s.gearRef).uniforms;
for(const value of ['P','R','N','D1','D4','D8']) {
    t.setGear(value);
    assert.strictEqual(glyphs.u_fmt[0],value.length);
    assert.deepStrictEqual(glyphs.u_text.slice(0,value.length),Array.from(value, ch=>'D12345678PRN-'.indexOf(ch)));
}
for(const bad of [0,null,'D','D9','S4','P1','D0','']) { t.setGear(bad); assert.strictEqual(glyphs.u_fmt[0],0); }
t.setGear('P'); t.setTrip({km:19,min:17,cons:7.8}); t.setReady(false);
assert(visible(t.tripRef)&&!visible(s.trip)&&!t.open&&!glyphs.u_fmt[0]);
t.setReady(true); assert(!visible(t.tripRef)&&t.open&&!glyphs.u_fmt[0]);
console.log('ok M Sport actual gear glyphs, rejected states and power cycle');
// The wider lower corners expose the road around the driver. Check the
// actual baked mask and the source crop, including both sides of the arrow.
const host=t.mapHost, art=require('../apps/threeads_cluster/msport_art');
assert(host.src_x>=0 && host.src_x+host.src_w<=1088 && host.src_w===host.w && host.src_h===host.h);
const fascia=Array.from(c.layers.values()).find(l=>l.opts.iw===art.shell[0] && l.opts.ih===art.shell[1]);
const alpha=(x,y)=>fascia.pixels[4*(Math.floor((y-fascia.opts.y)/2)*fascia.opts.iw+Math.floor((x-fascia.opts.x)/2))+3];
for(const x of [70,host.x+544-host.src_x,690]) assert.strictEqual(alpha(x,520),0);
for(const [x,y] of [[812,260],[750,448],[900,552],[12,142],[14,612]]) assert.strictEqual(alpha(x,y),255);
console.log('ok wider M Sport 1:1 map, lower corners clear, no map behind gear, speed, BMW limit or trim');
const advance=(speed,rpm)=>{ now+=100; t.setValues(speed,rpm); now+=225; M.rpmStep(t); };
for(const n of [0,800,2350,4400,5000,5750,12.25,null,-1,Infinity,NaN]){
    advance(125,n);
    const valid=Number.isFinite(n)&&n>=0, k=valid?Math.min(n/5000,1):0;
    assert.deepStrictEqual(rev(),[k,valid?1:0]);
    const tip=M.sample(uniforms)(14+40+.56*k*480,492-k*480);
    assert.strictEqual(tip[3],valid?1:0);
    if(valid) assert(tip.slice(0,3).every(x=>x>.95));
}
advance(100,1850);
now+=100;t.setValues(101,3600);now+=40;M.rpmStep(t);
assert(rev()[0]>1850/5000 && rev()[0]<3600/5000);
const previous=s.motion;
now+=5;t.setValues(102,1850,true); assert.strictEqual(s.motion,previous);
now+=10;t.setValues(102,1000); assert.strictEqual(s.motion.from,C.rpmAt(previous,now));
now+=250; M.rpmStep(t); assert.deepStrictEqual(rev(),[.2,1]);
t.clearRpm(); assert.deepStrictEqual(rev(),[0,0]);
console.log('ok M Sport 0-5000, overrange, missing samples, no extrapolation, retarget and speed-only updates');
t.setTemps(-4,L.oilOf({temperatureEngineOilDrive:153}));t.setTank(67);assert.deepStrictEqual(uniforms.u_aux,[.5,.67]);
for(const n of [50,100,105,110,130,160]){
    t.setTemps(-4,n);assert.strictEqual(uniforms.u_aux[0],(n-50)/110);
    const h=uniforms.u_aux[0]*192;
    const rgba=M.sample(uniforms)(14+338+12+.56*h,492-h);
    assert(rgba[0]<.3 && rgba[2]>.9 && rgba[3]>.95);
}
console.log('ok M Sport oil gauge linear 50 to 160 C with blue marker and midpoint 105 C');
t.setTemps(14,165);t.setTank(0);assert.deepStrictEqual(uniforms.u_aux,[1,0]);
t.setTemps(14,255);t.setTank(-5);assert.deepStrictEqual(uniforms.u_aux,[-1,-1]);
t.setGear('D3'); advance(45,2350);t.setTemps(8,78);t.setTank(55);
c.emit('quarantine','test');
assert(!t.open && !glyphs.u_fmt[0]);assert.deepStrictEqual(rev(),[0,0]);
assert.deepStrictEqual(uniforms.u_aux,[-1,-1]);assert(!visible(s.trip));
c.emit('quarantine',''); c.serviceHost('panel');assert(t.open);
t.setMedia({show:true,title:'Музыка'});t.setWarn({level:'red',fresh:true,text:'Проверка',more:1});
assert(!visible(t.refs.track)&&visible(t.refs.warn.white));t.setWarn(null);assert(visible(t.refs.track));
t.setEngineNumbers(true,94,1800);t.setLateral({wheel:'green',left:'green',right:'green'});
t.setCameraLimit(80,'dass');t.setStandstill({auto:'holding',parking:true});
t.setCockpit({mode:'ACC',state:'active',target:90,bars:3,next:{value:60,distance:250},noPassing:true,right:true});
t.setBc(4);t.setBc(0);
for(const key of Object.keys(signs).concat(['no_passing'])) t.showSign(key);
const list=Array.from(c.layers.values());
const layers=list.filter(l=>l.kind!=='asset'&&l.kind!=='font');
const assets=list.filter(l=>l.kind==='asset');
const memory=list.reduce((a,l)=>a+(l.pixels?l.pixels.length*2:0),0);
assert(layers.length<=64 && assets.length<=16 && memory<16*1024*1024);
for(const l of layers) {
    if(l===layer(t.refs.bg)) continue;
    const o=l.opts;
    assert(o.y+o.h<=660 || o.x+o.w<=1190 || o.x>=1450);
    assert(o.x>=0 && o.y>=0 && o.x+o.w<=L.PANEL.w && o.y+o.h<=L.PANEL.h);
}
t.setGear('P'); c.emit('disconnected'); assert(!glyphs.u_fmt[0] && !t.open);
console.log('ok M Sport all BC pages, signs, warnings, disconnect, '+layers.length+' layers, '+assets.length+' assets, '+memory+' bytes double buffered');
t.stop();
const client=new ClusterRender('threeads_cluster','unused'), r=new Theme(client,opts).build();
client._write=()=>{}; client.ready=true; r.timers=true;
r.setValues(75,0); now+=100; r.setValues(75,5000);
const id=r.sport.anim, layerR=client.layers.get(r.sport.ref);
assert(id && layerR.anims.size===1);
const msg=layerR.anims.get(id);
assert.strictEqual(msg.name,'u_rev');
const keys=msg.keys.split(' ').map(str=>str.split(/[:,]/).map(Number));
assert.deepStrictEqual(keys[0],[0,0,1]);
assert.deepStrictEqual(keys[keys.length-1],[r.sport.motion.ms,1,1]);
keys.forEach(([at,x,y],i)=>{
    assert(Math.abs(C.rpmAt(r.sport.motion,r.sport.motion.start+at)/5000-x)<1e-6);
    assert(y===1 && (!i||at>keys[i-1][0]));
});
now+=35; r.setValues(75,1250);
assert.strictEqual(r.sport.anim,id);
client.emit('refused','animate',r.sport.ref);
assert(!r.sport.anim&&r.sport.local&&r.sport.moving);
now+=260; M.rpmStep(r);assert.strictEqual(r.sport.rev,.25);
r.stop(); assert(!r.sport.timer&&!r.sport.anim);
console.log('ok M Sport real protocol keyframes, replacement and fallback on animation refusal');
