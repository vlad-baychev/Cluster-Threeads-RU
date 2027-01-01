// SPDX-License-Identifier: MIT
'use strict';
const assert = require('assert');
const { ClusterRender } = require('../apps/threeads_cluster/cluster_render_client');
const { Theme } = require('../apps/threeads_cluster/theme');

// Use the shipped binary framing, text capability gate and reconnect replay.
// The sink is local memory. No service is contacted.
const cr = new ClusterRender('threeads_cluster', 'unused');
const t = new Theme(cr, { msport: true, lang: 'ru', timers: false }).build();
const msgs = [], frames = [];
function reply(event) {
    const body = Buffer.from(JSON.stringify(event));
    const header = Buffer.alloc(5);
    header.writeUInt32LE(body.length + 1, 0);
    header[4] = 0x4a;
    cr._data(Buffer.concat([header, body]));
}
function connect(text) {
    msgs.length = frames.length = 0;
    cr.sock = { write(m) {
        assert.strictEqual(m.readUInt32LE(0), m.length - 4);
        if (m[4] === 0x4a) msgs.push(JSON.parse(m.slice(5).toString()));
        else if (m[4] === 0x46) frames.push({ ref: m.readUInt32LE(5), bytes: m.length - 19 });
        return true;
    } };
    cr.connected = true;
    cr._replay(false);
    reply({ ev: 'hello', text, host_layers: 1 });
}
function disconnect() {
    cr.sock = null;
    cr.ready = cr.connected = false;
    cr.emit('disconnected');
}
const wheel = t.refs.lateral, cruise = t.refs.cockpit.cruise, track = t.refs.track;
const refs = [wheel, cruise, track];
const state = (wheel, cruise, track) => assert.deepStrictEqual(t.panelLayers(), { wheel, cruise, track });
const event = (ref, state) => reply({ ev: 'layer', ref, state });
const meta = { show: true, title: 'Песня', artist: 'Исполнитель' };
function show() {
    t.setLateral({ wheel: 'green', left: { tone: 'grey' } });
    t.setCockpit({ mode: 'LIM', state: 'active', speed: 90, speedTone: 'green' });
    t.setMedia(meta);
}
connect(1);
state('none', 'none', 'none');
const layers = msgs.filter(m => m.op === 'layer');
for (const ref of refs) {
    const initial = layers.filter(m => m.ref === ref);
    assert.strictEqual(initial.length, 1);
    assert.strictEqual(initial[0].visible, 0);
    assert(layers.indexOf(initial[0]) < layers.findIndex(m => m.ref === t.refs.bc.t[1].title));
    assert(!frames.some(f => f.ref === ref));
}
const count = cr.layers.size;
show();
state('requested', 'requested', 'requested');
for (const ref of [wheel, cruise]) {
    const o = cr.layers.get(ref).opts;
    assert(frames.some(f => f.ref === ref && f.bytes === o.iw * o.ih * 4));
}
assert(msgs.some(m => m.op === 'text' && m.ref === track && m.text === 'Песня · Исполнитель'));
for (const ref of refs) {
    assert(msgs.some(m => m.op === 'set' && m.ref === ref && m.visible === 1));
    event(ref, 'shown');
}
state('shown', 'shown', 'shown');
event(wheel, 'suspended');
event(cruise, 'waiting');
state('requested', 'requested', 'shown');
t.setWarn({ level: 'red', text: 'Проверка', fresh: true });
event(track, 'shown');
state('requested', 'requested', 'none');
t.setWarn(null);
state('requested', 'requested', 'requested');
console.log('ok M Sport reserves hidden layers, sends pixels and text on demand, counts only acknowledged layers');

reply({ ev: 'error', op: 'layer', ref: wheel, reason: 'test' });
event(cruise, 'error');
reply({ ev: 'error', op: 'text', ref: track, reason: 'test' });
state('refused', 'refused', 'refused');
const sent = msgs.length, pixels = frames.length;
for (const ref of refs) {
    assert.strictEqual(cr.layers.get(ref).opts.visible, false);
    reply({ ev: 'error', op: 'set', ref, reason: 'test' });
    event(ref, 'shown');
}
show();
show();
state('refused', 'refused', 'refused');
assert.strictEqual(cr.layers.size, count);
assert.strictEqual(msgs.length, sent);
assert.strictEqual(frames.length, pixels);
assert(!t.lateralKey && !t.coKeys.cruise && !t.trackShown);
console.log('ok M Sport refusals clear visibility, ignore late events and avoid repeat uploads or allocation');

disconnect();
state('none', 'none', 'none');
connect(0);
state('none', 'none', 'noText');
show();
state('requested', 'requested', 'noText');
assert(!msgs.some(m => m.ref === track));
assert(!t.trackShown);
assert.strictEqual(cr.layers.size, count);
disconnect();
connect(1);
state('none', 'none', 'requested');
assert(msgs.some(m => m.op === 'set' && m.ref === track && m.visible === 1));
for (const ref of [wheel, cruise]) {
    assert(!msgs.some(m => m.ref === ref && m.visible === 1));
}
show();
refs.forEach(ref => event(ref, 'shown'));
state('shown', 'shown', 'shown');
reply({ ev: 'error', op: 'font', ref: t.fontRefs.small, reason: 'test' });
state('shown', 'shown', 'refused');
assert.strictEqual(cr.layers.size, count);
disconnect();
t.stop();
console.log('ok M Sport reconnect reuses refs, waits for fresh assistance, distinguishes unavailable text and font refusal');
