// SPDX-License-Identifier: MIT
'use strict';

// Local evidence only. A diagnostic code is never a calibrated speed and
// cannot be read back by the cluster renderer, QR page or navigation sender.
const TTL = 15 * 60 * 1000;
const describe = (v, now) => v && now >= v.at && now - v.at < TTL ? v.text : '';
const code = v => Number.isInteger(v) && v > 0 && v < 65535 ? String(v) : '';
function link(display) {
    const s = display.session;
    if (!s) return 'выкл.';
    if (s.failed) return 'ошибка подключения';
    if (s.available === false) return 'нет связи';
    if (!s.ready) return 'подключение';
    if (s.readOnly) return s.events ? 'опрос' : 'опрос без ответа';
    return s.events ? 'есть данные' : 'нет пакетов';
}

class Trace {
    constructor(now) {
        this.now = now;
        this.clear();
    }
    clear() {
        this.hud = this.request = this.primary = null;
        this.dassFrames = 0;
    }
    display(v) {
        if (!v || v.mode !== 'LIM') return;
        const n = code(v.speedRaw);
        this.primary = { at: this.now(), text: !n ? 'LIM без кода' :
            (v.speedMetric ? 'LIM · код ' : 'единицы не сверены · код ') + n };
    }
    legacy(v, row) {
        if (!row.lim) return;
        // The HUD unit is not defined in the BMW 1 schema. Require the
        // complete active SLD indication and no competing ACC or HDC.
        const usable = row.lim.state === 'active' && v.activeCruiseControl &&
            v.activeCruiseControl.accBarsHUD === 0 && v.hilDescentControlEnable === 0;
        const n = usable && code(v.cruiseCtrlSpeedHUD);
        this.hud = { at: this.now(), text: n ? 'LIM · код HUD ' + n : 'LIM без кода HUD' };
    }
    longitudinal(v, sample) {
        this.dassFrames++;
        if (sample.state !== 'standby' && sample.state !== 'active') return;
        const r = v.dispRequestedSpeed;
        let text;
        if (sample.request) text = 'LIM · D' + sample.request.unit + ' код ' + sample.request.raw;
        else if ([0, '0', 'NO_DISP_OF_REQUESTED_SPEED'].indexOf(r.dispRequestedSpeedStatus) >= 0) {
            const n = code(v.valueRequestedSpeed);
            text = 'LIM · число скрыто' + (n ? ' · код ' + n : '');
        }
        else if (typeof r.unitOfRequestedSpeedValue !== 'boolean') text = 'LIM · нет единиц';
        else text = 'LIM · код вне диапазона';
        this.request = { at: this.now(), text };
    }
    lines(display, monitor, legacy) {
        const now = this.now(), state = monitor.status();
        const d = { down: 'нет связи', off: 'выкл.', stale: 'нет обновлений', invalid: 'ошибка данных',
            warning: 'предупреждение', empty: this.dassFrames ? 'без LIM' : 'нет пакетов' };
        const first = describe(this.hud, now);
        const second = describe(this.request, now);
        return ['BMW 2 · ' + (describe(this.primary, now) || link(display)),
            'DASS · ' + (second || d[state] || 'есть LIM'),
            'BMW 1 · ' + (first || link(legacy))];
    }
}
module.exports = Trace;
