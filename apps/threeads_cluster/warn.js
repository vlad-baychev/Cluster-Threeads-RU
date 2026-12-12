'use strict';
/**
 * warn.js (0.9.0) - the car's warnings (Check Control) written on the theme.
 *
 * While the theme is on, our panel covers the Check Control message and the triangle on the cluster (seen in the car, 0.6.2).
 * So we write it ourselves, discreetly: a row with a coloured triangle and the message name, between the date and the
 * bottom row (Figma 119:2 / 119:81 / 119:167). view() picks what to show:
 *   - an active RED message: white, as long as it's active (the newest if there are several);
 *   - a NEW message (just appeared or announced by newCCMessage): white, for HOLD_MS (or until it clears);
 *   - otherwise a yellow / orange message still active (e.g. already seen): grey, while active;
 *   - "more": how many other red / yellow messages are active.
 * White / green messages (information) show only while new.
 *
 * The signals, as in the DTC scanner app in idrive7-apps (22f120e, MIT):
 *   CheckControlMaster.basicList: the message list, { ccmId, activeState ('AKTIV' / 0 = active), requestorDiagAddr, reason }
 *   KombiInterface_2.ccList / newCCMessage: name and colour: { cCIdentifer|cCIdentifier, cCShortName|cCName, cCColor }
 * The exact shape on the unit isn't verified here: everything goes through walk() (any nesting) and the log shows the first raw one.
 *
 *   const w = new Warn();
 *   w.basicList(v); w.ccList(v); w.newMessage(v);
 *   w.view()   // null or { level: 'red' | 'yellow', text, fresh, more }
 */
const HOLD_MS = 15000;
const FALLBACK = 'Warning';

function walk(o, fn) {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) { o.forEach((x) => walk(x, fn)); return; }
    fn(o);
    Object.keys(o).forEach((k) => { if (o[k] && typeof o[k] === 'object') walk(o[k], fn); });
}

/** The message colour (cCColor: text or number, like CBS: 1 red, 2 yellow, 4 orange) -> 'red' | 'yellow' | 'info'. */
function levelOf(c) {
    const s = String(c).toUpperCase();
    if (c === 1 || s === 'RED') return 'red';
    if (c === 2 || c === 4 || s === 'YELLOW' || s === 'ORANGE' || s === 'AMBER') return 'yellow';
    return 'info';
}
const idOf = (o) => (o.cCIdentifer !== undefined ? o.cCIdentifer : o.cCIdentifier);
const clean = (s) => String(s).replace(/\s+/g, ' ').trim();

class Warn {
    constructor(opts) {
        opts = opts || {};
        this.now = opts.now || (() => Date.now());
        this.hold = opts.holdMs || HOLD_MS;
        this.active = new Map();    // ccmId -> { since }
        this.names = new Map();     // cc id -> { name, color }
        this.fresh = null;          // the latest new message: { id, at }
        this.primed = false;        // the first list = what was already active at startup (not "new")
    }

    /** CheckControlMaster.basicList: the messages; one that becomes active (after the first list) is new. Returns how many it saw. */
    basicList(v) {
        let seen = 0;
        walk(v, (o) => {
            if (o.ccmId === undefined) return;
            seen++;
            const act = o.activeState === 'AKTIV' || o.activeState === 0;
            if (act && !this.active.has(o.ccmId)) {
                this.active.set(o.ccmId, { since: this.now() });
                if (this.primed) this.fresh = { id: o.ccmId, at: this.now() };
            } else if (!act && this.active.has(o.ccmId)) {
                this.active.delete(o.ccmId);
                if (this.fresh && this.fresh.id === o.ccmId) this.fresh = null;     // cleared (door closed): the row goes away
            }
        });
        this.primed = true;
        return seen;
    }

    /** KombiInterface_2.ccList: names and colours. */
    ccList(v) {
        walk(v, (o) => {
            const id = idOf(o), nm = o.cCShortName || o.cCName;
            if (id === undefined || (!nm && o.cCColor === undefined)) return;
            const old = this.names.get(id) || {};
            this.names.set(id, { name: nm ? clean(nm) : old.name || '', color: o.cCColor !== undefined ? o.cCColor : old.color });
        });
    }

    /** KombiInterface_2.newCCMessage: the cluster announces a new message (any time, including at startup). */
    newMessage(v) {
        let id;
        walk(v, (o) => { if (id === undefined && idOf(o) !== undefined) id = idOf(o); });
        this.ccList(v);
        this.fresh = { id: id, at: this.now() };
    }

    _level(id) { const n = this.names.get(id); return n ? levelOf(n.color) : 'info'; }
    _name(id) { const n = this.names.get(id); return n && n.name ? n.name : FALLBACK; }

    view() {
        const t = this.now();
        const reds = [], yellows = [];
        this.active.forEach((a, id) => { const l = this._level(id); if (l === 'red') reds.push([id, a.since]); else if (l === 'yellow') yellows.push([id, a.since]); });
        const newest = (l) => l.sort((a, b) => b[1] - a[1])[0][0];
        const freshOn = !!(this.fresh && t - this.fresh.at < this.hold);
        let id, fr = false;
        if (reds.length) { id = newest(reds); fr = true; }
        else if (freshOn) { id = this.fresh.id; fr = true; }
        else if (yellows.length) id = newest(yellows);
        else return null;
        const level = reds.length ? 'red' : this._level(id) === 'red' ? 'red' : 'yellow';
        const others = reds.length + yellows.length - (this.active.has(id) && this._level(id) !== 'info' ? 1 : 0);
        return { level: level, text: this._name(id), fresh: fr, more: Math.max(0, others) };
    }
}

module.exports = { Warn, HOLD_MS, walk, levelOf };
