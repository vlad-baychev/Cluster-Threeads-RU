// SPDX-License-Identifier: MIT
'use strict';
// Exercise a lane row that begins and ends between two snapshots, and one that survives a draw.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const app = '../apps/threeads_cluster/';
const { Session, capture } = require(app + 'nav_report');
const nav = require(app + 'nav');
const W = require(app + 'nav_wire');
const helper = require('../native/threeads-nav-d/nav_wire');
const { Theme } = require(app + 'theme');
const { FakeCR } = require(app + 'fake_cr');
const { plainPages } = require('../kit/runtime/qrlog');
const runtime = fs.mkdtempSync(path.join(os.tmpdir(), 'nav-lane-'));
const outbox = path.join(runtime, W.FILE);
const secret = 'private-test-field';
const turn = { intersection: { direction: 'RIGHT', description: { elements: [{ text: secret }] },
    formattedDistance: { distance: 300, unit: 4 } } };
const event = { laneGuiding: { privateNote: secret } };
const data = { rows: [{ lanes: [{ directionToFollow: 'RIGHT', isHighlighted: true }], privateNote: secret }] };
const screen = new Theme(new FakeCR(), { lang: 'ru', timers: false, now: () => 0 }).build();
const st = { ready: true, texts: true, viewKnown: true };
let now = 100000;
const n = nav.start({}, null, { onMetric: (code) => report.metric(code) });
const report = new Session({
    mono: () => now, now: () => now, endpoint: () => 'nav.example.org', dataDir: runtime,
    projected: () => n.projectedAvailable(),
    sample: () => capture(st, screen, n.health(), n.routing(), true, false)
});
const draw = () => {
    const m = n.view('route').show;
    const card = screen.setTurn(m, null);
    st.hasLanes = !!m.lanes;
    st.turnSource = m.src;
    const visible = screen.cardVis && !!card;
    report.frame(st.hasLanes, visible && !!(card.lanes && card.lanes.n), !!m.road, visible && !!card.road);
};
const tick = (ms) => { now += ms; report.tick(); };
const snapshot = () => JSON.parse(fs.readFileSync(outbox, 'utf8')).report;
try {
    n.tap('phone', 'available', true);
    n.tap('phone', 'currentLaneGuiding', data);
    n.tap('carplay', 'entryButtonSetup', 15);
    n.tap('carplay', 'projectedGuidanceActive', true);
    n.tap('guidance', 'guidingProvider', 'CAR_PLAY');
    assert(report.start(true));
    assert.strictEqual(report.r.counts.laneProjected, 0);
    assert.strictEqual(report.r.counts.projectedReady, 1);
    n.tap('events', 'reply', { viewContent: [{ eventsInView: [turn, event] }] });
    n.tap('phone', 'currentLaneGuiding', data);
    n.tap('phone', 'currentLaneGuiding', { rows: [] });
    draw();
    tick(1000);
    const c = report.r.counts;
    assert.deepStrictEqual([c.laneProjected, c.laneProjectedDecoded, c.laneProjectedRecommended, c.laneProjectedEmpty],
        [2, 1, 1, 1]);
    assert.deepStrictEqual([c.laneQuery, c.laneFrames, c.laneSamples, c.laneDrawn], [1, 0, 0, 0]);
    assert.strictEqual(snapshot().counts.laneProjected, 0);
    console.log('ok short CarPlay notification counted and cleared before a frame and before the first upload interval');

    n.tap('guidance', 'currentLaneGuiding', { rows: [{ lanes: [{ x: secret }] }] });
    n.tap('guidance', 'currentLaneGuiding', data);
    screen.cardOff = true;
    draw();
    screen.cardOff = false;
    draw();
    tick(1000);
    assert.strictEqual(c.laneSamples, 1);
    n.tap('guidance', 'currentLaneGuiding', { rows: [] });
    draw();
    n.tap('carplay', 'projectedGuidanceActive', true);
    tick(13000);
    const r = snapshot();
    assert(W.valid(r) && helper.valid(r) && r.v === 2);
    assert(!r.current.lanes && !r.lastRoute.lanes);
    assert.deepStrictEqual(r.counts, c);
    assert.deepStrictEqual([c.laneGuidance, c.laneGuidanceDecoded, c.laneGuidanceUnknown, c.laneGuidanceEmpty], [3, 1, 1, 1]);
    assert.deepStrictEqual([c.turnFrames, c.laneFrames, c.laneDrawn, c.roadFrames, c.roadDrawn], [4, 2, 1, 4, 3]);
    assert.deepStrictEqual([c.cpActive, c.cpRouting, c.cpPhone, c.cpProvider, c.projectedReady], [1, 4, 4, 4, 4]);
    assert(report.status().laneInfo.includes('Сообщений 5') && report.status().laneInfo.includes('Распознано 2'));
    assert(report.status().info.includes('С полосами 1') && report.status().laneInfo.includes('В списках 1'));
    assert(!JSON.stringify(r).includes(secret) && !report.text().includes(secret));
    assert(report.text().includes('input ') && report.text().includes('frames ') && report.text().includes('samples '));
    console.log('ok decoded rows, hidden cards, road presence, draws and one-second samples stay distinct through upload');

    const legacy = Object.assign({}, r, { v: 1, build: '0.22.20', counts: {} });
    W.LEGACY_COUNTS.forEach((k) => { legacy.counts[k] = r.counts[k]; });
    assert(helper.valid(legacy) && W.valid(legacy));
    assert(!helper.valid(Object.assign({}, legacy, { counts: r.counts })));
    assert(!helper.valid(Object.assign({}, r, { counts: legacy.counts })));
    assert(!helper.valid(Object.assign({}, r, { counts: Object.assign({}, c, { laneProjected: secret }) })));
    assert(!helper.valid(Object.assign({}, r, { counts: Object.assign({}, c, { street: secret }) })));
    W.COUNTS.forEach((k) => { c[k] = 65535; });
    report.metric('laneProjected');
    report.frame(true, true, true, true);
    assert(W.valid(report.r));
    assert(Buffer.byteLength(JSON.stringify({ report: report.r, host: 'x'.repeat(60), until: Number.MAX_SAFE_INTEGER })) < 4096);
    const pages = plainPages(report.text(), 'large', 'Threeads NAV 0.22.25');
    const contents = pages.map((b) => b.toString().split('\n').slice(1).join('\n')).join('\n');
    assert.strictEqual(contents, report.text());
    console.log('ok exact v1 and v2 schemas, saturation, bounded envelopes and QR pages without dropped fields');

    report.stop();
    assert(!fs.existsSync(outbox));
    assert(report.start(false));
    assert.strictEqual(report.r.counts.laneProjected, 0);
    assert.strictEqual(report.r.counts.laneDrawn, 0);
    n.tap('phone', 'available', false);
    tick(1000);
    assert.strictEqual(report.r.counts.projectedMissing, 1);
    assert.strictEqual(report.r.counts.laneProjectedDown, 1);
    now += 900000;
    n.tap('phone', 'currentLaneGuiding', data);
    report.frame(true, true, true, true);
    report.tick();
    assert(!report.running && !fs.existsSync(outbox));
    assert.strictEqual(report.r.counts.laneProjected, 0);
    assert.strictEqual(report.r.counts.turnFrames, 0);
    console.log('ok reset, disconnected source, local-only consent and expiry do not leak between sessions');
} finally {
    report.stop();
    screen.stop();
    n.stop();
    fs.rmSync(runtime, { recursive: true, force: true });
}
