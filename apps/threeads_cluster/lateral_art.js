'use strict';

let graphics;
try { graphics = require('./kit/canvas'); } catch (e) { graphics = require('../../kit/runtime/canvas'); }

// B8. One image above the speed limit, independent of the alert and navigation layers.
const box = { x: 1396, y: 64, w: 244, h: 76 };
const ink = { green: '#6feca1', grey: '#aeb8c7', amber: '#ffbf40', red: '#ff4946', white: '#e3edfa', bright: '#ffffff' };
function boundary(c, x, side, lane, alert) {
    if (!lane) return;
    const tone = alert && lane.tone === 'green' ? 'grey' : lane.tone;
    const width = tone === 'bright' ? 4.5 : 3.2;
    const segment = (a, b) => c.line(x + side * (35 + 14 * a), 13 + a * 50,
        x + side * (35 + 14 * b), 13 + b * 50, width, ink[tone]);
    if (lane.dashed) { segment(0, 0.18); segment(0.39, 0.57); segment(0.78, 1); }
    else segment(0, 1);
}
function wheel(c, x, color) {
    c.arc(x,38,22,25.8,0,360,color);
    c.arc(x,38,21.5,23,68,108,color);
    c.arc(x,38,21.5,23,252,292,color);
    c.stroke([[x-22,34],[x-10,35],[x-5,41],[x-3,60]],3.1,color);
    c.stroke([[x+22,34],[x+10,35],[x+5,41],[x+3,60]],3.1,color);
    c.roundRect(x-9,32,18,14,5,color);
    c.circle(x,39,3,'#13242a');
}

/** Blink by pulsing the rim. A warning and a hands-on request stay readable throughout. */
function pixels(v, ru, pulse) {
    const c = new graphics.ScaledCanvas(box.w, box.h, 2);
    c.clear([0, 0, 0, 0]);
    const ask = v.hands, x = ask ? 57 : 122;
    const alert = ask || v.wheel === 'amber' || v.wheel === 'red';
    if (ask) c.card(0,0,244,76,10,[[0,[20,31,43,242]],[1,[5,10,15,243]]]);
    else c.rampRect(54,0,136,76,6,[[5,10,15,0],[5,10,15,153],[5,10,15,190],[5,10,15,153],[5,10,15,0]]);
    if (pulse) c.arc(x,38,28,30.5,0,360,ink[v.wheel]);
    boundary(c, x, -1, v.left, alert);
    boundary(c, x, 1, v.right, alert);
    if (v.wheel) wheel(c, x, ink[v.wheel]);
    if (ask) {
        const opts = { literal: true, font: 'bold', align: 'center' };
        c.text(ru ? 'Руки на' : 'Hands on', 174, 33, 25, '#ffffff', opts);
        c.text(ru ? 'руль' : 'wheel', 174, 58, 25, '#ffffff', opts);
    }
    const d = c.canvas.d;
    return Buffer.from(d.buffer, d.byteOffset, d.length);
}
module.exports = { box, pixels };
