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
    const shown = key => [].concat(item(key).when.clusterStyle).includes(id);
    assert.strictEqual(shown('mapsize'), id === 'threeads');
    assert.strictEqual(shown('turnPosition'), id === 'threeads');
    assert.strictEqual(shown('mapwin'), !controls.withoutMap(id));
    assert.strictEqual(shown('msportCameras'), controls.recoverable(id));
    assert.strictEqual(shown('msportBar'), id === 'msport' || extra);
    assert.strictEqual(shown('dassLimScale'), shown('msportBar'));
}
for (const invalid of [undefined, 'id8', 'toString', '__proto__', ['id8map']]) {
    settings.set('clusterStyle', invalid);
    assert.strictEqual(controls.style(settings), 'threeads');
}
console.log('ok seven theme choices, default and unknown style fallback, map and assistance settings');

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
const sync = controls.attach({ spec, ui }, settings, { allowed: () => parked, run() { retried++; } });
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
for (const id of ['id8map', 'msport']) {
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
assert.strictEqual(settings.get(key), '-40,0');
assert.strictEqual(enabled.BTN_MAP_POS, true);
callbacks.BTN_MAP_LEFT();
assert.notStrictEqual(settings.get(key), '-40,0');
console.log('ok ID8 and F90 protect saved Threeads position and only Map view offers parked video recovery among new layouts');
