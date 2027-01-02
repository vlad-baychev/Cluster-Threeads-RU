// SPDX-License-Identifier: MIT
'use strict';
const assert = require('assert');
const nav = require('../apps/threeads_cluster/nav');
const entry = 'entryButtonSetup', active = 'projectedGuidanceActive';
const flush = () => new Promise(resolve => setImmediate(resolve));

// Use the public start path so the test also checks the option reaches probe().
async function phone(run, legacy) {
    const savedSet = global.setInterval, savedClear = global.clearInterval;
    const timers = new Set(), calls = [], events = [];
    const state = { enabled: true, wanted: true, reply: { [entry]: 15, [active]: true } };
    const source = state.source = {
        available: true, shutdown() {},
        proxy: { getValue(field) { calls.push(field); return Promise.resolve(state.reply[field]); } }
    };
    const signals = {
        watch(iface, inst, handlers) {
            if (!iface.endsWith('.CarPlayManager')) return { available: true, shutdown() {} };
            state.notify = handlers;
            return source;
        }
    };
    let client, now = 0;
    global.setInterval = (fn, ms) => {
        const timer = { fn, ms, next: now + ms, unref() {} };
        timers.add(timer);
        return timer;
    };
    global.clearInterval = timer => timers.delete(timer);
    async function advance(ms) {
        const until = now + ms;
        while (timers.size) {
            const due = Math.min.apply(null, Array.from(timers, t => t.next));
            if (due > until) break;
            now = due;
            timers.forEach(t => { if (t.next === now) { t.next += t.ms; t.fn(); } });
            await flush();
        }
        now = until;
    }
    try {
        const options = {
            wanted: () => state.wanted,
            onField(src, key, value) { if (src === 'carplay') events.push([key, value]); }
        };
        if (!legacy) options.recoverPhone = () => state.enabled;
        client = nav.start({ signals }, null, options);
        await flush();
        await run(state, client, calls, events, advance);
    } finally {
        try { if (client) client.stop(); }
        finally { global.setInterval = savedSet; global.clearInterval = savedClear; }
    }
    assert.strictEqual(timers.size, 0);
}

async function test() {
    for (const initial of [undefined, 0]) {
        await phone(async (s, client, calls, events, advance) => {
            if (initial === 0) {
                s.notify[entry](0);
                s.notify[active](true); // an unconfirmed phone cannot start a route
            }
            assert(!client.routing());
            await advance(6000);
            assert.deepStrictEqual(calls.slice(0, 2), [entry, active]);
            assert.deepStrictEqual(events.slice(-2), [[entry, 15], [active, true]]);
            assert(client.routing());
        });
    }
    console.log('ok F90 recovers missing and disconnected CarPlay startup notifications with the current route');

    await phone(async (s, client, calls, events, advance) => {
        s.enabled = false;
        await advance(12000);
        s.enabled = true; s.wanted = false;
        await advance(12000);
        s.wanted = true; s.source.available = false;
        await advance(12000);
        assert.deepStrictEqual(calls, []);
        s.source.available = true;
        s.reply[active] = false;
        await advance(6000);
        assert(calls.includes(entry) && calls.includes(active));
        assert(!client.routing());
    });
    await phone(async (s, client, calls, events, advance) => {
        s.notify[entry](0);
        await advance(12000);
        assert.deepStrictEqual(calls, []);
        s.notify[entry](15);
        await advance(6000);
        assert.deepStrictEqual(calls, [active]);
        assert(client.routing());
    }, true);
    console.log('ok F90 respects mode, demand and availability, preserving normal polling in other themes');

    await phone(async (s, client, calls, events, advance) => {
        for (const bad of [0, '0', null, true, 'unknown', { value: 15 }]) {
            s.reply[entry] = bad;
            await advance(6000);
            assert(!client.routing() && !calls.includes(active));
        }
        s.reply[entry] = '15';
        await advance(6000);
        assert(client.routing());
    });
    console.log('ok F90 retries after absent or malformed phone snapshots without manufacturing a route');

    for (const key of [entry, active]) {
        for (const cause of ['notify', 'unavailable', 'disabled', 'replaced', 'unwanted', 'stop']) {
            await phone(async (s, client, calls, events, advance) => {
                let finish;
                s.reply[key] = new Promise(resolve => { finish = resolve; });
                await advance(6000);
                assert(calls.includes(key), 'expected pending read of ' + key);
                await advance(6000);
                assert.strictEqual(calls.filter(k => k === key).length, 1, 'overlapping requests');
                if (cause === 'notify') s.notify[key](key === entry ? 0 : false);
                if (cause === 'unavailable') s.source.available = false;
                if (cause === 'disabled') s.enabled = false;
                if (cause === 'replaced') s.enabled = {}; // a different F90 scene is now active
                if (cause === 'unwanted') s.wanted = false;
                if (cause === 'stop') client.stop();
                const count = events.length;
                finish(key === entry ? 15 : true);
                await flush();
                assert.strictEqual(events.length, count, 'late ' + key + ' after ' + cause);
                assert(!client.routing());
                if (key === entry) assert(!calls.includes(active));
            });
        }
    }
    console.log('ok F90 discards stale connection and route replies after notifications, loss, mode switch and stop');
}
test().catch(err => { console.error(err); process.exitCode = 1; });
