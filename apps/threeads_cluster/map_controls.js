'use strict';
/** One command set for the ID7 menu and the touch / rotary screen drawn by the kit. */
const L = require('./layout');
const RU = require('./ru');
const STEPS = [20, 4, 40];
const SIZES = ['balanced', 'compact', 'classic', 'native', 'full', 'frame'];
const EXTRA = new Map([['id8road', 'ID8 Road'], ['id8sport', 'ID8 Sport Display'], ['id8map', 'ID8 Map view'], ['f90', 'F90']]);

function extraName(id) { return EXTRA.get(id); }
// F90 has a dedicated selector. The other layouts keep their shared mapwin
// preference, including any setting saved before switching to F90.
function f90Mode(settings) {
    const mode = settings.get('f90Navigation');
    return mode === 'original' || mode === 'map' ? mode : 'auto';
}
function withoutMap(id, settings) {
    return id === 'f90' ? f90Mode(settings) === 'original' : EXTRA.has(id) && id !== 'id8map';
}
function sharedWindow(id) { return id !== 'f90' && !withoutMap(id); }
function recoverable(id, settings) {
    return id === 'msport' || id === 'id8map' || (id === 'f90' && !withoutMap(id, settings));
}

function isPositionKey(key) {
    return SIZES.some((size) => L.mapPositionKey(size) === key);
}

// Independent of the older "classic" map size, which is an option in Threeads.
function style(settings) {
    const id = settings.get('clusterStyle');
    return id === 'classic' || id === 'msport' || EXTRA.has(id) ? id : 'threeads';
}

// Coordinates in the kit's 1600 x 520 page, between the tab strip and the button bar.
const BOX = {
    left: [56, 254, 254, 92], right: [600, 254, 254, 92],
    up: [328, 144, 254, 92], down: [328, 364, 254, 92],
    top: [924, 132, 620, 76], bottom: [924, 222, 620, 76],
    step: [924, 312, 620, 76], reset: [924, 402, 620, 76],
    done: [1324, 52, 220, 58],
};

function positionSheet(menu, commands, position, sizeText, label, run) {
    const order = ['left', 'right', 'up', 'down', 'top', 'bottom', 'step', 'reset'];
    let focus = 0;
    function select(i) {
        focus = i;
        if (i === -1) return 'close';
        run(order[i]);
    }
    return {
        title: menu.title,
        top() { return focus === -1; },
        back() { return 'close'; },
        move(d) { focus = Math.max(-1, Math.min(order.length - 1, focus + d)); },
        press() { return select(focus); },
        draw(r, t) {
            r.clear(t.bg);
            r.text(menu.title, 56, 94, 37, t.text, { font: 'bold' });
            r.text(sizeText(), 924, 91, 24, t.dim, { align: 'right' });
            const p = position();
            r.text('X  ' + p.x, 455, 290, 28, t.text, { align: 'center' });
            r.text('Y  ' + p.y, 455, 328, 28, t.text, { align: 'center' });
            const targets = [];
            function button(key, i) {
                const b = BOX[key], x = b[0], y = b[1], w = b[2], h = b[3];
                const on = focus === i;
                r.roundRect(x, y, w, h, 16, on ? '#095e96' : '#1a283a');
                if (on) r.strokeRoundRect(x, y, w, h, 16, 3, '#88d1ff');
                r.text(key === 'done' ? RU.Done : label(commands[key]), x + w / 2, y + h / 2 + 10, 28, '#ffffff',
                    { align: 'center', font: 'bold' });
                targets.push({ x: x, y: y, w: w, h: h, act: () => select(i) });
            }
            order.forEach(button);
            button('done', -1);
            return targets;
        },
    };
}

function attach(ctx, settings, retry) {
    const ui = ctx.ui;
    const menu = (ctx.spec.screens || []).find((s) => s.name === 'MAP_POS');
    if (!menu) return;
    let step = STEPS[0];
    const commands = {};
    for (const item of menu.items) {
        const key = item[1].slice('BTN_MAP_'.length).toLowerCase();
        commands[key] = { key: key, id: item[1], label: item[2] };
    }
    const label = (cmd) => cmd.key === 'step' ? cmd.label + ' ' + step + ' ' + RU.px : cmd.label;
    const size = () => settings.get('mapsize');
    const sizeText = () => settings.display('mapsize');
    const position = () => L.mapPosition(size(), settings.get(L.mapPositionKey(size())));
    function run(command) {
        if (style(settings) !== 'threeads') return;
        if (command === 'step') { step = STEPS[(STEPS.indexOf(step) + 1) % STEPS.length]; return; }
        const key = L.mapPositionKey(size()), saved = settings.get(key);
        const next = L.moveMap(size(), saved, command, step);
        if (next !== saved) settings.set(key, next, 'user');
    }
    function refresh() {
        const p = position();
        ui.text('MAP_POS_TITLE', menu.title + '    X ' + p.x + '    Y ' + p.y + '    ' + label(commands.step));
        ui.text(commands.step.id, label(commands.step));
    }
    let lastEnabled, lastLabel;
    const waitingForRoute = selected => selected === 'f90' && f90Mode(settings) === 'auto' &&
        retry && retry.waitingForRoute && retry.waitingForRoute();
    function syncButton(force) {
        const selected = style(settings);
        const recover = recoverable(selected, settings);
        const idle = waitingForRoute(selected);
        const enabled = selected === 'threeads' || !!(recover && retry && !idle && retry.allowed());
        if (ui.enabled && (force || enabled !== lastEnabled)) ui.enabled('BTN_MAP_POS', enabled);
        lastEnabled = enabled;
        const caption = withoutMap(selected, settings) ? 'Без карты' :
            selected === 'classic' ? RU['Map centred'] : idle ?
                (retry.waitingForPhone && retry.waitingForPhone() ? 'Ждём телефон' : 'Ждём маршрут') :
            recover ? (retry ? 'Вернуть карту' : RU['Map fixed']) : menu.title;
        if (force || lastLabel !== caption) ui.text('BTN_MAP_POS', caption);
        lastLabel = caption;
    }
    Object.keys(commands).forEach((key) => {
        ui.onClick(commands[key].id, () => { run(key); refresh(); });
    });
    ui.onClick('BTN_MAP_POS', () => {
        const selected = style(settings);
        if (recoverable(selected, settings) && retry) {
            // Validate again on click even if the last UI update enabled it.
            if (!waitingForRoute(selected) && retry.allowed()) retry.run();
            syncButton();
            return;
        }
        if (selected !== 'threeads') return;
        if (ctx.sheet && ctx.sheet(positionSheet(menu, commands, position, sizeText, label, run))) return;
        refresh();
        return ui.open('MAP_POS');
    });
    ui.onVisible((name, on) => {
        if (name === 'MAP_POS' && on) refresh();
        if (name === 'MAIN' && on) syncButton(true);
    });
    if (settings.onChange) settings.onChange((key) => { if (key === 'clusterStyle' || key === 'f90Navigation') syncButton(true); });
    syncButton(true);
    return syncButton;
}

module.exports = { attach, isPositionKey, style, extraName, f90Mode, withoutMap, sharedWindow, recoverable };
