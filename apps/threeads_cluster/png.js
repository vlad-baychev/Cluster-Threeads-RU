'use strict';
/**
 * 0.8.23: PNG -> { width, height, data RGBA }, no dependencies (zlib from Node 8). For covers: AntenaPlay puts the
 * episode image in the audio file, JPEG or PNG. Supports types 0 (grey), 2 (RGB), 3 (palette), 4 (grey+alpha), 6 (RGBA),
 * 1-16 bits (at 16 the high byte is taken), no interlacing. Otherwise throws an error.
 */
const zlib = require('zlib');
const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function isPng(buf) { return buf && buf.length > 8 && buf.slice(0, 8).equals(SIG); }

function decode(buf) {
    if (!isPng(buf)) throw new Error('not a PNG');
    let p = 8, w = 0, h = 0, depth = 0, type = 0, inter = 0, pal = null, trns = null;
    const idat = [];
    while (p + 8 <= buf.length) {
        const len = buf.readUInt32BE(p), t = buf.toString('ascii', p + 4, p + 8), d = buf.slice(p + 8, p + 8 + len);
        p += 12 + len;
        if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); depth = d[8]; type = d[9]; inter = d[12]; }
        else if (t === 'PLTE') pal = d;
        else if (t === 'tRNS') trns = d;
        else if (t === 'IDAT') idat.push(d);
        else if (t === 'IEND') break;
    }
    if (!w || !h || w * h > 4e6) throw new Error('PNG: size ' + w + 'x' + h);
    const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
    if (!ch || (type === 3 && !pal)) throw new Error('unsupported PNG (type ' + type + ')');
    if ([1, 2, 4, 8, 16].indexOf(depth) < 0 || (depth < 8 && ch !== 1) || (depth === 16 && type === 3) || inter) {
        throw new Error('unsupported PNG (' + depth + ' bits' + (inter ? ', interlaced' : '') + ')');
    }
    const bpp = Math.max(1, ch * depth / 8), stride = Math.ceil(w * ch * depth / 8), max = (1 << Math.min(depth, 8)) - 1;
    const raw = zlib.inflateSync(Buffer.concat(idat));
    // sample (channel c) of pixel i, 0..255 (palette: the index)
    const smp = (i, c) => {
        if (depth === 8) return cur[i * ch + c];
        if (depth === 16) return cur[(i * ch + c) * 2];
        const v = (cur[(i * depth) >> 3] >> (8 - depth - ((i * depth) & 7))) & max;
        return type === 3 ? v : Math.round(v * 255 / max);
    };
    if (raw.length < (stride + 1) * h) throw new Error('PNG too short');
    const cur = Buffer.alloc(stride), prev = Buffer.alloc(stride), out = Buffer.alloc(w * h * 4);
    for (let y = 0; y < h; y++) {
        const f = raw[y * (stride + 1)], o = y * (stride + 1) + 1;
        for (let i = 0; i < stride; i++) {
            const x = raw[o + i], a = i >= bpp ? cur[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
            let v;
            if (f === 0) v = x;
            else if (f === 1) v = x + a;
            else if (f === 2) v = x + b;
            else if (f === 3) v = x + ((a + b) >> 1);
            else if (f === 4) { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); }
            else throw new Error('PNG: filter ' + f);
            cur[i] = v & 255;
        }
        for (let i = 0; i < w; i++) {
            const q = (y * w + i) * 4;
            if (type === 6 || type === 2) { out[q] = smp(i, 0); out[q + 1] = smp(i, 1); out[q + 2] = smp(i, 2); out[q + 3] = type === 6 ? smp(i, 3) : 255; }
            else if (type === 0 || type === 4) { out[q] = out[q + 1] = out[q + 2] = smp(i, 0); out[q + 3] = type === 4 ? smp(i, 1) : 255; }
            else { const k = smp(i, 0); out[q] = pal[k * 3]; out[q + 1] = pal[k * 3 + 1]; out[q + 2] = pal[k * 3 + 2]; out[q + 3] = trns && k < trns.length ? trns[k] : 255; }
        }
        cur.copy(prev);
    }
    return { width: w, height: h, data: out };
}

module.exports = { decode, isPng };
