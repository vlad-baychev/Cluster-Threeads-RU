// SPDX-License-Identifier: MIT
'use strict';
const assert = require('assert');
const { attach } = require('../apps/threeads_cluster/nav_report_ui');
const { Recorder } = require('../kit/runtime/record');
const { BmwLimit } = require('../apps/threeads_cluster/bmw_limit');
const spec = require('../apps/threeads_cluster/app.json');

function fixture(gpu) {
    const m = { clicks:{}, text:{}, enabled:{}, starts:0, stops:0, remote:0, active:false };
    const ui = {
        onClick(id, fn) { m.clicks[id] = fn; },
        text(id, value) { m.text[id] = value; },
        enabled(id, value) { m.enabled[id] = value; },
        open(id) { assert.strictEqual(id, 'NAV_DIAG'); },
        onVisible(fn) { m.visible = on => fn('NAV_DIAG', on); },
    };
    const session = {
        status() { return { host:'nav.example.org', running:false, reason:'NAV' }; },
        start() { m.remote++; },
        stop() { throw new Error('navigation is independent'); },
    };
    const light = {
        read() { return { active:m.active, started:!!m.starts, left:900 }; },
        start() { m.active = true; m.starts++; },
        stop() { m.active = false; m.stops++; },
    };
    attach({ui, spec, sheet(sh) { if (gpu) m.page = sh; return gpu; }},
        session, () => ({}), light);
    m.click = name => m.clicks['BTN_NAV_' + name]();
    m.draw = () => m.page.draw(new Recorder(1600,520), {text:'#ffffff',dim:'#cccccc',bg:'#000000'});
    m.click('DIAG');
    return m;
}

const n = fixture(false);
n.click('BMW');
assert.strictEqual(n.text.BTN_NAV_RESULT,'Светофоры BMW');
n.click('RESULT');
assert(n.text.NAV_DIAG_TITLE.includes('Светофоры BMW'));
assert(n.enabled.BTN_NAV_LOCAL && !n.enabled.BTN_NAV_SEND);
n.click('LOCAL'); n.click('LOCAL'); n.click('SEND');
assert.strictEqual(n.starts,1);
n.visible(false); n.visible(true);
assert(n.active && n.text.NAV_NOTE.includes('NAV'));
n.click('BMW'); n.click('RESULT'); n.click('STOP'); n.click('STOP');
assert.strictEqual(n.stops,1);
n.click('BMW'); n.click('BMW'); n.click('SEND'); n.click('BMW'); n.click('RESULT');
assert(n.text.NAV_DIAG_TITLE.includes('Разрешить') && !n.enabled.BTN_NAV_BMW);
assert.strictEqual(n.remote,0);
console.log('ok native traffic light controls are independent of navigation and its sharing consent');

const g = fixture(true), menu = g.page;
const targets = g.draw();
assert.strictEqual(targets.length,7);
targets.forEach((v,i) => targets.slice(0,i).forEach(b =>
    assert(v.x + v.w <= b.x || b.x + b.w <= v.x || v.y + v.h <= b.y || b.y + b.h <= v.y)));
targets[1].act();
g.draw()[5].act();
assert.strictEqual(g.page,menu);
menu.back();
g.draw()[5].act();
assert.strictEqual(g.page.title,'Светофоры BMW');
assert.strictEqual(g.starts,0);
g.draw()[0].act(); g.draw()[3].act();
assert(g.page === menu && g.active && !g.remote);
menu.press();
assert.strictEqual(g.page.title,'Светофоры BMW');
g.draw()[0].act();
assert(!g.active && g.stops === 1 && g.remote === 0);
console.log('ok GPU lights page has its own button and survives leaving the screen');

async function shared() {
    let t = 0, on, availability, resolve;
    const calls = [];
    const proxy = { getValue() { return new Promise(r => { resolve = r; }); } };
    const d = new BmwLimit({
        proxy() { return proxy; },
        onAvailable(p,f) { availability = f; f(true); },
        on(p,field,f) { on = f; }
    }, () => t, () => {}, (v,k) => { if (k) calls.push(k); });
    const tick = () => new Promise(r => setImmediate(r));
    d.sync('sli'); await tick();
    d.sync('sli'); await tick();
    d.observer++;
    resolve({}); await tick();
    assert.deepStrictEqual(calls,[]);
    t += 1600; d.sync('sli'); await tick();
    resolve({}); await tick();
    on({}); availability(false);
    assert.strictEqual(d.link(),'down');
    on({}); d.stop();
    assert.strictEqual(d.link(),'off');
    assert.deepStrictEqual(calls,['get','notify']);
    console.log('ok shared display separates notifications, fresh reads and reads begun before the session');
}
shared().catch(e => { console.error(e); process.exitCode = 1; }); 
