'use strict';
/**
 * Baseline JPEG decoder (0.8.18), for the cover iDrive writes to /var/cache/mediaramdisk/covers
 * (in the car: 600x337, SOF0 baseline, 3 components). No dependencies, Node 8.
 *
 * Supports: SOF0 / SOF1 (Huffman, 8 bits), 1 or 3 components, any sampling (4:4:4, 4:2:2, 4:2:0...),
 * restart markers (DRI / RSTn), 8- and 16-bit quantization tables. Progressive / arithmetic / lossless:
 * error (the cover is not shown, everything else works).
 *
 * decode(buf) -> { width, height, data: Buffer RGBA }.
 * Plus scaleCrop(img, w, h): the image reduced to w x h, center-cropped to keep the aspect ratio.
 */

// natural index (row * 8 + column) of the i-th coefficient in zig-zag order
const ZZ = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28,
    35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];

// IDCT: COS[x * 8 + u] = c(u) / 2 * cos((2x + 1) u pi / 16)
const COS = new Float64Array(64);
for (let x = 0; x < 8; x++) for (let u = 0; u < 8; u++) COS[x * 8 + u] = (u === 0 ? Math.SQRT1_2 : 1) / 2 * Math.cos((2 * x + 1) * u * Math.PI / 16);

function huffTable(counts, symbols) {
    const maxcode = new Int32Array(18), valptr = new Int32Array(17), mincode = new Int32Array(17);
    let code = 0, k = 0;
    for (let l = 1; l <= 16; l++) {
        const n = counts[l - 1];
        valptr[l] = k; mincode[l] = code;
        code += n; k += n;
        maxcode[l] = n ? code - 1 : -1;
        code <<= 1;
    }
    return { maxcode: maxcode, valptr: valptr, mincode: mincode, vals: symbols };
}

function idct(blk, out, stride, ox, oy, tmp) {
    // rows: tmp[y][x] = sum_u COS[x][u] * blk[y][u]
    for (let y = 0; y < 8; y++) {
        const r = y * 8;
        for (let x = 0; x < 8; x++) {
            let s = 0;
            const c = x * 8;
            for (let u = 0; u < 8; u++) s += COS[c + u] * blk[r + u];
            tmp[r + x] = s;
        }
    }
    // columns
    for (let x = 0; x < 8; x++) {
        for (let y = 0; y < 8; y++) {
            let s = 0;
            const c = y * 8;
            for (let v = 0; v < 8; v++) s += COS[c + v] * tmp[v * 8 + x];
            let p = Math.round(s + 128);
            out[(oy + y) * stride + ox + x] = p < 0 ? 0 : p > 255 ? 255 : p;
        }
    }
}

function decodeBaseline(buf) {
    if (!buf || buf.length < 4 || buf[0] !== 0xFF || buf[1] !== 0xD8) throw new Error('not a JPEG');
    let pos = 2;
    const u16 = () => { const v = (buf[pos] << 8) | buf[pos + 1]; pos += 2; return v; };
    const qt = [], hd = [[], []];
    let frame = null, restart = 0;
    while (pos < buf.length) {
        if (buf[pos] !== 0xFF) { pos++; continue; }
        const m = buf[pos + 1];
        pos += 2;
        if (m === 0xFF) { pos--; continue; }
        if (m === 0xD8 || m === 0x01 || (m >= 0xD0 && m <= 0xD7)) continue;
        if (m === 0xD9) break;
        const len = u16(), end = pos + len - 2;
        if (m === 0xDB) {
            while (pos < end) {
                const pq = buf[pos] >> 4, tq = buf[pos] & 15;
                pos++;
                const t = new Int32Array(64);
                for (let i = 0; i < 64; i++) t[ZZ[i]] = pq ? u16() : buf[pos++];
                qt[tq] = t;
            }
        } else if (m === 0xC4) {
            while (pos < end) {
                const tc = buf[pos] >> 4, th = buf[pos] & 15;
                pos++;
                const counts = buf.slice(pos, pos + 16);
                pos += 16;
                let n = 0;
                for (let i = 0; i < 16; i++) n += counts[i];
                hd[tc ? 1 : 0][th] = huffTable(counts, buf.slice(pos, pos + n));
                pos += n;
            }
        } else if (m === 0xC0 || m === 0xC1) {
            if (buf[pos] !== 8) throw new Error('JPEG with ' + buf[pos] + ' bits');
            const H = (buf[pos + 1] << 8) | buf[pos + 2], W = (buf[pos + 3] << 8) | buf[pos + 4], nc = buf[pos + 5];
            pos += 6;
            const comps = [];
            for (let i = 0; i < nc; i++) { comps.push({ id: buf[pos], h: buf[pos + 1] >> 4, v: buf[pos + 1] & 15, tq: buf[pos + 2] }); pos += 3; }
            if (!W || !H || (nc !== 1 && nc !== 3)) throw new Error('JPEG ' + W + 'x' + H + ', ' + nc + ' components');
            frame = { W: W, H: H, comps: comps };
        } else if (m >= 0xC2 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) {
            throw new Error('unsupported JPEG (SOF' + (m - 0xC0) + ')');
        } else if (m === 0xDD) {
            restart = u16();
        } else if (m === 0xDA) {
            if (!frame) throw new Error('JPEG without SOF');
            scan(buf, pos, frame, qt, hd, restart);
            return toRGBA(frame);
        }
        pos = end;
    }
    throw new Error('JPEG without data');
}

function scan(buf, pos, frame, qt, hd, restart) {
    const ns = buf[pos++];
    const sc = [];
    for (let i = 0; i < ns; i++) {
        const id = buf[pos], td = buf[pos + 1] >> 4, ta = buf[pos + 1] & 15;
        pos += 2;
        const c = frame.comps.filter((x) => x.id === id)[0];
        if (!c) throw new Error('JPEG: component ' + id + ' unknown');
        c.dc = hd[0][td]; c.ac = hd[1][ta];
        if (!c.dc || !c.ac) throw new Error('JPEG: missing Huffman table');
        sc.push(c);
    }
    pos += 3;   // Ss, Se, Ah/Al (baseline: 0, 63, 0)
    if (ns !== frame.comps.length) throw new Error('JPEG with separate scans');
    const comps = frame.comps;
    let hmax = 1, vmax = 1;
    comps.forEach((c) => { hmax = Math.max(hmax, c.h); vmax = Math.max(vmax, c.v); });
    frame.hmax = hmax; frame.vmax = vmax;
    // a single component: MCU = one block, no padding to the sampling multiple
    const single = comps.length === 1;
    const mx = single ? Math.ceil(frame.W / 8) : Math.ceil(frame.W / (8 * hmax));
    const my = single ? Math.ceil(frame.H / 8) : Math.ceil(frame.H / (8 * vmax));
    comps.forEach((c) => {
        if (single) { c.h = 1; c.v = 1; frame.hmax = 1; frame.vmax = 1; }
        c.bw = mx * c.h; c.bh = my * c.v;
        c.stride = c.bw * 8;
        c.out = new Uint8Array(c.stride * c.bh * 8);
        c.pred = 0;
        c.q = qt[c.tq];
        if (!c.q) throw new Error('JPEG: missing quantization table');
    });

    let bitBuf = 0, bitCnt = 0;
    const len = buf.length;
    const fill = () => {
        while (bitCnt <= 24) {
            let b = 0;
            if (pos < len) {
                b = buf[pos];
                if (b === 0xFF) {
                    const n = buf[pos + 1];
                    if (n === 0) pos += 2;
                    else b = 0;   // a marker: zeros, the position stays on it
                } else pos++;
            }
            bitBuf = ((bitBuf << 8) | b) >>> 0;
            bitCnt += 8;
        }
    };
    const bits = (n) => {
        if (bitCnt < n) fill();
        bitCnt -= n;
        return (bitBuf >>> bitCnt) & ((1 << n) - 1);
    };
    const huff = (h) => {
        let code = 0;
        for (let l = 1; l <= 16; l++) {
            code = (code << 1) | bits(1);
            if (code <= h.maxcode[l]) return h.vals[h.valptr[l] + code - h.mincode[l]];
        }
        throw new Error('JPEG: bad Huffman code');
    };
    const extend = (v, t) => (v < (1 << (t - 1)) ? v - (1 << t) + 1 : v);

    const blk = new Float64Array(64), tmp = new Float64Array(64);
    const block = (c, bx, by) => {
        blk.fill(0);
        const q = c.q;
        const t = huff(c.dc);
        c.pred += t ? extend(bits(t), t) : 0;
        blk[0] = c.pred * q[0];
        for (let k = 1; k < 64;) {
            const rs = huff(c.ac), s = rs & 15, r = rs >> 4;
            if (!s) { if (r === 15) { k += 16; continue; } break; }
            k += r;
            if (k > 63) break;
            const z = ZZ[k];
            blk[z] = extend(bits(s), s) * q[z];
            k++;
        }
        idct(blk, c.out, c.stride, bx * 8, by * 8, tmp);
    };

    const total = mx * my;
    let n = 0;
    for (let y = 0; y < my; y++) {
        for (let x = 0; x < mx; x++) {
            for (let i = 0; i < comps.length; i++) {
                const c = comps[i];
                for (let v = 0; v < c.v; v++) for (let h = 0; h < c.h; h++) block(c, x * c.h + h, y * c.v + v);
            }
            n++;
            if (restart && n % restart === 0 && n < total) {
                // at the marker: leftover bits are dropped, DC predictions restart from zero
                bitBuf = 0; bitCnt = 0;
                while (pos + 1 < len && !(buf[pos] === 0xFF && buf[pos + 1] >= 0xD0 && buf[pos + 1] <= 0xD7)) pos++;
                pos += 2;
                comps.forEach((c) => { c.pred = 0; });
            }
        }
    }
}

function toRGBA(f) {
    const W = f.W, H = f.H, out = Buffer.alloc(W * H * 4);
    const cs = f.comps;
    // chroma at lower resolution: linearly interpolated between samples (like libjpeg), Y direct
    const at = (c, x, y) => {
        if (c.h === f.hmax && c.v === f.vmax) return c.out[y * c.stride + x];
        const maxX = Math.ceil(W * c.h / f.hmax) - 1, maxY = Math.ceil(H * c.v / f.vmax) - 1;
        let sx = (x + 0.5) * c.h / f.hmax - 0.5, sy = (y + 0.5) * c.v / f.vmax - 0.5;
        sx = sx < 0 ? 0 : sx > maxX ? maxX : sx; sy = sy < 0 ? 0 : sy > maxY ? maxY : sy;
        const x0 = Math.floor(sx), y0 = Math.floor(sy), x1 = Math.min(x0 + 1, maxX), y1 = Math.min(y0 + 1, maxY), ax = sx - x0, ay = sy - y0;
        const o = c.out, s = c.stride;
        const top = o[y0 * s + x0] * (1 - ax) + o[y0 * s + x1] * ax, bot = o[y1 * s + x0] * (1 - ax) + o[y1 * s + x1] * ax;
        return top * (1 - ay) + bot * ay;
    };
    let o = 0;
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const Y = at(cs[0], x, y);
            if (cs.length === 1) { out[o] = out[o + 1] = out[o + 2] = Y; }
            else {
                const cb = at(cs[1], x, y) - 128, cr = at(cs[2], x, y) - 128;
                const r = Y + 1.402 * cr, g = Y - 0.344136 * cb - 0.714136 * cr, b = Y + 1.772 * cb;
                out[o] = r < 0 ? 0 : r > 255 ? 255 : Math.round(r);
                out[o + 1] = g < 0 ? 0 : g > 255 ? 255 : Math.round(g);
                out[o + 2] = b < 0 ? 0 : b > 255 ? 255 : Math.round(b);
            }
            out[o + 3] = 255;
            o += 4;
        }
    }
    return { width: W, height: H, data: out };
}

/**
 * The image reduced to w x h (averaged over each pixel's area), center-cropped to the w:h aspect ratio.
 * img = { width, height, data RGBA }. Returns an RGBA Buffer.
 */
function scaleCrop(img, w, h) {
    const sw = img.width, sh = img.height, src = img.data;
    let cw = sw, ch = sh;
    if (sw / sh > w / h) cw = sh * w / h; else ch = sw * h / w;
    const ox = (sw - cw) / 2, oy = (sh - ch) / 2, fx = cw / w, fy = ch / h;
    const nx = Math.max(1, Math.ceil(fx)), ny = Math.max(1, Math.ceil(fy));
    const out = Buffer.alloc(w * h * 4);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            let r = 0, g = 0, b = 0, n = 0;
            for (let j = 0; j < ny; j++) {
                const sy = Math.min(sh - 1, Math.floor(oy + (y + (j + 0.5) / ny) * fy));
                for (let i = 0; i < nx; i++) {
                    const sx = Math.min(sw - 1, Math.floor(ox + (x + (i + 0.5) / nx) * fx));
                    const p = (sy * sw + sx) * 4;
                    r += src[p]; g += src[p + 1]; b += src[p + 2]; n++;
                }
            }
            const o = (y * w + x) * 4;
            out[o] = Math.round(r / n); out[o + 1] = Math.round(g / n); out[o + 2] = Math.round(b / n); out[o + 3] = 255;
        }
    }
    return out;
}

/**
 * 0.8.23: any cover: PNG (png.js), baseline JPEG (above), and what that cannot handle (progressive, arithmetic...) via
 * jpeg-js (jpeg_prog.js). AntenaPlay puts the episode image in the audio file as the website provides it.
 */
function decode(buf) {
    const P = require('./png');
    if (P.isPng(buf)) return P.decode(buf);
    try { return decodeBaseline(buf); } catch (e) {
        if (!/unsupported/.test(e.message)) throw e;
        const img = require('./jpeg_prog')(buf, { formatAsRGBA: true, useTArray: false, maxResolutionInMP: 4, maxMemoryUsageInMB: 64 });
        return { width: img.width, height: img.height, data: img.data };
    }
}

module.exports = { decode, decodeBaseline, scaleCrop };
