// SPDX-License-Identifier: MIT
'use strict';
const assert = require('assert');
const M = require('../apps/threeads_cluster/media');

const packet = (id, fields) => Object.assign({ sink: 'FRONT', menuEntry: '42', trackId: id }, fields);
const player = (id, song) => packet(id, {
    uiType: 'TWO_LINES', firstLineType: 'ARTIST', firstLineText: 'Исполнитель',
    secondLineType: 'TITLE', secondLineText: song,
});
const expected = { show: true, song: 'Название', title: 'Название', artist: 'Исполнитель', radio: false, freq: '', unit: '' };
const hidden = m => {
    assert.strictEqual(m.show, false);
    assert.strictEqual(m.title, '');
    assert.strictEqual(m.artist, '');
};
const empty = packet(7, { firstLineText: ' ', secondLineText: 'Исполнитель' });
assert.deepStrictEqual(M.metaOf(empty, player('7', 'Название')), expected);
assert.deepStrictEqual(M.metaOf(null, {
    uiType: 1, firstLineType: 3, firstLineText: 'Название', secondLineType: '1', secondLineText: 'Исполнитель',
}), expected);
assert.strictEqual(M.metaOf(null, { uiType: 'TWO_LINES', firstLineType: 'TITLE', firstLineText: 'A - B',
    secondLineType: 'ALBUM', secondLineText: 'Альбом' }).song, 'A - B');
for (const v of [
    { uiType: 'TWO_LINES', firstLineType: 'ARTIST', firstLineText: 'Исполнитель', secondLineType: 'ALBUM', secondLineText: 'Альбом' },
    { uiType: 'THREE_ROWS_TEXT', threeRowText: 'Текст станции' },
    { uiType: 1, firstLineType: 3, firstLineText: {} },
    { uiType: 'UNDEFINED', firstLineType: 'TITLE', firstLineText: 'Предыдущий трек' },
    { uiType: 0, firstLineType: 3, firstLineText: 'Предыдущий трек' },
]) hidden(M.metaOf(null, v));
console.log('ok player metadata recovers a missing menu title in both BMW line orders and excludes album or inactive fields');

for (const reverse of [false, true]) {
    const state = M.createMetadata();
    const events = [['menu', empty], ['player', player('7', 'Название')]];
    if (reverse) events.reverse();
    let m;
    for (const [source, value] of events) m = state.update(source, value);
    assert.deepStrictEqual(m, expected);
    assert.strictEqual(state.source, 'player');
    assert.deepStrictEqual(state.update('player', Object.assign(player(8, 'Сзади'), { sink: 'FOND_LEFT' })), expected);
    assert.deepStrictEqual(state.update('menu', { sink: 2, firstLineText: 'Сзади' }), expected);
    assert.strictEqual(state.update('menu', packet(8, { firstLineText: 'Новый трек' })).title, 'Новый трек');
    assert.strictEqual(state.source, 'menu');
    assert.strictEqual(state.update('player', player(9, 'Дальше')).title, 'Дальше');
    hidden(state.update('menu', packet(10, {})));
    assert.strictEqual(state.source, 'none');
}
console.log('ok front media follows both delivery orders and clears stale titles across track changes');

const state = M.createMetadata();
for (const next of [packet(7, { menuEntry: '43' }), {}, null, packet(7, {
    firstLineText: 'Медиа/Радио', secondLineText: 'Нет подключенного устройства',
})]) {
    state.update('player', player(7, 'Старый трек'));
    hidden(state.update('menu', next));
}
state.update('menu', packet(7, { firstLineText: 'Старый трек' }));
hidden(state.update('player', { uiType: 'UNDEFINED' }));
assert.strictEqual(state.update('menu', packet(8, { firstLineText: 'Трек после подключения' })).title, 'Трек после подключения');
state.update('player', player('9007199254740992', 'Старый трек'));
hidden(state.update('menu', packet('9007199254740993', {})));
state.update('player', player(0, 'Старый трек'));
hidden(state.update('menu', packet(0, {})));
state.update('player', player(5, 'Старый трек'));
const radio = state.update('menu', packet(6, { firstLineText: '89.1 MHz', secondLineText: 'Радио' }));
assert.strictEqual(radio.radio, true);
assert.strictEqual(radio.title, 'Радио');
assert.strictEqual(state.source, 'menu');
console.log('ok source switch, no device, reconnect, missing or different media IDs and radio transition');

const pair = M.createMetadata();
const line = packet(7, { firstLineText: 'Исполнитель' });
pair.update('menu', line);
assert.deepStrictEqual(pair.update('player', player(7, 'Название')), expected);
assert.strictEqual(pair.source, 'player');
pair.update('menu', packet(8, { firstLineText: 'Новый трек' }));
assert.strictEqual(pair.update('player', { uiType: 'TWO_LINES' }).song, 'Новый трек');
assert.strictEqual(pair.source, 'menu');
hidden(pair.update('player', packet(9, { uiType: 'TWO_LINES' })));
assert.strictEqual(pair.update('player', player(9, 'No Device')).song, 'No Device');
hidden(pair.update('player', null));
console.log('ok tagged player title overrides an artist-only row, layout-only metadata preserves a compatible menu');

pair.update('menu', packet(3, { firstLineText: 'Первый' }));
assert.strictEqual(pair.update('player', player(3, 'Второй')).title, 'Второй');
hidden(pair.update('player', packet(3, { uiType: 'TWO_LINES' })));
pair.update('player', player(3, 'Второй'));
assert.strictEqual(pair.update('menu', packet(3, { firstLineText: 'Третий' })).title, 'Третий');
hidden(pair.update('menu', packet(3, {})));
console.log('ok a reused BMW track ID never restores a conflicting older title after the new packet is cleared');
