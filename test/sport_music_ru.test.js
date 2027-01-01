// SPDX-License-Identifier: MIT
'use strict';
const assert = require('assert');
const { Theme } = require('../apps/threeads_cluster/theme');
const { FakeCR } = require('../apps/threeads_cluster/fake_cr');
const M = require('../apps/threeads_cluster/media');
const Audio = require('../apps/threeads_cluster/media_refresh');
function dash(msport) {
    const cr = new FakeCR();
    cr.ready = cr.texts = true;
    const t = new Theme(cr, { msport, timers:false, lang:'ru' }).build();
    t.setReady(true); t.setPhone(true); cr.serviceHost('panel');
    return t;
}
const a = dash(false), b = dash(true);
const state = M.createMetadata();
const menu = (title, id) => ({sink:'FRONT', menuEntry:5, trackId:id,
    firstLineText:'Группа - ' + title, secondLineText:'Группа'});
const player = (title, id) => ({sink:0, menuEntry:5, trackId:id, uiType:'TWO_LINES',
    firstLineType:'ARTIST', firstLineText:'Группа', secondLineType:'TITLE', secondLineText:title});
const track = () => b.cr.layers.get(b.refs.track);
const read = (field, packet) => {
    const m = state.update(field, packet);
    a.setMedia(m); b.setMedia(m);
    return m;
};
for (const pair of [[['menu',menu('Вечер',10)],['player',player('Вечер',10)]],
    [['player',player('Город',11)],['menu',menu('Город',11)]]]) {
    for (const [k,v] of pair) {
        const m = read(k,v);
        assert.strictEqual(a.cr.layers.get(a.refs.media.title[0]).text,m.song);
        assert.strictEqual(track().text,m.song+' · '+m.artist);
        assert(track().opts.visible);
    }
}
const backup = M.metaOf(menu('Вчера',8),null);
const real = { title:'Группа', song:'Группа', show:true, artist:'Вокал' };
assert.strictEqual(Audio.choose(real,'menu',backup,null).value,real);
console.log('ok matching Threeads and M Sport song and artist from FRONT in both orders, phone cannot overwrite a valid title');

const persistent = {level:'yellow',text:'Проверьте уровень жидкости',fresh:false,more:1};
a.setWarn(persistent); b.setWarn(persistent);
const warning = b.cr.layers.get(b.refs.warn.dim);
assert(warning.opts.visible && track().opts.visible);
assert(track().opts.y + track().opts.h <= warning.opts.y);
assert(a.cr.layers.get(a.refs.media.title[0]).opts.visible);
read('menu',menu('Зима',12));
assert.strictEqual(track().text,'Зима · Группа');
b.setCockpit({left:true});
assert(!track().opts.visible);
b.setCockpit(null);
assert(track().opts.visible);
for (const w of [{level:'red',fresh:false},{level:'yellow',fresh:true},{level:'yellow',fresh:false,door:true}]) {
    b.setWarn(Object.assign({text:'BMW'},w));
    assert(!track().opts.visible);
}
b.setWarn(null);
assert(track().opts.visible && track().opts.y === 664);
console.log('ok ongoing yellow and song rows are separate, side alerts, doors and urgent warnings take priority');
const count = b.cr.layers.size, original = b.refs.track;
b.cr.emit('refused','text',original);
assert.strictEqual(b.panelLayers().track,'refused');
b.scene.recoverMusic(b);
assert.strictEqual(b.cr.layers.size,count);
assert(!b.cr.layers.has(original));
assert(track().opts.visible && track().kind === 'image' && track().pixels.some(x=>x));
const prev = track().pixels, bytes = b.cr.bytes;
b.scene.recoverMusic(b);
b.setWarn(null);
assert.strictEqual(b.cr.bytes,bytes);
b.cr.emit('refused','text',original);
read('menu',menu('Январь',13));
assert(!prev.equals(track().pixels));
b.setBc(3);
assert(!track().opts.visible);
b.setBc(0);
assert(track().opts.visible);
b.cr.emit('layer',b.refs.track,'shown');
assert(Audio.status(b,'menu',b.classicTrack,{},{}).includes('графика'));
read('player',{sink:0,uiType:0});
assert(!track().opts.visible && !b.trackShown);
console.log('ok rejected text becomes a single bitmap with fresh pixels, BC and stop clear it without new layers');

b.cr.ready=false; b.cr.emit('disconnected');
assert(!b.trackBitmap && track().kind === 'text');
b.cr.ready=true; b.cr.texts=false; b.cr.emit('ready');
read('menu',menu('Ветер',14));
b.scene.recoverMusic(b);
assert(track().kind==='image' && track().opts.visible);
b.cr.emit('refused','pixels',b.refs.track);
assert(!track().opts.visible);
const failed = b.refs.track;
b.scene.recoverMusic(b);
assert.strictEqual(failed,b.refs.track);
b.cr.ready=false; b.cr.emit('disconnected');
b.cr.texts=b.cr.ready=true; b.cr.emit('ready');
assert(track().kind==='text' && track().opts.visible);
assert.strictEqual(track().text,'Ветер · Группа');
assert.strictEqual(b.cr.layers.size,count);
a.stop(); b.stop();
console.log('ok one fallback per connection, independent of text support, reconnect restores native text');
