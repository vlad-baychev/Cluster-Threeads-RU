'use strict';
const assert = require('assert');
const { Theme } = require('../apps/threeads_cluster/theme');
const { ClusterRender } = require('../apps/threeads_cluster/cluster_render_client');
const { MapRecovery, sourceStatus } = require('../apps/threeads_cluster/map_recovery');
const app = require('../apps/threeads_cluster/app.json');

let now = 10000;
const clock = () => now;
const cr = new ClusterRender(app.id);
const t = new Theme(cr, { msport: true, lang: 'ru', now: clock, mono: clock, timers: false }).build();
const pending = [], ops = [];
const r = new MapRecovery(t, clock, {
    readFile(path, enc, cb) {
        assert.strictEqual(path, '/run/waze-on-cluster/status.json');
        assert.strictEqual(enc, 'utf8');
        pending.push(cb);
    }
});
cr.sock = { write(m) {
    if (m[4] === 0x4a) {
        const d = JSON.parse(m.slice(5).toString());
        if (d.op === 'host' || d.op === 'unhost') {
            if (d.op === 'unhost') assert(!t.open);
            ops.push(d);
        }
    }
    return true;
}, destroy() {} };
function event(ev) {
    const body = Buffer.from(JSON.stringify(ev));
    const packet = Buffer.alloc(body.length + 5);
    packet.writeUInt32LE(body.length + 1, 0);
    packet[4] = 0x4a;
    body.copy(packet, 5);
    cr._data(packet);
}
function connect(supported) {
    cr.connected = true;
    cr._replay(false);
    event({ ev: 'hello', backend: 'id7', host_layers: supported ? 1 : 0, cutout: 1, text: 1 });
}
function disconnect() {
    cr.connected = cr.ready = false;
    cr.emit('disconnected');
}
function tick(ms, enabled) { now += ms; r.tick(enabled !== false); }
function layer(state) { event({ ev: 'layer', ref: t.refs.backing, state }); }
function hosting(state) { event({ ev: 'hosting', into: 'panel', target: 'map', state }); }
function refuse() { event({ ev: 'error', op: 'host', into: 'panel', target: 'map', reason: 'refused' }); }
connect(true);
assert.strictEqual(ops.length, 1);
const place = Object.assign({}, ops[0], { ev: 'host' });
layer('shown');
event(place);
hosting('live');
t.setTurn({ kind: 'turn', dir: 'LEFT', dist: '50', unit: 'm', road: 'Лесная улица' },
    { travelS: 720, distM: 11000 });
assert(t.open && t.cardVis && t.tripVis);
refuse();
assert(!cr.layerHosts.has('map') && !t.open && !t.hosting && t.cardVis && t.tripVis);
tick(0); tick(1499);
assert.strictEqual(ops.length, 1);
tick(1);
assert.deepStrictEqual(ops[1], ops[0]);
event(place);
assert(!t.open);
hosting('live');
assert(t.open && t.cardVis && t.tripVis);
console.log('ok M Sport 50 m turn and ETA survive host refusal and a bounded retry needs fresh ownership');

refuse();
[1500, 5000, 15000].forEach((delay, i) => {
    tick(0); tick(delay - 1); assert.strictEqual(ops.length, i + 2);
    tick(1); assert.strictEqual(ops.length, i + 3);
    refuse();
});
for (let i = 0; i < 500; i++) tick(250);
assert.strictEqual(ops.length, 5);
disconnect();
connect(true);
tick(5000); tick(5000);
assert.strictEqual(ops.length, 5);
layer('shown'); tick(0); tick(1500);
assert.strictEqual(ops.length, 6);
hosting('live');
assert(!t.open);
event(place);
assert(t.open);
disconnect(); connect(true); layer('shown');
assert.strictEqual(ops.length, 7);
hosting('waiting');
event(place);
tick(0); tick(30000);
r.retry();
assert(!t.open && ops.length === 7);
hosting('live'); assert(t.open);
console.log('ok retries stop after three failures, recover on reconnect and never replace queued or replayed ownership');

t.setTurn({ kind: 'turn', dir: 'LEFT', dist: '50', unit: 'm' }, { travelS: 720, distM: 11000 });
assert(t.cardVis && t.tripVis);
assert(t.v.map.vig > 0);
r.status(false); assert.strictEqual(pending.length, 0);
const status = (state) => JSON.stringify({ ev: 'status', state, cluster: 1, hosted: 1,
    target: 'panel', hud_state: 'showing', reason: 'private' });
assert(r.status().includes('неизвестно'));
r.status(); assert.strictEqual(pending.length, 1);
pending.shift()(null, status('frozen'));
assert.strictEqual(r.status(), 'Видеопоток завис');
tick(35000);
assert(t.open && ops.length === 7);
r.status();
r.retry();
assert.strictEqual(ops[7].op, 'unhost');
assert(!t.open && t.cardVis && t.tripVis && !r.canRetry());
hosting('live');
assert(!t.hosting && !t.open);
pending.shift()(null, status('showing'));
assert.strictEqual(r.source, '');
tick(499); assert.strictEqual(ops.length, 8);
tick(1); assert.deepStrictEqual(ops[8], ops[0]);
hosting('live'); assert(!t.open);
event(place); assert(t.open && !r.canRetry());
r.status(); pending.shift()(new Error('no access'));
assert(r.status().includes('неизвестно'));
tick(10000); r.status(); pending.shift()(null, status('showing'));
assert.strictEqual(r.status(), 'Источник показывает карту');
assert(r.canRetry());
for (const raw of ['{', 'null', '{}', status('__proto__'), status('constructor'), status('showing').replace('panel','hud')])
    assert.strictEqual(sourceStatus(raw), '');
assert.strictEqual(sourceStatus(status('idle')), 'idle');
console.log('ok producer status stays separate from placement, late and malformed reads cannot falsely confirm video');
console.log('ok explicit recovery closes before unhost and respects cooldown, backing, geometry and ownership');

refuse();
const disabled = (name, value) => event({ ev: 'target', target: name, disabled: value });
const blocked = () => { tick(0); tick(25000); r.retry(); assert.strictEqual(ops.length, 9); };
disabled('map', 1); blocked(); disabled('map', 0);
disabled('panel', 1); blocked(); disabled('panel', 0);
t.setPhone(false); blocked(); t.setPhone(true);
t.setReady(false); blocked(); t.setReady(true);
layer('waiting'); blocked(); layer('shown');
event(Object.assign({}, place, { x: place.x + 10 })); blocked();
event(Object.assign({}, place, { into: 'hud' })); blocked();
event(Object.assign({}, place, { shown: 0 })); blocked();
event({ ev: 'host', target: 'map', into: '', shown: 0 });
tick(0, false); tick(25000, false); assert.strictEqual(ops.length, 9);
event({ ev: 'quarantine', reason: 'guard' }); layer('shown'); blocked();
disconnect(); cr._releaseQuarantine(); connect(false); layer('shown'); blocked();
disconnect(); connect(true); layer('shown');
tick(0); tick(1500);
assert(cr.layerHosts.has('map'));
r.retry();
hosting('live'); event(place);
assert(t.open);
tick(30000); assert(r.canRetry());
assert.strictEqual(ops.length, 10);
console.log('ok late initial placement cancels manual retry, hidden and foreign placements are left alone');
console.log('ok no host requests under quarantine, disabled targets, missing layer, conflicting placement or unsupported renderer');
