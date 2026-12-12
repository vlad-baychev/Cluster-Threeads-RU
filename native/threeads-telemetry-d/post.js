// SPDX-License-Identifier: MIT
'use strict';
/**
 * One HTTPS POST (Node 8, the system's /usr/bin/node), run by sender.js as the internet uid (never root). The request comes on stdin as JSON
 * {url, body, timeoutMs, lease}; the answer goes to stdout as JSON {status, body} or {error}.
 * Names are looked up with the DNS servers of the uplink's lease (/run/mgu-uplink/lease.json, {dns: [...]}): the
 * head unit's own resolver answers no internet names. Without a lease, the system resolver is used.
 */
const dns = require('dns');
const fs = require('fs');
const https = require('https');
const net = require('net');
const URL = require('url').URL;   // Node 8: no global URL

// mgu-python's CA bundle (the Store installs it with its updater): Node 8's own roots are from 2019
const CA = '/var/opt/mgu-python/current/ssl/cacert.pem';

function lookupWith(servers) {
    if (!servers.length) return undefined;
    const r = new dns.Resolver();
    r.setServers(servers);
    return (host, opts, cb) => {
        if (typeof opts === 'function') { cb = opts; opts = {}; }
        if (net.isIP(host)) return cb(null, host, net.isIP(host));
        r.resolve4(host, (e, ips) => {
            if (e || !ips || !ips.length) return cb(e || new Error(host + ': no address'));
            if (opts && opts.all) return cb(null, ips.map((a) => ({ address: a, family: 4 })));
            return cb(null, ips[0], 4);
        });
    };
}

function leaseServers(file) {
    try {
        const l = JSON.parse(fs.readFileSync(file, 'utf8'));
        return (Array.isArray(l.dns) ? l.dns : []).filter((s) => typeof s === 'string' && s);
    } catch (e) { return []; }
}

function caBundle() {
    try { return fs.readFileSync(CA); } catch (e) { return undefined; }
}

function post(req, done) {
    let u;
    try { u = new URL(req.url); } catch (e) { return done({ error: 'bad url' }); }
    if (u.protocol !== 'https:') return done({ error: 'https only' });
    const body = Buffer.from(req.body || '', 'utf8');
    let finished = false;
    const end = (v) => { if (!finished) { finished = true; done(v); } };
    let r;
    try {
        r = https.request({ hostname: u.hostname, port: u.port || 443, path: u.pathname + u.search, method: 'POST',
            ca: req.ca === undefined ? caBundle() : req.ca || undefined,
            lookup: lookupWith(leaseServers(req.lease || '/run/mgu-uplink/lease.json')),
            headers: { 'content-type': 'application/json', 'content-length': body.length, 'user-agent': 'threeads-telemetry-d' },
            timeout: req.timeoutMs || 20000 }, (res) => {
            const chunks = [];
            let size = 0;
            res.on('data', (c) => { size += c.length; if (size <= 65536) chunks.push(c); });
            res.on('end', () => end({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8').slice(0, 2000) }));
            res.on('error', (e) => end({ error: e.message }));
        });
    } catch (e) { return end({ error: e.message }); }
    r.on('timeout', () => { r.destroy(new Error('timed out')); });
    r.on('error', (e) => end({ error: e.message }));
    r.end(body);
    return undefined;
}

if (require.main === module) {
    const chunks = [];
    process.stdin.on('data', (c) => chunks.push(c));
    process.stdin.on('end', () => {
        let req;
        try { req = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { req = null; }
        if (!req) { process.stdout.write(JSON.stringify({ error: 'bad request' })); return; }
        post(req, (v) => { process.stdout.write(JSON.stringify(v)); });
    });
}

module.exports = { post, lookupWith, leaseServers };
