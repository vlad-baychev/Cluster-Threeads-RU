'use strict';
/* node test/doors.test.js - 0.19.4: an open door on the theme's warning row (doors.js). */
const assert = require('assert');
const D = require('../apps/threeads_cluster/doors');
const I = require('../apps/threeads_cluster/i18n');

let n = 0;
function test(name, fn) { fn(); n++; console.log('ok ' + name); }

test('open doors from the signal, names or numbers', () => {
    assert.deepStrictEqual(D.openOf({ statusDoorSwitchDRD: 1, statusDoorSwitchPSD: 0 }), ['FL']);
    assert.deepStrictEqual(D.openOf({ statusDoorSwitchPSDR: 'TUER_OFFEN', statusDoorSwitchDRD: 'TUER_GESCHLOSSEN' }), ['RR']);
    assert.deepStrictEqual(D.openOf({ statusTailgate: 'OFFEN', statusBonnet: 1, statusDoorSwitchDRDR: 1 }), ['RL', 'trunk', 'bonnet']);
    assert.deepStrictEqual(D.openOf({ statusRearWindowHeckscheibe: 1 }), [], 'the rear window is not the tailgate');
    assert.deepStrictEqual(D.openOf(null), []);
    assert.deepStrictEqual(D.openOf({ statusDoorSwitchDRD: 0 }), []);
});

test('the text, in English and Romanian', () => {
    const ro = (x) => I.tr('ro', x);
    assert.strictEqual(D.textOf([]), null);
    assert.strictEqual(D.textOf(['FL']), 'Driver door open');
    assert.strictEqual(D.textOf(['FL'], ro), 'Usa sofer deschisa');
    assert.strictEqual(D.textOf(['trunk'], ro), 'Portbagaj deschis');
    assert.strictEqual(D.textOf(['FL', 'RR'], ro), '2 usi deschise');
    assert.strictEqual(D.textOf(['FL', 'trunk']), 'Doors open');
});

console.log('\n' + n + ' tests OK');
