// SPDX-License-Identifier: MIT
'use strict';
const assert = require('assert');
const { Theme } = require('../apps/threeads_cluster/theme');
const { FakeCR } = require('../apps/threeads_cluster/fake_cr');
const { cameraText } = require('../apps/threeads_cluster/msport');

const camera = patch => Object.assign({
    source:'speedcam', type:'speed', kind:'point', metres:450, limit:60, over:false
},patch);
const light = { metres:500 };
const types = {
    speed:'Скорость', stop:'Стоп-линия', red:'На красный', section:'Участок',
    lane:'Полоса', traffic:'Контроль', mobile:'Мобильная'
};
for (const type of Object.keys(types)) {
    const event = camera({type,kind:type==='section'?'section':'point'});
    assert.deepStrictEqual(cameraText(event,true),[types[type],'450 м']);
    assert(/^[A-Za-z ]+$/.test(cameraText(event,false)[0]));
}
assert.deepStrictEqual(cameraText(camera({kind:'section',type:'section',metres:1350}),true),['Участок','1,4 км']);
assert.deepStrictEqual(cameraText(camera({kind:'inside',type:'section',metres:null}),true),['Контроль','На участке']);
for (const metres of [null,0,-1,'500',2001]) assert.strictEqual(cameraText(camera({metres}),true),null);
console.log('ok SpeedCAM types and metric range, sections and ordinary camera wording');

const cr = new FakeCR();
const t = new Theme(cr,{msport:true,lang:'ru',timers:false}).build();
t.setReady(true);
t.setPhone(true);
t.setCameraLimit(80,'sli');
const count = cr.layers.size;
t.setRouteCamera(camera(),light);
assert(!t.open && t.sport.cameraRef && cr.layers.get(t.sport.cameraRef).opts.visible);
cr.serviceHost('panel');
function draw(event) {
    t.setRouteCamera(event,light);
    assert.strictEqual(cr.layers.size,count+1);
    assert.strictEqual(t.sport.lightKey,'Светофор|500 м');
    const layer = cr.layers.get(t.sport.cameraRef);
    assert(layer.opts.visible);
    assert.strictEqual(layer.pixels.length,424*324*4);
    return layer.pixels;
}
const rgb = (buf,x,y) => buf.slice((y*2*424+x*2)*4,(y*2*424+x*2)*4+3).toString('hex');
const stripe = buf => rgb(buf,105,87);
const rim = buf => rgb(buf,38,98);
const sixty = draw(camera());
assert.strictEqual(stripe(sixty),'ffd13a');
assert.strictEqual(rim(sixty),'db231e');
const bytes = cr.bytes;
draw(camera());
assert.strictEqual(cr.bytes,bytes,'unchanged event should not upload any texture');
const fast = draw(camera({over:true}));
assert.strictEqual(stripe(fast),'ff3e4b');
const high = draw(camera({limit:110,over:true}));
assert.strictEqual(stripe(high),'ff3e4b');
assert.strictEqual(rim(high),'db231e');
assert(!high.equals(fast),'three-digit limit changed at the same distance');
const mobile = draw(camera({type:'mobile',limit:110,over:true}));
assert(!mobile.equals(high),'changed type must redraw');
assert(mobile.slice(0,424*156*4).equals(sixty.slice(0,424*156*4)),'the light must not change');
assert(draw(camera({over:1})).equals(sixty));
console.log('ok one cached M Sport layer updates sign, type and over flag independently of light and distance');

const unknown = draw(camera({limit:null,over:true}));
assert.strictEqual(stripe(unknown),'ffd13a');
assert.notStrictEqual(rim(unknown),'db231e');
for (const limit of [undefined,0,-60,255,'70',true,60.1,NaN]) {
    assert(draw(camera({limit,over:true})).equals(unknown));
}
const stock = draw({kind:'point',metres:450});
assert.strictEqual(t.sport.cameraKey,'Камера|450 м');
assert(draw(camera({source:'phone',over:true})).equals(stock));
assert(draw(camera({type:'constructor',over:true})).equals(stock));
assert(draw(camera({type:'unknown',over:true})).equals(stock));
assert.strictEqual(t.cameraLimit,80);
const layer = cr.layers.get(t.sport.cameraRef);
draw(camera({metres:2001}));
assert.strictEqual(t.sport.cameraKey,null);
draw(camera());
t.setWarn({level:'yellow',text:'Low fuel',fresh:true,more:0});
t.setRouteCamera(camera(),light);
assert(!layer.opts.visible);
t.setWarn(null);
draw(camera());
t.setPhone(false);
assert(layer.opts.visible && t.sport.cameraKey && t.sport.lightKey);
t.setReady(false);
assert(!layer.opts.visible);
t.stop();
console.log('ok missing limits use the camera icon, no BMW limit substitution, warnings and readiness take priority');
