// SPDX-License-Identifier: MIT
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Module = require('module');
const { Recorder, play } = require('../kit/runtime/record');
const { Canvas } = require('../kit/runtime/canvas');
const { plainPages } = require('../kit/runtime/qrlog');
const diag = require('../apps/threeads_cluster/light_diag');
const spec = require('../apps/threeads_cluster/app.json');

const example = {
    active:true, started:true, left:757.5, serial:'PRIVATE',
    links: {display:'ok',dass:'waiting',control:'down',fas:'ok',status:'error',camera:'ok'},
    stats: {
        display:{notify:158,get:0,colors:24,red:11,redYellow:2,yellow:1,green:10,changes:4,empty:134,ageMs:431,ageColorMs:3011},
        dass:{notify:0,get:0},
        control:{notify:17,unknown:1,suppressed:1,invalid:2,special:1,empty:12},
        fas:{notify:42,get:71,colors:9,changes:2,green:9,empty:33,getColors:16,ageMs:922,ageColorMs:11600},
        status:{notify:7,get:13,assist:2,ucc:0,restart:1},
        camera:{notify:327,get:0,color:[0,2,7,255],direction:[0,1],arrow:[0,8],quality:[10,255],id:132468,ageMs:1164},
    },
};
const out = state => diag.report({read:()=>state});
const text = out(example);
assert(text.includes('display ok 158 0 24 4 11 2 1 10 0 134 0 0 0 0\n'));
assert(text.includes('assist ucc restart 2 0 1\ncolor 0,2,7,255\ndirection 0,1\narrow 0,8\nquality 10,255'));
assert(!/PRIVATE|132468|ageMs|11600|3011/.test(text));
const unknown = {active:false, links:{dass:'__proto__',display:'PRIVATE'}, stats:{
    display: {notify:Infinity,get:-1,red:1.6,green:'PRIVATE',changes:NaN,ageMs:-1},
    camera: {color:['42',-1,256,2.4,'PRIVATE',null,false,{}],arrow:{},code:'PRIVATE'},
    status: {assist:4,ucc:-1,restart:'1'}, invisible:'PRIVATE',
}};
assert.strictEqual(out(unknown),out(null));
const values = [240,241,242,243,244,245,246,247];
const saturated = {links:{},stats:{}};
for (const channel of Object.keys(example.stats)) {
    const row = saturated.stats[channel] = {color:values,arrow:values,direction:values,quality:values};
    for (const k of 'notify get red redYellow yellow green colors changes unknown empty special suppressed invalid getColors'.split(' '))
        row[k] = Number.MAX_SAFE_INTEGER;
    saturated.links[channel] = 'waiting';
}
const pages = plainPages(out(saturated),'medium','Threeads TL ' + spec.version);
assert.strictEqual(pages.length,1);
assert(pages[0].toString().endsWith(out(saturated)));
console.log('ok light QR allows counters, known statuses and bounded code lists only, single medium page');

const summary = diag.native({read:()=>example});
assert(summary.title.includes('Светофоры BMW') && summary.title.includes('12:38'));
assert.strictEqual(summary.note.split('\n').length,3);
assert.strictEqual(summary.reason.split('\n').length,3);
assert(summary.note.includes('24') && summary.reason.includes('Камера'));
assert(!/PRIVATE|132468/.test(JSON.stringify(summary)));
console.log('ok native light diagnostics summarize six channels and session time');

let state = {}, starts = 0, stops = 0, exits = 0, shown;
const source = {
    read() { return state; },
    start() { starts++; state=example; },
    stop() { stops++; state=Object.assign({},example,{active:false,left:0}); },
};
const ctx = {spec, sheet(sheet){ shown=sheet; return true; }};
const page = shown = diag.panel(ctx,source,()=>{ exits++; });
function paint(name) {
    const r = new Recorder(1600,520);
    const printed = [], bounds = [], orig=r.text.bind(r);
    r.text=(str,x,y,size,color,opts={})=>{
        const w=r.textWidth(str,size,opts);
        const left=opts.align==='center' ? x-w/2 : opts.align==='right' ? x-w : x;
        assert(left>=0 && left+w<=1600 && y>45 && y<520, str);
        if (shown===page) {
            for(const b of bounds) if (b.y===y)
                assert(b.right<=left || left+w<=b.left, str+' vs '+b.str);
            bounds.push({str,y,left,right:left+w});
        }
        printed.push(str);
        return orig(str,x,y,size,color,opts);
    };
    const targets=shown.draw(r,{bg:'#090f18', text:'#ffffff',dim:'#abc3d9',accent:'#095e96'});
    targets.forEach((v,i)=>{
        assert(v.x>=0 && v.y>=46 && v.x+v.w<=1600 && v.y+v.h<=520);
        targets.slice(0,i).forEach(b=>assert(v.x+v.w<=b.x || b.x+b.w<=v.x || v.y+v.h<=b.y || b.y+b.h<=v.y));
    });
    if(name && process.env.RU_PREVIEW_DIR) {
        const cv = new Canvas(1600,520);
        play(r.words(),cv);
        fs.writeFileSync(path.join(process.env.RU_PREVIEW_DIR,'diagnostics-lights-'+name+'.png'),cv.png());
    }
    return {text:printed.join('\n'),targets};
}
const cold = paint('off');
assert(page.top() && cold.text.includes('Запустить · 15 мин'));
cold.targets[2].act();
assert.strictEqual(shown,page);
page.move(2); page.press();
assert.strictEqual(exits,1);
page.move(-2); page.press();
assert.strictEqual(starts,1);
const running=paint('channels');
assert(running.text.includes('12:38') && running.text.includes('Ожидание') && running.text.includes('Нет связи'));
assert(running.text.includes('Ошибка') && running.text.includes('3 с'));
page.press();
const detail=paint('codes');
assert(detail.text.includes('без расшифровки') && detail.text.includes('0 2 7 255'));
assert(!detail.text.includes('PRIVATE'));
state = saturated;
paint();
page.back();
paint();
state=example;
paint().targets[0].act();
assert.strictEqual(stops,1);
assert(paint('done').text.includes('Сеанс завершён'));
running.targets[0].act();
assert.strictEqual(starts,1);
console.log('ok light panel touch and iDrive, timer, details, disabled QR and stale stop protection');

const original=Module._load;
Module._load=function(id,parent,main) {
    if (id==='./kit/qrlog') return require('../kit/runtime/qrlog');
    return original.call(this,id,parent,main);
};
try {
    page.move(1); page.press();
    assert.strictEqual(shown.contents().length,1);
    assert.strictEqual(shown.contents()[0].toString(),'Threeads TL '+spec.version+' 1/1\n'+text);
    const qr=paint('qr');
    assert(qr.text.includes('На стоянке'));
    qr.targets[4].act();
    assert.strictEqual(shown,page);
    paint().targets[2].act();
    shown.back();
    assert.strictEqual(shown,page);
    page.back();
    assert.strictEqual(exits,2);
    assert.strictEqual(starts,1);
    assert.strictEqual(stops,1);
} finally { Module._load=original; }
console.log('ok light QR is local, touch and controller back return to counters without restarting');
