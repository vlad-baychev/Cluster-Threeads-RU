'use strict';
// node test/stripes_ru.test.js
const assert = require('assert');
const L = require('../apps/threeads_cluster/layout');
const S = require('../apps/threeads_cluster/shaders');

const v = L.B8, m = v.map, gear = v.free;
const k = L.slantU(v), width = k[2] * Math.sqrt(1 + k[1] * k[1]);
const colors = [[0.043, 0.059, 0.082], [0.16, 0.62, 0.86], [0.14, 0.22, 0.56], [0.89, 0.15, 0.11], [0, 0, 0]];
const uniforms = {
    u_size: [L.PANEL.w, L.PANEL.h], u_slant: k,
    u_rect: [m.x, m.y, m.w, m.h], u_shape: [m.r, m.vig, L.stripY(v), 0],
    u_hole2: [gear.x, gear.y, gear.w, gear.h], u_opt: [0, 0, 0, L.MAP_RIGHT]
};
const shade = S.js.bg(uniforms);
const open = S.js.bg(Object.assign({}, uniforms, { u_shape: [m.r, m.vig, L.stripY(v), 1] }));
const boundary = (n, y) => L.slantX(v, y) - (3 - n) * width;
// Independent reference: slice a 1x1 pixel horizontally and sum the length on the right of the edge.
function reference(n, x, y) {
    let sum = 0;
    for (let j = 0; j < 256; j++) {
        const edge = boundary(n, y - 0.5 + (j + 0.5) / 256);
        sum += Math.max(0, Math.min(1, x + 0.5 - edge));
    }
    return sum / 256;
}

for (let n = 0; n < 4; n++) {
    let mixed = 0;
    for (let y = 8.5; y < gear.y - 1; y++) {
        const x0 = Math.floor(boundary(n, y)) + 0.5;
        for (let x = x0 - 1; x <= x0 + 1; x++) {
            const fraction = reference(n, x, y);
            const sample = shade(x, y);
            for (let c = 0; c < 3; c++) {
                const expected = colors[n][c] * (1 - fraction) + colors[n + 1][c] * fraction;
                assert.ok(Math.abs(sample[c] - expected) < 0.5 / 255, 'edge ' + n + ' at ' + x + ',' + y);
            }
            assert.strictEqual(sample[3], 1, 'closed map stays opaque');
            if (fraction > 0.05 && fraction < 0.95) mixed++;
            if (n > 0) assert.strictEqual(open(x, y)[3], 1, 'no holes between stripes or at the black edge');
        }
    }
    assert.ok(mixed > 0, 'edge has partial pixel coverage');
}
assert.strictEqual(shade(gear.x + 10, gear.y + 10)[3], 0, 'BMW mode and gear remain visible');
assert.strictEqual(open(600, 360)[3], 0, 'map remains visible');
console.log('ok  B8 stripes: all four edges match subpixel coverage, opaque joins, clear gear cutout');
