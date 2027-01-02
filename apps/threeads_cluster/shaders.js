'use strict';
/**
 * shaders.js - what the theme draws, as GLSL ES 1.00 shaders (cluster-render `effect` layers: zero pixels
 * sent, an update = a `uniform` message of a few dozen bytes) and, for each one, its JS twin
 * with the same formula, so preview.js can make PNGs on the PC. When you change one, change both.
 *
 * The shaders are deliberately small: the KOMBI compiles them in its render loop (1.2 s watchdog) and a
 * layer that is too heavy makes it restart (cluster-render README, "Shader pacing", "Loss guard"). 4 new shaders
 * << `shader_burst` (16).
 *
 * Node 8.
 */

/* ---------- shared helpers (GLSL) ---------- */
const COMMON = `#version 100
precision mediump float;
varying vec2 v_uv;
`;

/* ---------- background: black, with the map window and the BMW strip transparent ----------
 * u_size  : panel size (1920, 720)
 * u_rect  : map window x, y, w, h (px)
 * u_shape : corner radius, vignette width, y of the BMW strip, open (1 = map visible, 0 = window filled)
 * u_hole  : BMW window (on-board computer) x, y, w, h; w = 0: none. The hole is made by `cutout`; here only its frame.
 * u_holer : BMW window corner radius
 */
// The divider crosses x > 1024. Keep subpixel precision there whenever the GPU supports it.
// Strip indentation only on the wire to stay within the 4096-byte shader limit.
function backgroundSource(withFooter) {
    // Keep the original program for layouts which do not tint the bottom row.
    const tint = withFooter ? 'uniform vec4 u_footer;\n' : '';
    const strip = withFooter ? 'if (p.y >= u_hole2.y) { gl_FragColor = u_footer; return; }\n' : '';
    return `#version 100
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_rect;
uniform vec4 u_shape;
uniform vec4 u_hole;
uniform float u_holer;
uniform vec4 u_slant;
uniform vec4 u_rev;
uniform vec4 u_hole2;
${tint}uniform vec4 u_opt;
uniform vec2 u_gap;
float rr(vec2 p, vec4 r, float rad) {
    vec2 c = r.xy + r.zw * 0.5;
    vec2 q = abs(p - c) - (r.zw * 0.5 - vec2(rad));
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - rad;
}
void main() {
    vec2 p = v_uv * u_size;
    if (p.y >= u_shape.z) { gl_FragColor = vec4(0.0); return; }
    if (p.x >= u_hole2.x && p.x < u_hole2.x + u_hole2.z &&
        p.y >= u_hole2.y && p.y < u_hole2.y + u_hole2.w) {
        gl_FragColor = vec4(0.0); return;
    }
    ${strip}float d = rr(p, u_rect, u_shape.x);
    float inside = clamp(0.5 - d, 0.0, 1.0);
    float noL = step(u_rect.x, 0.5) * max(step(0.5, u_slant.w), u_opt.y);
    float ex = min(mix(p.x - u_rect.x, 10000.0, noL), u_rect.x + u_rect.z - p.x);
    float ey = u_rect.y + u_rect.w - p.y;
    float hasB = 1.0 - step(u_size.y - 0.5, u_rect.y + u_rect.w);
    float vig = max(0.85 * (1.0 - smoothstep(0.0, u_shape.y, ex)), 0.7 * hasB * (1.0 - smoothstep(0.0, u_shape.y * 0.8, ey)));
    vec3 col = mix(vec3(0.0), vec3(0.043, 0.059, 0.082), inside * (1.0 - u_shape.w));
    float a = mix(1.0, mix(1.0, vig, u_shape.w), inside);
    // Blend the cropped video into the theme background before the M stripes.
    if (u_opt.w > 0.0) {
        float fade = smoothstep(u_opt.w - u_shape.y, u_opt.w, p.x) * u_shape.w;
        col = mix(col, vec3(0.043, 0.059, 0.082), fade);
        a = max(a, fade);
    }
    // Feather only the 16 rows next to a real gap. Never stretch a row of the map.
    vec2 inset = vec2(p.y, u_size.y - p.y) - u_gap;
    vec2 blend = step(vec2(0.5), u_gap) * (1.0 - smoothstep(vec2(0.0), vec2(16.0), inset));
    float seam = max(blend.x, blend.y) * u_shape.w;
    a = max(a, seam);
    col = mix(col, vec3(0.043, 0.059, 0.082), seam / max(a, 0.0001));
    // Contrast for the fixed ETA above a light map, only while the row has text.
    a = max(a, u_opt.z * 0.62 * smoothstep(603.0, 667.0, p.y) * (1.0 - smoothstep(620.0, 790.0, p.x)));
    float onB = step(2.5, min(min(p.x, p.y), min(u_size.x - p.x, u_size.y - p.y)));
    float edge = (1.0 - smoothstep(0.75, 1.75, abs(d))) * onB;
    col = mix(col, mix(vec3(0.165, 0.204, 0.267), vec3(0.0), u_opt.x), edge);
    a = max(a, edge);
    if (u_hole.z > 0.0) {
        float hd = rr(p, u_hole, u_holer);
        a *= clamp(hd + 0.5, 0.0, 1.0);
        float he = 1.0 - smoothstep(0.75, 1.75, abs(hd - 1.0));
        col = mix(col, vec3(0.165, 0.204, 0.267), he);
        a = max(a, he);
    }
    if (u_slant.w > 0.5) {
        float cs = inversesqrt(1.0 + u_slant.y * u_slant.y);
        float sd = ((p.x - u_slant.x) - u_slant.y * p.y) * cs;
        a = max(a, 0.85 * (1.0 - smoothstep(0.0, u_shape.y, -sd)));
        float bw = u_slant.z;
        if (bw > 0.0 && sd > -3.0 * bw - 1.0 && sd < 1.0) {
            float sn = abs(u_slant.y) * cs;
            float w = max(cs, sn), h = max(min(cs, sn), 0.001);
            vec4 d4 = sd + bw * vec4(3.0, 2.0, 1.0, 0.0);
            vec4 s = max(0.5 * (w + h) - abs(d4), 0.0);
            vec4 t = min(s, h);
            vec4 e = 0.5 + sign(d4) * (0.5 - t * (s - 0.5 * t) / (w * h));
            vec3 ink = vec3(0.16, 0.62, 0.86) * (e.x - e.y)
                     + vec3(0.14, 0.22, 0.56) * (e.y - e.z)
                     + vec3(0.89, 0.15, 0.11) * (e.z - e.w);
            float base = a * (1.0 - e.x);
            a = base + e.x;
            col = (col * base + ink) / max(a, 0.0001);
        } else {
            float right = clamp(sd + 0.5, 0.0, 1.0);
            col = mix(col, vec3(0.0), right);
            a = mix(a, 1.0, right);
        }
        if (u_rev.w > 0.0) {
            float qr = sd + 3.0 * u_slant.z;
            float on = clamp(-qr - 4.0 + 0.5, 0.0, 1.0) * clamp(qr + 4.0 + u_rev.w + 0.5, 0.0, 1.0);
            float t = 1.0 - p.y / u_size.y;
            vec3 rc = t >= u_rev.y ? vec3(0.478, 0.122, 0.141) : vec3(0.22, 0.26, 0.32);
            if (t <= u_rev.x && u_rev.z > 0.5) rc = u_rev.x >= u_rev.y ? vec3(0.86, 0.20, 0.17) : vec3(1.0);
            col = mix(col, rc, on);
            a = max(a, on);
        }
    }
    gl_FragColor = vec4(col, a);
}`.replace(/^ +/gm, '');
}
const BG_FS = backgroundSource(false);
const BG_FOOTER_FS = backgroundSource(true);

/* u_slant (B5): the map's slanted edge: x = x of the line at y 0, y = dx/dy (signed tangent of the angle from vertical),
 * z = width of one M stripe (px, perpendicular; 0 = no stripes), w = 1 on. Right of the line: opaque black;
 * the stripes (and the rpm line, u_rev) sit left of it, on the map.
 * u_rev (B5): rpm as a line along the edge, on the map side, filling bottom to top: x = fill (0..1),
 * y = where the red zone starts, z = 1 value known, w = line thickness (px; 0 = none).
 * With u_slant on, the panel's left edge has no vignette; a map reaching the bottom (u_rect down to 720) has none there either.
 * The thin outline is not drawn on the panel edges.
 * u_opt: x = 1 black map outline, y = 1 no vignette at the panel's left edge, z = 1 shade under ETA, w = video right edge.
 * u_gap: distances from the top and bottom of the panel to the video. */

/* ---------- chip with bar (B variants) ----------
 * u_size  : box size (px)
 * u_bar   : bar x, y, w, h within the box (px); w = 0: no bar
 * (in reserve - below u_val.w - or past the red zone - from u_val.y - the filled bar is red)
 * u_bg    : 1 = the chip's rounded background, 0 = bar only (e.g. the rpm in the speed chip, B3)
 * u_val, u_color: as for the dial
 */
const CHIP_FS = COMMON + `
uniform vec2 u_size;
uniform vec4 u_bar;
uniform float u_bg;
uniform vec4 u_val;
uniform vec4 u_color;
float rr(vec2 p, vec2 c, vec2 h, float rad) {
    vec2 q = abs(p - c) - (h - vec2(rad));
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - rad;
}
void main() {
    vec2 p = v_uv * u_size;
    float d = rr(p, u_size * 0.5, u_size * 0.5 - vec2(1.0), 22.0);
    vec4 c = vec4(0.024, 0.035, 0.051, 0.78 * clamp(0.5 - d, 0.0, 1.0) * u_bg);
    float edge = (1.0 - smoothstep(0.5, 1.5, abs(d))) * u_bg;
    c = mix(c, vec4(0.165, 0.204, 0.267, 1.0), edge);
    if (u_bar.z > 0.0) {
        float bd = rr(p, u_bar.xy + u_bar.zw * 0.5, u_bar.zw * 0.5, u_bar.w * 0.5);
        float f = (p.x - u_bar.x) / u_bar.z;
        vec3 bar = vec3(0.133, 0.169, 0.220);
        if (f >= u_val.y || f < u_val.w) bar = vec3(0.478, 0.122, 0.141);
        if (f <= u_val.x && u_val.z > 0.5) bar = (u_val.x < u_val.w || u_val.x >= u_val.y) ? vec3(0.86, 0.20, 0.17) : u_color.rgb;
        float inBar = clamp(0.5 - bd, 0.0, 1.0);
        c = mix(c, vec4(bar, 1.0), inBar);
    }
    gl_FragColor = c;
}`;

/* ---------- subtle shade (B4): a soft dark ellipse under the texts over the map ----------
 * u_size  : layer size (px)
 * u_alpha : opacity at the centre
 */
const SHADE_FS = COMMON + `
uniform vec2 u_size;
uniform float u_alpha;
void main() {
    vec2 q = (v_uv - vec2(0.5)) * 2.0;
    float a = u_alpha * (1.0 - smoothstep(0.0, 1.0, length(q)));
    gl_FragColor = vec4(0.02, 0.03, 0.05, a);
}`;

/* ---------- digits: an r8 atlas with CHARS in equal cells, the codes in u_text ----------
 * u_size  : layer size (px); the text is as tall as the layer
 * u_text  : up to 4 codes (index into CHARS; 99 = empty)
 * u_fmt   : x = number of characters, y = alignment (0 left, 0.5 centre, 1 right), z = cell width / height
 * u_color : text color
 */
/* ---------- oil temperature line (B6): rounded bar, filling from the left ----------
 * u_size  : layer size (px) = the bar
 * u_val   : x = fill (0..1), y = 1 value known
 * u_color : color of the filled part (blue cold, white normal, red too hot); the rest dark grey
 */
const BAR_FS = COMMON + `
uniform vec2 u_size;
uniform vec4 u_val;
uniform vec4 u_color;
void main() {
    vec2 p = v_uv * u_size;
    float r = u_size.y * 0.5;
    vec2 q = abs(p - u_size * 0.5) - (u_size * 0.5 - vec2(r));
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
    float fx = u_val.x * u_size.x;
    // u_val.z = 1: fills from right to left (the rpm in B8)
    vec2 pf = vec2(mix(p.x, u_size.x - p.x, step(0.5, u_val.z)), p.y);
    vec2 qf = abs(pf - vec2(fx * 0.5, r)) - (vec2(fx * 0.5, r) - vec2(r));
    float df = length(max(qf, 0.0)) + min(max(qf.x, qf.y), 0.0) - r;
    float on = clamp(0.5 - df, 0.0, 1.0) * step(0.5, u_val.y) * step(u_size.y, fx);
    vec3 c = mix(vec3(0.22, 0.26, 0.32), u_color.rgb, on);
    gl_FragColor = vec4(c, clamp(0.5 - d, 0.0, 1.0));
}`;

const CHARS = '0123456789.-%';
const DIGITS_FS = COMMON + `
uniform sampler2D u_font;
uniform vec2 u_size;
uniform vec4 u_text;
uniform vec3 u_fmt;
uniform vec4 u_color;
void main() {
    float cw = u_size.y * u_fmt.z;
    float x0 = (u_size.x - cw * u_fmt.x) * u_fmt.y;
    float x = (v_uv.x * u_size.x - x0) / cw;
    float cell = floor(x);
    float code = cell < 0.5 ? u_text.x : cell < 1.5 ? u_text.y : cell < 2.5 ? u_text.z : u_text.w;
    float ok = step(0.0, x) * step(x, u_fmt.x) * step(code, 98.0);
    float ink = texture2D(u_font, vec2((code + fract(x)) / ${CHARS.length}.0, v_uv.y)).r * ok;
    gl_FragColor = vec4(u_color.rgb, u_color.a * ink);
}`;

/* ---------- turn arrow (turn + ETA card) ----------
 * Drawn in 90x90 coordinates (scaled to the box). No loops, only distances to segments.
 * u_size  : box size (px)
 * u_arrow : x = mode (0 nothing, 1 arrow, 2 roundabout, 3 U-turn, 4 destination, 5 "follow route" dot),
 *           y = angle (degrees, clockwise from "straight ahead"; for a roundabout > 360: unknown exit),
 *           z = side (-1 left, +1 right: the U-turn; for a roundabout the direction of traffic), w = unused
 * u_color : color
 */
const ARROW_FS = COMMON + `
uniform vec2 u_size;
uniform vec4 u_arrow;
uniform vec4 u_color;
float seg(vec2 p, vec2 a, vec2 b) {
    vec2 pa = p - a, ba = b - a;
    float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
    return length(pa - ba * h);
}
float head(vec2 p, vec2 at, vec2 dir, float len) {
    vec2 q = p - at;
    float u = dot(q, dir), v = abs(dot(q, vec2(-dir.y, dir.x)));
    return max(-(u + 2.0), v - (len - u) * 0.8) * 0.78;
}
void main() {
    vec2 p = v_uv * u_size * (90.0 / u_size.y);
    float m = u_arrow.x, d = 1000.0, faint = 1000.0;
    float a = radians(u_arrow.y);
    vec2 dir = vec2(sin(a), -cos(a));
    if (m > 0.5 && m < 1.5) {
        vec2 c = vec2(45.0, 50.0), e = c + dir * 22.0;
        d = min(seg(p, vec2(45.0, 84.0), c), seg(p, c, e)) - 5.0;
        d = min(d, head(p, e, dir, 16.0));
    } else if (m < 2.5 && m > 1.5) {
        vec2 c = vec2(45.0, 42.0);
        faint = abs(length(p - c) - 15.0) - 3.0;
        d = seg(p, vec2(45.0, 84.0), vec2(45.0, 57.0)) - 5.0;
        if (u_arrow.y < 360.0) {
            vec2 e = c + dir * 26.0;
            d = min(d, seg(p, c + dir * 15.0, e) - 5.0);
            d = min(d, head(p, e, dir, 13.0));
        }
    } else if (m < 3.5 && m > 2.5) {
        float s = u_arrow.z;
        vec2 c = vec2(45.0, 40.0);
        float arc = p.y < c.y ? abs(length(p - c) - 13.0) : 1000.0;
        d = min(min(seg(p, vec2(45.0 - 13.0 * s, 84.0), vec2(45.0 - 13.0 * s, 40.0)), arc),
                seg(p, vec2(45.0 + 13.0 * s, 40.0), vec2(45.0 + 13.0 * s, 52.0))) - 5.0;
        d = min(d, head(p, vec2(45.0 + 13.0 * s, 52.0), vec2(0.0, 1.0), 16.0));
    } else if (m < 4.5 && m > 3.5) {
        d = min(abs(length(p - vec2(45.0, 40.0)) - 18.0) - 4.0, length(p - vec2(45.0, 40.0)) - 7.0);
        d = min(d, seg(p, vec2(45.0, 58.0), vec2(45.0, 80.0)) - 4.0);
    } else if (m > 4.5) {
        d = length(p - vec2(45.0, 45.0)) - 9.0;
    }
    float k = 90.0 / u_size.y;
    float ink = clamp(0.5 - d / k, 0.0, 1.0);
    float fa = clamp(0.5 - faint / k, 0.0, 1.0) * 0.45;
    gl_FragColor = vec4(u_color.rgb, u_color.a * max(ink, fa));
}`;

/* ---------- lanes (the row under the turn card) ----------
 * Up to 8 lanes in equal cells; in each the lane arrow (white = to follow, grey = other), between them solid
 * or dashed lines, two dots on a side where there are more lanes not shown.
 * u_size  : layer size (px)
 * u_l0/1  : codes of lanes 0-3 / 4-7 (turn.js lanesOf: direction 0-8, +10 = to follow, 9 = no arrow)
 * u_meta  : x = number of lanes, y = solid line mask (bit i = the line left of lane i), z / w = more lanes
 *           on the left / right
 * u_cell  : x = lane width (px), y = alignment (0 left, 0.5 centre)
 */
const LANES_FS = COMMON + `
uniform vec2 u_size;
uniform vec4 u_l0;
uniform vec4 u_l1;
uniform vec4 u_meta;
uniform vec2 u_cell;
float seg(vec2 p, vec2 a, vec2 b) {
    vec2 pa = p - a, ba = b - a;
    float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
    return length(pa - ba * h);
}
void main() {
    vec2 p = v_uv * u_size;
    float H = u_size.y, cw = u_cell.x, n = u_meta.x;
    float x0 = (u_size.x - cw * n) * u_cell.y;
    float fx = (p.x - x0) / cw, c = floor(fx);
    float code = c < 0.5 ? u_l0.x : c < 1.5 ? u_l0.y : c < 2.5 ? u_l0.z : c < 3.5 ? u_l0.w :
        c < 4.5 ? u_l1.x : c < 5.5 ? u_l1.y : c < 6.5 ? u_l1.z : u_l1.w;
    float bright = step(9.5, code), k = code - 10.0 * bright;
    float a = k < 0.5 ? 0.0 : k < 1.5 ? -45.0 : k < 2.5 ? -90.0 : k < 3.5 ? -135.0 : k < 4.5 ? -170.0 :
        k < 5.5 ? 45.0 : k < 6.5 ? 90.0 : k < 7.5 ? 135.0 : 170.0;
    float ar = radians(a);
    vec2 dir = vec2(sin(ar), -cos(ar));
    vec2 o = vec2(x0 + (c + 0.5) * cw, 0.0);
    vec2 j = o + vec2(0.0, 0.52 * H), e = j + dir * 0.18 * H;
    float d = min(seg(p, o + vec2(0.0, 0.84 * H), j), seg(p, j, e)) - 0.045 * H;
    vec2 q = p - e;
    float u = dot(q, dir), v = abs(dot(q, vec2(-dir.y, dir.x)));
    d = min(d, max(-(u + 1.0), v - (0.16 * H - u) * 0.8) * 0.78);
    float on = step(0.0, fx) * step(fx, n) * step(k, 8.5);
    float ink = clamp(0.5 - d, 0.0, 1.0) * on;
    float b = floor(fx + 0.5);
    float solid = mod(floor(u_meta.y / pow(2.0, b)), 2.0);
    float dash = max(solid, step(fract(p.y / (H / 3.0)), 0.55));
    float sep = (1.0 - smoothstep(0.5, 1.5, abs(p.x - x0 - b * cw))) * step(0.0, b) * step(b, n) * dash *
        step(0.12 * H, p.y) * step(p.y, 0.9 * H);
    float dots = 0.0;
    if (u_meta.z > 0.5) dots = max(dots, 1.0 - smoothstep(1.3, 2.3, min(length(p - vec2(x0 - 6.0, 0.5 * H - 5.0)), length(p - vec2(x0 - 6.0, 0.5 * H + 5.0)))));
    if (u_meta.w > 0.5) dots = max(dots, 1.0 - smoothstep(1.3, 2.3, min(length(p - vec2(x0 + n * cw + 6.0, 0.5 * H - 5.0)), length(p - vec2(x0 + n * cw + 6.0, 0.5 * H + 5.0)))));
    vec3 dim = vec3(0.54, 0.59, 0.66);
    vec3 col = mix(dim, vec3(1.0), bright * step(0.01, ink));
    float al = max(ink * mix(0.55, 1.0, bright), max(sep, dots) * 0.5);
    gl_FragColor = vec4(col, al);
}`;

/* ---------- JS twins (same formulas) ---------- */
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const mix = (a, b, t) => a + (b - a) * t;
const step = (e, x) => (x < e ? 0 : 1);
function smooth(e0, e1, x) { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); }
function rr(px, py, cx, cy, hw, hh, rad) {
    const qx = Math.abs(px - cx) - (hw - rad), qy = Math.abs(py - cy) - (hh - rad);
    return Math.sqrt(Math.max(qx, 0) * Math.max(qx, 0) + Math.max(qy, 0) * Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rad;
}
const mix3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

function bg(u) {
    // Opt-in footer tint, only outside the stock mode and gear cutout.
    const footer = u.u_footer;
    const gap = u.u_gap || [0, 0];
    const R = u.u_rect, S = u.u_shape, H = u.u_hole || [0, 0, 0, 0], HR = u.u_holer ? u.u_holer[0] : 0, K = u.u_slant || [0, 0, 0, 0], RV = u.u_rev || [0, 0, 0, 0], H2 = u.u_hole2 || [0, 0, 0, 0], OP = u.u_opt || [0, 0, 0, 0];
    const M3 = [[0.16, 0.62, 0.86], [0.14, 0.22, 0.56], [0.89, 0.15, 0.11]];
    // Project the unit pixel onto the normal. Its coverage is linear in the middle and
    // quadratic at both tips. Differences of adjacent coverages leave no seams.
    const cs = 1 / Math.sqrt(1 + K[1] * K[1]), sn = Math.abs(K[1]) * cs;
    const w = Math.max(cs, sn), h = Math.max(Math.min(cs, sn), 0.001);
    function coverage(d) {
        const s = Math.max(0.5 * (w + h) - Math.abs(d), 0), t = Math.min(s, h);
        return 0.5 + Math.sign(d) * (0.5 - t * (s - 0.5 * t) / (w * h));
    }
    return (px, py) => {
        if (py >= S[2]) return [0, 0, 0, 0];
        if (px >= H2[0] && px < H2[0] + H2[2] && py >= H2[1] && py < H2[1] + H2[3]) return [0, 0, 0, 0];
        if (footer && py >= H2[1]) return footer;
        const d = rr(px, py, R[0] + R[2] / 2, R[1] + R[3] / 2, R[2] / 2, R[3] / 2, S[0]);
        const inside = clamp(0.5 - d, 0, 1);
        const noL = R[0] <= 0.5 && (K[3] > 0.5 || OP[1] > 0.5);
        const ex = Math.min(noL ? 10000 : px - R[0], R[0] + R[2] - px), ey = R[1] + R[3] - py;
        const Z = u.u_size || [1920, 720], hasB = R[1] + R[3] >= Z[1] - 0.5 ? 0 : 1;
        const vig = Math.max(0.85 * (1 - smooth(0, S[1], ex)), 0.7 * hasB * (1 - smooth(0, S[1] * 0.8, ey)));
        let col = mix3([0, 0, 0], [0.043, 0.059, 0.082], inside * (1 - S[3]));
        let a = mix(1, mix(1, vig, S[3]), inside);
        if (OP[3] > 0) {
            const fade = smooth(OP[3] - S[1], OP[3], px) * S[3];
            col = mix3(col, [0.043, 0.059, 0.082], fade);
            a = Math.max(a, fade);
        }
        const seam = Math.max(gap[0] ? 1 - smooth(0, 16, py - gap[0]) : 0,
            gap[1] ? 1 - smooth(0, 16, Z[1] - py - gap[1]) : 0) * S[3];
        if (seam > 0) {
            a = Math.max(a, seam);
            col = mix3(col, [0.043, 0.059, 0.082], seam / Math.max(a, 0.0001));
        }
        a = Math.max(a, (OP[2] || 0) * 0.62 * smooth(603, 667, py) * (1 - smooth(620, 790, px)));
        const onB = Math.min(px, py, Z[0] - px, Z[1] - py) < 2.5 ? 0 : 1;
        const edge = (1 - smooth(0.75, 1.75, Math.abs(d))) * onB;
        col = mix3(col, mix3([0.165, 0.204, 0.267], [0, 0, 0], OP[0]), edge);
        a = Math.max(a, edge);
        if (H[2] > 0) {
            const hd = rr(px, py, H[0] + H[2] / 2, H[1] + H[3] / 2, H[2] / 2, H[3] / 2, HR);
            a *= clamp(hd + 0.5, 0, 1);
            const he = 1 - smooth(0.75, 1.75, Math.abs(hd - 1));
            col = mix3(col, [0.165, 0.204, 0.267], he);
            a = Math.max(a, he);
        }
        if (K[3] > 0.5) {
            const sd = ((px - K[0]) - K[1] * py) * cs;
            a = Math.max(a, 0.85 * (1 - smooth(0, S[1], -sd)));
            if (K[2] > 0 && sd > -3 * K[2] - 1 && sd < 1) {
                const e0 = coverage(sd + 3 * K[2]), e1 = coverage(sd + 2 * K[2]);
                const e2 = coverage(sd + K[2]), e3 = coverage(sd);
                const base = a * (1 - e0);
                a = base + e0;
                col = col.map((c, i) => (c * base + M3[0][i] * (e0 - e1) + M3[1][i] * (e1 - e2) +
                    M3[2][i] * (e2 - e3)) / Math.max(a, 0.0001));
            } else {
                const right = clamp(sd + 0.5, 0, 1);
                col = mix3(col, [0, 0, 0], right);
                a = mix(a, 1, right);
            }
            if (RV[3] > 0) {
                const qr = sd + 3 * K[2], on = clamp(-qr - 4 + 0.5, 0, 1) * clamp(qr + 4 + RV[3] + 0.5, 0, 1);
                const t = 1 - py / (u.u_size ? u.u_size[1] : 720);
                let rc = t >= RV[1] ? [0.478, 0.122, 0.141] : [0.22, 0.26, 0.32];
                if (t <= RV[0] && RV[2] > 0.5) rc = RV[0] >= RV[1] ? [0.86, 0.20, 0.17] : [1, 1, 1];
                col = mix3(col, rc, on);
                a = Math.max(a, on);
            }
        }
        return [col[0], col[1], col[2], a];
    };
}

function chip(u) {
    const S = u.u_size, V = u.u_val, C = u.u_color, B = u.u_bar || [0, 0, 0, 0], BG = u.u_bg ? u.u_bg[0] : 1;
    return (px, py) => {
        const d = rr(px, py, S[0] / 2, S[1] / 2, S[0] / 2 - 1, S[1] / 2 - 1, 22);
        let c = [0.024, 0.035, 0.051], a = 0.78 * clamp(0.5 - d, 0, 1) * BG;
        const edge = (1 - smooth(0.5, 1.5, Math.abs(d))) * BG;
        c = mix3(c, [0.165, 0.204, 0.267], edge); a = mix(a, 1, edge);
        if (B[2] > 0) {
            const bd = rr(px, py, B[0] + B[2] / 2, B[1] + B[3] / 2, B[2] / 2, B[3] / 2, B[3] / 2);
            const f = (px - B[0]) / B[2];
            let bar = [0.133, 0.169, 0.220];
            if (f >= V[1] || f < (V[3] || 0)) bar = [0.478, 0.122, 0.141];
            if (f <= V[0] && V[2] > 0.5) bar = (V[0] < (V[3] || 0) || V[0] >= V[1]) ? [0.86, 0.20, 0.17] : C;
            const inBar = clamp(0.5 - bd, 0, 1);
            c = mix3(c, bar, inBar); a = mix(a, 1, inBar);
        }
        return [c[0], c[1], c[2], a];
    };
}

function bar(u) {
    const S = u.u_size, V = u.u_val || [0, 0, 0, 0], C = u.u_color || [1, 1, 1, 1], r = S[1] / 2, fx = V[0] * S[0];
    return (px, py) => {
        const d = rr(px, py, S[0] / 2, S[1] / 2, S[0] / 2, S[1] / 2, r);
        const qx = V[2] > 0.5 ? S[0] - px : px;
        const df = fx > 0 ? rr(qx, py, fx / 2, r, fx / 2, r, r) : 1;
        const on = clamp(0.5 - df, 0, 1) * (V[1] > 0.5 ? 1 : 0) * (fx >= S[1] ? 1 : 0);
        const c = mix3([0.22, 0.26, 0.32], C, on);
        return [c[0], c[1], c[2], clamp(0.5 - d, 0, 1)];
    };
}

function shade(u) {
    const S = u.u_size, A = u.u_alpha ? u.u_alpha[0] : 0;
    return (px, py) => {
        const qx = (px / S[0] - 0.5) * 2, qy = (py / S[1] - 0.5) * 2;
        return [0.02, 0.03, 0.05, A * (1 - smooth(0, 1, Math.sqrt(qx * qx + qy * qy)))];
    };
}

/** atlas: { w, h, d (Uint8Array r8) } with CHARS.length cells horizontally. */
function digits(u, atlas) {
    const S = u.u_size, T = u.u_text, F = u.u_fmt, C = u.u_color, n = CHARS.length;
    return (px, py) => {
        const cw = S[1] * F[2], x0 = (S[0] - cw * F[0]) * F[1], x = (px - x0) / cw, cell = Math.floor(x);
        const code = cell < 0.5 ? T[0] : cell < 1.5 ? T[1] : cell < 2.5 ? T[2] : T[3];
        const ok = step(0, x) * step(x, F[0]) * step(code, 98);
        if (!ok) return [C[0], C[1], C[2], 0];
        const ax = Math.min(atlas.w - 1, Math.floor((code + (x - cell)) / n * atlas.w));
        const ay = Math.min(atlas.h - 1, Math.floor(py / S[1] * atlas.h));
        return [C[0], C[1], C[2], C[3] * atlas.d[ay * atlas.w + ax] / 255];
    };
}

function arrow(u) {
    const Z = u.u_size, A = u.u_arrow, C = u.u_color;
    const len = (x, y) => Math.sqrt(x * x + y * y);
    const seg = (px, py, ax, ay, bx, by) => {
        const pax = px - ax, pay = py - ay, bax = bx - ax, bay = by - ay;
        const h = clamp((pax * bax + pay * bay) / (bax * bax + bay * bay), 0, 1);
        return len(pax - bax * h, pay - bay * h);
    };
    const head = (px, py, ax, ay, dx, dy, l) => {
        const qx = px - ax, qy = py - ay, uu = qx * dx + qy * dy, vv = Math.abs(qx * -dy + qy * dx);
        return Math.max(-(uu + 2), vv - (l - uu) * 0.8) * 0.78;
    };
    const m = A[0], a = A[1] * Math.PI / 180, dx = Math.sin(a), dy = -Math.cos(a), s = A[2], k = 90 / Z[1];
    return (X, Y) => {
        const px = X * k, py = Y * k;
        let d = 1000.0, faint = 1000.0;
        if (m > 0.5 && m < 1.5) {
            const ex = 45 + dx * 22, ey = 50 + dy * 22;
            d = Math.min(seg(px, py, 45, 84, 45, 50), seg(px, py, 45, 50, ex, ey)) - 5;
            d = Math.min(d, head(px, py, ex, ey, dx, dy, 16));
        } else if (m < 2.5 && m > 1.5) {
            faint = Math.abs(len(px - 45, py - 42) - 15) - 3;
            d = seg(px, py, 45, 84, 45, 57) - 5;
            if (A[1] < 360) {
                const ex = 45 + dx * 26, ey = 42 + dy * 26;
                d = Math.min(d, seg(px, py, 45 + dx * 15, 42 + dy * 15, ex, ey) - 5);
                d = Math.min(d, head(px, py, ex, ey, dx, dy, 13));
            }
        } else if (m < 3.5 && m > 2.5) {
            const arc = py < 40 ? Math.abs(len(px - 45, py - 40) - 13) : 1000.0;
            d = Math.min(Math.min(seg(px, py, 45 - 13 * s, 84, 45 - 13 * s, 40), arc), seg(px, py, 45 + 13 * s, 40, 45 + 13 * s, 52)) - 5;
            d = Math.min(d, head(px, py, 45 + 13 * s, 52, 0, 1, 16));
        } else if (m < 4.5 && m > 3.5) {
            d = Math.min(Math.abs(len(px - 45, py - 40) - 18) - 4, len(px - 45, py - 40) - 7);
            d = Math.min(d, seg(px, py, 45, 58, 45, 80) - 4);
        } else if (m > 4.5) {
            d = len(px - 45, py - 45) - 9;
        }
        const ink = clamp(0.5 - d / k, 0, 1), fa = clamp(0.5 - faint / k, 0, 1) * 0.45;
        return [C[0], C[1], C[2], C[3] * Math.max(ink, fa)];
    };
}

function lanes(u) {
    const Z = u.u_size, L0 = u.u_l0, L1 = u.u_l1, M = u.u_meta, CE = u.u_cell;
    const H = Z[1], cw = CE[0], n = M[0], x0 = (Z[0] - cw * n) * CE[1];
    const codes = L0.concat(L1), ANG = [0, -45, -90, -135, -170, 45, 90, 135, 170];
    const len = (x, y) => Math.sqrt(x * x + y * y);
    const seg = (px, py, ax, ay, bx, by) => {
        const pax = px - ax, pay = py - ay, bax = bx - ax, bay = by - ay;
        const h = clamp((pax * bax + pay * bay) / (bax * bax + bay * bay), 0, 1);
        return len(pax - bax * h, pay - bay * h);
    };
    return (px, py) => {
        const fx = (px - x0) / cw, c = Math.floor(fx);
        const code = codes[clamp(c, 0, 7)], bright = step(9.5, code), k = code - 10 * bright;
        const a = ANG[clamp(Math.round(k), 0, 8)] * Math.PI / 180, dx = Math.sin(a), dy = -Math.cos(a);
        const ox = x0 + (c + 0.5) * cw, jy = 0.52 * H, ex = ox + dx * 0.18 * H, ey = jy + dy * 0.18 * H;
        let d = Math.min(seg(px, py, ox, 0.84 * H, ox, jy), seg(px, py, ox, jy, ex, ey)) - 0.045 * H;
        const qx = px - ex, qy = py - ey, uu = qx * dx + qy * dy, vv = Math.abs(qx * -dy + qy * dx);
        d = Math.min(d, Math.max(-(uu + 1), vv - (0.16 * H - uu) * 0.8) * 0.78);
        const on = step(0, fx) * step(fx, n) * step(k, 8.5);
        const ink = clamp(0.5 - d, 0, 1) * on;
        const b = Math.floor(fx + 0.5);
        const solid = Math.floor(M[1] / Math.pow(2, b)) % 2;
        const fr = py / (H / 3) - Math.floor(py / (H / 3));
        const dash = Math.max(solid, step(fr, 0.55));
        const sep = (1 - smooth(0.5, 1.5, Math.abs(px - x0 - b * cw))) * step(0, b) * step(b, n) * dash * step(0.12 * H, py) * step(py, 0.9 * H);
        let dots = 0;
        const dd = (cx) => Math.min(len(px - cx, py - (0.5 * H - 5)), len(px - cx, py - (0.5 * H + 5)));
        if (M[2] > 0.5) dots = Math.max(dots, 1 - smooth(1.3, 2.3, dd(x0 - 6)));
        if (M[3] > 0.5) dots = Math.max(dots, 1 - smooth(1.3, 2.3, dd(x0 + n * cw + 6)));
        const col = bright && ink > 0.01 ? [1, 1, 1] : [0.54, 0.59, 0.66];
        return [col[0], col[1], col[2], Math.max(ink * mix(0.55, 1, bright), Math.max(sep, dots) * 0.5)];
    };
}

/** The codes for u_text and u_fmt.x from a string ("1.8" -> [1, 10, 8, 99], 3). */
function encode(s) {
    const out = [99, 99, 99, 99];
    const str = String(s).slice(0, 4);
    for (let i = 0; i < str.length; i++) { const k = CHARS.indexOf(str[i]); out[i] = k < 0 ? 99 : k; }
    return { text: out, len: str.length };
}

module.exports = { BG_FS, BG_FOOTER_FS, CHIP_FS, SHADE_FS, BAR_FS, DIGITS_FS, ARROW_FS, LANES_FS, CHARS, encode, js: { bg, chip, shade, bar, digits, arrow, lanes } };
