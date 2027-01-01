'use strict';
const assert = require('assert');
const { CameraIndex, event, choose } = require('../apps/threeads_cluster/speedcam');

// Synthetic points cross both sides of tile boundaries. No journey fixture.
function build(points) {
    const rows = new Map();
    for (const c of points) {
        const y = Math.round(c.lat*1e7), x = Math.round(c.lon*1e7);
        const key = (Math.floor(y/500000) + 1800)*7201 + Math.floor(x/500000) + 3600;
        if (!rows.has(key)) rows.set(key, []);
        rows.get(key).push({ y, x, c });
    }
    const b = Buffer.alloc(20 + 8*rows.size + 12*points.length);
    b.write('TSCAM01');
    b.writeUInt32LE(20261231, 8);
    b.writeUInt32LE(rows.size, 12);
    b.writeUInt32LE(points.length, 16);
    let pos = 20, i = 0;
    Array.from(rows.keys()).sort((a,d) => a-d).forEach(key => {
        b.writeUInt32LE(key, pos); b.writeUInt32LE(i, pos + 4); pos += 8;
        for (const { y, x, c } of rows.get(key)) {
            const p = 20 + 8*rows.size + 12*i++;
            b.writeInt32LE(y, p); b.writeInt32LE(x, p + 4);
            b.writeUInt16LE(c.course*100, p + 8);
            b[p + 10] = (c.dir << 4) + c.kind;
            b[p + 11] = c.limit;
        }
    });
    return new CameraIndex(b);
}
const fix = { lat: 54.999, lon: 36.99995, speed: 56, heading: 0 };
const n = (m, o) => Object.assign({ lat: fix.lat + m/111195, lon: fix.lon, dir: 1, kind: 1, limit: 60, course: 0 }, o);
const north = build([n(-20), n(20,{course:180}), n(50,{course:89}), n(150,{lon:37.001}),
    n(200,{dir:3}), n(460), n(325,{course:358,lon:37.00003})]);
const point = north.nearest(fix);
assert.deepStrictEqual(event(point, 70), { source:'speedcam', type:'speed', kind:'point', metres:325, limit:60, over:true });
assert(!event(point,60).over);
assert.strictEqual(north.nearest(Object.assign({},fix,{heading:180})),null);
assert.strictEqual(north.nearest(Object.assign({},fix,{heading:NaN})),null);
assert.strictEqual(north.nearest(Object.assign({},fix,{speed:0})),null);
assert.strictEqual(north.nearest(Object.assign({},fix,{lat:55.004})),null);
assert.strictEqual(build([n(410,{course:180,dir:2})]).nearest(fix).metres,410);
console.log('ok SpeedCAM tile boundaries, nearest aligned point, rear, crossing, side street, wrong heading and two-way cameras');
const far = build([n(625)]);
assert.strictEqual(far.nearest(fix), null);
const fast = Object.assign({},fix,{speed:90});
const detected = far.nearest(fast);
assert.strictEqual(detected.metres,625);
assert.strictEqual(far.nearest(fix,detected).metres,625);
assert.strictEqual(build([n(705)]).nearest(fast), null);
const section = event(build([n(1420,{kind:4,limit:80})]).nearest(fast), 95);
assert.strictEqual(section.kind,'section');
assert(!section.over);
assert.strictEqual(build([n(1510,{kind:4})]).nearest(fast), null);
const stop = event(build([n(499,{kind:2,limit:0})]).nearest(fix),90);
assert.strictEqual(stop.type,'stop');
assert.strictEqual(stop.limit,null);
assert(!stop.over);
console.log('ok SpeedCAM approach ranges, braking, section point without average and missing limits');
const route = {kind:'point',metres:250}, inside = {kind:'inside',metres:null};
assert.strictEqual(choose(route,stop),route);
assert.strictEqual(choose(inside,stop),inside);
assert.strictEqual(choose(null,stop),stop);
assert.strictEqual(choose(section,stop),stop);
assert.strictEqual(choose(route,null),route);
assert.throws(() => new CameraIndex(Buffer.alloc(20)));
assert.throws(() => new CameraIndex(north.data.slice(0,-1)));
console.log('ok no cross-source limit transfer, active CarPlay section wins, malformed index refused');
