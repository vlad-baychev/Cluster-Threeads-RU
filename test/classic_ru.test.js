'use strict';
const assert = require('assert');
const { Theme } = require('../apps/threeads_cluster/theme');
const { FakeCR } = require('../apps/threeads_cluster/fake_cr');
const C = require('../apps/threeads_cluster/classic');
const L = require('../apps/threeads_cluster/layout');
const T = require('../apps/threeads_cluster/turn');
const { ClusterRender } = require('../apps/threeads_cluster/cluster_render_client');
const signs = require('../apps/threeads_cluster/sign_img');
let now = Date.UTC(2026, 11, 14, 14, 30);
const opts = { classic: true, lang:'ru', now: () => now, timers:false, mapPosition:{x:16,y:20} };
const cr = new FakeCR();
const t = new Theme(cr, opts).build();
const get = ref => cr.layers.get(ref);
const dial = key => get(t.analogue[key].ref).uniforms;
const hand = key => dial(key).u_hand;
const advance = (s, r) => { now += 101; t.setValues(s, r); now += 222; C.rpmStep(t); };
assert.deepStrictEqual(t.mapHost, {target:'map',x:560,y:176,w:800,h:480,src_x:144,src_y:0,src_w:800,src_h:480,shown:true});
assert.deepStrictEqual(get(t.refs.bg).uniforms.u_rect,[560,176,800,480]);
assert.deepStrictEqual(get(t.refs.bg).uniforms.u_slant,[0,0,0,0]);
assert.deepStrictEqual(get(t.refs.bg).uniforms.u_hole2,[1190,660,260,60]);
assert.strictEqual(t.mapHost.x+t.mapHost.w/2,L.PANEL.w/2);
assert.strictEqual(t.mapHost.src_x+t.mapHost.src_w/2,L.MAP_SRC.w/2);
assert.strictEqual(t.mapHost.h,L.MAP_SRC.h);
assert.strictEqual(t.mapHost.w,t.mapHost.src_w);
const before=JSON.stringify(t.mapHost);
t.setMapPosition({x:24,y:-8});
assert.strictEqual(JSON.stringify(t.mapHost), before);
t.setPhone(true); t.setReady(true); assert(!t.open);
cr.serviceHost('panel'); assert(t.open);
assert.strictEqual(hand('rpm')[2]+hand('speed')[2],0);
assert(!t.refs.rpmBar && !t.refs.media && !t.refs.temps.oil);
assert(Buffer.byteLength(C.FS)<4096);
console.log('ok classic centered 1:1, independent of old offsets, native cutout, live host required');
const angle=(k,n,state=1) => {
    const h=hand(k), a=n*Math.PI/180;
    assert(Math.abs(h[0]+Math.sin(a))<1e-6 && Math.abs(h[1]-Math.cos(a))<1e-6);
    assert.strictEqual(h[2],state);
    assert.strictEqual(h[3],k==='rpm'?1:0);
};
// The central housing on the photographed panel reaches into the old
// speed row. Check the actual layer bounds, including the idle label.
const speedRefs=t.refs.speed, bounds=ref=>get(ref).opts;
for(const ref of [speedRefs.num,speedRefs.idle].concat(speedRefs.labels)) {
    const b=bounds(ref);
    assert(b.y>=150 && b.y+b.h<=t.v.turn.y-3);
    assert(b.x>=830 && b.x+b.w<=C.boxes.cruise[0]);
}
assert(bounds(speedRefs.num).h>=60);
assert(bounds(speedRefs.num).x+bounds(speedRefs.num).w<=bounds(speedRefs.labels[0]).x);
assert(C.boxes.cruise[1]>=150 && C.boxes.cruise[1]+C.boxes.cruise[3]<t.v.turn.y);
console.log('ok classic speed, units, startup and cruise below camera and above guidance');
const start=cr.msgs.length;
assert.strictEqual(t.v.gauges.rpm.max,5000);
assert.strictEqual(t.v.gauges.rpm.red,L.B8.gauges.rpm.red);
advance(0,0); angle('speed',0); angle('rpm',0);
advance(60,2000); angle('speed',96); angle('rpm',120);
advance(75,2010); angle('speed',114); angle('rpm',120.6);
const msgs=cr.msgs.length;
advance(75,2010); assert.strictEqual(cr.msgs.length,msgs);
t.setValues(75,2010);
t.setValues(100,4000); angle('speed',114);
now+=101; t.tick(); angle('speed',144);
now+=121; C.rpmStep(t); angle('rpm',240);
advance(100,3000); angle('rpm',180);
// Verify visible geometry on the actual R8 face, including the red arc at
// 4400 and the unlit gap between two adjacent blocks.
const faceLayer = get(t.analogue.rpm.ref);
const texture = get(faceLayer.binds.u_face).pixels;
const pixel = (degrees, r) => {
    const probe = C.sample(faceLayer.uniforms,texture);
    const a=degrees*Math.PI/180;
    return probe(Math.floor(412-Math.sin(a)*r)+.5,Math.floor(312+Math.cos(a)*r)+.5);
};
const crimson = rgba => rgba[0]>.8 && rgba[1]<.3 && rgba[2]<.4 && rgba[3]>.95;
assert(crimson(pixel(180,116)));
assert(!crimson(pixel(261,275)));
for(let n=0;n<6;n++) assert(crimson(pixel(267+6*n,275)));
assert(!crimson(pixel(270,275)));
assert(!crimson(pixel(303,275)));
console.log('ok classic raster, 3000 vertical, six separate red blocks from 4400 to 5000');
advance(100,4400); angle('rpm',264);
advance(300,5000); angle('speed',304); angle('rpm',300);
assert(!crimson(pixel(90,31)));
advance(300,5001); angle('speed',304); angle('rpm',300,2);
assert(crimson(pixel(90,31)) && crimson(pixel(300,126)));
advance(320,8400); assert(!hand('speed')[2]); angle('rpm',300,2);
advance(300,5000); angle('rpm',300);
assert(!crimson(pixel(90,31)));
advance(100,4999); angle('rpm',299.94);
for (const missing of [null,NaN,-1,Infinity]) {
    advance(Infinity,missing);
    assert(!hand('speed')[2] && !hand('rpm')[2]);
    advance(0,1000); angle('rpm',60);
}
// Follow each ramp, including a change of direction before the target.
t.clearRpm();
t.setValues(70,1000); angle('rpm',60);
now+=50; t.setValues(70,2000); angle('rpm',60);
now+=10; C.rpmStep(t);
const first=t.analogue.rpm.value;
assert(first>1000 && first<1200);
now+=5; t.setValues(71,2000,true);
now+=5; C.rpmStep(t);
assert(t.analogue.rpm.value>first && t.analogue.rpm.value<1400);
assert.strictEqual(t.analogue.rpm.motion.received,now-20);
now+=5; C.rpmStep(t);
const pivot=t.analogue.rpm.value;
t.setValues(71,500); C.rpmStep(t);
assert.strictEqual(t.analogue.rpm.value,pivot);
now+=16; C.rpmStep(t);
assert(t.analogue.rpm.value<pivot && t.analogue.rpm.value>500);
now+=50; C.rpmStep(t); angle('rpm',30);
assert(!t.analogue.rpm.moving);
now+=100; t.setValues(71,4500);
now+=80; C.rpmStep(t);
const mid=t.analogue.rpm.value;
assert(mid>1800 && mid<2500);
cr.blocked=true;
now+=15; C.rpmStep(t);
assert.strictEqual(t.analogue.rpm.value,mid);
cr.blocked=false; now+=200; C.rpmStep(t); angle('rpm',270);
now+=1; t.setValues(71,0); angle('rpm',0);
now+=1; t.setValues(71,1400); assert(t.analogue.rpm.moving);
t.setValues(71,null); assert(!hand('rpm')[2] && !t.analogue.rpm.moving);
now+=200; C.rpmStep(t); assert(!hand('rpm')[2]);
t.setValues(71,1000); angle('rpm',60);
now+=200; t.setValues(71,2000);
now+=150; C.rpmStep(t);
assert(t.analogue.rpm.moving && t.analogue.rpm.value<2000);
now+=72; C.rpmStep(t); angle('rpm',120);
console.log('ok classic RPM follows fresh samples on its own clock, no queued turns, no overshoot or stale hand');

// A frame counter alone missed the stops between RPM samples in 0.22.30.
// At 1000 RPM/s each 16 ms interval should move by about 16 RPM.
for (const gaps of [[50],[100],[200],[60,140],[20,180],[33,67,100]]) {
    for (const dir of [-1,1]) {
        let plan, prev, index=0, next=0;
        const input = at => (dir===1 ? 1000 : 4000) + dir*at;
        for (let at=0; at<=2800; at+=16) {
            while (next<=at) {
                const prevValue=plan && C.rpmAt(plan,next);
                plan=C.rpmPlan(plan,input(next),next);
                if (prevValue!=null) assert(Math.abs(C.rpmAt(plan,next)-prevValue)<1e-6);
                next+=gaps[index++ % gaps.length];
            }
            const value=C.rpmAt(plan,at);
            if (at>800) {
                const step=dir*(value-prev);
                assert(step>12 && step<20, gaps+' step '+step);
                assert(dir*(input(at)-value)<Math.max.apply(null,gaps)+15);
            }
            assert(dir*(plan.to-value)>=-1e-6);
            prev=value;
        }
        assert.strictEqual(C.rpmAt(plan,plan.start+222),plan.to);
    }
}
console.log('ok classic even angular motion between irregular and sparse RPM notifications');
let idlePlan;
for (let i=0;i<80;i++) {
    idlePlan=C.rpmPlan(idlePlan,800+[0,5,-2,-4,4,0,1,-1][i%8],i*50);
    if(i>10) assert(Math.abs(C.rpmAt(idlePlan,i*50+49)-800)<2);
}
assert.strictEqual(C.rpmAt(idlePlan,4200),799);
assert.strictEqual(C.rpmPlan(idlePlan,1200,6000).ms,0);
assert.strictEqual(C.rpmPlan(idlePlan,1200,200).ms,0);
console.log('ok classic quiet idle, exact endpoint, reset on clock change and stale sample');
advance(76,1900);
t.setTemps(-3,90); t.setTank(50);
assert(Math.abs(dial('rpm').u_aux[0] - (-Math.cos(Math.PI/10))) < 1e-6);
assert(Math.abs(dial('speed').u_aux[0] - (Math.cos(Math.PI/10))) < 1e-6);
assert(!cr.msgs.slice(start).some(m=>m.op==='F'));
assert.strictEqual(dial('rpm').u_aux[2],1);
function ring(key,degrees) {
    const face=get(t.analogue[key].ref);
    const probe=C.sample(face.uniforms,get(face.binds.u_face).pixels);
    const a=degrees*Math.PI/180, left=key==='rpm';
    return probe(Math.floor((left?412:324)+(left?-1:1)*397*Math.cos(a))+.5,Math.floor(312+397*Math.sin(a))+.5);
}
const white=px=>px.every(x=>x>.95);
const unlit=px=>px.slice(0,3).every(x=>x<.3);
for(const k of ['rpm','speed']) {
    assert(white(ring(k,29)) && unlit(ring(k,7)) && crimson(ring(k,18)),k);
}
t.setTemps(10,48); t.setTank(0);
for(const k of ['rpm','speed']) assert(unlit(ring(k,34)) && crimson(ring(k,36)));
t.setTemps(15,130); t.setTank(100);
for(const k of ['rpm','speed']) assert(white(ring(k,2)) && white(ring(k,34)) && crimson(ring(k,0)));
t.setTemps(14,null); t.setTank(null);
for(const k of ['rpm','speed']) assert(unlit(ring(k,30)) && unlit(ring(k,0)));
console.log('ok classic white oil and fuel arcs follow marks, end stops and missing values');
assert(!dial('rpm').u_aux[2] && !dial('speed').u_aux[2]);
console.log('ok classic marked speeds, 0-5000 rpm over 300 degrees, overrange, throttling, missing data, zero dynamic pixel uploads');
t.setMedia({ show:true, title:'Тест', artist:'Радио' });
assert(get(t.refs.track).opts.visible);
t.setWarn({level:'red',fresh:true,text:'Проверка',more:1});
assert(!get(t.refs.track).opts.visible && get(t.refs.warn.white).opts.visible);
t.setWarn(null); assert(get(t.refs.track).opts.visible);
const dest=T.destinationOf({travelTime:120,distanceFromCurrentToFinalDestination:1500});
t.setTurn(null,dest);
assert(get(t.refs.turn.trip).opts.visible);
t.setTyres([2.4,2.1,2.2,2.3],[2.5,2.5,2.5,2.5]);
[1,2,4,0,3].forEach(mode=>{
    t.setBc(mode); now+=400; t.fadeStep(now);
    assert.strictEqual(t.open,mode===0||mode===3);
    assert.strictEqual(get(t.refs.turn.trip).opts.visible,t.open);
});
t.setPhone(false); assert(!t.open && get(t.refs.noPhone).opts.visible);
assert(!get(t.refs.turn.trip).opts.visible);
t.setPhone(true); assert(t.open && !get(t.refs.turn.trip).opts.visible);
t.setBc(0); t.setTrip({km:19,min:17,cons:7.8}); t.setReady(false);
assert(get(t.tripRef).opts.visible !== false && !t.open);
t.setReady(true); assert(!get(t.tripRef).opts.visible && t.open);
console.log('ok classic BC cards hide map and route, warning priority, trip and connection recovery');
t.setEngineNumbers(true,94,1820); t.setLateral({wheel:'green',left:'green',right:'green'});
t.setCameraLimit(80,'dass');
t.setStandstill({auto:'holding',parking:true});
const assist = {mode:'ACC',state:'active',target:90,bars:3,next:{value:60,distance:250},noPassing:true,right:true};
t.setCockpit(assist); t.setBc(4);
for(const key of Object.keys(signs).concat(['no_passing'])) t.showSign(key);
t.setBc(0);
const all=Array.from(cr.layers.values());
const layers=all.filter(l=>l.kind!=='asset' && l.kind!=='font');
const assets=all.filter(l=>l.kind==='asset');
const memory=all.reduce((a,l)=>a+(l.pixels?l.pixels.length*2:0),0);
assert(layers.length<=64 && assets.length<=16 && memory<16*1024*1024);
for(const l of layers) {
    if(l===get(t.refs.bg)) continue; // the transparent u_hole2 is checked above
    const o=l.opts;
    assert(o.y+o.h<=660 || o.x+o.w<=1190 || o.x>=1450, JSON.stringify([o.x,o.y,o.w,o.h]));
}
console.log('ok classic after all BC pages and signs, '+layers.length+' layers, '+assets.length+' assets, '+memory+' bytes double buffered pixels');
t.setValues(55,1900);
now+=50; t.setValues(55,2100);
assert(t.analogue.rpm.moving);
cr.emit('quarantine','test');
assert(!t.analogue.rpm.moving);
now+=100; C.rpmStep(t);
assert(!t.open && !hand('rpm')[2] && !hand('speed')[2]);
advance(50,800); assert(!hand('speed')[2]);
cr.emit('quarantine',''); cr.serviceHost('panel'); advance(10,1100);
assert(t.open && hand('rpm')[2]);
cr.emit('disconnected');
assert(!t.open && !hand('rpm')[2] && !hand('speed')[2]);
t.stop();
const f = new FakeCR(), us = new Theme(f,Object.assign({},opts,{units:'us'})).build();
us.setValues(90*1.609344,700);
const h=f.layers.get(us.analogue.speed.ref).uniforms.u_hand;
assert(Math.abs(h[0]+Math.sin(152*Math.PI/180))<1e-5);
assert.strictEqual(us.u.temp,'F');
assert.strictEqual(us.v.gauges.speed.label.text,'mph');
us.stop();
const client = new ClusterRender('threeads_cluster','unused');
const real = new Theme(client,opts).build();
real.setBc(1); real.setBc(0); real.setValues(70,1745);
const plates = new Set();
for(const key of ['speed','rpm']) {
    const effect=client.layers.get(real.analogue[key].ref);
    assert(effect && effect.kind==='effect');
    const face=client.layers.get(effect.binds['0:u_face'].asset);
    assert(face && face.kind==='asset');
    assert.strictEqual(face.iw,effect.opts.w);
    assert.strictEqual(face.ih,effect.opts.h);
    assert.strictEqual(face.image.length,face.iw*face.ih);
    assert(face.image.some(v=>v>240));
    plates.add(face);
}
assert.strictEqual(plates.size,2);
// Capture the real client's animation messages without opening a socket.
// Cover full-scale sweeps, replacement, exact settling and renderer refusal.
const rpmDial=real.analogue.rpm, layer=client.layers.get(rpmDial.ref);
const sent=[];
client._write=packet=>sent.push(JSON.parse(packet.slice(5).toString()));
client.ready=true;
real.timers=true;
real.setValues(75,0);
now+=50; real.setValues(75,5000);
const id=rpmDial.anim;
assert(id>0 && !rpmDial.timer && rpmDial.settle);
function keysForDial() {
    assert.strictEqual(layer.anims.size,1);
    const msg=layer.anims.get(id);
    assert.strictEqual(msg.name,'u_hand');
    assert.strictEqual(msg.property,'uniform');
    assert.strictEqual(msg.interp,'linear');
    assert.strictEqual(msg.loop,0);
    const keys=msg.keys.split(' ').map(str=>str.split(/[:,]/).map(Number));
    assert(keys.length>=2 && keys.length<=256 && keys[0][0]===0);
    const m=rpmDial.motion;
    assert.strictEqual(keys[keys.length-1][0],m.ms);
    for(let i=0;i<keys.length;i++) {
        const [at,x,y,shown,tach]=keys[i];
        assert(keys[i].length===5 && shown===1 && tach===1 && Number.isInteger(at));
        if(i>0) assert(at>keys[i-1][0]);
        const r=C.rpmAt(m,m.start+at)*Math.PI/3000;
        assert(Math.abs(x+Math.sin(r))<1e-6 && Math.abs(y-Math.cos(r))<1e-6);
        if(i===0) continue;
        // The service interpolates each component between keys. Even at
        // 300 degrees of travel an interpolated hand must not cut across.
        const prev=keys[i-1], mx=(prev[1]+x)/2, my=(prev[2]+y)/2;
        const midAngle=C.rpmAt(m,m.start+(at+prev[0])/2)*Math.PI/3000;
        assert(Math.hypot(mx+Math.sin(midAngle),my-Math.cos(midAngle))*263 < 1);
    }
}
keysForDial();
now+=25;
const atTurn=C.rpmAt(rpmDial.motion,now);
real.setValues(75,600);
assert.strictEqual(rpmDial.motion.from,atTurn);
assert.strictEqual(rpmDial.anim,id);
keysForDial();
assert.strictEqual(sent.filter(m=>m.op==='animate').length,2);
assert.strictEqual(sent.filter(m=>m.op==='stop').length,0);
now+=230; C.rpmStep(real);
assert(!rpmDial.anim && !rpmDial.settle && !layer.anims.size && rpmDial.value===600);
assert.strictEqual(sent[sent.length-1].op,'stop');
assert.strictEqual(sent[sent.length-2].name,'u_hand');
console.log('ok classic native animation keeps one id, follows long arcs, restores exact endpoint before stop');
now+=50; real.setValues(75,2300);
assert(rpmDial.anim); real.clearRpm();
assert(!layer.anims.size && !rpmDial.moving && rpmDial.value===null);
real.setValues(75,900); now+=50; real.setValues(75,2600);
assert(rpmDial.anim);
client.emit('disconnected');
assert(!rpmDial.anim && !rpmDial.settle && !layer.anims.size && rpmDial.value===null);
real.setValues(75,1000); now+=50; real.setValues(75,1800);
client.emit('refused','animate',real.analogue.speed.ref);
assert(rpmDial.anim);
now+=20;
client._event({ev:'error',op:'animate',ref:rpmDial.ref,reason:'unsupported'});
assert(rpmDial.localOnly && rpmDial.timer && !rpmDial.anim && !layer.anims.size);
assert(rpmDial.value>1000 && rpmDial.value<1800);
now+=260; C.rpmStep(real);
assert(rpmDial.value===1800 && !rpmDial.timer);
now+=50; real.setValues(75,2300);
assert(rpmDial.timer && !rpmDial.anim);
real.stop();
assert(!rpmDial.timer && !rpmDial.settle);
console.log('ok classic native playback cancelled on invalid or disconnected data, timer fallback on refusal');
console.log('ok classic quarantine and disconnect, mph and real client buffers with sockets closed');
