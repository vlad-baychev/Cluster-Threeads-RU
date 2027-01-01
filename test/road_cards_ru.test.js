// SPDX-License-Identifier: MIT
'use strict';
// Run the shipping image compositor with a disconnected phone and no map host.
const assert = require('assert');
const { Theme } = require('../apps/threeads_cluster/theme');
const { FakeCR } = require('../apps/threeads_cluster/fake_cr');
const { PANEL, hoodY } = require('../apps/threeads_cluster/layout');
const camera = {source:'speedcam', type:'speed', kind:'point', metres:450, limit:80};
const signal = {metres:500};
const phone = {kind:'point', metres:300};

function separated(a,b) {
    return a.x+a.w<=b.x || b.x+b.w<=a.x || a.y+a.h<=b.y || b.y+b.h<=a.y;
}
for (const style of ['threeads','classic','msport','id8road','id8sport','id8map','f90']) {
    const cr = new FakeCR();
    const t = new Theme(cr,{id8:style,classic:style==='classic',msport:style==='msport',
        lang:'ru',timers:false,reserveRoad:true,turnPosition:'classic'}).build();
    const s = t.roadCards;
    t.setPhone(false); t.setReady(true);
    t.setValues(80,1820); t.setGear('D7'); t.setPower(300,77);
    t.setAvgSpeed(39); t.setInstCons({n:8.2,u:'l/100'});
    t.setCameraLimit(90,'dass');
    t.setCockpit({mode:'ACC',state:'active',target:100,bars:3,next:{limit:60,metres:250},noPassing:true,right:true});
    t.setLateral({wheel:'green',left:'green',right:'green'});
    assert(!t.open);
    t.setRouteCamera(phone,null,true);
    assert(!s.cameraKey);
    t.setRouteCamera(camera,signal,false);
    const layer = cr.layers.get(s.cameraRef), opts=layer.opts;
    assert(opts.visible && s.cameraKey.includes('450 м') && s.lightKey.includes('500 м'));
    assert.strictEqual(opts.target,'panel');
    assert(opts.y>=Math.max(hoodY(opts.x),hoodY(opts.x+opts.w)));
    assert(opts.x>=0 && opts.x+opts.w<=PANEL.w && opts.y+opts.h<650);
    const clearOf = ref => {
        if (!ref) return;
        const r = cr.layers.get(ref).opts;
        assert(r.visible===false || separated(opts,r),style+' overlaps '+ref);
    };
    [t.refs.speed.num,t.refs.cameraLimit,t.refs.lateral,t.refs.cockpit.cruise,t.refs.cockpit.side,
        t.refs.cockpit.ban,t.refs.cockpit.next,t.refs.noPhone,s.power,s.trip,s.gearRef,s.meter].forEach(clearOf);
    const pixels = layer.pixels, bytes=cr.bytes;
    assert.strictEqual(pixels.length,opts.iw*opts.ih*4);
    t.setRouteCamera(camera,signal,false);
    assert.strictEqual(cr.bytes,bytes,'an unchanged pair sends no frames');
    t.setRouteCamera(camera,{metres:340},false);
    assert(!pixels.equals(layer.pixels),'missing distance change for the light');
    const changed = Buffer.from(layer.pixels);
    t.setRouteCamera(Object.assign({},camera,{metres:350}),{metres:340},false);
    assert(!changed.equals(layer.pixels),'missing distance change for the camera');
    t.setPhone(true);
    if (t.videoPanel) cr.serviceHost('panel');
    assert(opts.visible && s.cameraKey && s.lightKey);
    t.setRouteCamera(phone,signal,true);
    t.setPhone(false);
    assert(!t.open && opts.visible && !s.cameraKey && s.lightKey);
    t.setRouteCamera(phone,signal,false); // BMW map supplies the same shape as CarPlay.
    assert(opts.visible && s.cameraKey && s.lightKey);
    t.setWarn({level:'yellow',fresh:false,text:'Запас топлива'});
    assert(opts.visible);
    t.setWarn({level:'red',fresh:false,text:'Проверка'});
    t.setRouteCamera(camera,signal,false);
    assert(!opts.visible);
    t.setWarn(null);
    t.setRouteCamera(camera,signal,false);
    assert(opts.visible);
    cr.emit('quarantine','lost');
    assert(!opts.visible);
    cr.emit('quarantine','');
    assert(!opts.visible);
    t.setRouteCamera(camera,signal,false);
    cr.emit('refused','layer',s.cameraRef);
    assert(!opts.visible && s.cameraFailed);
    t.setRouteCamera(camera,signal,false);
    assert(!opts.visible);
    cr.emit('disconnected');
    assert(!s.cameraFailed && !opts.visible && !s.cameraKey && !s.lightKey);
    t.setRouteCamera(camera,signal,false);
    assert(opts.visible);
    t.setRouteCamera(null,null);
    assert(!opts.visible && !s.cameraKey && !s.lightKey);
    t.stop();
    console.log('ok '+style+' local road cards, both distances, camera provenance, warnings and teardown');
}

// Stock B8 used two large background images for mutually exclusive media
// states. Reusing the slot must preserve the pixels and buy one early layer.
{
    let now = 0;
    const pair = [false,true].map(reserveRoad => new Theme(new FakeCR(), {
        reserveRoad,lang:'ru',timers:false,now:()=>now
    }).build());
    const [old,t] = pair;
    const layerCount = th => Array.from(th.cr.layers.values()).filter(l => l.kind!=='font' && l.kind!=='asset').length;
    const ref = t.roadCards.cameraRef;
    assert(ref && !t.cr.layers.get(ref).opts.visible && layerCount(t)<=64);
    function bg(th) {
        const r = th.refs.media;
        const active = [r.bg,r.phBg].filter(id => id && th.cr.layers.get(id).opts.visible);
        assert(active.length<=1);
        return active.length ? th.cr.layers.get(active[0]).pixels : null;
    }
    const compare = fn => {
        pair.forEach(fn);
        assert.deepStrictEqual(bg(t),bg(old));
        assert(layerCount(t)<=layerCount(old));
    };
    const cover = {width:24,height:24,data:Buffer.alloc(24*24*4,190)};
    compare(th => th.setMedia({show:true,title:'Музыка'}));
    now += 5000;
    compare(th => th.tick());
    compare(th => th.setCover(cover));
    compare(th => th.setCover(null));
    compare(th => th.setMedia({show:true,radio:true,title:'Радио'}));
    compare(th => th.setCover(null,cover));
    compare(th => th.setCover(null));
    for (const m of [1,2,4,0]) compare(th => th.setBc(m));
    t.setPhone(false); t.setReady(true);
    t.setRouteCamera(camera,signal,false);
    assert.strictEqual(ref,t.roadCards.cameraRef);
    assert(t.cr.layers.get(ref).opts.visible);
    pair.forEach(th => th.stop());
    console.log('ok B8 background, cover, radio logo and BC identical with road layer reserved');
}
