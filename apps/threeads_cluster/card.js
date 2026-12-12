'use strict';
/**
 * 0.18.0: the picture on the HUD (from the HUD Navigation app): the turn (Redline's hud-nav.js: arrow, distance,
 * street or lanes) and below it the arrival time and the time left, right-aligned, on black (see-through on the glass).
 *
 *   [arrow] 450 m
 *           Example Street
 *               14:35 | 12 min
 *
 * drawCard(cv, m, eta, opts): cv a Canvas CW x CH (cleared here); m nav.js's object or null; eta { at, left } or null.
 * Returns true when it drew something.
 */
const { Canvas, withAlpha } = (() => { try { return require('./kit/canvas'); } catch (e) { return require('../../kit/runtime/canvas'); } })();   // ./kit in the build, the repo's kit in the tests
const HudNav = require('./hud-nav');
const { PALETTES } = require('./palettes');

const CW = HudNav.NW, NAV_H = HudNav.NH, ETA_H = 28, CH = NAV_H + ETA_H;
const AT = 24, LEFT = 20, SEP = 14;
const BOLD = { font: 'bold', literal: true }, LABEL = { font: 'label', literal: true };

const I = require('./i18n');
let navCv = null;

function drawCard(cv, m, eta, opts) {
    cv.clear();
    if (!m && !eta) return false;
    const pal = (opts && opts.palette) || 'colour';
    const lang = opts && opts.lang;
    if (eta && lang === 'ru') eta = { at: eta.at, left: I.quantity(lang, eta.left) };
    if (m) {
        if (!navCv) navCv = new Canvas(CW, NAV_H);
        HudNav.drawNav(navCv, m, { palette: pal, lang: lang });
        cv.blit(navCv, 0, 0);
    }
    if (eta) {
        const col = (PALETTES[pal] || PALETTES.colour).text;
        const y = NAV_H + ETA_H - 6;
        const lw = cv.textWidth(eta.left, LEFT, LABEL), aw = cv.textWidth(eta.at, AT, BOLD);
        let x = CW - 2 - lw;
        cv.text(eta.left, x, y, LEFT, withAlpha(col, 0.85), LABEL);
        x -= SEP;
        cv.fillRect(x + SEP / 2 - 1, y - 18, 2, 18, withAlpha(col, 0.5));
        x -= aw;
        cv.text(eta.at, x, y, AT, col, BOLD);
    }
    return true;
}

/** What the picture depends on (the same key: the same picture). */
function cardKey(m, eta, opts) {
    const p = opts && opts.palette;
    return (m ? HudNav.navKey(m, { palette: p }) : '-') + '#' + (eta ? eta.at + '|' + eta.left : '-') + '#' + p + '#' + (opts && opts.lang || 'en');
}

/** The sample shown for 10 s when the HUD is switched on, and in the tests. */
const SAMPLE = { m: HudNav.SAMPLE, eta: { at: '14:35', left: '12 min' } };

module.exports = { drawCard, cardKey, SAMPLE, CW, CH, NAV_H };
