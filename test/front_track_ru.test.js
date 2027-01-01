// SPDX-License-Identifier: MIT
'use strict';
const assert = require('assert');
const { Monitor } = require('../apps/threeads_cluster/front_track');

const turn = () => new Promise(resolve => setImmediate(resolve));
const entry = '9007199254740993', item = '9223372036854775806';
const song = { title: 'Песня', song: 'Песня', artist: 'Группа', show: true, radio: false, freq: '', unit: '' };
const metadata = () => ({
    menu: { sink: 0, selectedEntryId: entry, menuEntries: [{ id: 17, enabled: true, iconKind: 'FM' },
        { id: entry, enabled: true, iconKind: 'CARPLAY' }] },
    trackProgress: { sink: 'FRONT', menuEntry: entry, trackId: item, hasProgress: true },
    trackSelection: { sink: '0', menuEntry: entry, sessionId: 7, selectedTrackId: item },
    tracks: { sink: 0, menuEntry: entry, sessionId: 7, tracks: [
        { trackId: '9223372036854775805', firstLine: 'Другая запись' },
        { trackId: item, firstLine: '  Песня  ', firstLineExtension: '10', secondLine: 'Группа' }] }
});
function fixture() {
    const data = metadata(), reads = [], changes = [];
    let now = 40000, live, resolve;
    const proxy = {
        getValue(key, ms) {
            assert(ms > 0 && ms < 3000);
            reads.push(key);
            if (data[key] === 'pending') return new Promise(done => { resolve = done; });
            if (data[key] === 'reject') throw Error('internal only');
            return data[key];
        },
    };
    live = proxy;
    const m = new Monitor(null, () => now, () => changes.push([m.carplay, m.value]), () => live);
    async function tick(delta, need) {
        now += delta || 0;
        m.sync(true, need !== false);
        await turn();
    }
    return { m, data, reads, changes, tick, finish: v => resolve(v), disconnect: () => { live = null; },
        reconnect: () => { live = Object.assign({}, proxy); } };
}

async function run() {
    const a = fixture();
    await a.tick(0, false);
    assert.deepStrictEqual(a.reads, ['menu']);
    assert.strictEqual(a.m.carplay, true);
    assert.strictEqual(a.m.value, null);
    await a.tick();
    assert.deepStrictEqual(a.m.value, song);
    assert.strictEqual(a.changes.length, 2);
    for (let i = 0; i < 16; ++i) await a.tick(250);
    assert.strictEqual(a.reads.length, 5);
    await a.tick(1100);
    assert.strictEqual(a.changes.length, 2);
    assert(!JSON.stringify(a.m).includes('Другая запись'));
    await a.tick(0, false);
    assert.strictEqual(a.m.value, null);
    assert.strictEqual(a.m.carplay, true);
    assert.strictEqual(a.reads.filter(k => k === 'tracks').length, 2);
    console.log('ok FRONT menu alone identifies CarPlay, and missing titles request only the matching playing row');

    for (const kind of [16, '16', 14, 'USB', 'FM', 'NO_ICON', '99', undefined]) {
        const b = fixture();
        b.data.menu.menuEntries[1].iconKind = kind;
        await b.tick();
        const cp = kind === 16 || kind === '16', music = cp || kind === 14 || kind === 'USB';
        assert.strictEqual(b.m.carplay, music || kind === 'FM' ? cp : null);
        assert.strictEqual(b.reads.includes('tracks'), music);
        assert.deepStrictEqual(b.m.value, music ? song : null);
    }
    for (const change of [m => { m.sink = 2; }, m => { m.selectedEntryId = 0; },
        m => { m.menuEntries[1].enabled = false; }, m => m.menuEntries.push(m.menuEntries[1])]) {
        const b = fixture();
        change(b.data.menu);
        await b.tick();
        assert.strictEqual(b.m.carplay, null);
        assert.deepStrictEqual(b.reads, ['menu']);
    }
    console.log('ok inactive CarPlay, unknown, disabled, rear and ambiguous menu entries cannot select a phone');

    for (const change of [
        d => { d.trackProgress.hasProgress = false; },
        d => { d.trackProgress.trackId = null; },
        d => { d.trackProgress.trackId = Number(item); },
        d => { d.trackProgress.menuEntry = '9007199254740992'; },
        d => { d.trackSelection.menuEntry = 17; },
        d => { d.trackSelection.selectedTrackId = '9223372036854775805'; },
        d => { d.tracks.menuEntry = 17; },
        d => { d.tracks.sessionId = 8; },
        d => { d.tracks.sessionId = d.trackSelection.sessionId = -1; },
        d => { d.tracks.tracks[1].firstLine = ' '; },
        d => { d.tracks.tracks.push(d.tracks.tracks[1]); },
        d => { d.tracks.tracks = null; },
        d => { d.trackProgress.sink = 'FOND_LEFT'; },
        d => { d.trackSelection.sink = 2; }, d => { d.tracks.sink = 1; },
        d => { d.tracks = 'reject'; }
    ]) {
        const b = fixture();
        await b.tick();
        change(b.data);
        await b.tick(5200);
        assert.strictEqual(b.m.value, null);
        assert(!/Песня|Группа|internal|[0-9]/.test(b.m.status()));
    }
    console.log('ok no title from browsed items, stale sessions, imprecise IDs, mismatched source, rear media or empty list');

    const c = fixture();
    await c.tick();
    c.m.progress({ sink: 1, hasProgress: false });
    c.m.identity({ sink: 0, menuEntry: entry, trackId: 0 });
    assert.deepStrictEqual(c.m.value, song);
    c.m.identity({ sink: 0, menuEntry: entry, trackId: 105 });
    assert.strictEqual(c.m.value, null);
    await c.tick();
    assert.strictEqual(c.m.value, null);
    c.data.trackProgress.trackId = c.data.trackSelection.selectedTrackId = c.data.tracks.tracks[1].trackId = '105';
    c.data.tracks.tracks[1].firstLine = 'Дальше';
    await c.tick(5200);
    assert.strictEqual(c.m.value.song, 'Дальше');
    c.m.progress({ sink: 0, hasProgress: false });
    assert.strictEqual(c.m.value, null);
    c.m.progress({ sink: 0, hasProgress: true, menuEntry: 17, trackId: 91 });
    assert.strictEqual(c.m.carplay, null);
    await c.tick();
    assert.strictEqual(c.m.value, null);
    console.log('ok current progress and metadata changes invalidate immediately and conflicting getters cannot undo them');

    for (const reason of ['disconnect', 'replace', 'stop', 'progress', 'disabled', 'late']) {
        const f = fixture();
        const rows = f.data.tracks;
        f.data.tracks = 'pending';
        await f.tick();
        assert(f.reads.includes('tracks'));
        if (reason === 'disconnect') { f.disconnect(); await f.tick(); }
        if (reason === 'replace') { f.reconnect(); f.data.tracks = null; await f.tick(); }
        if (reason === 'stop') f.m.stop();
        if (reason === 'progress') f.m.progress(null);
        if (reason === 'disabled') await f.tick(0, false);
        if (reason === 'late') await f.tick(3200);
        f.finish(rows);
        await turn();
        assert.strictEqual(f.m.value, null, reason);
        if (reason === 'disconnect' || reason === 'stop') assert.strictEqual(f.m.carplay, null);
    }
    console.log('ok late list callbacks ignored across source, connection, display, demand and time changes');

    const g = fixture();
    await g.tick();
    const menu = g.data.menu;
    g.data.menu = 'pending';
    await g.tick(5100);
    for (let i = 0; i < 12; i++) await g.tick(250);
    assert.strictEqual(g.m.value, null);
    assert.strictEqual(g.m.carplay, null);
    assert.strictEqual(g.reads.filter(k => k === 'menu').length, 2);
    g.finish(menu); await turn();
    assert.strictEqual(g.m.carplay, null);
    g.data.menu = menu;
    await g.tick(2100);
    assert.deepStrictEqual(g.m.value, song);
    g.m.sync(false, true);
    assert.strictEqual(g.m.value, null);
    assert.strictEqual(g.m.carplay, null);
    console.log('ok stalled menu getters expire without a request flood and fresh reads recover the FRONT title');
}
run().catch(e => { console.error(e); process.exitCode = 1; });
