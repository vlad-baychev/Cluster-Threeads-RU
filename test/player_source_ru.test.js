// SPDX-License-Identifier: MIT
'use strict';
const assert = require('assert');
const { Monitor } = require('../apps/threeads_cluster/player_source');

const turn = () => new Promise(resolve => setImmediate(resolve));
const source = { sourceId: 'phone', playerType: 'MEDIA_PLAYER', instanceId: 'CarPlayMedia' };
const other = { sourceId: 'fm', playerType: 'TUNER_FM', instanceId: '1' };
const row = (key, stringValue) => ({ key, value: { stringValue } });
const title = song => [row('TITLE', song), row('ARTIST', 'Исполнитель')];
const expected = song => ({ song, artist: 'Исполнитель', show: true, title: song, radio: false, freq: '', unit: '' });
function deferred() {
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    return { resolve, promise };
}
function fixture(initial) {
    let now = 0;
    const proxies = [], changes = [], reads = [];
    const data = Object.assign({ activeSourceId: 'phone', sources: [source, other],
        playerState: 'PLAYER_STATE_PLAY', currentItemMetadata: title('Песня') }, initial);
    const signals = {
        async proxy(iface, instance) {
            const p = {
                iface, instance, closed: 0, events: {},
                getValue(name, timeout) { reads.push({ name, timeout }); return data[name]; },
                shutdown() { this.closed++; },
            };
            proxies.push(p);
            return p;
        },
        async onAvailable(p, callback) { p.available = callback; callback(true); },
        async on(p, name, callback) { p.events[name] = callback; }
    };
    const m = new Monitor(signals, () => now, () => changes.push(m.sync(true)));
    const tick = () => m.sync(true);
    return { m, signals, reads, changes, data, proxies, tick, advance(ms) { now += ms; } };
}

async function test() {
    const f = fixture({ activeSourceId: 'fm' });
    assert.strictEqual(f.m.sync(false), null);
    assert.strictEqual(f.proxies.length, 0);
    f.tick(); await turn();
    const src = f.proxies[0];
    assert.strictEqual(src.iface, 'de.bmw.infotainment.entertainment.mediasource.MediaSource');
    assert.strictEqual(src.instance, '1');
    assert.deepStrictEqual(Object.keys(src.events).sort(), ['activeSourceId', 'sources']);
    for (const id of ['CarPlayMedia', '10', 'fm', '', null, 10]) {
        src.events.activeSourceId(id);
        assert.strictEqual(f.tick(), null);
    }
    src.events.sources([]);
    src.events.activeSourceId('phone');
    for (const rows of [[source, source], [Object.assign({}, source, { playerType: 9 })],
        [Object.assign({}, source, { instanceId: 'ExternalDeviceBtA' })], null, {}]) {
        src.events.sources(rows);
        assert.strictEqual(f.tick(), null);
    }
    assert.strictEqual(f.proxies.length, 1);
    src.events.sources([{ sourceId: 'phone', playerType: 8, instanceId: '10' }]);
    await turn();
    const p = f.proxies[1];
    assert.strictEqual(p.iface, 'de.bmw.infotainment.entertainment.mediaplayer.MediaPlayer');
    assert.strictEqual(p.instance, 'CarPlayMedia');
    assert.deepStrictEqual(Object.keys(p.events).sort(), ['currentItemMetadata', 'playerState']);
    assert.deepStrictEqual(f.tick(), expected('Песня'));
    assert.deepStrictEqual(f.changes, [expected('Песня')]);
    p.events.playerState('PLAYER_STATE_PAUSE');
    p.events.currentItemMetadata([row(3, 'Песня'), row('5', 'Исполнитель')]);
    assert.strictEqual(f.changes.length, 1);
    assert(f.reads.every(r => r.timeout > 0 && r.timeout <= 3000));
    console.log('ok only the unique active MediaPlayer row opens CarPlayMedia, getters and duplicate notifications agree');

    for (const invalid of [null, {}, [], [row('ARTIST', 'Имя'), row('ALBUM', 'Альбом')],
        [row(3, {})], [row(3, ' ')], [{ key: 3, value: { stringValue: 'Песня', numeric: 4 } }],
        [row('TITLE', 'Раз'), row(3, 'Два')], [{ key: 'TITLE', value: { id: [1] } }]]) {
        p.events.currentItemMetadata(invalid);
        assert.strictEqual(f.tick(), null);
    }
    p.events.currentItemMetadata([row('3', '  А - Б   '), row(1, 'Неверный тип'), row(5, 'Исполнитель')]);
    assert.deepStrictEqual(f.tick(), expected('А - Б'));
    for (const stopped of [0, 2, 4, 5, 'PLAYER_STATE_STOP', {}, null]) {
        p.events.playerState(stopped);
        p.events.currentItemMetadata(title('Прошлый'));
        assert.strictEqual(f.tick(), null);
    }
    p.events.playerState('1');
    assert.strictEqual(f.tick(), null);
    p.events.currentItemMetadata(title('Следующий'));
    p.events.playerState(3);
    assert.deepStrictEqual(f.tick(), expected('Следующий'));
    console.log('ok only PLAY and PAUSE with an unambiguous current TITLE, no album, identifier or stale stopped title');

    src.events.activeSourceId('fm');
    p.events.currentItemMetadata(title('Поздний'));
    assert.strictEqual(f.tick(), null);
    src.events.activeSourceId('phone');
    await turn();
    assert.strictEqual(p.closed, 1);
    const p2 = f.proxies[2];
    p.events.playerState(2);
    assert.deepStrictEqual(f.tick(), expected('Песня'));
    p2.available(false);
    p2.events.playerState(1);
    p2.events.currentItemMetadata(title('После отключения'));
    assert.strictEqual(f.tick(), null);
    p2.available(true);
    assert.strictEqual(f.tick(), null);
    await turn();
    assert.deepStrictEqual(f.tick(), expected('Песня'));
    src.available(false);
    src.events.activeSourceId('phone');
    src.events.sources([source]);
    assert.strictEqual(f.tick(), null);
    f.m.sync(false);
    src.available(true);
    await turn();
    assert.strictEqual(p2.closed, 1);
    assert.strictEqual(src.closed, 1);
    assert.strictEqual(f.proxies.length, 3);
    console.log('ok source changes, provider losses, reconnect and disable invalidate old publishers');

    const active = deferred(), track = deferred();
    const g = fixture({ activeSourceId: active.promise, currentItemMetadata: track.promise });
    g.tick(); await turn();
    g.proxies[0].events.activeSourceId('phone');
    await turn();
    const cp = g.proxies[1];
    cp.events.currentItemMetadata(title('Свежий'));
    active.resolve('fm');
    track.resolve(title('Старый'));
    await turn();
    assert.deepStrictEqual(g.tick(), expected('Свежий'));
    const late = deferred();
    g.data.activeSourceId = 'phone';
    g.data.currentItemMetadata = late.promise;
    g.advance(6100); g.tick(); await turn();
    cp.events.playerState(2);
    g.data.currentItemMetadata = [];
    cp.events.playerState(1);
    g.data.currentItemMetadata = title('Обновлено');
    late.resolve(title('До остановки'));
    await turn();
    assert.strictEqual(g.tick(), null);
    g.advance(6100); g.tick(); await turn();
    assert.deepStrictEqual(g.tick(), expected('Обновлено'));
    g.m.stop();
    console.log('ok late source and title getters cannot overwrite notifications or survive a stop');

    const hung = deferred(), h = fixture({ currentItemMetadata: hung.promise });
    h.tick(); await turn();
    for (let i = 0; i < 100; i++) h.tick();
    assert.strictEqual(h.reads.filter(r => r.name === 'currentItemMetadata').length, 1);
    h.advance(2000); hung.resolve(title('Опоздал')); await turn();
    assert.strictEqual(h.tick(), null);
    h.data.currentItemMetadata = title('Новый');
    h.advance(4100); h.tick(); await turn();
    assert.deepStrictEqual(h.tick(), expected('Новый'));
    h.data.activeSourceId = deferred().promise;
    h.advance(16000);
    assert.strictEqual(h.tick(), null);
    h.m.stop();
    console.log('ok stalled reads are throttled, late values expire, normal reads recover and stale source hides the title');

    const j = fixture(), waiting = deferred(), proxy = j.signals.proxy;
    j.signals.proxy = () => waiting.promise;
    j.tick();
    j.m.stop();
    const retired = await proxy();
    waiting.resolve(retired); await turn();
    assert.strictEqual(retired.closed, 1);
    assert.deepStrictEqual(retired.events, {});
    j.signals.proxy = async () => { throw new Error('unavailable'); };
    j.tick(); await turn();
    j.signals.proxy = proxy;
    j.tick(); await turn();
    assert.strictEqual(j.proxies.length, 1);
    j.advance(4000); j.tick(); await turn();
    assert.deepStrictEqual(j.tick(), expected('Песня'));
    j.m.stop();
    console.log('ok late proxy is closed and setup failure retries on a later tick');
}
test().catch(error => { console.error(error); process.exitCode = 1; });
