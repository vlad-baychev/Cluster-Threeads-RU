// SPDX-License-Identifier: MIT
'use strict';

const { clean } = require('./turn');
const { noDevice } = require('./media');
const place = v => /^(?:Apple\s+)?CarPlay$/i.test(v || '');
const station = m => m.radio && m.show && !place(m.title);
const needed = m => !m.show || place(m.title);
const row = v => v && typeof v === 'object' && !Array.isArray(v) &&
    (v.sink === undefined || v.sink === 0 || v.sink === '0' || v.sink === 'FRONT');

/** Select a FRONT title. An empty three-row layout alone is not a station. */
function choose(front, origin, direct, list) {
    if (!station(front)) {
        const backup = direct || list;
        // A phone can still be reporting the previous song by this artist.
        // Never replace a real FRONT title visible on the Threeads card.
        if (backup && needed(front)) {
            return { value: backup, source: direct ? 'carplay' : 'list' };
        }
    }
    return { value: front, source: origin };
}

// The usual one-shot reads can both precede playback. Request an atomic pair
// only while a name is missing. A notification after dispatch wins the race.
class Refresh {
    constructor(now, apply) {
        this.now = now;
        this.apply = apply;
        this.reset();
    }
    reset() {
        this.p = this.inFlight = null;
        this.next = 0;
    }
    notified(v) {
        if (v == null || row(v)) this.inFlight = null;
    }
    sync(p, enabled) {
        if (!enabled || !p || typeof p.getValue !== 'function') { this.reset(); return; }
        if (p !== this.p) { this.reset(); this.p = p; }
        const now = this.now();
        if (now < this.next) return;
        this.next = now + 5000;
        this.inFlight = {};
        this.read(p, now, this.inFlight).catch(() => { /* the next live tick may retry */ });
    }
    async read(p, start, token) {
        const read = key => Promise.resolve().then(() => p.getValue(key, 1500)).catch(() => null);
        const pair = await Promise.all([read('mainMenuMetadata'), read('playerMetadata')]);
        if (this.inFlight !== token) return;
        this.inFlight = null;
        const age = this.now() - start;
        if (!(age >= 0 && age < 1500)) return;
        const menu = row(pair[0]) ? pair[0] : null;
        const player = row(pair[1]) ? pair[1] : null;
        // An explicitly absent device has priority. Otherwise apply layout
        // before menu if it is blank, so it cannot erase a complete title.
        const title = v => typeof v === 'string' && clean(v);
        const hasSong = player && ['firstLine', 'secondLine'].some(k =>
            ['TITLE', 3, '3'].indexOf(player[k + 'Type']) >= 0 && title(player[k + 'Text']));
        if (noDevice(menu)) return this.apply('menu', menu);
        if (player && (player.uiType === 0 || player.uiType === '0' || player.uiType === 'UNDEFINED')) {
            return this.apply('player', player);
        }
        if (menu && hasSong && (!title(menu.firstLineText) || place(title(menu.firstLineText)))) {
            this.apply('menu', menu);
            this.apply('player', player);
        } else {
            if (player) this.apply('player', player);
            if (menu) this.apply('menu', menu);
        }
    }
}

function status(theme, source, m, front, direct) {
    if (theme.warnIn && !theme.trackShown) return 'Трек скрыт предупреждением';
    if (theme.bcState && theme.bcState.mode === 3) return 'Трек скрыт кнопкой BC';
    const layer = theme.panelLayers().track;
    if (layer === 'noText') return 'Трек · нет поддержки текста';
    if (layer === 'refused') return 'Трек · слой отклонён';
    if (m && !needed(m)) {
        const names = { menu: 'меню BMW', player: 'плеер BMW', carplay: 'CarPlay', list: 'список BMW' };
        const via = theme.trackBitmap ? ' · графика' : '';
        return 'Трек · ' + (names[source] || 'BMW') + via + (layer === 'shown' ? ' · слой показан' : ' · передан');
    }
    return direct.player ? 'CarPlay · нет названия' : 'Трек · ' + front.status();
}

module.exports = { Refresh, choose, station, needed, status };
