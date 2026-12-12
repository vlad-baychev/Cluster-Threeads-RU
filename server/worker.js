// SPDX-License-Identifier: MIT
/**
 * Cluster Threeads telemetry: the Cloudflare Worker that receives the reports threeads-telemetry-d sends.
 *
 *   POST /v1/report   one report (apps/threeads_cluster/telemetry.js, schema 1): 204 stored, 200 already had it,
 *                     400 / 413 / 422 refused for good (the car deletes it), 429 too many today (the car keeps it)
 *   GET  /v1/health   "ok"
 *   GET  /v1/stats    counts and the signs seen most (Authorization: Bearer <ADMIN_TOKEN secret>)
 *
 * Stored in D1 (binding DB, schema.sql). Everything is validated and capped; nothing is kept but the fields listed
 * there: no IP address, no headers.
 */
const MAX_BYTES = 1 << 20;
const MAX_SIGNS = 2000;
const MAX_INCIDENTS = 20;
const MAX_LOG_LINES = 200;
const PER_DAY = 200;             // reports per install per day
const DAY = 24 * 3600 * 1000;

const str = (v, n) => (typeof v === 'string' && v ? v.slice(0, n) : null);
const num = (v) => (typeof v === 'number' && isFinite(v) ? v : null);
const int = (v) => (num(v) === null ? null : Math.round(v));

/** The report cleaned to what is stored, or an error string. */
function clean(r) {
    if (!r || typeof r !== 'object' || Array.isArray(r)) return 'not an object';
    if (r.schema !== 1) return 'schema';
    if (r.app !== 'threeads_cluster') return 'app';
    if (typeof r.id !== 'string' || !/^[0-9a-f]{32}$/.test(r.id)) return 'id';
    if (!num(r.at) || r.at < 0) return 'at';
    if (r.signs !== undefined && !Array.isArray(r.signs)) return 'signs';
    if (r.incidents !== undefined && !Array.isArray(r.incidents)) return 'incidents';
    if ((r.signs || []).length > MAX_SIGNS || (r.incidents || []).length > MAX_INCIDENTS) return 'too many';
    const out = { id: r.id, at: Math.round(r.at), version: str(r.version, 20), units: str(r.units, 10), car: null, signs: [], incidents: [] };
    if (r.car && typeof r.car === 'object') {
        const vin = typeof r.car.vin === 'string' && /^[0-9A-HJ-NPR-Z]{17}$/.test(r.car.vin) ? r.car.vin : null;
        const ecus = (Array.isArray(r.car.ecus) ? r.car.ecus : []).slice(0, 256)
            .filter((e) => e && int(e.a) !== null).map((e) => ({ a: int(e.a), idx: str(String(e.idx || ''), 64) || '' }));
        out.car = { vin, vinFrom: int(r.car.vinFrom), ecus };
    }
    (r.signs || []).forEach((s) => {
        if (!s || typeof s !== 'object' || !str(s.type, 64)) return;
        out.signs.push({ t: int(s.t) || out.at, type: str(s.type, 64), value: int(s.value), sup: str(s.sup, 64), sup2: str(s.sup2, 64),
            info: str(typeof s.info === 'string' ? s.info : (s.info === null || s.info === undefined ? '' : JSON.stringify(s.info)), 200),
            side: str(s.side, 8), x: num(s.x), y: num(s.y), speed: int(s.speed) });
    });
    (r.incidents || []).forEach((i) => {
        if (!i || typeof i !== 'object') return;
        // the app sends { t, l, m } (time, level letter, message); older or other senders a string
        const line = (l) => (l && typeof l === 'object' ? (int(l.t) || '') + ' ' + (str(l.l, 8) || '') + ' ' + (str(l.m, 400) || '') : String(l)).slice(0, 420);
        const log = (Array.isArray(i.log) ? i.log : []).slice(-MAX_LOG_LINES).map(line);
        out.incidents.push({ t: int(i.t) || out.at, level: str(i.level, 8), msg: str(i.msg, 400), log: JSON.stringify(log) });
    });
    return out;
}

/** Rows into multi-row INSERTs that stay under D1's 100 bound parameters a statement. */
function inserts(db, table, cols, rows) {
    const per = Math.floor(100 / cols.length);
    const out = [];
    for (let i = 0; i < rows.length; i += per) {
        const part = rows.slice(i, i + per);
        const q = 'INSERT INTO ' + table + ' (' + cols.join(', ') + ') VALUES ' + part.map(() => '(' + cols.map(() => '?').join(', ') + ')').join(', ');
        out.push(db.prepare(q).bind(...[].concat(...part)));
    }
    return out;
}

const text = (s, status, extra) => new Response(s, { status, headers: Object.assign({ 'content-type': 'text/plain' }, extra || {}) });
const json = (o) => new Response(JSON.stringify(o, null, 1), { headers: { 'content-type': 'application/json' } });

async function report(request, env, now) {
    const len = Number(request.headers.get('content-length') || 0);
    if (len > MAX_BYTES) return text('too big', 413);
    const raw = await request.text();
    if (raw.length > MAX_BYTES) return text('too big', 413);
    let body;
    try { body = JSON.parse(raw); } catch (e) { return text('not JSON', 400); }
    const r = clean(body);
    if (typeof r === 'string') return text('invalid: ' + r, 422);
    const db = env.DB;
    const had = await db.prepare('SELECT 1 AS x FROM reports WHERE install = ? AND at = ?').bind(r.id, r.at).first();
    if (had) return text('already stored', 200);
    const today = await db.prepare('SELECT COUNT(*) AS n FROM reports WHERE install = ? AND received > ?').bind(r.id, now - DAY).first();
    if (today && today.n >= PER_DAY) return text('too many today', 429, { 'retry-after': '3600' });
    const st = [
        db.prepare('INSERT INTO reports (install, at, received, version, signs, incidents) VALUES (?, ?, ?, ?, ?, ?)')
            .bind(r.id, r.at, now, r.version, r.signs.length, r.incidents.length),
        db.prepare('INSERT INTO installs (id, first_seen, last_seen, version, units) VALUES (?, ?, ?, ?, ?) ' +
            'ON CONFLICT(id) DO UPDATE SET last_seen = excluded.last_seen, version = excluded.version, units = excluded.units')
            .bind(r.id, now, now, r.version, r.units),
    ];
    if (r.car) {
        st.push(db.prepare('UPDATE installs SET vin = COALESCE(?, vin), vin_from = COALESCE(?, vin_from), ecus = ? WHERE id = ?')
            .bind(r.car.vin, r.car.vinFrom, JSON.stringify(r.car.ecus), r.id));
    }
    const sc = ['install', 't', 'type', 'value', 'sup', 'sup2', 'info', 'side', 'x', 'y', 'speed'];
    st.push(...inserts(db, 'signs', sc, r.signs.map((s) => [r.id, s.t, s.type, s.value, s.sup, s.sup2, s.info, s.side, s.x, s.y, s.speed])));
    const ic = ['install', 't', 'version', 'level', 'msg', 'log'];
    st.push(...inserts(db, 'incidents', ic, r.incidents.map((i) => [r.id, i.t, r.version, i.level, i.msg, i.log])));
    await db.batch(st);
    return new Response(null, { status: 204 });
}

async function stats(request, env) {
    const want = env.ADMIN_TOKEN ? 'Bearer ' + env.ADMIN_TOKEN : null;
    if (!want || request.headers.get('authorization') !== want) return text('no', 401);
    const db = env.DB;
    const one = async (q) => ((await db.prepare(q).first()) || {}).n || 0;
    return json({
        installs: await one('SELECT COUNT(*) AS n FROM installs'),
        cars: await one('SELECT COUNT(DISTINCT vin) AS n FROM installs WHERE vin IS NOT NULL'),
        reports: await one('SELECT COUNT(*) AS n FROM reports'),
        signs: await one('SELECT COUNT(*) AS n FROM signs'),
        incidents: await one('SELECT COUNT(*) AS n FROM incidents'),
        versions: (await db.prepare('SELECT version, COUNT(*) AS n FROM installs GROUP BY version ORDER BY n DESC').all()).results,
        topSigns: (await db.prepare('SELECT type, value, sup, COUNT(*) AS n FROM signs GROUP BY type, value, sup ORDER BY n DESC LIMIT 50').all()).results,
    });
}

async function handle(request, env, now) {
    const url = new URL(request.url);
    try {
        if (url.pathname === '/v1/report' && request.method === 'POST') return await report(request, env, now || Date.now());
        if (url.pathname === '/v1/health') return text('ok', 200);
        if (url.pathname === '/v1/stats' && request.method === 'GET') return await stats(request, env);
        return text('not found', 404);
    } catch (e) {
        return text('server error', 500);
    }
}

export default { fetch: (request, env) => handle(request, env) };
export { handle, clean, inserts, MAX_BYTES, PER_DAY };
