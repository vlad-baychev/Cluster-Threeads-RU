'use strict';
// node test/map_edges_ru.test.js
const assert = require('assert');
const { ClusterRender } = require('../apps/threeads_cluster/cluster_render_client');
const { Canvas } = require('../apps/threeads_cluster/art');
const { drawMap } = require('../apps/threeads_cluster/preview');

// Exercise the real protocol reader and writer without a socket to the head unit.
const client = new ClusterRender('map_edges_test');
const wire = [];
client.sock = {
    write(msg) {
        assert.strictEqual(msg.readUInt32LE(0), msg.length - 4);
        assert.strictEqual(msg[4], 0x4a);
        wire.push(JSON.parse(msg.slice(5).toString()));
        return true;
    },
    destroy() {}
};
function hello(flags) {
    client.ready = false;
    client.connected = true;
    const body = Buffer.from(JSON.stringify(Object.assign({ ev: 'hello', backend: 'id7' }, flags)));
    const packet = Buffer.alloc(body.length + 5);
    packet.writeUInt32LE(body.length + 1, 0);
    packet[4] = 0x4a;
    body.copy(packet, 5);
    client._data(packet);
}
const host = { target: 'map', x: 4, y: 8, w: 64, h: 32, src_x: 2, src_y: 4, src_w: 64, src_h: 32 };
const edges = { edge_top: 8, edge_bottom: 10, edge_fade: 4, edge_dim: 10, edge_blur: 2 };
const opts = Object.assign({}, host, edges);
function expectHost(geometry, extra) {
    assert.deepStrictEqual(wire.splice(0), [Object.assign({ op: 'host', into: 'panel', shown: 1 }, geometry, extra)]);
}
client.host('panel', opts);
hello({ host_edge: 1 });
assert.deepStrictEqual(wire, []);
hello({ host_layers: 1 });
expectHost(host);
const moved = Object.assign({}, host, { x: 16 });
client.host('panel', Object.assign({}, moved, edges));
expectHost(moved);
hello({ host_layers: 1, host_edge: 1 });
expectHost(moved, edges);
console.log('ok layer hosts: no unsupported edge fields on replay or movement, retained for a newer service');

client.host('panel', opts);
expectHost(host, edges);
hello({ host_layers: 1, host_edge: 0 });
expectHost(host);
hello({ host_layers: 1, host_edge: 1 });
expectHost(host, edges);
client.host('panel', host);
expectHost(host);
hello({ host_layers: 1, host_edge: 1 });
expectHost(host);
client.close();
console.log('ok layer hosts: reconnect renegotiates edges, removing them persists');

const pixel = (cv, x, y) => Array.from(cv.d.slice(4 * (y * cv.w + x), 4 * (y * cv.w + x + 1)));
const rgb = (r, g, b) => [r, g, b, 255];
const bg = rgb(16, 8, 4), black = rgb(0, 0, 0);
const map = new Canvas(72, 42);
map.clear(black);
map.fillRect(2, 6, 64, 1, rgb(200, 80, 40));
map.fillRect(2, 33, 64, 1, rgb(80, 160, 240));
function render(o) {
    const cv = new Canvas(72, 52);
    cv.clear(bg);
    drawMap(cv, map, { opts: o });
    return cv;
}
const plain = render(host);
assert.deepStrictEqual(pixel(plain, 8, 7), bg);
assert.deepStrictEqual(pixel(plain, 8, 40), bg);
assert.deepStrictEqual(pixel(plain, 8, 10), rgb(200, 80, 40));
const projected = render(Object.assign({}, host, { edge_top: 16, edge_bottom: 6 }));
assert.deepStrictEqual(pixel(projected, 4, 0), rgb(200, 80, 40));
assert.deepStrictEqual(pixel(projected, 67, 45), rgb(80, 160, 240));
assert.deepStrictEqual(pixel(projected, 4, 46), bg);
assert.deepStrictEqual(pixel(projected, 3, 7), bg);
assert.deepStrictEqual(pixel(projected, 68, 40), bg);
assert.deepStrictEqual(pixel(projected, 4, 8), black);
assert.deepStrictEqual(pixel(render(Object.assign({}, opts, { shown: false })), 8, 10), bg);
console.log('ok preview: extensions use the cropped image, respect boundaries and follow visibility');

const faded = render(opts);
assert.deepStrictEqual(pixel(faded, 20, 0), rgb(50, 20, 10));
assert.deepStrictEqual(pixel(faded, 20, 7), rgb(190, 76, 38));
assert.deepStrictEqual(pixel(faded, 20, 49), rgb(20, 40, 60));
assert.ok(pixel(faded, 20, 8)[0] > pixel(faded, 20, 9)[0]);
assert.ok(pixel(faded, 20, 39)[2] > pixel(faded, 20, 38)[2]);
assert.deepStrictEqual(pixel(faded, 20, 12), black);
assert.deepStrictEqual(pixel(faded, 20, 35), black);
console.log('ok preview: edges fade inside the rectangle and darken outside down to one quarter');

map.clear(black);
map.fillRect(24, 6, 1, 1, rgb(255, 0, 0));
const blurred = render(Object.assign({}, host, { edge_top: 4, edge_blur: 2, edge_fade: 2 }));
assert.deepStrictEqual(pixel(blurred, 26, 10), rgb(255, 0, 0));
assert.deepStrictEqual(pixel(blurred, 26, 40), bg);
assert.deepStrictEqual(pixel(blurred, 25, 7), pixel(blurred, 27, 7));
const red = (x) => pixel(blurred, x, 7)[0];
assert.ok(red(26) < 255 && red(26) > red(25) && red(25) > red(24) && red(24) > 0);
console.log('ok preview: horizontal blur and one-sided extension leave the map centre and opposite side intact');
