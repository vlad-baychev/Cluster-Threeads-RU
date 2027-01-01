// SPDX-License-Identifier: MIT
'use strict';

const T = require('./turn');
const SOURCE = 'de.bmw.infotainment.entertainment.mediasource.MediaSource';
const PLAYER = 'de.bmw.infotainment.entertainment.mediaplayer.MediaPlayer';
const READ_MS = 1500, REFRESH_MS = 6000, STALE_MS = 15000, MAX_RETRY_MS = 60000;
const FRONT_PLAYER = {}; // selected by HMI, never an opaque MediaSource ID
const code = (v, name, n) => v === name || v === n || v === String(n);

// G05 MediaSource uses opaque source IDs. Only the matching source row can
// identify a MediaPlayer instance. A connected phone may be silent on FM.
function carPlayId(id, rows) {
    if (typeof id !== 'string' || !id.trim() || !Array.isArray(rows)) return null;
    const matches = rows.filter(r => r && r.sourceId === id);
    if (matches.length !== 1 || !code(matches[0].playerType, 'MEDIA_PLAYER', 8)) return null;
    const instance = matches[0].instanceId;
    return instance === 'CarPlayMedia' || instance === '10' ? id : null;
}

// MetadataKey belongs to MediaPlayer. ARTIST is 5 here. The selected member
// of the MetadataValue union must be text, never an item ID or a number.
function metadata(rows) {
    if (!Array.isArray(rows)) return null;
    let song = '', artist = '';
    for (const row of rows) {
        if (!row) continue;
        const title = code(row.key, 'TITLE', 3);
        if (!title && !code(row.key, 'ARTIST', 5)) continue;
        const v = row.value;
        const text = v && typeof v.stringValue === 'string' && v.numeric == null && v.id == null ?
            T.clean(v.stringValue) : '';
        if (title) {
            if (!text || (song && song !== text)) return null;
            song = text;
        } else if (!artist) artist = text;
    }
    if (!song) return null;
    return { song, artist: song === artist ? '' : artist, show: true, title: song, radio: false, freq: '', unit: '' };
}

function close(p) {
    if (p && p.shutdown) Promise.resolve().then(() => p.shutdown()).catch(() => {});
}
function field() {
    return { next: 0, delay: REFRESH_MS };
}
function fresh(f, now) {
    return now >= f.at && now - f.at < STALE_MS ? f.value : null;
}

/** Read the active front CarPlay player. Own one source subscription and
 * open a new player session each time the selected source changes.
 */
class Monitor {
    constructor(signals, now, changed) {
        this.signals = signals;
        this.now = now;
        this.changed = changed;
        this.source = this.player = this.value = null;
    }
    stop() {
        this.drop('player');
        this.drop('source');
        this.value = null;
    }
    drop(kind) {
        const s = this[kind];
        this[kind] = null;
        if (s) close(s.proxy);
    }
    async open(kind, s) {
        const src = kind === 'source';
        const live = () => this[kind] === s && !s.failed;
        try {
            const p = await this.signals.proxy(src ? SOURCE : PLAYER, src ? '1' : 'CarPlayMedia');
            if (!live()) return close(p);
            s.proxy = p;
            await this.signals.onAvailable(p, on => {
                if (!live() || s.available === on) return;
                s.available = on;
                if (!on) {
                    // Replacing each field invalidates all outstanding reads.
                    for (const name of s.names) s[name] = field();
                }
                if (s.ready) this.refresh();
            });
            for (const name of s.names) {
                if (!live()) return;
                await this.signals.on(p, name, data => {
                    if (live() && s.available !== false) this.receive(s, name, data);
                });
            }
            if (!live()) return;
            s.ready = true;
        } catch (e) {
            if (!live()) return;
            s.failed = true;
            s.next = this.now() + s.delay;
            close(s.proxy);
            s.proxy = null;
        }
        this.refresh();
    }
    receive(s, name, data) {
        if (name === 'currentItemMetadata' && s.playerState.value === false) return;
        const f = s[name];
        f.pending = null;
        f.at = this.now();
        f.next = f.at + REFRESH_MS;
        f.delay = REFRESH_MS;
        if (name === 'playerState') {
            f.value = code(data, 'PLAYER_STATE_PLAY', 1) || code(data, 'PLAYER_STATE_PAUSE', 3);
            if (!f.value) s.currentItemMetadata = field();
        } else if (name === 'currentItemMetadata') {
            f.value = metadata(data);
        } else if (name === 'sources') {
            // Keep only the identity fields needed for the join.
            f.value = Array.isArray(data) ? data.map(r => r && ({
                sourceId: r.sourceId, playerType: r.playerType, instanceId: r.instanceId
            })) : null;
        } else f.value = typeof data === 'string' ? data : null;
        if (s.ready) this.refresh();
    }
    async read(kind, s, name, now) {
        const f = s[name];
        if (now < f.next || !s.proxy.getValue) return;
        // A notification supersedes this snapshot. Only the normal panel
        // tick can retry a hung read, with a bounded exponential backoff.
        const token = f.pending = {};
        f.next = now + f.delay;
        f.delay = Math.min(MAX_RETRY_MS, f.delay * 2);
        let value;
        try { value = await s.proxy.getValue(name, READ_MS); } catch (e) { return; }
        if (this[kind] !== s || f !== s[name] || token !== f.pending) return;
        const age = this.now() - now;
        if (age >= 0 && age < READ_MS) this.receive(s, name, value);
    }
    ensure(kind, id, now) {
        let s = this[kind];
        if (!s || (s.failed && now >= s.next)) {
            const names = kind === 'source' ? ['activeSourceId', 'sources'] : ['playerState', 'currentItemMetadata'];
            s = this[kind] = { id, names, delay: s ? Math.min(MAX_RETRY_MS, s.delay * 2) : 3000 };
            for (const name of names) s[name] = field();
            this.open(kind, s);
        }
        if (!s.ready || s.available === false) return null;
        for (const name of s.names) {
            if (name !== 'currentItemMetadata' || fresh(s.playerState, now)) this.read(kind, s, name, now);
        }
        return s;
    }
    // A selected HMI CarPlay entry is an independent source signal. Never
    // use it against an explicit different or ambiguous MediaSource row.
    resolve(id, rows) {
        if (this.front === false) return null;
        const matching = carPlayId(id, rows);
        if (matching || this.front !== true) return matching;
        if (id && Array.isArray(rows) && rows.some(r => r && r.sourceId === id)) return null;
        return FRONT_PLAYER;
    }
    refresh() {
        const now = this.now(), src = this.ensure('source', null, now);
        const id = this.resolve(src && fresh(src.activeSourceId, now), src && fresh(src.sources, now));
        if (this.player && this.player.id !== id) this.drop('player');
        const p = id && this.ensure('player', id, now);
        const next = p && fresh(p.playerState, now) ? fresh(p.currentItemMetadata, now) : null;
        const prev = this.value;
        if (prev === next || (prev && next && prev.song === next.song && prev.artist === next.artist)) return;
        this.value = next;
        this.changed();
    }
    sync(enabled, front) {
        this.front = front;
        if (enabled) this.refresh();
        else this.stop();
        return this.value;
    }
}

module.exports = { Monitor };
