// SPDX-License-Identifier: MIT
'use strict';
const assert = require('assert');
const Audio = require('../apps/threeads_cluster/media_refresh');
const Media = require('../apps/threeads_cluster/media');
const { Monitor } = require('../apps/threeads_cluster/player_source');
const turn = () => new Promise(resolve => setImmediate(resolve));
const entry = {sink:'FRONT', menuEntry:3,trackId:71};
const title = {...entry,uiType:1,firstLineType:3,firstLineText:'Звезда',secondLineType:1,secondLineText:'Артист'};
const name = {...entry,firstLineText:'Apple CarPlay'};
const snapshot = Media.metaOf(null,title);
const empty = Media.metaOf(null,{uiType:'THREE_ROWS_TEXT'});
assert(!empty.show && empty.radio);
assert(!Audio.station(empty));
assert.strictEqual(Audio.choose(empty,'none',snapshot,null).source,'carplay');
assert.strictEqual(Audio.choose(empty,'none',null,snapshot).source,'list');
const fm = Media.metaOf({firstLineText:'99.5 MHz', secondLineText:'FM'},null);
assert(Audio.station(fm));
assert.strictEqual(Audio.choose(fm,'menu',snapshot,snapshot).value,fm);
const state = Media.createMetadata();
state.update('player',title);
assert.strictEqual(state.update('menu',name).title,'Звезда');
assert.strictEqual(state.update('menu',{...name,trackId:72}).title,'Apple CarPlay');
console.log('ok empty radio layout and a matching CarPlay label cannot erase a verified title or override FM');

async function run() {
    let now = 100, calls = 0, release;
    const update = (k,v) => state.update(k,v);
    const refresh = new Audio.Refresh(()=>now,update);
    const p = {getValue(k){ calls++; return k === 'mainMenuMetadata' ? name : title; }};
    refresh.sync(p,true); refresh.sync(p,true);
    await turn();
    assert.strictEqual(calls,2);
    assert.strictEqual(state.source,'player');
    now += 5001;
    const lag = { getValue(k) { return k === 'mainMenuMetadata' ? new Promise(r=>{ release=r; }) : title; } };
    refresh.sync(lag,true); await turn();
    refresh.notified({...entry,trackId:72});
    state.update('menu',{...entry,trackId:72,firstLineText:'Новая песня'});
    release(name); await turn();
    assert.strictEqual(state.menu.firstLineText,'Новая песня');
    now += 5001;
    refresh.sync(lag,true); await turn();
    refresh.sync(null,false); release(name); await turn();
    assert.strictEqual(state.menu.firstLineText,'Новая песня');
    console.log('ok missing title retries use one HMI pair, with no late reads after a fresher event or loss');

    const opened = [];
    const signals = {
        proxy: async (service,id) => {
            const x={service,id,events:{},shutdown(){this.closed=true;}};
            opened.push(x);return x;
        },
        onAvailable: async (p,f) => { p.avail=f; f(true); },
        on: async (p,k,f) => {p.events[k]=f;}
    };
    const player = new Monitor(signals,()=>now,()=>{});
    player.sync(true,true); await turn();
    const [src,cp] = opened;
    assert.strictEqual(cp.id,'CarPlayMedia');
    cp.events.playerState(1);
    cp.events.currentItemMetadata([{key:3,value:{stringValue:'Название'}}]);
    assert.strictEqual(player.value.song,'Название');
    src.events.activeSourceId('FM');
    src.events.sources([{sourceId:'FM',playerType:2,instanceId:'Radio'}]);
    assert.strictEqual(player.value,null);
    await turn();
    assert(cp.closed);
    player.sync(true,false);
    src.events.activeSourceId('phone');
    src.events.sources([{sourceId:'phone',playerType:8,instanceId:'CarPlayMedia'}]);
    assert.strictEqual(opened.length,2);
    player.stop();
    console.log('ok active HMI CarPlay recovers a missing MediaSource mapping, a conflicting selection closes it');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
