'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const I = require('../apps/threeads_cluster/i18n');
const T = require('../apps/threeads_cluster/turn');
const A = require('../apps/threeads_cluster/art');
const { Theme } = require('../apps/threeads_cluster/theme');
const { FakeCR } = require('../apps/threeads_cluster/fake_cr');
const { compose, fakeMap } = require('../apps/threeads_cluster/preview');
let n = 0;
function test(name, fn) { fn(); n++; console.log('ok ' + name); }

test('all existing dynamic translation keys have Russian equivalents', () => {
    Object.keys(I.RO).forEach((key) => assert.ok(I.RU[key], key));
    assert.strictEqual(I.of('ru'), 'ru');
    assert.strictEqual(I.tr('ru', 'Start theme'), 'Включить приборку');
});
test('Cyrillic is preserved in street names, media and warnings', () => {
    const text = 'Ёлочная улица — съезд на МКАД';
    assert.strictEqual(T.clean(text), text);
    assert.strictEqual(T.clean('Дверь водителя открыта'), 'Дверь водителя открыта');
});
test('all Russian messages have usable glyphs on the cluster and centre display', () => {
    const cluster = A.turnFonts('ru').small;
    assert.ok(cluster.w * cluster.h < 256 * 1024, 'Russian atlas fits original upload budget');
    const glyphs = new Set(cluster.glyphs.split(' ').map((x) => Number(x.split(':')[0])));
    const centre = require('../kit/runtime/fonts').get('label', 32, 'Приборка');
    Object.keys(I.RU).forEach((key) => Array.from(I.RU[key]).forEach((ch) => {
        if (/[\u0400-\u04ff]/.test(ch)) {
            assert.ok(glyphs.has(ch.codePointAt(0)), ch + ' in ' + key);
            const g = centre.glyphs[ch.codePointAt(0)];
            assert.ok(g && g[2] > 0 && g[3] > 0, 'centre ' + ch);
        }
    }));
    assert.ok(A.label('км/ч', 100, 30).some((b) => b > 0));
});
test('route quantities use Russian without modifying the route', () => {
    T.setLang('ru');
    const m = { kind: 'turn', dir: 'RIGHT', dist: '300', unit: 'm', road: 'Тверская улица' };
    const before = JSON.stringify(m);
    const card = T.cardView(m, { travelS: 720, distM: 1900 }, Date.UTC(2026, 11, 11, 12), () => 10, 800);
    assert.strictEqual(card.dist, '300 м');
    assert.strictEqual(card.road, m.road);
    assert.ok(card.left.indexOf('мин') >= 0, card.left);
    assert.ok(card.km.indexOf('км') >= 0, card.km);
    assert.strictEqual(JSON.stringify(m), before);
    assert.ok(T.dateRO(Date.UTC(2026, 11, 11, 12)).indexOf('Пятница') === 0);
    T.setLang('en');
});
test('Russian source package and generated preview include the actual translation and font', () => {
    const root = path.join(__dirname, '..');
    const spec = require('../apps/threeads_cluster/app.json');
    assert.strictEqual(spec.settings.find((s) => s.key === 'lang').default, 'ru');
    const stage = path.join(root, 'dist/threeads_cluster/source/javascript');
    const shipped = require(path.join(stage, 'i18n.js'));
    assert.strictEqual(shipped.tr('ru', 'Stop theme'), I.RU['Stop theme']);
    assert.ok(fs.existsSync(path.join(stage, 'kit/fonts/cyrillic.json')));
    const built = require(path.join(stage, '../package.json'));
    assert.strictEqual(built.version, spec.version, 'Store catalog, output and built package versions match');
    const strings = fs.readFileSync(path.join(stage, 'kit/locale.json'), 'utf8');
    assert.ok(strings.indexOf('Настройки') >= 0);
});
test('all Russian weekday dates fit the existing clock area', () => {
    const clock = require('../apps/threeads_cluster/layout').B8.clock;
    const font = A.turnFonts('ru').small;
    I.days('ru').forEach((day) => assert.ok(font.width(day + ', 11.12.2026 14:00', clock.em) <= clock.w, day));
});
test('HUD keeps Russian road names and localizes the distance', () => {
    const HudNav = require('../apps/threeads_cluster/hud-nav');
    const cv = new A.Canvas(200, 76), seen = [], text = cv.text.bind(cv);
    cv.text = function (s) { seen.push(s); return text.apply(null, arguments); };
    HudNav.drawNav(cv, { kind: 'turn', dir: 'RIGHT', dist: '300', unit: 'm', road: 'Тверская' }, { lang: 'ru' });
    assert.ok(seen.indexOf('Тверская') >= 0, seen.join('|'));
    assert.ok(seen.indexOf('м') >= 0, seen.join('|'));
});
test('Russian layer text reaches renderer: navigation, date, warning and volume', () => {
    const cr = new FakeCR();
    const th = new Theme(cr, { lang: 'ru', timers: false, now: () => Date.UTC(2026, 11, 11, 12) }).build();
    cr.serviceHost('panel');
    th.setValues(0, 900); th.setTemps(3, 88); th.setRange(480); th.setTank(52); th.setCons(8.3, null);
    th.setMedia({ show: true, title: 'Русская песня', artist: 'Исполнитель', radio: false });
    th.setVolume(12);
    th.setWarn({ level: 'yellow', text: 'Driver door open', fresh: true, more: 0 });
    th.setTurn({ kind: 'turn', dir: 'RIGHT', dist: '300', unit: 'm', road: 'Тверская улица' }, { travelS: 720, distM: 1900 });
    const texts = Array.from(cr.layers.values()).map((l) => l.text).filter(Boolean);
    ['Тверская улица', 'Громкость 12', 'Открыта дверь водителя'].forEach((s) => assert.ok(texts.indexOf(s) >= 0, s));
    const out = process.env.RU_PREVIEW_DIR || path.join(__dirname, '../../preview');
    if (!fs.existsSync(out)) fs.mkdirSync(out);
    fs.writeFileSync(path.join(out, 'threeads-ru.png'), compose(cr, fakeMap(), true).png());
    th.setWarn(null); th.setBc(2); th.setAvgSpeed(58); th.setInstCons({ n: 6.8, u: 'l/100' });
    fs.writeFileSync(path.join(out, 'threeads-ru-consumption.png'), compose(cr, fakeMap(), true).png());
});
console.log('\n' + n + ' Russian integration tests OK');
