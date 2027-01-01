// SPDX-License-Identifier: MIT
'use strict';
const assert = require('assert');
const { BmwLimit, STALE_MS } = require('../apps/threeads_cluster/bmw_limit');
const { Cockpit } = require('../apps/threeads_cluster/cockpit');
const Lateral = require('../apps/threeads_cluster/lateral');
const next = () => new Promise(resolve => setImmediate(resolve));
const event = {
    ldmIconId: 'SLD', ldmIconState: 'ACTIVE',
    ldmSetSpeed: { ldmSetSpeedValue: 90, ldmSetSpeedColour: 'ACTIVE_GREEN' },
    assistData: { ldmAssistUnit: 'KMH' }, speed: { unitFirstSpeed: 'KMH' },
    trafficJamAssist: { steeringWheel: 'ACTIVE_GREEN', handsOn: 'ANIMATION_OFF',
        laneMarkingLeft: 'ACTIVE_LINE_GREEN', laneMarkingRight: 'ACTIVE_LINE_GREEN' }
};

async function displayLink(initial) {
    let now = 100, current, wheel;
    const nowMs = () => now;
    const proxy = {};
    const signals = {
        proxy: async name => {
            if (!name.endsWith('.DisplayDataServer2')) throw Error('unavailable optional signal');
            return proxy;
        },
        onAvailable(p, callback) { p.available = callback; },
        on(p, name, callback) {
            p.notify = callback;
            if (initial) callback(event);
        }
    };
    const cockpit = new Cockpit(signals, nowMs);
    const lateral = new Lateral.Monitor(signals, nowMs);
    cockpit.enable('panel', true);
    function refresh() {
        display.sync('sli');
        const shared = display.displaySnapshot();
        wheel = lateral.sync('display', shared);
        current = cockpit.view(shared.connected, 'whole', wheel);
    }
    const display = new BmwLimit(signals, nowMs, refresh, data => {
        cockpit.read(data);
        return Lateral.display(data);
    });
    refresh();
    await next();
    if (!initial) {
        assert.strictEqual(display.displaySnapshot().connected, false);
        proxy.notify(event);
    }
    assert.strictEqual(current.mode, 'LIM');
    assert.strictEqual(current.speed, 90);
    assert.strictEqual(wheel.wheel, 'green');
    assert.strictEqual(wheel.left.tone, 'green');
    now += STALE_MS;
    refresh();
    assert.strictEqual(display.displaySnapshot().connected, false);
    assert(!current.mode && !wheel);
    proxy.notify(event);
    assert(current.mode && wheel);
    proxy.available(false);
    proxy.notify(event);
    refresh();
    assert(!current.mode && !wheel);
    proxy.available(true);
    assert(!current.mode && !wheel);
    proxy.notify(event);
    assert(current.mode && wheel);
    display.stop();
    cockpit.stop();
    lateral.stop();
    console.log('ok ' + (initial ? 'initial' : 'fresh') + ' BMW display packet enables LIM, wheel and lanes without availability, explicit loss wins');
}

async function recover(mode) {
    let now = 0;
    const proxies = [];
    const signals = {
        proxy() {
            const p = { closed: 0, shutdown() { this.closed++; } };
            proxies.push(p);
            return p;
        },
        onAvailable(p, callback) { p.available = callback; },
        on(p, name, callback) {
            p[name] = callback;
            if (name !== 'displaySteeringWheel' && proxies.length <= 2) throw Error('temporary subscription failure');
        }
    };
    const monitor = new Lateral.Monitor(signals, () => now);
    const poll = () => monitor.sync(mode);
    const key = mode === 'split' ? 'displaySteeringWheel' : 'driverAssistanceDisplayLateral';
    const wheel = { eventDataQualifier: 0, steeringWheelDisplay: 1, steeringWheelColor: 1,
        steeringWheelAnimation: 0, handsOnSymbol: 0, displayLateralWarning: 0 };
    poll(); await next();
    assert.strictEqual(proxies[0].closed, 1);
    now = Lateral.TTL - 1;
    poll(); await next();
    assert.strictEqual(proxies.length, 1);
    now++; poll(); poll(); await next();
    assert.strictEqual(proxies[1].closed, 1);
    now = Lateral.TTL * 3 - 1;
    poll(); await next();
    assert.strictEqual(proxies.length, 2);
    now++; poll(); await next();
    const p = proxies[2];
    p[key](wheel);
    assert.strictEqual(poll().wheel, 'green');
    p.available(true);
    proxies[0].available(true);
    proxies[0][key](wheel);
    assert.strictEqual(poll(), null);
    p[key](wheel);
    assert.strictEqual(poll().wheel, 'green');
    p.available(false);
    p[key](wheel);
    assert.strictEqual(poll(), null);
    p.available(true);
    assert.strictEqual(poll(), null);
    monitor.stop(); await next();
    assert.deepStrictEqual(proxies.map(x => x.closed), [1, 1, 1]);
    console.log('ok DASS ' + mode + ' reconnects after failed setup, accepts a fresh notification without availability and ignores retired callbacks');
}

Promise.all([displayLink(true), displayLink(false), recover('split'), recover('combined')]).catch(e => { console.error(e); process.exitCode = 1; });
