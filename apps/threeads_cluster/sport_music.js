// SPDX-License-Identifier: MIT
'use strict';
const Media = require('./media');
const Classic = require('./classic');
const T = require('./turn');

const LEFT = 76, WIDTH = 478, HEIGHT = 41;
const BASE = 664, ABOVE = 624;

function position(th) {
    if (th.quarantine || (th.bcState && th.bcState.mode === 3)) return null;
    const warning = th.warnIn;
    if (th.id8) return warning ? null : th.scene.track.y;
    if (!warning) return BASE;
    // The persistent, dim yellow row starts at y=666. Never put music over a
    // side warning, an open-door message or a fresh/urgent Check Control alert.
    if (warning.level !== 'yellow' || warning.fresh !== false || warning.door || th.coKeys.side) return null;
    return ABOVE;
}

function bitmap(th, text) {
    const canvas = new th.art.Canvas(WIDTH, HEIGHT);
    const opts = { literal:true, align:'left', font:'label' };
    const line = T.fit(text, WIDTH - 6, s => canvas.textWidth(s, 29, opts));
    canvas.clear([0,0,0,0]);
    canvas.text(line, 1, 31, 29, '#dbe3f2', opts);
    const d = canvas.d;
    return th.cr.pixels(th.refs.track, null, Buffer.from(d.buffer, d.byteOffset, d.length));
}

function render(th) {
    const m = Media.displayText(th.classicTrack), y = position(th);
    if (!m.show || y === null) { th._hideTrack(); return; }
    if (!th._panelRequest('track', true)) {
        // Keep the rejection reason for recover() even when there is no text support.
        if (th.trackShown) {
            th.cr.set(th.refs.track, { visible:false });
            th.trackShown = '';
        }
        return;
    }
    const label = T.clean([m.song, m.artist].filter(Boolean).join('  ·  '));
    const text = th.trackBitmap ? label : T.fit(label, WIDTH - 6, v => th.fonts.small.width(v, 29));
    if (!text) { th._hideTrack(); return; }
    if (text === th.trackShown && y === th.trackY) return;
    if (text !== th.trackShown) {
        const sent = th.trackBitmap ? bitmap(th, text) : th.cr.setText(th.refs.track, text);
        if (!sent) { th._panelEvent(th.refs.track, 'error'); return; }
    }
    th.cr.set(th.refs.track, { visible:true, y });
    th.trackShown = text;
    th.trackY = y;
}

// Run from the application's live tick, outside the renderer event handler.
// Replace a rejected text layer once per connection, without another slot.
// No retries while suspended, quarantined or waiting for the renderer.
function recover(th) {
    if (!th.cr.ready || th.trackBitmap || position(th) === null || !Media.displayText(th.classicTrack).show) return;
    const state = th.panelState.track;
    if (state !== 'refused' && state !== 'noText') return;
    th._hideTrack();
    if (th.refs.track) th.cr.drop(th.refs.track);
    th.trackBitmap = true;
    const box = th.id8 ? th.scene.track : {x:LEFT,y:BASE};
    th.refs.track = th.cr.image({target:'panel',klass:'overlay',z:3,x:box.x,y:box.y,w:WIDTH,h:HEIGHT,
        iw:WIDTH,ih:HEIGHT,visible:false});
    th.panelState.track = th.refs.track ? 'none' : 'refused';
    render(th);
}

function reset(th) {
    if (!th.trackBitmap) return;
    if (th.refs.track) th.cr.drop(th.refs.track);
    th.trackBitmap = false;
    th.refs.track = th.id8 ? th.scene.trackLayer(th) : Classic.trackLayer(th);
}

module.exports = { render, recover, reset };
