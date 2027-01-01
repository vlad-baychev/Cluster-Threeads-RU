// SPDX-License-Identifier: MIT
'use strict';
const assert = require('assert');
const app = '../apps/threeads_cluster/';
const { sources, status, mode } = require(app + 'road_alerts');
const { Session, capture } = require(app + 'nav_report');
const nav = require(app + 'nav');
const { plainPages } = require('../kit/runtime/qrlog');
const schema = require(app + 'app.json').settings.find(s => s.key === 'msportCameras');
const ru = require('../kit/runtime/locales/ru.json');
assert.deepStrictEqual(schema.options.map(o => o[0]), ['phone', 'off', 'map', 'speedcam', 'combined']);
assert.strictEqual(schema.default, 'combined');
assert.deepStrictEqual(schema.aliases, {on:'combined'});
assert.strictEqual(mode('on'), schema.aliases.on);
for (const pair of schema.options) assert.strictEqual(mode(pair[0]), pair[0]);
assert.strictEqual(schema.when, undefined);
assert.strictEqual(sources(mode('on')).gps, true);
assert.strictEqual(sources(mode('on')).map, true);
console.log('ok new and upgraded standard mode uses local data, all explicit choices survive restarts');
assert.strictEqual(ru[schema.options[4][1]], 'SpeedCAM + карта BMW + CarPlay (GPS)');
for (const mode of ['off', null, [], {}, 'gps', true, 'unknown', 'constructor'])
    assert.deepStrictEqual(sources(mode), {gps:false, map:false, enabled:false});
assert.deepStrictEqual(sources('phone'), {gps:false, map:false, enabled:true});
assert.deepStrictEqual(sources('speedcam'), {gps:true, map:false, enabled:true});
assert.deepStrictEqual(sources('map'), {gps:false, map:true, enabled:true});
assert.deepStrictEqual(sources('combined'), {gps:true, map:true, enabled:true});
assert(status('phone', true).includes('база SpeedCAM выключена'));
assert(status('map', true).includes('карта BMW'));
assert(status('combined', false).includes('км/ч'));
assert.strictEqual(status('combined', true, 'GPS есть'), 'SpeedCAM · GPS есть');
assert(!status('off', true, 'GPS есть').includes('GPS есть'));
console.log('ok selectable road sources, mode status, disabled and unknown settings');

const n = nav.start({}, null, { cameras: () => true });
const sport = {}, theme = {msport:true, open:true, sport};
const stats = {requests:0, replies:0, populated:0, points:0, sections:0, errors:0};
const road = {mode:'phone', open:true, metric:true, permitted:true};
const ctx = { theme, cameras:stats, camerasOn:true, road, metric:true, source:'none' };
let now = 0;
const session = new Session({now:()=>now, mono:()=>now,
    sample:()=>capture({ready:true, texts:true}, theme, n.health(), true, true, false), panelSample:()=>ctx});
try {
    assert(session.start(false));
    // The symptom from the reported session: replies exist but none carries a camera.
    now += 1000;
    stats.requests = 161; stats.replies = 159;
    session.tick();
    const raw = session.text();
    assert(raw.includes('\nC 2,161,159,0,0,0,0,0,0,0'));
    assert(raw.includes('\nX 0,2,0,0,0,2,2,2'));
    assert(!raw.includes('\nY '));
    console.log('ok empty CarPlay camera replies are distinct from an enabled GPS lookup');

    now += 1000; road.mode = 'combined';
    road.gps = {loaded:true, ready:true, speed:true, received:true, road:true, valid:true,
        confirmed:true, stopped:true, hit:true, held:true, private:'SECRET', heading:348.04};
    road.map = {ready:true, frame:true, matched:true, camera:false, light:true, id:'SECRET'};
    sport.cameraKey = sport.lightKey = 'SECRET';
    session.tick();
    const text = session.text();
    assert(text.includes('\nX 0,2,0,0,1,3,3,3'));
    assert(text.includes('\nY 1,0,1,0,1,1,1,1,1,1,1,1'));
    assert(text.includes('\nZ 1,1,1,0,1,0,1'));
    assert(!/SECRET|348\.04/.test(text));
    assert(!/SECRET|combined|heading|gps|held|matched/.test(JSON.stringify(session.r)));
    assert.strictEqual(plainPages(text, 'small', 'Threeads NAV').length, 1);
    console.log('ok local QR separates database, positioning, held point and map events, no route data in sender');
    session.stop();
    ctx.road = null;
    assert(session.start(false));
    assert(!/\n[XYZ] /.test(session.text()));
    console.log('ok a new session without an active theme retains no position counters');
    session.stop();
    ctx.theme = {msport:false, open:false, roadCards:sport};
    ctx.road = Object.assign({}, road, {open:false});
    ctx.camerasOn = false;
    assert(session.start(false));
    const local = session.text();
    assert(local.includes('\nX 0,0,0,0,1,0,1,1'));
    assert(local.includes('\nC 0,0,0,0,0,0,0,0,1,0'));
    assert(local.includes('\nZ 1,1,1,0,1,0,1'));
    assert(!/SECRET|348\.04|\nG |\nA /.test(local));
    console.log('ok camera and signal layer counters independent of sport gauges, phone and map window');
} finally { session.stop(); n.stop(); }
