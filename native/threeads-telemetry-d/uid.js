// SPDX-License-Identifier: MIT
'use strict';
/**
 * The sender's internet uid. mgu-uplink lets out only the uids listed in its uids.d/ folder, never root, so the
 * request itself runs in a child as a uid of our own: the lowest number above MainApp's app uid ranges that nothing
 * else uses (passwd, group, OAP apps, other components' uplink entries and kept picks, running processes). It is kept
 * in state/uids.json ({fetch}) while nothing else takes it, and written to state/internet-uids (read by mgu-deploy)
 * and to the uplink's uids.d/threeads-telemetry-d.
 */
const fs = require('fs');
const path = require('path');

const SELF = 'threeads-telemetry-d';
const MAX_UID = 60000;
const MAINAPPS = ['/usr/lib/oap-mainapp', '/usr/lib/oap-mainapp21'];

const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch (e) { return ''; } };
const json = (f) => { try { return JSON.parse(read(f)); } catch (e) { return null; } };
const dir = (d) => { try { return fs.readdirSync(d); } catch (e) { return []; } };
const isId = (n) => typeof n === 'number' && n > 0 && n === Math.floor(n);

function defaults() {
    return { etc: '/etc', proc: '/proc', oap: '/var/opt/public/oap', tools: '/var/opt', mainapps: MAINAPPS,
        state: '/var/opt/' + SELF + '/state', log: () => {} };
}

/** MainApp's app uid ranges, [{min, max}], from the first MainApp config found; [] when none can be read. */
function ranges(o) {
    for (let i = 0; i < o.mainapps.length; i++) {
        const c = json(path.join(o.mainapps[i], 'config', 'base.json'));
        if (!c) continue;
        const rse = c.usableUidsAndGidsRse || {};
        const all = [c.usableUidsAndGids].concat(Object.keys(rse).map((k) => rse[k]));
        const out = all.filter((r) => r && isId(Number(r.min)) && Number(r.max) >= Number(r.min))
            .map((r) => ({ min: Number(r.min), max: Number(r.max) }));
        (Array.isArray(c.mainAppUids) ? c.mainAppUids : []).forEach((u) => { if (isId(Number(u))) out.push({ min: Number(u), max: Number(u) }); });
        if (out.length) return out;
    }
    return [];
}

/** Every uid / gid in use, as an object of numbers. */
function taken(o) {
    const ids = {};
    const add = (v) => { const n = Number(String(v).trim()); if (String(v).trim() !== '' && isId(n)) ids[n] = true; };
    read(path.join(o.etc, 'passwd')).split('\n').forEach((l) => { const f = l.split(':'); if (f.length > 3) { add(f[2]); add(f[3]); } });
    read(path.join(o.etc, 'group')).split('\n').forEach((l) => { const f = l.split(':'); if (f.length > 2) add(f[2]); });
    dir(o.oap).forEach((n) => { const m = /^oap_(\d+)$/.exec(n); if (m) add(m[1]); });
    read(path.join(o.oap, 'oap_12201', 'security', 'uids.txt')).split('\n').forEach((l) => add(l.split('=')[0]));
    const uplink = path.join(o.tools, 'mgu-uplink', 'uids.d');
    dir(uplink).filter((n) => n !== SELF && n[0] !== '.')
        .forEach((n) => read(path.join(uplink, n)).split('\n').forEach((l) => l.split('#')[0].split(/[\s,]+/).forEach(add)));
    dir(o.tools).filter((n) => n !== SELF && n[0] !== '.').forEach((n) => {
        const k = json(path.join(o.tools, n, 'state', 'uids.json'));
        if (k && typeof k === 'object') Object.keys(k).forEach((x) => add(k[x]));
    });
    dir(o.proc).filter((n) => /^\d+$/.test(n)).forEach((p) => read(path.join(o.proc, p, 'status')).split('\n').forEach((l) => {
        const m = /^[UG]id:\s+(.*)$/.exec(l);
        if (m) m[1].split(/\s+/).forEach(add);
    }));
    return ids;
}

function write(file, text) {
    if (read(file) === text) return;
    fs.writeFileSync(file + '.tmp', text, { mode: 0o644 });
    fs.renameSync(file + '.tmp', file);
}

/** The internet uid (kept or new), or null with the reason logged. */
function pick(opts) {
    const o = Object.assign(defaults(), opts || {});
    const r = ranges(o);
    if (!r.length) { o.log("internet uid: none: MainApp's config (its app uid ranges) cannot be read"); return null; }
    const inRange = (u) => r.some((x) => u >= x.min && u <= x.max);
    const keptMap = json(path.join(o.state, 'uids.json')) || {};
    const kept = Number(keptMap.fetch);
    const used = taken(o);
    let uid = null;
    if (isId(kept) && !inRange(kept) && !used[kept]) uid = kept;
    else {
        let u = Math.max.apply(null, r.map((x) => x.max)) + 1;
        while (u <= MAX_UID && (used[u] || inRange(u))) u++;
        if (u > MAX_UID) { o.log('internet uid: none: no free uid below ' + MAX_UID); return null; }
        uid = u;
        o.log('internet uid: ' + u + (isId(kept) ? ' (' + kept + ' is taken)' : ''));
    }
    try { fs.mkdirSync(o.state, 0o700); } catch (e) { if (e.code !== 'EEXIST') throw e; }
    write(path.join(o.state, 'uids.json'), JSON.stringify({ fetch: uid }) + '\n');
    write(path.join(o.state, 'internet-uids'), uid + '\n');
    const uplink = path.join(o.tools, 'mgu-uplink');
    if (fs.existsSync(path.join(uplink, 'current')) || fs.existsSync(path.join(uplink, 'uids.d'))) {
        try {
            try { fs.mkdirSync(path.join(uplink, 'uids.d')); } catch (e) { if (e.code !== 'EEXIST') throw e; }
            write(path.join(uplink, 'uids.d', SELF), uid + '\n');
        } catch (e) { o.log('internet uid: uplink entry: ' + e.message); }
    }
    return uid;
}

module.exports = { pick, ranges, taken, SELF, MAX_UID };
