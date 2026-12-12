'use strict';
/**
 * 0.8.25: the predefined images for radio stations (data/radio/, put into radio_img.js by scripts/radio.js).
 * A station is matched first by name (the name on iDrive contains the file name: "GUERILLA" -> "RADIO GUERILLA";
 * ignoring diacritics, spaces, punctuation, case), then by frequency (file "94.8"; only valid in that city).
 */
const T = require('./turn');

const norm = (s) => T.ascii(String(s || '')).toUpperCase().replace(/[^A-Z0-9]/g, '');
const normFreq = (s) => { const m = /(\d+)(?:[.,](\d+))?/.exec(String(s || '')); return m ? String(Number(m[1] + '.' + (m[2] || '0'))) : ''; };

/** The file name (without extension) -> { name } or { freq }. */
function keyOf(base) {
    if (/^\d+([.,]\d+)?$/.test(base.trim())) return { freq: normFreq(base) };
    const n = norm(base);
    return n ? { name: n } : null;
}

/**
 * How well the (normalized) file name matches the title: the match length, 0 = no match. Names under 4
 * characters ("ZU") only as a whole word (not inside "BUZAU"); "...FM" also matches without the FM ("DIGI24FM" -> "DIGI 24",
 * "ROMANTICFM" -> "ROMANTIC"), if at least 4 characters remain.
 */
function score(name, title) {
    const t = norm(title), words = ' ' + T.ascii(String(title || '')).toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim() + ' ';
    const has = (k) => (k.length >= 4 ? t.indexOf(k) >= 0 : words.indexOf(' ' + k + ' ') >= 0);
    if (has(name)) return name.length + 1;
    const bare = name.replace(/FM$/, '');
    return bare !== name && bare.length >= 4 && has(bare) ? bare.length : 0;
}

/** list = [{ name | freq, ... }]; the station title (from iDrive) and the frequency ("94.8"). The longest match wins. */
function find(list, title, freq) {
    let best = null, bs = 0;
    (list || []).forEach((e) => { const sc = e.name ? score(e.name, title) : 0; if (sc > bs) { bs = sc; best = e; } });
    if (best) return best;
    const f = normFreq(freq);
    return (f && (list || []).filter((e) => e.freq === f)[0]) || null;
}

module.exports = { find, keyOf, norm, normFreq, score };
