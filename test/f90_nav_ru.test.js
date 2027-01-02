// SPDX-License-Identifier: MIT
'use strict';
// Exercise the real F90 scene and composition with simulated cluster host events.
const assert = require('assert');
const { Theme } = require('../apps/threeads_cluster/theme');
const { FakeCR } = require('../apps/threeads_cluster/fake_cr');
const { ClusterRender } = require('../apps/threeads_cluster/cluster_render_client');
const { compose, fakeMap } = require('../apps/threeads_cluster/preview');
const { PANEL, MAP_SRC, CAMERA } = require('../apps/threeads_cluster/layout');
const signs = require('../apps/threeads_cluster/sign_img');
const app = require('../apps/threeads_cluster/app.json');

const turn = { kind:'turn', dir:'RIGHT', dist:'300', unit:'m', road:'Лесная улица' };
const destination = { travelS:840, distM:6200 };
const camera = { kind:'point', source:'speedcam', type:'speed', metres:450, limit:80 };
const settings = app.settings.find(s => s.key === 'f90Navigation');
assert(settings && settings.type === 'choice');
assert.strictEqual(settings.default, 'auto');
assert.deepStrictEqual(settings.options.map(o => o[0]).sort(), ['auto','map','original']);
let now = 5000;
const clock = () => now;
function build(mode) {
    const c = new FakeCR();
    const t = new Theme(c, { id8:'f90', f90Navigation:mode, timers:false, lang:'ru', now:clock, mono:clock }).build();
    t.setPhone(true);
    t.setReady(true);
    t.setGear('D7');
    return t;
}
function box(t, ref) { return t.cr.layers.get(ref).opts; }
function visible(t, ref) { return !!ref && box(t,ref).visible !== false; }
function windowState(t, expected) {
    assert.strictEqual(t.open, expected);
    assert.strictEqual(t.cr.layers.get(t.refs.bg).uniforms.u_shape[3], Number(expected));
}
function gear(t, wide) {
    const ref = t.sport.gearRef, o = box(t, ref);
    assert(visible(t, ref) && t.sport.gear === 'D7');
    assert.strictEqual(t.cr.layers.get(ref).uniforms.u_fmt[0], 2);
    if (wide) assert(o.x > PANEL.w / 2, 'map must stay clear of the gear readout');
    else assert.strictEqual(o.x + o.w / 2, PANEL.w / 2, 'restore centred gear without video');
}
function placement(t) {
    assert(t.videoPanel && t.cr.hosts.has('map'));
    const h = t.cr.hosts.get('map');
    assert.strictEqual(h.into, 'panel');
    const m = h.opts;
    assert.strictEqual(m.src_x + m.src_w / 2, MAP_SRC.w / 2);
    assert.strictEqual(m.x + m.w / 2, PANEL.w / 2);
    assert.strictEqual(m.h, MAP_SRC.h);
    assert.strictEqual(m.w, m.src_w);
    assert.strictEqual(m.h, m.src_h);
    assert(m.src_y === 0 && m.src_x >= 0 && m.src_x + m.src_w <= MAP_SRC.w);
    assert(m.y >= CAMERA[3] && m.y + m.h <= t.v.free.y);
    return Object.assign({}, m, { into:'panel', shown:1 });
}
function exerciseBudget(t) {
    let layers = 0, assets = 0, bytes = 0;
    for (const l of t.cr.layers.values()) {
        const o = l.opts;
        if (l.kind === 'image' || l.kind === 'asset')
            bytes += (o.iw || o.w) * (o.ih || o.h) * (o.format === 'r8' ? 1 : 4) * 2;
        if (l.kind === 'asset') assets++;
        else if (l.kind !== 'font') layers++;
        if (l.kind === 'effect') assert(Buffer.byteLength(o.fs) <= 4096);
    }
    assert(layers <= 64 && assets <= 16 && bytes < 16 * 1024 * 1024, [layers,assets,bytes].join('/'));
}

for (const mode of [undefined, 'original']) {
    const t = build(mode);
    t.setRouting(true);
    t.setTurn(turn, destination);
    t.cr.serviceHost('panel');
    assert(!t.videoPanel && !t.cr.hosts.has('map') && t.cardVis && t.tripVis);
    windowState(t, false);
    gear(t, false);
    t.stop();
}
console.log('ok F90 original leaves video alone and retains the centre gear and turn details');

{
    const t = build('map'), c = t.cr;
    t.setRouting(false);
    t.setTurn(null, null);
    const m = placement(t);
    const live = () => c.emit('hosting', 'map', { state:'live', into:'panel' });
    const place = delta => c.emit('host', 'map', Object.assign({}, m, delta));
    // Neither an allocation nor a live owner alone guarantees a visible backing.
    live(); place(); windowState(t, false);
    c.emit('layer', t.refs.backing, 'shown');
    windowState(t, true);
    gear(t, true);
    for (const bad of [{into:'hud'}, {shown:0}, {x:m.x + 2}, {h:m.h - 2}]) {
        place(bad); windowState(t, false);
        place(); windowState(t, true);
    }
    c.emit('hosting', 'map', {state:'waiting', reason:'another host'});
    windowState(t, false); gear(t, false);
    live(); windowState(t, true);
    c.emit('layer', t.refs.backing, 'suspended');
    windowState(t, false);
    c.serviceHost('panel'); windowState(t, true);
    c.emit('refused', 'host', 0, 'not available');
    place(); windowState(t, false);
    c.serviceHost('panel'); windowState(t, true);
    t.setRouting(true); t.setTurn(turn, destination);
    t.setRouting(false); t.setTurn(null, null);
    windowState(t, true);
    t.setPhone(false); c.serviceHost('panel'); windowState(t, false);
    t.setPhone(true); c.serviceHost('panel'); windowState(t, true);
    t.setReady(false); c.serviceHost('panel'); windowState(t, false);
    t.setReady(true); c.serviceHost('panel'); windowState(t, true);
    c.emit('quarantine', 'guard'); windowState(t, false);
    c.emit('quarantine', ''); c.serviceHost('panel'); windowState(t, true);
    c.emit('disconnected'); windowState(t, false);
    assert(!t.sport.gear);
    t.stop();
    assert(c.closed && !c.hosts.has('map'));
}
console.log('ok F90 map without routing, ownership, backing, geometry, refusal, phone and renderer recovery');

{
    const t = build(settings.default), c = t.cr, r = t.refs;
    assert(!t.videoPanel && !c.hosts.has('map'));
    t.setTurn(turn, destination);
    assert(t.cardVis && t.tripVis && !c.hosts.has('map'), 'stale instructions cannot own video');
    t.setRouting(true);
    t.setTurn(null, destination);
    const m = placement(t);
    t.setTemps(4,30);
    const dial = c.layers.get(t.sport.ref).uniforms;
    const cold = dial.u_band.slice(0,3);
    assert.strictEqual(cold[2], 1, 'cold oil enables the warm-up arc');
    windowState(t, false);
    gear(t, false);
    assert(t.tripVis && !t.cardVis, 'ETA survives a delayed map');
    c.serviceHost('panel'); windowState(t, true);
    gear(t, true);
    assert.deepStrictEqual(dial.u_band, cold.concat(1), 'retain oil threshold when the dials move');
    // Routing is independent of gaps in turn/ETA notifications.
    for (const pair of [[null,null],[turn,null],[null,destination],[turn,destination]]) {
        t.setRouting(true); t.setTurn(pair[0],pair[1]);
        windowState(t, true);
    }
    t.setTyres([2.4,2.1,2.2,2.3],[2.5,2.5,2.5,2.5]);
    for (const mode of [1,2,4,0,3,0]) {
        t.setBc(mode); now += 500; t.fadeStep(now);
        const main = mode === 0 || mode === 3;
        windowState(t, main);
        assert.deepStrictEqual(dial.u_band, cold.concat(Number(main)));
        assert.strictEqual(visible(t,t.sport.gearRef), main);
        assert.strictEqual(visible(t,r.turn.arrow), main);
    }
    t.setRange(512); t.setTank(67); t.setCons(8.7); t.setAvgSpeed(39);
    t.setInstCons({n:13.5,u:'l/100'});
    t.setValues(123,3350); t.setTemps(4,105);
    t.setEngineNumbers(true,105,3350);
    t.setMedia({show:true,title:'Музыка',artist:'Радио'});
    t.setStandstill({auto:'holding',parking:true});
    t.setLateral({wheel:'green',left:{tone:'green'},right:{tone:'green'}});
    t.setCockpit({mode:'ACC',state:'active',target:120,bars:3,next:{limit:60,metres:250},noPassing:true,right:true,left:true});
    t.setCameraLimit(80,'sli');
    t.setRouteCamera(camera,{metres:500});
    now += 500; t.fadeStep(now); t.tick();
    assert(t.cardVis && t.tripVis);
    for (const ref of [r.cockpit.cruise, r.lateral, t.roadCards.cameraRef, r.turn.arrow, r.turn.trip])
        assert(visible(t,ref));
    const map = fakeMap(), markerY = Math.round(map.h * .81);
    map.fillRect(map.w/2 - 12, markerY - 12, 24, 24, '#00e1cf');
    const composite = () => compose(c, map, true, 'D7');
    const stock = compose(new FakeCR(), null, false, 'D7');
    const hardware = composite();
    c.cutout('panel', null, 2);
    const software = composite();
    c.cutout('panel', t.v.free, 2);
    const hole = t.v.free;
    for (const frame of [hardware, software]) {
        // Use the rendered framebuffer, not just the host flag. A solid
        // background or a misplaced label would obscure the route here.
        for (const row of [map.h/2, markerY]) {
            const span = row === markerY ? 12 : Math.floor(map.w / 8);
            const from = 4 * (row * map.w + map.w/2 - span);
            const at = 4 * ((row + m.y - m.src_y) * PANEL.w + PANEL.w/2 - span);
            assert.deepStrictEqual(frame.d.subarray(at,at+span*8),map.d.subarray(from,from+span*8));
        }
        for (let y=hole.y; y<hole.y+hole.h; y++) {
            const from = 4 * (y * PANEL.w + hole.x), end = from + 4 * hole.w;
            assert.deepStrictEqual(frame.d.subarray(from,end),stock.d.subarray(from,end));
        }
    }
    console.log('ok F90 routed map pixels, position marker, alerts, steering, ACC and BMW aperture with and without cutout');
    c.emit('hosting', 'map', {state:'waiting'});
    windowState(t, false); gear(t, false);
    assert.strictEqual(dial.u_band[3], 0);
    assert(t.cardVis && t.tripVis && visible(t,t.roadCards.cameraRef));
    // Even if the producer leaves a frame behind, closing the window must mask it.
    const stale = composite(), idle = compose(c, null, false, 'D7');
    assert(stale.d.every((x,i) => x === idle.d[i]), 'stale video leaked through the closed map');
    c.serviceHost('panel'); windowState(t, true);
    t.setRouting(false); t.setTurn(null,null);
    assert(!c.hosts.has('map') && !t.videoPanel);
    c.emit('hosting','map',{state:'live',into:'panel'}); c.emit('host','map',m);
    windowState(t, false); gear(t, false);
    t.setRouting(true); windowState(t, false);
    c.serviceHost('panel'); windowState(t, true);
    t.setWarn({level:'yellow',fresh:true,text:'Проверка',more:1});
    for (const key of Object.keys(signs).concat('no_passing')) t.showSign(key);
    exerciseBudget(t);
    t.setRouting(false);
    exerciseBudget(t);
    t.stop();
    assert(c.closed && !c.hosts.has('map'));
}
console.log('ok F90 auto follows routing, ETA-only updates, BC, stale video masking, late events and renderer budgets');

// Unlike the simulator, the client only accepts protocol fields on a layout
// change and rejects replacement textures whose dimensions do not match.
{
    const client = new ClusterRender(app.id, 'unused');
    const pixels = client.pixels.bind(client);
    client.pixels = (ref, rects, data) => {
        assert(pixels(ref,rects,data), 'texture refused on layer ' + ref);
        return true;
    };
    const t = new Theme(client, { id8:'f90', f90Navigation:'auto', lang:'ru', timers:false }).build();
    try {
        client._event({ev:'hello',backend:'id7',host_layers:1,cutout:1,text:1});
        t.setReady(true); t.setPhone(true); t.setGear('D7'); t.setRouting(true);
        const request = client.layerHosts.get('map');
        assert(request && request.into === 'panel');
        const place = Object.assign({}, request.msg, {ev:'host',shown:1});
        const live = {ev:'hosting',into:'panel',target:'map',state:'live'};
        client._event({ev:'layer',ref:t.refs.backing,state:'shown'});
        client._event(place); client._event(live);
        assert(t.open && box(t,t.sport.gearRef).x > PANEL.w / 2);
        client._event({ev:'error',op:'host',into:'panel',target:'map',reason:'refused'});
        client._event(place); client._event(live);
        assert(!t.open && !client.layerHosts.has('map'));
        const fallback = box(t,t.sport.gearRef);
        assert.strictEqual(fallback.x + fallback.w/2, PANEL.w/2);
        t.setRouting(false); t.setRouting(true);
        assert(!t.open && client.layerHosts.has('map'));
        client._event(live); client._event(place);
        assert(t.open);
        t.setRouting(false);
        assert(!t.open && !client.layerHosts.has('map'));
    } finally { t.stop(); }
}
console.log('ok F90 client texture dimensions, gear placement and ignored late host events after refusal');
