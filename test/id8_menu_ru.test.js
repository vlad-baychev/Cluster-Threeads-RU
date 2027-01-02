'use strict';
const assert = require('assert');
const controls = require('../apps/threeads_cluster/map_controls');
const layout = require('../apps/threeads_cluster/layout');
const spec = require('../apps/threeads_cluster/app.json');
const ru = require('../kit/runtime/locales/ru.json');
const item = key => spec.settings.find(s => s.key === key);
const values = {};
spec.settings.forEach(s => { values[s.key] = s.default; });
let changed;
const settings = {
    get: key => values[key],
    display: key => values[key],
    set(key, value) { values[key] = value; if (changed) changed(key); },
    onChange(fn) { changed = fn; }
};
const styles = item('clusterStyle').options;
assert.strictEqual(controls.style(settings), 'threeads');
assert.deepStrictEqual(styles.map(o => o[0]), ['threeads', 'classic', 'msport', 'id8road', 'id8sport', 'id8map', 'f90']);
assert.deepStrictEqual(styles.slice(3).map(o => ru[o[1]] || o[1]), ['ID8 Road', 'ID8 Sport Display', 'ID8 Map view', 'F90']);
for (const [id, label] of styles) {
    settings.set('clusterStyle', id);
    assert.strictEqual(controls.style(settings), id);
    const extra = id.startsWith('id8') || id === 'f90';
    if (extra) assert.strictEqual(controls.extraName(id), label);
    const shown = key => !item(key).when || [].concat(item(key).when.clusterStyle).includes(id);
    assert.strictEqual(shown('mapsize'), id === 'threeads');
    assert.strictEqual(shown('turnPosition'), id === 'threeads');
    assert.strictEqual(shown('mapwin'), controls.sharedWindow(id));
    assert.strictEqual(shown('f90Navigation'), id === 'f90');
    assert.strictEqual(controls.withoutMap(id,settings), id === 'id8sport' || id === 'id8road');
    assert.strictEqual(shown('msportCameras'), true);
    assert.strictEqual(shown('msportBar'), id === 'msport' || extra);
    assert.strictEqual(shown('dassLimScale'), shown('msportBar'));
    assert.strictEqual(shown('hudLimScale'), shown('msportBar'));
}
for (const invalid of [undefined, 'id8', 'toString', '__proto__', ['id8map']]) {
    settings.set('clusterStyle', invalid);
    assert.strictEqual(controls.style(settings), 'threeads');
}
console.log('ok seven theme choices, default and unknown style fallback, map and assistance settings');

const hud = item('hudLimScale');
assert.strictEqual(hud.default, 'off');
assert.strictEqual(ru[hud.label], 'Скорость LIM от BMW 1');
assert.deepStrictEqual(hud.options,item('setSpeedScale').options);
const nav = item('f90Navigation');
assert.strictEqual(nav.type, 'choice');
assert.strictEqual(ru[nav.label], 'Навигация F90');
assert.strictEqual(nav.default, 'auto');
assert.deepStrictEqual(nav.options.map(o => [o[0],ru[o[1]]]),
    [['original','Оригинал'],['map','Навигация'],['auto','Авто']]);
for (const invalid of [undefined, null, 'on', 'mapwindow', ['map'], 'constructor']) {
    settings.set('f90Navigation', invalid);
    assert.strictEqual(controls.f90Mode(settings), 'auto');
}
console.log('ok F90 mode labels and upgrade defaults independent of shared map window');

const callbacks = {}, labels = {}, enabled = {};
let parked = false, retried = 0, opened;
const ui = {
    onClick(id, fn) { callbacks[id] = fn; },
    onVisible() {},
    open(name) { opened = name; },
    enabled(id, value) { enabled[id] = value; },
    text(id, value) { labels[id] = value; }
};
settings.set('clusterStyle', 'threeads');
settings.set('mapsize', 'frame');
const key = layout.mapPositionKey('frame');
settings.set(key, '-40,0');
settings.set('msportCameras', 'speedcam');
let waiting = false;
settings.set('mapwin', 'phoneoff');
settings.set('f90Navigation', 'original');
const sync = controls.attach({ spec, ui }, settings, {
    allowed: () => parked, run() { retried++; }, waitingForRoute: () => waiting
});
callbacks.BTN_MAP_POS();
assert.strictEqual(opened, 'MAP_POS');
opened = null;
for (const id of ['id8road', 'id8sport', 'f90', 'classic']) {
    parked = true;
    settings.set('clusterStyle', id);
    assert.strictEqual(enabled.BTN_MAP_POS, false);
    if (id !== 'classic') assert.strictEqual(labels.BTN_MAP_POS, 'Без карты');
    callbacks.BTN_MAP_POS();
    callbacks.BTN_MAP_RESET();
}
assert.strictEqual(retried, 0);
assert.strictEqual(opened, null);
settings.set('clusterStyle', 'f90');
waiting = true;
settings.set('f90Navigation', 'auto');
assert.strictEqual(labels.BTN_MAP_POS, 'Ждём маршрут');
assert.strictEqual(enabled.BTN_MAP_POS, false);
callbacks.BTN_MAP_POS();
assert.strictEqual(retried, 0);
waiting = false;
sync();
assert.strictEqual(labels.BTN_MAP_POS, 'Вернуть карту');
assert.strictEqual(enabled.BTN_MAP_POS, true);
waiting = true;
callbacks.BTN_MAP_POS();
assert.strictEqual(retried, 0); // Route ended before the next button refresh.
assert.strictEqual(enabled.BTN_MAP_POS, false);
settings.set('f90Navigation', 'map');
assert.strictEqual(labels.BTN_MAP_POS, 'Вернуть карту');
assert.strictEqual(enabled.BTN_MAP_POS, true);
waiting = false;
for (const id of ['f90', 'id8map', 'msport']) {
    parked = true;
    settings.set('clusterStyle', id);
    assert.strictEqual(labels.BTN_MAP_POS, 'Вернуть карту');
    assert.strictEqual(enabled.BTN_MAP_POS, true);
    parked = false;  // A stale enabled button may no longer be allowed.
    const before = retried;
    callbacks.BTN_MAP_POS();
    assert.strictEqual(retried, before);
    assert.strictEqual(enabled.BTN_MAP_POS, false);
    parked = true;
    sync();
    callbacks.BTN_MAP_POS();
    callbacks.BTN_MAP_LEFT();
    assert.strictEqual(retried, before + 1);
}
settings.set('clusterStyle', 'threeads');
assert.strictEqual(settings.get('msportCameras'), 'speedcam');
assert.strictEqual(settings.get('mapwin'), 'phoneoff');
assert.strictEqual(settings.get('f90Navigation'), 'map');
assert.strictEqual(settings.get(key), '-40,0');
assert.strictEqual(enabled.BTN_MAP_POS, true);
callbacks.BTN_MAP_LEFT();
assert.notStrictEqual(settings.get(key), '-40,0');
console.log('ok ID8 and F90 preserve Threeads position and guard parked video recovery by mode and route');

const { EventEmitter } = require('events');
const { MapRecovery } = require('../apps/threeads_cluster/map_recovery');
let now = 10000, requests = 0;
const cr = Object.assign(new EventEmitter(), {
    ready: true, hostLayers: true, host() { requests++; }
});
const t = Object.assign(new EventEmitter(), {
    cr, msport: true, videoPanel: true, ready: true, phone: true, backingShown: true
});
const recovery = new MapRecovery(t, () => now, {});
assert(recovery.canRetry());
recovery.retry();
assert(recovery.reopen);
t.videoPanel = false;
now += 600;
recovery.tick(true);
assert(!recovery.reopen && !recovery.canRetry());
assert.strictEqual(recovery.status(true), 'Авто · ожидание маршрута');
now += 12000;
recovery.retry(); recovery.tick(true);
assert.strictEqual(requests, 0);
t.videoPanel = true;
recovery.tick(true);
now += 1500;
recovery.tick(true);
assert.strictEqual(requests, 1);
console.log('ok route end cancels pending map retry and a new route permits recovery again');
