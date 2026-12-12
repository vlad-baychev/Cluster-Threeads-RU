'use strict';
/** Russian fork: dynamic cluster and centre-screen strings.
 * Russian menu resources are selected at build time (--language ru).
 * Check Control message names come from the car in its iDrive language.
 */
const LANGS = ['en', 'ro', 'th', 'ru'];
const RU = require('./ru');

const RO = {
    // cluster
    'Connect your phone (CarPlay / Android Auto)': 'Conecteaza telefonul (CarPlay / Android Auto)',
    'Volume ': 'Volum ',
    'PRESSURE': 'PRESIUNE',
    'CONSUMPTION': 'CONSUM',
    'instant': 'instant',
    'avg speed': 'viteza medie',
    'l/100 km average': 'l/100 km mediu',
    'mpg average': 'mpg mediu',
    'then': 'apoi',
    'Exit ': 'Iesirea ',
    'Stop': 'Oprire',
    'Destination': 'Destinatia',
    'Warning': 'Avertizare',
    // the app's screen
    'Start theme': 'Porneste tema',
    'Stop theme': 'Opreste tema',
    'Yes, share': 'Da, trimite',
    'No': 'Nu',
    'Cluster theme': 'Tema de cluster',
    'ON': 'PORNITA',
    'OFF': 'OPRITA',
    'Map': 'Harta',
    'Loop guard': 'Garda anti-bucla',
    'Speed / rpm': 'Viteza / turatia',
    'Guidance': 'Ghidare',
    'Destination (keys)': 'Destinatie (chei)',
    'nothing yet': 'nimic inca',
    'Range / consumption': 'Autonomie / consum',
    'Version': 'Versiune',
    'Data sharing: ': 'Trimitere date: ',
    'on': 'da',
    'off': 'nu',
    'outside ': 'afara ',
    '   oil ': '   ulei ',
    'missing (install Maps on cluster)': 'lipseste (instaleaza Maps on cluster)',
    'found': 'gasit',
    'connecting...': 'ma conectez...',
    'waiting for Maps on cluster': 'astept Maps on cluster',
    'in panel': 'in panel',
    'gone': 'plecata',
    'no route': 'fara ruta',
    'HUD not found (retry in 5 min)': 'HUD negasit (reincearca la 5 min)',
    'Last drive': 'Ultimul drum',
    'Driver door open': 'Usa sofer deschisa',
    'Passenger door open': 'Usa pasager deschisa',
    'Rear left door open': 'Usa spate stanga deschisa',
    'Rear right door open': 'Usa spate dreapta deschisa',
    'Tailgate open': 'Portbagaj deschis',
    'Bonnet open': 'Capota deschisa',
    'doors open': 'usi deschise',
    'Doors open': 'Usi deschise',
    // the data sharing question
    'Help improve Cluster Threeads': 'Ajuta la imbunatatirea Cluster Threeads',
    'With your OK, the theme sends to its developer:': 'Cu acordul tau, tema trimite dezvoltatorului:',
    'the car\'s VIN and its control units (model, engine, software versions)': 'VIN-ul masinii si modulele ei (model, motor, versiuni de software)',
    'traffic signs read by the camera, with their position relative to the car (no GPS)': 'indicatoarele citite de camera, cu pozitia fata de masina (fara GPS)',
    'map and theme problems, with the app\'s log': 'problemele hartii si ale temei, cu logul aplicatiei',
    'Never sent:': 'Nu se trimit niciodata:',
    'your location or destinations': 'locul unde esti sau destinatiile',
    'music, radio, contacts': 'muzica, radio, contacte',
    'camera images': 'imagini de la camere',
    'You can change it any time: Settings > Data sharing. The theme works either way.':
        'Poti schimba oricand: Setari > Data sharing. Tema merge oricum.',
};

// 0.21.0 (a user in Thailand, 11.12.2026): the texts drawn on the cluster; the status screen and the data sharing question
// stay in English (the kit's fonts have no Thai)
const TH = {
    'Connect your phone (CarPlay / Android Auto)': 'เชื่อมต่อโทรศัพท์ (CarPlay / Android Auto)',
    'Volume ': 'ระดับเสียง ',
    'PRESSURE': 'แรงดันลมยาง',
    'CONSUMPTION': 'อัตราสิ้นเปลือง',
    'instant': 'ขณะนี้',
    'avg speed': 'ความเร็วเฉลี่ย',
    'l/100 km average': 'l/100 km เฉลี่ย',
    'mpg average': 'mpg เฉลี่ย',
    'then': 'จากนั้น',
    'Exit ': 'ทางออก ',
    'Stop': 'จุดแวะ',
    'Destination': 'จุดหมาย',
    'Warning': 'คำเตือน',
    'Last drive': 'การขับขี่ล่าสุด',
    'Driver door open': 'ประตูคนขับเปิดอยู่',
    'Passenger door open': 'ประตูผู้โดยสารเปิดอยู่',
    'Rear left door open': 'ประตูหลังซ้ายเปิดอยู่',
    'Rear right door open': 'ประตูหลังขวาเปิดอยู่',
    'Tailgate open': 'ฝาท้ายเปิดอยู่',
    'Bonnet open': 'ฝากระโปรงหน้าเปิดอยู่',
    'doors open': 'ประตูเปิดอยู่',
    'Doors open': 'ประตูเปิดอยู่',
};

const DAYS = {
    ru: ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'],
    en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
    ro: ['Duminica', 'Luni', 'Marti', 'Miercuri', 'Joi', 'Vineri', 'Sambata'],
    th: ['วันอาทิตย์', 'วันจันทร์', 'วันอังคาร', 'วันพุธ', 'วันพฤหัสบดี', 'วันศุกร์', 'วันเสาร์'],
};

const of = (lang) => (LANGS.indexOf(lang) >= 0 ? lang : 'en');

function tr(lang, text) {
    const d = { ro: RO, th: TH, ru: RU }[of(lang)];
    return d && Object.prototype.hasOwnProperty.call(d, text) ? d[text] : text;
}

function days(lang) { return DAYS[of(lang)]; }

/** Localize quantities without changing the numeric value or navigation data. */
function quantity(lang, text) {
    if (of(lang) !== 'ru') return text;
    return String(text).replace(/km\/h|l\/100 km|l\/h|km|rpm|bar|kPa|min|h|m|l/g, function (unit, at, full) {
        const before = at ? full[at - 1] : '', after = full[at + unit.length] || '';
        return /[A-Za-z]/.test(before) || /[A-Za-z]/.test(after) ? unit : tr(lang, unit);
    });
}

/** Human-readable diagnostics; signal names, settings and logs keep their original identifiers. */
function status(lang, value) {
    const text = tr(lang, value);
    if (of(lang) !== 'ru' || text !== value) return text;
    const replacements = [
        [/^radio preset /, 'радиостанция '], [/^none \(covers\/: /, 'нет (обложки/: '],
        [/empty\)/, 'пусто)'], [/ old\)/, ' назад)'], [/ B, not jpg\/png/, ' Б, не jpg/png'],
        [/^error /, 'ошибка '], [/^raw /, 'исх. '],
        [/\barrival\b/g, 'прибытие'], [/\broundabout\b/g, 'круговое движение'],
        [/\bturn\b/g, 'поворот'], [/\bdestination\b/g, 'пункт назначения'],
        [/\bmerge\b/g, 'слияние'], [/\bfork\b/g, 'развилка'], [/\bexit\b/g, 'съезд'],
        [/\bRIGHT\b/g, 'направо'], [/\bLEFT\b/g, 'налево'], [/\bSTRAIGHT_ON\b/g, 'прямо'],
        [/\blanes\b/g, 'полосы'], [/\bafter\b/g, 'через'], [/\bthen\b/g, 'затем']
    ];
    let out = String(text);
    replacements.forEach(function (pair) { out = out.replace(pair[0], pair[1]); });
    return quantity(lang, out);
}

module.exports = { tr, days, of, LANGS, RO, TH, RU, quantity, status };
