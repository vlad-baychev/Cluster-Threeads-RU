'use strict';
/**
 * doors.js (0.19.4) - an open door on the theme's warning row.
 *
 * The car does not send an open door as a Check Control message (seen in the car, 10.12.2026: BMW shows it only in its
 * own picture, which our panel covers). So we read de.bmw.body.DoorsWindowsRoofMirrors CentralLockingSystemAndPanelStatus,
 * as the "Ambient lights" app does (works in the car): statusDoorSwitchDRD / PSD / DRDR / PSDR = 1 or ..._OFFEN.
 * The tailgate and the bonnet: their field names are not known here, so any field named like them (Heck / Tailgate /
 * Trunk, Haube / Bonnet / Hood) with an open value counts; the log shows the first raw value to check.
 *
 *   openOf(v)          -> ['FL', 'RR', 'trunk', ...]
 *   textOf(list, tr)   -> 'Driver door open' / '2 doors open' / null
 */
const DOORS = { statusDoorSwitchDRD: 'FL', statusDoorSwitchPSD: 'FR', statusDoorSwitchDRDR: 'RL', statusDoorSwitchPSDR: 'RR' };
const ORDER = ['FL', 'FR', 'RL', 'RR', 'trunk', 'bonnet'];
const TEXT = { FL: 'Driver door open', FR: 'Passenger door open', RL: 'Rear left door open', RR: 'Rear right door open',
    trunk: 'Tailgate open', bonnet: 'Bonnet open' };

const isOpen = (x) => x === 1 || x === true || /(^|_)(OFFEN|OPEN|GEOEFFNET)$/i.test(String(x));

function openOf(v) {
    if (!v || typeof v !== 'object') return [];
    const out = {};
    Object.keys(v).forEach((k) => {
        if (!isOpen(v[k])) return;
        if (DOORS[k]) out[DOORS[k]] = true;
        else if (/heck|tailgate|trunk|kofferraum/i.test(k) && !/scheibe|window|wiper/i.test(k)) out.trunk = true;
        else if (/haube|bonnet|hood/i.test(k)) out.bonnet = true;
    });
    return ORDER.filter((d) => out[d]);
}

function textOf(list, tr) {
    const t = tr || ((x) => x);
    if (!list || !list.length) return null;
    if (list.length === 1) return t(TEXT[list[0]]);
    const doors = list.filter((d) => ORDER.indexOf(d) < 4).length;
    if (doors === list.length) return doors + ' ' + t('doors open');
    return t('Doors open');
}

module.exports = { openOf, textOf, TEXT };
