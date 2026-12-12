// SPDX-License-Identifier: MIT
// node server/test/test_worker.mjs: the Worker against D1 faked with node:sqlite (Node 22+), with schema.sql.
import assert from 'node:assert';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { handle } from '../worker.js';

const here = new URL('..', import.meta.url);
function d1() {
    const db = new DatabaseSync(':memory:');
    db.exec(fs.readFileSync(new URL('schema.sql', here), 'utf8'));
    const stmt = (q, args) => ({
        bind: (...a) => stmt(q, a),
        first: async () => db.prepare(q).get(...(args || [])) || null,
        all: async () => ({ results: db.prepare(q).all(...(args || [])) }),
        run: async () => db.prepare(q).run(...(args || [])),
    });
    return { raw: db, prepare: (q) => stmt(q), batch: async (list) => { db.exec('BEGIN'); try { for (const s of list) await s.run(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } } };
}
const ID = '0123456789abcdef0123456789abcdef';
const rep = (o) => Object.assign({ schema: 1, id: ID, app: 'threeads_cluster', version: '0.13.0', at: 1000, units: 'metric', car: null, signs: [], incidents: [] }, o);
const send = (env, body, now) => handle(new Request('https://x/v1/report', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }), env, now || 5000);
let n = 0;
const test = async (name, f) => { await f(); n++; };

await test('stores a report: install, car, signs, incidents; the same one twice is kept once', async () => {
    const env = { DB: d1() };
    const signs = [];
    for (let i = 0; i < 25; i++) signs.push({ t: 900 + i, type: 'SPEED_LIMIT', value: 50, sup: null, sup2: null, info: null, side: 'R', x: 30.5, y: 3.2, speed: 48 });
    const r = await send(env, rep({ car: { vin: 'WBA00000000000000', vinFrom: 64, ecus: [{ a: 64, idx: 'x' }, { a: 18 }] }, signs,
        incidents: [{ t: 990, level: 'warn', msg: 'map: lost', log: ['a', 'b'] }] }));
    assert.strictEqual(r.status, 204);
    const db = env.DB.raw;
    const inst = db.prepare('SELECT * FROM installs').get();
    assert.strictEqual(inst.vin, 'WBA00000000000000');
    assert.strictEqual(inst.vin_from, 64);
    assert.deepStrictEqual(JSON.parse(inst.ecus), [{ a: 64, idx: 'x' }, { a: 18, idx: '' }]);
    assert.strictEqual(db.prepare('SELECT COUNT(*) AS n FROM signs').get().n, 25);
    assert.deepStrictEqual(JSON.parse(db.prepare('SELECT log FROM incidents').get().log), ['a', 'b']);
    // the app's own lines are objects { t, l, m } (seen live: stored as "[object Object]" before)
    await send(env, rep({ at: 3000, incidents: [{ t: 2990, level: 'warn', msg: 'x', log: [{ t: 2980, l: 'i', m: 'ccList: first raw {}' }, { t: 2985, l: 'w' }] }] }));
    const logs = db.prepare('SELECT log FROM incidents ORDER BY t').all().map((r) => JSON.parse(r.log));
    assert.deepStrictEqual(logs[logs.length - 1], ['2980 i ccList: first raw {}', '2985 w ']);
    assert.strictEqual((await send(env, rep({ signs }))).status, 200);
    assert.strictEqual(db.prepare('SELECT COUNT(*) AS n FROM signs').get().n, 25);
    // a later report without the car keeps the VIN
    assert.strictEqual((await send(env, rep({ at: 2000 }))).status, 204);
    assert.strictEqual(db.prepare('SELECT vin FROM installs').get().vin, 'WBA00000000000000');
});

await test('refuses what is not a report (the car deletes those): 400 / 422 / 413', async () => {
    const env = { DB: d1() };
    assert.strictEqual((await send(env, '{nope')).status, 400);
    for (const bad of [rep({ schema: 2 }), rep({ app: 'x' }), rep({ id: 'ABC' }), rep({ at: 'x' }), rep({ signs: {} }), [1]]) {
        assert.strictEqual((await send(env, bad)).status, 422, JSON.stringify(bad).slice(0, 60));
    }
    const many = [];
    for (let i = 0; i < 2001; i++) many.push({ type: 'X' });
    assert.strictEqual((await send(env, rep({ signs: many }))).status, 422);
    assert.strictEqual((await send(env, 'x'.repeat((1 << 20) + 1))).status, 413);
});

await test('bad fields are dropped, not stored: a wrong VIN, long texts, non-numbers', async () => {
    const env = { DB: d1() };
    const r = await send(env, rep({ car: { vin: 'not-a-vin', ecus: 'x' }, signs: [{ type: 'T'.repeat(100), value: 'x', x: 'y', side: 'LRupXXXXXX' }, { value: 3 }] }));
    assert.strictEqual(r.status, 204);
    const db = env.DB.raw;
    assert.strictEqual(db.prepare('SELECT vin FROM installs').get().vin, null);
    const s = db.prepare('SELECT * FROM signs').all();
    assert.strictEqual(s.length, 1);
    assert.strictEqual(s[0].type.length, 64);
    assert.strictEqual(s[0].value, null);
    assert.strictEqual(s[0].x, null);
    assert.strictEqual(s[0].side, 'LRupXXXX');
});

await test('too many in a day: 429 (the car keeps it)', async () => {
    const env = { DB: d1() };
    const db = env.DB.raw;
    for (let i = 0; i < 200; i++) db.prepare('INSERT INTO reports VALUES (?, ?, ?, ?, 0, 0)').run(ID, i, 4000, 'v');
    const r = await send(env, rep({ at: 99999 }));
    assert.strictEqual(r.status, 429);
});

await test('stats need the admin token; health and 404', async () => {
    const env = { DB: d1(), ADMIN_TOKEN: 'secret' };
    await send(env, rep({ signs: [{ type: 'SPEED_LIMIT', value: 50 }, { type: 'SPEED_LIMIT', value: 50 }] }));
    assert.strictEqual((await handle(new Request('https://x/v1/stats'), env)).status, 401);
    assert.strictEqual((await handle(new Request('https://x/v1/stats'), { DB: env.DB })).status, 401);
    const s = await (await handle(new Request('https://x/v1/stats', { headers: { authorization: 'Bearer secret' } }), env)).json();
    assert.strictEqual(s.installs, 1);
    assert.deepStrictEqual(s.topSigns[0], { type: 'SPEED_LIMIT', value: 50, sup: null, n: 2 });
    assert.strictEqual(await (await handle(new Request('https://x/v1/health'), env)).text(), 'ok');
    assert.strictEqual((await handle(new Request('https://x/nope'), env)).status, 404);
});

console.log(n + ' tests OK');
