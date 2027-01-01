// SPDX-License-Identifier: MIT
'use strict';
// Exercise the shipped renderer and serializer with no sockets or vehicle.
const assert = require('assert');
const { Theme } = require('../apps/threeads_cluster/theme');
const { FakeCR } = require('../apps/threeads_cluster/fake_cr');
const { ClusterRender } = require('../apps/threeads_cluster/cluster_render_client');
const { PANEL } = require('../apps/threeads_cluster/layout');
const { rpmAt } = require('../apps/threeads_cluster/classic');
const ID8 = require('../apps/threeads_cluster/id8');
const signs = require('../apps/threeads_cluster/sign_img');

let now = 5000;
const opts = id8 => ({ id8, msport:true, lang:'ru', now:()=>now, mono:()=>now, timers:false });
const road = { kind:'turn', dir:'RIGHT', dist:'300', unit:'m', road:'Лесная улица' };
const camera = { kind:'point', source:'speedcam', type:'speed', metres:385, limit:60, over:true };
function checkBudget(c, t) {
    const list = Array.from(c.layers.values());
    const layers = list.filter(l=>l.kind!=='asset' && l.kind!=='font');
    const assets = list.filter(l=>l.kind==='asset');
    // Count even allocated images awaiting their first frame.
    const bytes = list.reduce((sum,l)=>{
        const o = l.opts;
        return sum + (l.kind==='image'||l.kind==='asset' ?
            (o.iw||o.w)*(o.ih||o.h)*(o.format==='r8'?1:4)*2 : 0);
    },0);
    const stats = layers.length+' layers, '+assets.length+' assets, '+bytes+' bytes double buffered';
    assert(layers.length<=64 && assets.length<=16 && bytes<16*1024*1024,stats);
    for(const l of layers) {
        if(l===c.layers.get(t.refs.bg)) continue;
        const o=l.opts, bounds=[l.kind,o.x,o.y,o.w,o.h].join(' ');
        assert(o.x>=0 && o.y>=0 && o.x+o.w<=PANEL.w && o.y+o.h<=PANEL.h,bounds);
        assert(o.y+o.h<=660 || o.x+o.w<=1190 || o.x>=1450,'BMW mode aperture '+bounds);
    }
    return stats;
}
function exercise(style) {
    const c=new FakeCR(), t=new Theme(c,opts(style)).build(), s=t.sport;
    const map=style==='id8map', power=style==='id8sport';
    const layer=id=>c.layers.get(id), visible=id=>!!id && layer(id).opts.visible!==false;
    const u=layer(s.ref).uniforms, gear=layer(s.gearRef).uniforms;
    assert.strictEqual(t.id8,style);
    assert(!t.classic && t.msport && !t.open);
    assert.strictEqual(c.hosts.has('map'),map);
    assert.deepStrictEqual(layer(t.refs.bg).uniforms.u_hole2,[1190,660,260,60]);
    assert.strictEqual(layer(s.ref).opts.fs,ID8.FS);
    assert.strictEqual(t.v.gauges.rpm.max,5000);
    assert.deepStrictEqual(u.u_drive,[0,0]);
    assert.deepStrictEqual(u.u_rev,[0,0]);
    assert.deepStrictEqual(u.u_aux,[-1,-1]);
    if(map) {
        const h=t.mapHost;
        assert.strictEqual(h.src_w,h.w);
        assert.strictEqual(h.src_h,480);
        assert.strictEqual(h.h,480);
        assert.strictEqual(h.x+h.w/2,PANEL.w/2);
        assert.strictEqual(h.src_x+h.src_w/2,544);
        assert(h.src_x>=0 && h.src_y===0 && h.y>=130);
        const plate=Array.from(c.layers.values()).find(l=>l.kind==='image' && l.opts.klass==='content' &&
            l.opts.x<h.x && l.opts.x+l.opts.w>h.x+h.w && l.opts.iw);
        const o=plate.opts;
        for(const y of [360,480,555]) {
            const index=Math.floor((960-o.x)*o.iw/o.w)+o.iw*Math.floor((y-o.y)*o.ih/o.h);
            assert.strictEqual(plate.pixels[index*4+3],0,'keep route and driver clear');
        }
    }
    t.setReady(true); t.setPhone(true);
    assert(!t.open);
    c.serviceHost('panel');
    assert.strictEqual(t.open,map);
    assert(visible(s.emblem));
    t.setPower(400,200);
    assert.strictEqual(visible(s.power),power);
    if(power) {
        assert.strictEqual(s.last,'400|200');
        const image=layer(s.power).pixels;
        t.setPower(400,200);
        assert.strictEqual(layer(s.power).pixels,image,'do not upload identical telemetry');
        t.setPower(null,Infinity);
        assert.strictEqual(s.last,'null|null');
        assert(!layer(s.power).pixels.equals(image));
        t.setPower(400,200);
    }
    for(const value of ['P','R','N','D1','D4','D8']) {
        t.setGear(value);
        assert.strictEqual(gear.u_fmt[0],value.length);
        assert.deepStrictEqual(gear.u_text.slice(0,value.length),Array.from(value,ch=>'D12345678PRN-'.indexOf(ch)));
    }
    for(const invalid of ['D','D0','D9',null]) { t.setGear(invalid); assert(!gear.u_fmt[0]); }
    const sample=ID8.sample(u);
    function atNeedle(level,right) {
        const y=592-464*level, x=164+Math.abs(y-302)*.55+26;
        return sample(right?1920-x:x,y-80);
    }
    for(const [speed,position,rpm] of [[0,0,0],[90,3/8,1850],[150,5/8,2500],[210,6/8,4400],[330,1,5000],[360,1,5500]]) {
        now+=100; t.setValues(speed,rpm); now+=250; t.scene.rpmStep(t);
        const r=Math.min(1,rpm/5000);
        assert.deepStrictEqual(u.u_drive,[position,1]);
        assert.deepStrictEqual(u.u_rev,[r,1]);
        assert(atNeedle(position,false).every(v=>v>.99));
        assert(atNeedle(r,true).every(v=>v>.99));
    }
    t.clearRpm(); now+=100; t.setValues(null,null);
    assert.deepStrictEqual(u.u_drive,[0,0]);
    assert.deepStrictEqual(u.u_rev,[0,0]);
    t.setTemps(-4,105); t.setTank(68); t.setCons(10.2); t.setRange(357);
    assert.deepStrictEqual(u.u_aux,[.5,.68]);
    for(const right of [false,true]) {
        const y=565-172*(right ? .5 : .68), x=298+(y-393)*.55+12;
        assert(sample(right?1920-x:x,y-80).every(v=>v>.99));
    }
    assert(visible(t.refs.range) && visible(t.refs.tail));
    assert(layer(t.refs.tail).text.includes('68%'));
    t.setRange(null); assert(!visible(t.refs.range)); t.setRange(12);
    t.setTemps(null,255); t.setTank(-5); assert.deepStrictEqual(u.u_aux,[-1,-1]);
    console.log('ok '+style+' gauges, actual gear, fuel, temperature, range and optional Sport telemetry');

    t.setGear('D4'); t.setTyres([2.4,2.1,2.2,2.3],[2.5,2.5,2.5,2.5]);
    t.setAvgSpeed(58); t.setInstCons({n:6.8,u:'l/100'});
    t.setMedia({show:true,title:'Музыка',artist:'Радио'});
    t.setTurn(road,{travelS:840,distM:6200});
    assert(!visible(s.emblem) && visible(t.refs.turn.trip) && visible(t.refs.turn.arrow));
    t.setRouteCamera(camera,{metres:395});
    assert(visible(s.cameraRef) && s.cameraKey && s.lightKey);
    for(const mode of [1,2,4,0,3,0]) {
        t.setBc(mode); now+=400; t.fadeStep(now);
        const center=mode===0||mode===3;
        assert.strictEqual(t.open,map&&center);
        assert.strictEqual(visible(t.refs.turn.arrow),center);
        assert.strictEqual(visible(t.refs.track),mode!==3);
        assert.strictEqual(visible(s.power),power&&center);
        assert(!visible(s.cameraRef),'no stale camera after BC change');
    }
    t.setEngineNumbers(true,94,1800); t.setLateral({wheel:'green',left:{tone:'green'},right:{tone:'green'}});
    t.setCameraLimit(80,'dass'); t.setStandstill({auto:'holding',parking:true});
    t.setCockpit({mode:'ACC',state:'active',target:90,bars:3,next:{limit:60,metres:250},noPassing:true,right:true,left:true});
    t.setRouteCamera(camera,{metres:395});
    t.setWarn({level:'red',fresh:true,text:'Проверка',more:1});
    assert(!visible(t.refs.track) && visible(t.refs.warn.white) && !visible(s.cameraRef));
    t.setWarn(null); assert(visible(t.refs.track));
    for(const key of Object.keys(signs).concat(['no_passing'])) t.showSign(key);
    t.setRouteCamera(camera,{metres:395}); t.setVolume(14);
    t.setBc(4); t.setBc(0);
    const stats=checkBudget(c,t);
    t.setPhone(false); assert(!t.open && !visible(s.cameraRef));
    t.setPhone(true); assert.strictEqual(t.open,map);
    c.emit('quarantine','test');
    assert(!t.open && !gear.u_fmt[0] && !visible(s.power) && !visible(s.emblem));
    assert.deepStrictEqual(u.u_aux,[-1,-1]);
    assert.deepStrictEqual(u.u_drive,[0,0]);
    assert.deepStrictEqual(u.u_rev,[0,0]);
    c.emit('quarantine',''); c.serviceHost('panel');
    assert.strictEqual(t.open,map);
    t.setPower(220,100); t.setGear('P'); c.emit('disconnected');
    assert(!t.open && !gear.u_fmt[0] && s.nm===null && s.hp===null);
    t.stop(); assert(c.closed && !c.hosts.has('map'));
    console.log('ok '+style+' BC, alerts, map ownership, quarantine and disconnect, '+stats);
}
function protocol(style) {
    const client=new ClusterRender('threeads_cluster','unused');
    client._write=()=>{};
    const t=new Theme(client,opts(style)).build();
    try {
        client.ready=true; t.timers=true;
        assert.strictEqual(client.layerHosts.has('map'),style==='id8map');
        t.setValues(75,0); now+=100; t.setValues(75,5000);
        const s=t.sport, id=s.anim, effect=client.layers.get(s.ref);
        assert(id && effect.anims.size===1);
        const msg=effect.anims.get(id);
        assert.strictEqual(msg.name,'u_rev');
        const keys=msg.keys.split(' ').map(str=>str.split(/[:,]/).map(Number));
        assert.deepStrictEqual(keys[0],[0,0,1]);
        assert.deepStrictEqual(keys[keys.length-1],[s.motion.ms,1,1]);
        keys.forEach(([at,x,y],i)=>{
            assert(Math.abs(rpmAt(s.motion,s.motion.start+at)/5000-x)<1e-6);
            assert(y===1 && (!i||at>keys[i-1][0]));
        });
        now+=35; t.setValues(75,1250);
        assert.strictEqual(s.anim,id);
        client.emit('refused','animate',s.ref);
        assert(!s.anim && s.local && s.moving);
        now+=260; t.scene.rpmStep(t); assert.strictEqual(s.rev,.25);
    } finally { t.stop(); }
    assert(!t.sport.timer && !t.sport.anim);
}
for(const style of ['id8road','id8sport','id8map']) {
    exercise(style);
    protocol(style);
    const client=new FakeCR(),us=new Theme(client,Object.assign({},opts(style),{units:'us'})).build();
    const u=client.layers.get(us.sport.ref).uniforms;
    [0,20,40,60,80,100,130,165,200].forEach((value,i)=>{
        now+=300;us.setValues(value*1.609344,0);
        assert.deepStrictEqual(u.u_drive,[i/8,1]);
    });
    us.stop();
}
console.log('ok ID8 render protocol, RPM retargeting and refusal fallback on all three layouts');
