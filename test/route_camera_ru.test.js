'use strict';
const assert = require('assert');
const Nav = require('../apps/threeads_cluster/nav');
const Camera = require('../apps/threeads_cluster/route_camera');
const point = (distance, unit) => ({ speedCamera: { unreliable: false, formattedDistance: { distance, unit } } });
const section = (inside) => ({ speedSectionCamera: { unreliable: false, isInsideEvent: inside,
    formattedDistance: { distance: '0,7', unit: 1 }, averageSpeed: 85 } });
const turn = { intersection: { direction: 'RIGHT', formattedDistance: { distance: '300', unit: 4 } } };
const normal = () => ({ GuidanceEventListError: 'NO_ERROR', viewContent: [{ eventsInView: [turn] }] });
function reply(...events) {
    const r = normal();
    r.viewContent.push({ eventsInView: events });
    return r;
}

let gen = 1, now = 10;
const c = Camera.create(() => true, () => gen, Nav.STALE_MS);
function read(...events) {
    assert.ok(c.request(++now));
    c.receive(reply(...events), now);
    return c.current(now);
}
assert.deepStrictEqual(read(point('2', 'KM')), { kind: 'point', metres: 2000 });
assert.deepStrictEqual(read(point('1', 'METER')), { kind: 'point', metres: 1 });
assert.deepStrictEqual(read(point('1.2', 'KM'), section(false)), { kind: 'section', metres: 700 });
assert.deepStrictEqual(read(turn, section(false), { maneuver: point('450', 4) }), { kind: 'point', metres: 450 });
assert.deepStrictEqual(read(section(true)), { kind: 'inside', metres: null });
assert.strictEqual(read(), null);
console.log('ok camera and section distances are independent of turns, including 1 m and 2 km');

for (const v of [null, turn, point('0', 4), point('-50', 4), point('2001', 4), point('2,001', 1),
    point('19m', 4), point('3e2', 4), point('40', 'FEET'), point('38', 0), point(300, 4),
    section(null), Object.assign({}, turn, point('30', 4)), { speedCamera: { unreliable: false,
        distanceToDestination: 420, formattedDistance: { rawDistance: 300, unit: 4 } } }]) {
    assert.strictEqual(read(v), null);
}
for (const flag of [true, undefined, 0]) {
    const p = point('50', 4);
    p.speedCamera.unreliable = flag;
    assert.strictEqual(read(p), null);
}
console.log('ok invalid units, ambiguous unions, raw distances and unreliable camera events are hidden');

read(point('120', 4));
assert.ok(c.current(now + 2999));
assert.strictEqual(c.current(now + 3000), null);
read(point('150', 4));
assert.strictEqual(c.current(now - 1), null);
c.request(++now);
gen++;
c.receive(reply(section(true)), ++now);
assert.strictEqual(c.current(now), null);
c.request(++now);
c.receive(reply(section(true)), now + 3000);
assert.strictEqual(c.current(now + 3000), null);
console.log('ok camera expiry starts at request time and rejects late replies and changed routes');

async function integration() {
    const saveInterval = global.setInterval, saveClear = global.clearInterval;
    const handlers = {}, calls = [], timers = new Set();
    const flush = () => new Promise((resolve) => setImmediate(resolve));
    let enabled = false, response = normal(), client;
    global.setInterval = (fn, ms) => { const timer = { fn, ms }; timers.add(timer); return timer; };
    global.clearInterval = (timer) => timers.delete(timer);
    const signals = {
        watch(iface, inst, h) {
            handlers[iface.split('.').pop()] = h;
            return { available: true, shutdown() {} };
        },
        proxy: () => Promise.resolve({}),
        call(p, method, params) {
            assert.strictEqual(method, 'queryContent');
            calls.push(params.viewConfigs);
            return response instanceof Error ? Promise.reject(response) : response;
        },
    };
    try {
        client = Nav.start({ signals }, null, { cameras: () => enabled });
        await flush();
        const tick = async (value) => {
            const before = calls.length;
            response = value;
            timers.forEach((t) => { if (t.ms === 1000) t.fn(); });
            await flush();
            assert.strictEqual(calls.length, before + 1);
            return calls[before];
        };
        const cp = handlers.CarPlayManager.projectedGuidanceActive, aa = handlers.AndroidAutoProjectedManager.projectedGuidanceActive;
        cp(true);
        const stock = await tick(normal());
        assert.strictEqual(stock.length, 1);
        enabled = true;
        assert.deepStrictEqual(await tick(normal()), stock); // no provider confirmation
        handlers.Guidance.guidingProvider(1);
        const dual = await tick(reply(point('1,6', 'KM')));
        assert.strictEqual(dual.length, 2);
        assert.deepStrictEqual(dual[0], stock[0]);
        assert.deepStrictEqual(dual[1].viewport.includedTypes, ['INCLUDE_SPEED_CAMERA']);
        assert.strictEqual(client.view('route').show.dist, '300');
        assert.deepStrictEqual(client.camera(), { kind: 'point', metres: 1600 });
        assert.deepStrictEqual(client.cameraStats(), { requests: 1, replies: 1, populated: 1, points: 1, sections: 0, errors: 0, fallback: false });
        client.cameraStats().points = 99;
        assert.strictEqual(client.cameraStats().points, 1);
        enabled = false;
        assert.strictEqual(client.camera(), null);
        assert.deepStrictEqual(await tick(normal()), stock);
        console.log('ok a confirmed CarPlay route adds one camera view to the same call and preserves turn slots');

        enabled = true;
        await tick(reply(section(false)));
        assert.strictEqual(client.cameraStats().sections, 1);
        aa(true);
        assert.strictEqual(client.camera(), null);
        assert.deepStrictEqual(await tick(normal()), stock);
        aa(false);
        let finish;
        await tick(new Promise((resolve) => { finish = resolve; }));
        cp(false);
        cp(true);
        finish(reply(point('90', 4)));
        await flush();
        assert.strictEqual(client.camera(), null);
        assert.strictEqual(client.cameraStats().points, 1);
        console.log('ok a second phone and an in-flight CarPlay route restart clear old camera data');

        for (const bad of [normal(), { GuidanceEventListError: 'INVALID_VIEW_PARAMS' }, new Error('unavailable')]) {
            assert.deepStrictEqual(await tick(bad), dual);
            assert.strictEqual(client.cameraStats().fallback, true);
            assert.strictEqual(client.camera(), null);
            assert.deepStrictEqual(await tick(normal()), stock);
            assert.strictEqual(client.view('route').show.dist, '300');
            cp(false);
            cp(true);
        }
        assert.strictEqual(client.cameraStats().errors, 3);
        assert.deepStrictEqual(await tick(reply(section(true))), dual);
        assert.strictEqual(client.camera().kind, 'inside');
        client.stop();
        assert.strictEqual(client.camera(), null);
        assert.strictEqual(timers.size, 0);
        console.log('ok unsupported camera views restore the stock query until the next route and stop cleans up');
    } finally {
        if (client) client.stop();
        global.setInterval = saveInterval;
        global.clearInterval = saveClear;
    }
}
integration().catch((err) => { console.error(err); process.exitCode = 1; });
