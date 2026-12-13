'use strict';
// node test/gear_ru.test.js
const assert = require('assert');
const { Theme } = require('../apps/threeads_cluster/theme');
const { FakeCR } = require('../apps/threeads_cluster/fake_cr');

// Measure the actual glyphs before clipping, using the renderer's rounded line
// height and right alignment. A wide transparent layer alone does not cover P.
function bounds(cr, layer) {
    const o = layer.opts, font = cr.layers.get(o.font), scale = (o.size || o.h) / font.opts.line;
    const glyphs = Array.from(layer.text, (ch) => {
        const g = font.glyphs[ch.codePointAt(0)];
        assert.ok(g, 'missing glyph: ' + ch);
        return g;
    });
    assert.ok(glyphs.length && glyphs.length <= o.max);
    assert.strictEqual(o.align, 'right');
    assert.ok(o.opacity == null || o.opacity > 0);
    const width = glyphs.reduce((sum, g, i) => sum + g[6] * scale + (i ? o.spacing : 0), 0);
    let pen = Math.round(o.w - width), left = Infinity, right = -Infinity;
    glyphs.forEach((g) => {
        const x = Math.round(pen + g[4] * scale);
        if (g[2] && g[3]) {
            left = Math.min(left, x);
            right = Math.max(right, x + Math.ceil(g[2] * scale));
        }
        pen += g[6] * scale + o.spacing;
    });
    assert.ok(left >= 0 && right <= o.w, 'clipped text: ' + layer.text);
    assert.ok(o.x >= 1450, 'text layer overlaps the gear window');
    return { left: o.x + left, right: o.x + right, text: layer.text, color: o.color };
}

function exercise(units) {
    let now = 0;
    const cr = new FakeCR();
    const th = new Theme(cr, { lang: 'ru', units: units, timers: false, now: () => now }).build();
    const r = th.refs.info, K = th.v.info;
    function check(rpm, range, tank, cons, expected, color) {
        now += 1000;
        th.setValues(0, rpm);
        th.setRange(range);
        th.setTank(tank);
        th.setCons(cons);
        const row = [r.text].concat(r.mid, r.post).map((id) => cr.layers.get(id))
            .filter((l) => l.opts.visible).map((l) => bounds(cr, l));
        assert.deepStrictEqual(row.map((part) => part.text.replace(/ +/g, ' ')), expected);
        assert.deepStrictEqual(row.map((part) => part.color), [color || K.color, K.color]);
        assert.ok(row[0].left >= 1450, expected.join(' ') + ' enters the BMW gear area at x=' + row[0].left);
        assert.ok(row[0].right < row[1].left, 'values run together');
        return row;
    }
    try {
        if (units === 'metric') {
            const photo = () => check(700, 217, 33, 14.2, ['217 км', '33% 14.2 л']);
            const initial = photo();
            th.setEngineNumbers(true, 94, 1820);
            const exact = cr.layers.get(th.refs.engineNumbers.rpm);
            assert.ok(exact.opts.visible && exact.text === '1820 об/мин');
            const trip = () => check(1820, 357, 68, 10.2, ['357 км', '68% 10.2 л']);
            const withDigits = trip();
            th.setEngineNumbers(false);
            assert.ok(!exact.opts.visible);
            assert.deepStrictEqual(trip(), withDigits);
            now += 1000;
            const prev = th.bot.parts;
            th.setValues(75, 4300);
            assert.strictEqual(th.bot.parts, prev, 'RPM updates never reflow the range and fuel row');
            check(2200, 1050, 100, 12.4, ['1050 км', '100% 12.4 л']);
            check(2200, 99, 100, 12.4, ['99 км', '100% 12.4 л'], K.rangeWarn.yellow);
            check(2200, 49, 100, 12.4, ['49 км', '100% 12.4 л'], K.rangeWarn.red);
            assert.deepStrictEqual(photo(), initial, 'normal spacing and color return after the long row');
        } else {
            check(2200, 1690, 100, 2, ['1050 mi', units === 'us' ? '100% 118 mpg' : '100% 141 mpg']);
        }
    } finally { th.stop(); }
}

['metric', 'us', 'uk'].forEach(exercise);
console.log('ok Russian bottom row leaves the BMW gear area clear');
