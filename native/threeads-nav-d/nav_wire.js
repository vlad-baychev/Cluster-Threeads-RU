// SPDX-License-Identifier: MIT
'use strict';
// The same allowlist is used in the theme, the optional sender, and the private receiver.
// No raw strings, routes, vehicle identifiers, coordinates, times or log messages.
const SECONDS = 900;
const FILE = 'threeads-nav-v1.json';
const STATUS = 'threeads-nav-status.json';
const CONFIG = '/var/opt/threeads-nav-d/current/endpoint.txt';
const PATH = '/v1/threeads/nav';
const METRICS = ['queryFailed', 'queryStale', 'queryNoView', 'queryError', 'queryEmpty',
    'queryUnknown', 'queryDecoded', 'clusterIgnored', 'clusterEmpty', 'clusterDecoded',
    'clusterOther', 'renderRefused', 'disconnected'];
const COUNTS = METRICS.concat(['samples', 'routing', 'shown', 'distance', 'eta', 'mapOpen']);
const FLAGS = ['theme', 'ready', 'texts', 'cuts', 'blocked', 'route', 'mismatch', 'noCard',
    'intro', 'turnLayer', 'shown', 'distance', 'eta', 'destination', 'lanes', 'mapOpen',
    'placement', 'live', 'backing', 'guard', 'demo'];
const TRI = ['cp', 'carplay', 'cluster', 'guidance', 'phone', 'viewKnown'];
const GEOMETRY = ['srcW', 'srcH', 'w', 'h'];
const STATES = FLAGS.concat(TRI, GEOMETRY, ['provider', 'source', 'size']);
const PROVIDERS = ['unknown', 'none', 'cp', 'aa', 'other'];
const SOURCES = ['none', 'events', 'dart', 'cluster'];
const SIZES = ['balanced', 'compact', 'classic', 'native'];
function exact(o, fields) {
    return !!o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).length === fields.length &&
        fields.every((k) => Object.prototype.hasOwnProperty.call(o, k));
}
function natural(n, max) { return Number.isInteger(n) && n >= 0 && n <= max; }
function state(s) {
    return exact(s, STATES) && FLAGS.every((k) => typeof s[k] === 'boolean') &&
        TRI.every((k) => [-1, 0, 1].indexOf(s[k]) >= 0) &&
        GEOMETRY.every((k) => natural(s[k], 4096)) &&
        PROVIDERS.indexOf(s.provider) >= 0 && SOURCES.indexOf(s.source) >= 0 && SIZES.indexOf(s.size) >= 0;
}
function valid(r) {
    return exact(r, ['v', 'build', 'code', 'sec', 'counts', 'current', 'lastRoute']) &&
        r.v === 1 && r.build === '0.22.20' && typeof r.code === 'string' && /^[a-f0-9]{12}$/.test(r.code) &&
        natural(r.sec, SECONDS) && exact(r.counts, COUNTS) && COUNTS.every((k) => natural(r.counts[k], 65535)) &&
        state(r.current) && (r.lastRoute === null || (state(r.lastRoute) && r.lastRoute.route));
}
// Only a preconfigured HTTPS destination. The app cannot choose a URL, port or query string.
function host(url) {
    if (typeof url !== 'string' || url.slice(0, 8) !== 'https://' || url.slice(-PATH.length) !== PATH) return '';
    const h = url.slice(8, -PATH.length);
    return h.length <= 60 && /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(h) ? h : '';
}
module.exports = { SECONDS, FILE, STATUS, CONFIG, PATH, METRICS, COUNTS, FLAGS, TRI, GEOMETRY,
    PROVIDERS, SOURCES, SIZES, valid, host };
