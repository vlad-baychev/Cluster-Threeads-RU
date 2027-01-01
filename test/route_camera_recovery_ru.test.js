'use strict';
const assert = require('assert');
const Camera = require('../apps/threeads_cluster/route_camera');
const Nav = require('../apps/threeads_cluster/nav');

const point = (distance, unit) => ({ speedCamera: { unreliable: false, formattedDistance: { distance, unit } } });
const stock = events => ({ GuidanceEventListError: 0, viewContent: [{ eventsInView: events }] });
const dual = events => ({ GuidanceEventListError: 0, viewContent: [{ eventsInView: [] }, { eventsInView: events }] });
const tap = (c, t, reply) => {
    const requested = c.request(t);
    c.receive(reply, t + 5, t);
    return requested;
};

const a = Camera.create(() => true, () => 1, Nav.STALE_MS);
let stamp = 0;
for (const [text, unit, expected] of [['1\u202f200 м', 4, 1200], ['450\u00a0м','METER',450],
    ['500 m',4,500], ['0,5 км','KM',500], ['1.2\u2009km',1,1200]]) {
    stamp += 50;
    assert(tap(a, stamp, dual([point(text,unit)])));
    assert.strictEqual(a.current(stamp + 5).metres, expected);
}
for (const [text,unit] of [['1 м',1], ['2 км',4], ['500m',4], ['500 м далее',4], ['5 00 м',4],
    ['1.2 м',4], ['2,001 км',1], ['1 м',5], ['½ км',1]]) {
    stamp += 50;
    tap(a, stamp, dual([point(text,unit)]));
    assert.strictEqual(a.current(stamp + 5), null);
}
assert(a.status(stamp + 5).includes('нет дистанции'));
console.log('ok localized camera metres and kilometres require an agreeing declared unit and valid range');

const b = Camera.create(() => true, () => 1, Nav.STALE_MS);
let t = 5000;
for (const gap of [5000,10000,20000,40000,60000,60000]) {
    assert(tap(b, t, null));
    assert(b.stats().fallback && b.status(t+5).includes('нет ответа'));
    t += gap + 5;
    assert(!tap(b, t - 100, stock([point('300 м',4)])));
    assert.strictEqual(b.current(t-95).metres, 300);
    assert(b.stats().fallback);
}
assert(tap(b,t,dual([point('200 м',4)])));
assert(!b.stats().fallback && b.status(t+5).includes('получено'));
assert.strictEqual(b.stats().errors,6);
assert(tap(b,t+50,stock([point('100 м',4)])));
assert.strictEqual(b.current(t+55).metres,100);
assert(!tap(b,t+80,stock([])));
assert.strictEqual(b.current(t+85),null);
assert(b.status(t+85).includes('нет второго списка'));
assert(tap(b,t+5055,{GuidanceEventListError: 'INVALID_VIEW_PARAMS',viewContent:dual([point('98',4)]).viewContent}));
assert.strictEqual(b.current(t+5060),null);
assert(b.status(t+5060).includes('отказ'));
console.log('ok bounded camera backoff still reads stock typed cameras and resets on dual recovery');

let generation = 1;
const c = Camera.create(() => true, () => generation, Nav.STALE_MS);
c.request(100);
c.cluster([point('210 м',4)],110);
c.receive(dual([point('700 м',4)]),120,100);
assert.strictEqual(c.current(125).metres,210);
c.request(130);
c.cluster([],140);
c.receive(dual([point('300 м',4)]),150,130);
assert.strictEqual(c.current(150),null);
c.cluster([point('600 м',4)],160);
assert.strictEqual(c.current(3160),null);
assert(c.status(3160).includes('устарели'));
c.request(3200);
generation++;
c.receive(stock([point('80 м',4)]),3250,3200);
assert.strictEqual(c.current(3250),null);
c.cluster([point('230 м',4)],3300);
tap(c,3350,dual([]));
assert.strictEqual(c.current(3360),null);
assert(c.status(3360).includes('нет событий'));
console.log('ok explicit cluster clears beat older replies, dedicated clears win and stale generations cannot restore a card');

const client = Nav.start({}, null, { cameras: () => true });
const ic = 'IC.RB.Main', send = viewsContent => client.tap('cluster','viewsChanged',{content:{viewsContent}});
const slot = {eventsInView:[{intersection:{direction:'RIGHT',formattedDistance:{distance:'130',unit:4}}},
    {maneuver:point('0,5 км',1)}]};
client.tap('carplay','projectedGuidanceActive',true);
send({[ic]:slot});
assert.strictEqual(client.camera(), null);
assert(client.cameraStatus().includes('маршрут не подтверждён'));
client.tap('guidance','guidingProvider',1);
send({other:slot});
assert.strictEqual(client.camera(),null);
for (const v of [{[ic]:slot},new Map([[ic,slot]]),[[ic,slot]],[{key:ic,value:slot}]]) {
    send(v);
    assert.strictEqual(client.camera().metres,500);
    assert.strictEqual(client.view('route').show.dist,'130');
    send({other:{eventsInView:[]}});
    assert.strictEqual(client.camera().metres,500);
    send({[ic]:{eventsInView:[]}});
    assert.strictEqual(client.camera(),null);
}
send({[ic]:slot});
client.tap('cluster','available',false);
assert.strictEqual(client.camera(),null);
send({[ic]:slot});
assert.strictEqual(client.camera(),null);
client.tap('cluster','available',true);
send({[ic]:slot});
assert.strictEqual(client.camera().metres,500);
client.tap('carplay','projectedGuidanceActive',false);
assert.strictEqual(client.camera(),null);
client.stop();
console.log('ok IC.RB.Main live camera notifications coexist with the turn and stop on loss or route cancellation');
