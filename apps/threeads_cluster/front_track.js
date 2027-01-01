// SPDX-License-Identifier: MIT
'use strict';

const { clean } = require('./turn');
const READ_MS = 1200, BATCH_MS = 3000, POLL_MS = 5000, FRESH_MS = 11000;
const front = v => v && (v.sink === 'FRONT' || v.sink === 0 || v.sink === '0');
const text = s => typeof s === 'string' ? clean(s) : '';

// Int64 IDs can exceed JS integer precision. Compare canonical strings only.
function id(v) {
    if (Number.isSafeInteger(v)) v = String(v);
    if (typeof v !== 'string' || !/^-?[1-9]\d{0,18}$/.test(v) || v === '-1') return '';
    const n = v.replace(/^-/, '');
    if (n.length === 19 && n > (v[0] === '-' ? '9223372036854775808' : '9223372036854775807')) return '';
    return v;
}

function track(v) {
    const menu = front(v) && id(v.menuEntry), item = menu && id(v.trackId);
    return item ? { menu, item } : null;
}

function same(a, b) {
    return a === b || !!(a && b && a.menu === b.menu && a.item === b.item);
}

// Only the selected, enabled FRONT menu group identifies the source. Never
// inspect device names, sid, subentries, or a connected but inactive phone.
const kinds = ['UNDEFINED', 'NO_ICON', 'MEDIA_OVERVIEW', 'PRESETS', 'TRF', 'FM', 'AM',
    'SDARS', 'RADIO', 'TV', 'MUSIC_COLLECTION', 'ONLINE_ENTERTAINMENT', 'USB',
    'SMARTPHONE', 'BLUETOOTH', 'MIRACAST', 'CARPLAY', 'DISC', 'HDMI_MHL'];
const music = ['MUSIC_COLLECTION', 'ONLINE_ENTERTAINMENT', 'USB', 'SMARTPHONE', 'BLUETOOTH', 'CARPLAY', 'DISC'];
function selected(v) {
    const menu = front(v) && id(v.selectedEntryId);
    if (!menu || !Array.isArray(v.menuEntries)) return null;
    const matches = v.menuEntries.filter(x => x && id(x.id) === menu);
    if (matches.length !== 1 || matches[0].enabled !== true) return null;
    const icon = matches[0].iconKind;
    const kind = kinds.find((k, i) => k === icon || i === icon || String(i) === icon);
    if (!kind || kinds.indexOf(kind) < 3) return null;
    return { menu, kind };
}

function session(v, current) {
    if (!front(v) || id(v.menuEntry) !== current.menu || id(v.selectedTrackId) !== current.item ||
        !Number.isInteger(v.sessionId) || v.sessionId < 0 || v.sessionId > 2147483647) return null;
    return v.sessionId;
}

function title(v, current, sid) {
    if (!front(v) || id(v.menuEntry) !== current.menu || v.sessionId !== sid || !Array.isArray(v.tracks)) return null;
    const rows = v.tracks.filter(x => x && id(x.trackId) === current.item);
    if (rows.length !== 1) return null;
    const song = text(rows[0].firstLine), artist = text(rows[0].secondLine);
    if (!song) return null;
    return { song, artist: song === artist ? '' : artist, show: true, title: song, radio: false, freq: '', unit: '' };
}

/** Borrow the FRONT HMI proxy owned by main. A browsed row is not a
 * playing track. Require the current progress ID, the selected row and
 * the list window to agree, all from one short read cycle.
 */
class Monitor {
    constructor(signals, now, changed, getProxy) {
        this.now = now;
        this.changed = changed;
        this.getProxy = getProxy;
        this.value = this.carplay = null;
        this.stop();
    }
    status() { return this.reason; }
    publish(cp, value, reason) {
        this.reason = reason;
        if (cp === this.carplay && (value === this.value || (value && this.value &&
            value.song === this.value.song && value.artist === this.value.artist))) return;
        this.value = value;
        this.carplay = cp;
        this.changed();
    }
    stop() {
        this.proxy = this.pending = this.current = this.notice = this.menu = null;
        this.need = false;
        this.at = this.next = 0;
        this.publish(null, null, 'Список выключен');
    }
    identity(v) {
        const t = track(v);
        if (t) this.notify(t);
    }
    progress(v) {
        if (v == null || front(v)) this.notify(v && v.hasProgress === true ? track(v) : null);
    }
    notify(t) {
        if (!this.proxy) return;
        const changed = !same(this.notice ? this.notice.track : this.current, t);
        this.notice = { track: t, at: this.now() };
        if (!changed && same(t, this.current)) return;
        this.current = t;
        this.pending = null;
        this.next = 0;
        if (t && t.menu !== this.menu) this.menu = null;
        this.publish(this.menu ? this.carplay : null, null, t ? 'Смена трека' : 'Нет прогресса');
    }
    sync(enabled, needTitle) {
        const p = enabled && this.getProxy();
        if (!p || typeof p.getValue !== 'function') {
            this.stop();
            if (enabled) this.reason = 'Нет связи с HMI';
            return null;
        }
        if (this.proxy !== p) {
            this.stop();
            this.proxy = p;
        }
        const now = this.now();
        if (this.need !== !!needTitle) {
            this.need = !!needTitle;
            this.next = 0;
            this.pending = null;
            this.publish(this.carplay, null, this.need ? 'Поиск трека' : 'Список не нужен');
        }
        if (this.notice && (now < this.notice.at || now - this.notice.at >= FRESH_MS)) this.notice = null;
        if (this.menu !== null && (now < this.at || now - this.at >= FRESH_MS)) {
            this.menu = null;
            this.publish(null, null, 'Нет свежего меню');
        }
        if (this.pending && (now < this.pending.at || now - this.pending.at >= BATCH_MS)) {
            this.pending = null;
            this.publish(null, null, 'HMI не ответил');
        }
        if (!this.pending && now >= this.next) {
            const batch = this.pending = { at: now };
            this.next = now + POLL_MS;
            this.read(p, batch);
        }
        return this.value;
    }
    async read(p, batch) {
        const active = () => this.pending === batch && this.getProxy() === p &&
            this.now() >= batch.at && this.now() - batch.at < BATCH_MS;
        let cp = null;
        try {
            const src = selected(await p.getValue('menu', READ_MS));
            if (!active()) return;
            this.at = batch.at;
            const previous = this.menu;
            this.menu = src && src.menu;
            if (!src || (this.notice && this.notice.track && this.notice.track.menu !== src.menu)) {
                return this.publish(null, null, 'Нет выбранного меню');
            }
            cp = src.kind === 'CARPLAY';
            if (!this.need || music.indexOf(src.kind) < 0) return this.publish(cp, null, 'Список не нужен');
            if (cp !== this.carplay || previous !== this.menu) this.publish(cp, null, 'Поиск трека');
            if (!active()) return;
            const progress = await p.getValue('trackProgress', READ_MS);
            if (!active()) return;
            const t = progress && progress.hasProgress === true && track(progress);
            if (!t || t.menu !== src.menu || (this.notice && !same(t, this.notice.track))) {
                return this.publish(cp, null, 'Нет текущего трека');
            }
            if (!same(t, this.current)) this.publish(cp, null, 'Смена трека');
            this.current = t;
            if (!active()) return;
            const sid = session(await p.getValue('trackSelection', READ_MS), t);
            if (!active()) return;
            if (sid === null) return this.publish(cp, null, 'Выбор не совпал');
            const song = title(await p.getValue('tracks', READ_MS), t, sid);
            if (active()) this.publish(cp, song, song ? 'Трек из списка' : 'Нет трека в списке');
        } catch (e) {
            if (active()) this.publish(cp, null, 'Ошибка чтения HMI');
        } finally {
            if (this.pending === batch) this.pending = null;
        }
    }
}

module.exports = { Monitor };
