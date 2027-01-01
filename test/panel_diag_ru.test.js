// SPDX-License-Identifier: MIT
'use strict';
const assert = require('assert');
const Panel = require('../apps/threeads_cluster/panel_diag');
const { Theme, MAX_HZ } = require('../apps/threeads_cluster/theme');
const { FakeCR } = require('../apps/threeads_cluster/fake_cr');
const { Session, capture } = require('../apps/threeads_cluster/nav_report');
const W = require('../apps/threeads_cluster/nav_wire');
const { plainPages } = require('../kit/runtime/qrlog');
const M = require('../apps/threeads_cluster/media');

let now = 10000;
for (const style of [{}, { classic: true }, { msport: true }]) {
    const t = new Theme(new FakeCR(), Object.assign({ lang: 'ru', now: () => now, mono: () => now, timers: false }, style)).build();
    t.setReady(true);
    t.setValues(55.48, 1500);
    assert.strictEqual(t.shown.speed, '55');
    now += 1000 / MAX_HZ;
    t.setValues(55.48, 1870, false, true);  // fresh RPM, repeated speed
    now += 5;
    t.setValues(55.50, 1870, true);
    assert.strictEqual(t.shown.speed, '56');
    now += 20;
    t.setValues(56.75, 1900, true);
    assert.strictEqual(t.shown.speed, '56');
    now += 10;
    t.setValues(56.75, 1930, false, true);  // keep a pending real speed
    now += 70;
    t.tick();
    assert.strictEqual(t.shown.speed, '57');
    now += 200;
    t.setValues(0, 0);
    assert.strictEqual(t.shown.speed, '0');
}
console.log('ok unchanged speed on RPM packet cannot block a new digit, all styles, nearest rounding and rate limit preserved');

const theme = new Theme(new FakeCR(), { lang: 'ru', msport: true, now: () => now, timers: false }).build();
theme.setReady(true);
const meta = M.createMetadata();
const media = meta.update('player', { uiType: 1, firstLineType: 1, firstLineText: 'Singer', secondLineType: 3, secondLineText: 'SecretSong' });
theme.setMedia(media);
assert.strictEqual(theme.trackShown, 'SecretSong · Singer');
theme.setMedia({ song: 'SecretSong', artist: 'Singer', show: true, title: 'Singer - SecretSong' });
for (const page of [1, 2, 4, 0]) {
    theme.setBc(page);
    assert.strictEqual(theme.trackShown, 'SecretSong · Singer');
}
theme.setBc(3);
assert.strictEqual(theme.trackShown, '');
theme.setBc(1);
theme.setWarn({ level: 'red', fresh: true, text: 'Warning', more: 1 });
assert.strictEqual(theme.trackShown, '');
theme.setWarn(null);
assert(theme.trackShown);
console.log('ok M Sport keeps song first on separate BC cards and yields to warnings and the empty page');

const p = new Panel();
function compare(value, speed, age, unit) {
    p.compare('notify', { speed: { kmh_Digital: value, unitFirstSpeed: unit || 'KMH' } }, speed, age);
}
compare(56, 55.5, 0);
compare(56, 55.49, 150, 1);
compare(54, 55, 10);
compare(57, 55, 10);
compare(56, 55, 151);
compare(56, 55, -1);
compare(56, null, 0);
compare(56, 55, 0, 'MPH');
compare(65535, 55, 0);
compare(550, 55, 0);
compare(0, 0, 0);
p.compare('get', { speed: { kmh_Digital: 55, unitFirstSpeed: 1 } }, 55, 0);
assert.deepStrictEqual(p.V, { equal: 1, plusOne: 1, minusOne: 1, other: 1, missing: 2, stale: 3, slow: 1, range: 1, reads: 1 });
console.log('ok digital comparison only counts fresh metric notifications, no cached, stopped, mph or snapshot comparisons');

const display = { ready: true, available: true, value: 80, when: now };
theme.setCameraLimit(80, 'sli');
const sample = { theme, source: meta.source, mode: 'sli', metric: true, display };
p.sample(sample, now);
assert.strictEqual(p.S.accepted, 1);
assert.strictEqual(p.L.shown, 1);
p.sample(sample, now + 3000);
assert.strictEqual(p.S.stale, 1);
theme.setCameraLimit(null);
display.value = null;
display.reason = 'unsure';
p.sample(sample, now);
assert.strictEqual(p.S.unsure, 1);
display.available = false;
p.sample(Object.assign({}, sample, { mode: 'off' }), now);
assert.strictEqual(p.S.down, 1);
assert.strictEqual(p.L.off, 1);
console.log('ok separates selected source, drawn sign, expired, uncertain and unavailable BMW data');

const session = new Session({ now: () => now, mono: () => now, panelSample: () => sample,
    sample: () => capture({ ready: true, texts: true }, {}, { cp: 1, provider: 'cp', cluster: 1, carplay: 1, guidance: 1 }, true, true, false) });
assert(session.start(false));
for (let i = 0; i < 836; i++) {
    now += 1000;
    session.tick();
}
session.stop();
assert(W.valid(session.r));
assert.strictEqual(session.r.counts.samples, 837);
const wire = JSON.stringify(session.r);
assert(!wire.includes('SecretSong') && !wire.includes('panel') && !wire.includes('player'));
const report = session.text();
assert(!report.includes('SecretSong') && !report.includes('Singer'));
assert(report.includes('\nM 0,837,0,837,0,0\nL 0,837,0,0,0,0\n'));
assert.strictEqual(plainPages(report, 'medium', 'Threeads NAV 0.22.34').length, 1);
assert(session.start(false));
session.stop();
assert.strictEqual(session.panel.M.player, 1);
console.log('ok per-session panel counters fit a typical single medium QR and stay out of navigation uploads');
