'use strict';

// G05 display inputs only. No polling, raw frame retention, logging or commands.
// Position and distance fields in this catalog lack a confirmed physical scale.
const ROOT = 'de.bmw.dass.';
const SOURCES = {
    belts: ['BeltContactSeatOccupancy', 'StatusBeltContactSeatOccupying'],
    sides: ['driverassistanceapplications.LateralCollisionAvoidance', 'lateralCollisionAvoidanceQualifiers'],
    parking: ['parking.ParkDistanceInformationProvision', 'statusFunctionPDC2',
        'distanceNotificationPDCFront', 'distanceNotificationPDCRear'],
    traffic: ['pad.communication.ObjectListSuAAR', 'suAARObjectList'],
    gap: ['GapVehicleAhead', 'GapVehicleDrivingAhead']
};
const KEYS = Object.keys(SOURCES);
const TTL = { belts: 2000, sides: 750, parking: 1000, front: 1000, rear: 1000, gap: 750, traffic: 750 };
function object(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
function eq(v, n, name) { return v === n || v === String(n) || v === name; }
function available(v) { return object(v) && eq(v.eventDataQualifier, 0, 'EVENT_DATA_AVAILABLE'); }
function seat(v, pos) {
    // The catalog calls the second-row centre occupancy byte "dummy5".
    // A buckle switch alone cannot establish that the seat is occupied.
    if (pos === 'RM') return null;
    if (pos === 'DR' && !eq(v.statusErrorSeatMatDR, 6, 'KEIN_FEHLER')) return null;
    const occupancy = v['statusSeatOccupying' + pos], buckle = v['statusBeltBuckleSwitch' + pos];
    if (eq(occupancy, 0, 'SITZ_NICHT_BELEGT')) return 'empty';
    if (!eq(occupancy, 3, 'SITZ_BELEGT')) return null;
    if (eq(buckle, 0, 'SCHALTER_GURTSCHLOSS_NICHT_GESTECKT')) return 'open';
    if (eq(buckle, 1, 'SCHALTER_GURTSCHLOSS_GESTECKT')) return 'latched';
    return null;
}
function belts(v) {
    if (!object(v)) return null;
    const result = ['DR', 'PS', 'RLH', 'RM', 'RRH'].map(pos => seat(v, pos));
    return result.some(Boolean) ? result : null;
}

function warning(v, side) {
    const severe = side === 'LEFT' ? 'ACUTE_WARNING_LEFT_AND_STEERING' :
        'FUNCTION_ACTIVE_ACUTE_WARNING_RIGHT_AND_STEERING';
    return eq(v, 1, 'WARNING_' + side) || eq(v, 2, 'ACUTE_WARNING_' + side) || eq(v, 3, severe);
}
// Only explicit, active BMW warning requests. No "lane clear" indication.
function sides(v) {
    if (!object(v) || !eq(v.qualifierLaneChangeWarning, 9, 'FUNCTION_ACTIVE')) return null;
    const status = v.statusLaneChangeWarning;
    if (!object(status)) return null;
    const left = warning(status.statusLaneChangeWarningLeft, 'LEFT');
    const right = warning(status.statusLaneChangeWarningRight, 'RIGHT');
    return left || right ? { left, right } : null;
}

function gap(v) {
    if (!object(v) || !eq(v.qualifierFunctionVehicleDrivingAhead, 1, 'FUNKTION_VERFUEGBAR')) return null;
    if (!eq(v.statusMeasurementVehicleDrivingAhead, 2, 'ELEMENT__GEMESSEN')) return null;
    const t = v.vehicleTypeVehicleDrivingAhead;
    if (!eq(t, 1, 'EINSPURIGES_FAHRZEUG') && !eq(t, 2, 'ZWEISPURIGES_FAHRZEUG')) return null;
    return { ahead: true };
}
// The object list includes non-vehicles. Count only qualified, consistent frames.
function traffic(v) {
    if (!available(v) || !eq(v.extendedQualifierObjectList, 0, 'NORMAL_OPERATION_MODE')) return null;
    const n = v.numberOfObjects;
    if (!Number.isInteger(n) || n < 0 || n > 50 || !Array.isArray(v.objectList) ||
        v.objectList.length !== n) return null;
    const result = { objects: n };
    // Two explicit direction enums must agree. Restrict vehicle silhouettes to
    // validated tracks with a known vehicle light state. No X/Y scale assumptions.
    for (const row of v.objectList) {
        if (!object(row) || !object(row.fusionStatus) || row.fusionStatus.invalidFlag !== false) continue;
        const p = row.objectPrediction, props = row.objectProperties;
        if (!object(p) || !object(props)) continue;
        const light = props.brakeLight;
        if (!eq(light, 1, 'KBRAKELIGHTSTATUS_OFF') && !eq(light, 2, 'KBRAKELIGHTSTATUS_ONREGULAR') &&
            !eq(light, 3, 'KBRAKELIGHTSTATUS_ONHEAVY')) continue;
        if (eq(p.laneAssignment, 2, 'LEFT') && eq(p.drivingTubeMapping, 3, 'LEFT_OF_DRIVING_TUBE')) result.left = true;
        if (eq(p.laneAssignment, 4, 'RIGHT') && eq(p.drivingTubeMapping, 4, 'RIGHT_OF_DRIVING_TUBE')) result.right = true;
    }
    return result;
}
function parking(v) {
    return available(v) && eq(v.qualifierExtendedPDCEnum, 10, 'ACTIVE') ? true : null;
}
// Count channels of complete eight-byte sector frames, never infer proximity.
function sectors(v, end) {
    if (!object(v)) return null;
    for (let n = 1; n <= 4; n++) {
        const base = 'gapObstacleSector' + n + 'PDC' + end + 'S';
        for (const suffix of ['LH', 'RH']) {
            const b = v[base + suffix];
            if (!Number.isInteger(b) || b < 0 || b > 255) return null;
        }
    }
    return 8;
}
const decode = { belts, sides, traffic, gap, parking,
    front: v => sectors(v, 'F'), rear: v => sectors(v, 'R') };

function clear(s) { s.data = {}; }
function close(s) {
    const p = s.proxy;
    s.proxy = null;
    s.ready = s.available = false;
    clear(s);
    if (p && p.shutdown) Promise.resolve().then(() => p.shutdown()).catch(() => {});
}
function fresh(s, key, now) {
    const sample = s.data[key];
    if (!sample) return null;
    const age = now - sample.at;
    if (Number.isFinite(age) && age >= 0 && age < TTL[key]) return sample.value;
    delete s.data[key];
    return null;
}
function receive(s, field, event, now) {
    s.count++;
    const value = Number.isFinite(now) ? decode[field](event) : null;
    if (s.key === 'parking') {
        // Never carry measurements across an inactive interval.
        if (!fresh(s, 'parking', now)) clear(s);
        if (field === 'parking' && !value) clear(s);
        if (field !== 'parking' && !s.data.parking) return;
    }
    if (value === null) delete s.data[field];
    else s.data[field] = { at: now, value };
}
function snapshot(s, now) {
    if (!s || !s.available || !s.ready || s.failed) return null;
    const value = fresh(s, s.key, now);
    if (s.key !== 'parking') return value;
    if (!value) { clear(s); return null; }
    return { active: true, front: fresh(s, 'front', now), rear: fresh(s, 'rear', now) };
}

/** Optional subscriptions with independent TTLs. Only counts survive provider loss. */
class Monitor {
    constructor(signals, now) {
        this.signals = signals;
        this.now = now;
        this.sessions = null;
    }
    stop() {
        const previous = this.sessions;
        this.sessions = null;
        if (previous) KEYS.forEach(key => close(previous[key]));
    }
    async start(group, s) {
        const spec = SOURCES[s.key];
        try {
            const p = await this.signals.proxy(ROOT + spec[0], '1');
            s.proxy = p;
            if (group !== this.sessions) { close(s); return; }
            await this.signals.onAvailable(p, on => {
                if (group !== this.sessions || s.failed) return;
                s.available = on === true;
                if (!s.available) clear(s);
            });
            for (let id = 1; id < spec.length; id++) {
                if (group !== this.sessions) return;
                const field = id === 1 ? s.key : id === 2 ? 'front' : 'rear';
                await this.signals.on(p, spec[id], event => {
                    if (group === this.sessions && s.available && !s.failed) receive(s, field, event, this.now());
                });
            }
            if (group === this.sessions) s.ready = true;
        } catch (e) {
            s.failed = true;
            close(s);
        }
    }
    sync(enabled) {
        if (enabled !== true) this.stop();
        else if (!this.sessions) {
            const group = this.sessions = {};
            for (const key of KEYS) {
                const s = group[key] = { key, count: 0, data: {} };
                this.start(group, s);
            }
        }
        const now = this.now(), out = { counts: {} };
        for (const key of KEYS) {
            const s = this.sessions && this.sessions[key];
            out.counts[key] = s ? s.count : 0;
            out[key] = snapshot(s, now);
        }
        return out;
    }
}
module.exports = { Monitor, decode, TTL };
