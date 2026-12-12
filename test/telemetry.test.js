'use strict';
/* telemetry.js: nothing without consent; what is kept (log before problems, signs, VIN, control units), what never is
 * (media / destination lines), the outbox. Run: node test/telemetry.test.js */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Telemetry, LINES, MAX_FILES, FLUSH_MS } = require('../apps/threeads_cluster/telemetry');

const tests = [];
let n = 0;
const test = (name, fn) => tests.push([name, fn]);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tel-'));
const make = (o) => {
    const st = Object.assign({ consent: 'on', t: 1000 }, o);
    const tel = new Telemetry({ dataDir: st.dir || tmp(), now: () => st.t, version: '0.13.0', consent: () => st.consent, units: () => 'metric' });
    return { tel, st };
};
const sign = (type, value, x, y, extra) => Object.assign({ type, value, position: { right: true }, location: { x, y }, firstSupplementalType: 'NONE' }, extra);
const camera = (...signs) => ({ trafficSign: signs.concat([{ type: 'SIGNAL_UNFILLED', value: 255 }]) });

test('ask / off: nothing is collected or written', () => {
    ['ask', 'off'].forEach((c) => {
        const { tel } = make({ consent: c });
        tel.line('warn', 'cluster-render: connection closed');
        tel.camera(camera(sign('SPEED_LIMIT', 50, 12, -4)), 48);
        assert.strictEqual(tel.report(), null, c);
        assert.strictEqual(tel.flush(true), null, c);
        assert.strictEqual(tel.incidents.length + tel.signs.length + tel.ring.length, 0, c);
    });
});

test('savedId: null until the id is made, then the same id, also with sharing off', () => {
    const dir = tmp();
    const { tel } = make({ dir, consent: 'off' });
    assert.strictEqual(tel.savedId(), null);
    assert.strictEqual(fs.existsSync(path.join(dir, 'telemetry', 'id')), false, 'savedId makes no file');
    const on = make({ dir }).tel, id = on.id();
    assert.ok(/^[0-9a-f]{32}$/.test(id));
    assert.strictEqual(make({ dir, consent: 'off' }).tel.savedId(), id);
});

test('0.16.0: one report at FIRST_MS even with nothing collected; outbox count; the sender\'s status, stale after 15 min', () => {
    const { Telemetry: Tm, FIRST_MS, SENDER_STALE_MS } = require('../apps/threeads_cluster/telemetry');
    const dir = tmp(), st = { t: 1000000 };
    const tel = new Tm({ dataDir: dir, now: () => st.t, version: '0.16.0', consent: () => 'on', units: () => 'metric' });
    assert.strictEqual(tel.flush(false), null, 'not at once');
    st.t += FIRST_MS;
    const f = tel.flush(false);
    assert.ok(f, 'the hello report');
    const r = JSON.parse(fs.readFileSync(path.join(dir, 'telemetry', 'outbox', f), 'utf8'));
    assert.deepStrictEqual([r.signs.length, r.incidents.length, r.car, r.version], [0, 0, null, '0.16.0']);
    assert.strictEqual(tel.outboxCount(), 1);
    st.t += 11 * 60000;
    assert.strictEqual(tel.flush(false), null, 'once per start');
    assert.strictEqual(tel.senderStatus(), null, 'no tool');
    fs.writeFileSync(path.join(dir, 'telemetry', 'sender.json'), JSON.stringify({ at: st.t - 60000, state: 'ok', sent: 2, last: { status: 204 } }));
    const s = tel.senderStatus();
    assert.deepStrictEqual([s.state, s.sent, s.stale], ['ok', 2, false]);
    st.t += SENDER_STALE_MS;
    assert.strictEqual(tel.senderStatus().stale, true);
});

test('a warning keeps the log lines before it; media / cover / radio / destination lines never', () => {
    const { tel, st } = make();
    for (let i = 0; i < LINES + 50; i++) { st.t++; tel.line('info', 'tick ' + i); }
    tel.line('info', 'media: radio MAGIC FM');
    tel.line('info', 'cover: cover_1.jpg 300x300');
    tel.line('info', 'finalDestinationInfo: keys a,b');
    tel.line('info', 'CarPlay phone: connected');
    tel.line('warn', 'cluster-render: connection closed');
    assert.strictEqual(tel.incidents.length, 1);
    const inc = tel.incidents[0];
    assert.strictEqual(inc.msg, 'cluster-render: connection closed');
    assert.strictEqual(inc.log.length, LINES, 'the last LINES lines');
    assert.ok(!inc.log.some((l) => /media|cover|Destination|CarPlay/.test(l.m)), 'no private lines');
    assert.strictEqual(inc.log[inc.log.length - 1].m, 'cluster-render: connection closed');
    tel.line('error', 'theme did not start: x');
    assert.strictEqual(tel.incidents[1].log.length, 1, 'the next problem has only the lines since the last one');
});

test('signs: type, value, plate, side, x / y, speed; the same sign within 2 s once; no location', () => {
    const { tel, st } = make();
    tel.camera(camera(sign('SPEED_LIMIT', 50, 12.34, -4.56)), 47.6);
    st.t += 500; tel.camera(camera(sign('SPEED_LIMIT', 50, 9.1, -4.4)), 46);
    st.t += 3000; tel.camera(camera(sign('SPEED_LIMIT', 50, 10, -4)), 45);
    tel.camera(camera(sign('GIVE_WAY', 0, 8, 3, { position: { left: true } })), 45);
    assert.strictEqual(tel.signs.length, 3);
    assert.deepStrictEqual(tel.signs[0], { t: 1000, type: 'SPEED_LIMIT', value: 50, sup: 'NONE', sup2: null, info: null, side: 'R', x: 12.3, y: -4.6, speed: 48 });
    assert.strictEqual(tel.signs[2].side, 'L');
    assert.ok(!JSON.stringify(tel.signs).match(/lat|lon|gps/i));
});

test('VIN from the first unit that answers, control units from 22 F1 50; read once', async () => {
    const { tel } = make();
    const asked = [];
    const vin = 'WBA00000000000000';
    const link = {
        physical: async (ecu, sid, data) => {
            asked.push(ecu);
            assert.deepStrictEqual([sid].concat(data), [0x22, 0xF1, 0x90], 'only 22 F1 90');
            return ecu === 0x40 ? null : [0x62, 0xF1, 0x90].concat(Array.from(vin).map((c) => c.charCodeAt(0)));
        },
        discover: async () => new Map([[0x12, '0F26E8'], [0x60, '']]),
    };
    const car = await tel.readCar(link);
    assert.deepStrictEqual(asked, [0x40, 0x12], 'BDC first, then the engine');
    assert.deepStrictEqual(car, { vin: vin, vinFrom: 0x12, ecus: [{ a: 0x12, idx: '0F26E8' }, { a: 0x60, idx: '' }] });
    assert.strictEqual(await tel.readCar(link), car);
    assert.strictEqual(asked.length, 2, 'not asked again');
});

test('outbox: a JSON file every FLUSH_MS (or forced), the car once, capped; Off deletes it all', async () => {
    const dir = tmp();
    const { tel, st } = make({ dir });
    const out = path.join(dir, 'telemetry', 'outbox');
    tel.car = { vin: 'WBA00000000000000', vinFrom: 0x40, ecus: [] };
    tel.camera(camera(sign('SPEED_LIMIT', 80, 20, -5)), 75);
    assert.strictEqual(tel.flush(false), null, 'not due yet');
    st.t += FLUSH_MS;
    const f = tel.flush(false);
    const r = JSON.parse(fs.readFileSync(path.join(out, f), 'utf8'));
    assert.strictEqual(r.app, 'threeads_cluster');
    assert.ok(/^[0-9a-f]{32}$/.test(r.id));
    assert.strictEqual(r.car.vin, 'WBA00000000000000');
    assert.strictEqual(r.signs.length, 1);
    assert.strictEqual(tel.flush(true), null, 'nothing new');
    tel.camera(camera(sign('SPEED_LIMIT', 100, 20, -5)), 98);
    const r2 = JSON.parse(fs.readFileSync(path.join(out, tel.flush(true)), 'utf8'));
    assert.strictEqual(r2.car, null, 'the car only in the first file');
    assert.strictEqual(r2.id, r.id, 'the same install id');
    for (let i = 0; i < MAX_FILES + 5; i++) { st.t++; tel.camera(camera(sign('SPEED_LIMIT', 30 + i, 20, -5)), 1); tel.flush(true); }
    assert.strictEqual(fs.readdirSync(out).length, MAX_FILES);
    st.consent = 'off';
    tel.forget();
    assert.strictEqual(fs.readdirSync(out).length, 0);
});

(async () => {
    for (const [name, fn] of tests) { await fn(); n++; console.log('ok  ' + name); }
    console.log('\n' + n + ' tests OK');
})().catch((e) => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
