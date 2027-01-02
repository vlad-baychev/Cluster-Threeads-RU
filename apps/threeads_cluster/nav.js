'use strict';
/**
 * Ported from cauliflowermossgrape/idrive7-apps Redline (MIT), directions by its authors
 * (apps/redline/nav.js at 23ead63, with the subscription and query part of apps/redline/navlog.js).
 * HUD Widgets' "nav" widget (hud.js) draws what this file says to show; hud_nav.js draws the picture.
 *
 * Threeads RU also reads the cluster's IC.RB.Main view when the regular query has no turn.
 * The data side: what BMW's guidance service says about the next turn and the lanes, decoded into one small object
 * the HUD draws. Read-only: subscriptions and one query method (GuidanceEventList.queryContent), never a write.
 *
 * Where it comes from (proven by Redline on a G21 with CarPlay / Apple Maps, 2026-11-09; Waze over CarPlay sends the
 * car no turns, checked 2026-11-10; BMW's own navigation and Android Auto not yet seen):
 *   - GuidanceEventList.queryContent (asked here once a second while a route runs and the directions are on):
 *     viewContent[0].eventsInView[], each a union keyed by its kind (intersection, branch, roundabout,
 *     destinationManeuver, ...). The first is the next turn; a second one, when there, is the turn after it.
 *   - Guidance.currentLaneGuiding and ProjectedModeGuiding.currentLaneGuiding (the same rows, ~1 Hz while lanes
 *     apply; rows: [] when none).
 *   - Guidance.conclusiveDart, the same union under .maneuver: BMW's own navigation (CarPlay leaves it empty).
 *   - Whether a route runs: Guidance.guidanceState / guidingProvider, CarPlay's and Android Auto's
 *     projectedGuidanceActive (guidanceState stays INACTIVE during CarPlay routes).
 * The interfaces are the ones jaimeen77's Cluster Redline reads (jaimeen77-cmyk/apps, MPL-2.0); none of its code
 * is used, the decoder is Redline's own, written from the replies a car sent.
 *
 * The object (null when there's nothing to show):
 *   { kind, dir, geom, exit, exitAngle, side, flag, stop, dist: '450', unit: 'm', road, lanes, unreliable, then, t, src }
 *   kind: 'turn' (dir: TurnDirection: STRAIGHT_ON, LEFT, SLIGHT_LEFT, HARD_LEFT, UTURN_LEFT, the right ones, NONE),
 *         'branch' (dir: BranchType: BRANCH_LEFT, FORK_RIGHT, TRIPLE_FORK_STRAIGHT, HIGHWAY_OUT_RIGHT, OVERPASS...),
 *           both with geom: detailedGeometry (ManeuverGeometry: EXIT_RIGHT_TAKE_LEFT, THREE_WAY_FORK_TAKE_CENTER...)
 *           when the car gives one (null for UNDEFINED, the only value seen yet),
 *         'roundabout' (exit: the exit's number, exitAngle as the car gives it, side: the traffic side 'left' / 'right'),
 *         'keep' (dir LEFT / RIGHT: along the main road), 'lanechange' (dir LEFT / RIGHT),
 *         'destination' (dir: LEFT / CENTER / RIGHT / NOT_DIGITIZED; flag false: a stopover, stop its number),
 *         'transport' (dir FERRY / CAR_TRAIN: onto a ferry or a car train),
 *         'follow' (a kind not in the car's catalog: "follow the route")
 *   Not turns, skipped, so they never stand in for the next turn: points of interest, lane rows, traffic, route
 *   segments, tunnels, borders, toll gates, passive manoeuvres (straight through), speed cameras and limits,
 *   dangerous curves, school zones, placeholders (GAP / LOADING_INDICATOR).
 *   dist, unit: as the car formats them ('1' 'km', '450' 'm'); null when it gives none
 *   lanes: { lanes: [{ follow, others: [], hi, info }], rec, markers } or null
 *
 * Safety (all Redline's): a turn older than STALE_MS (3 s) isn't shown; a reply asked before the route ended or
 * changed hands is dropped; no arrow while two phones claim a route; a direction the car's catalog doesn't name is
 * the "follow the route" dot, never a guessed arrow; the event list is asked once a second only while a route runs
 * and the directions are wanted (probe below), with a back-off after failures. view() also works out Redline's
 * "give way to BMW's card" (BMW's own navigation with no readable turn for 15 s); HUD Widgets only logs it (hud.js).
 * Never throws: everything is caught. Street names never go to the log (their length only).
 */


const RouteCamera = require('./route_camera');
const STALE_MS = 3000;       // a turn or lanes older than this aren't shown
// A text-only fallback can outlast an individual arrow only with repeated
// progress at the same route position. Never extend the life of an arrow.
const LABEL_MAX_MS = 10000;
const LABEL_POSITION_M = 20; // event-to-destination distance varies slightly as the phone rounds the turn
const NEAR_M = 1000;         // "Near turns": under this ("1 km" is not yet; lanes always)

const UNITS = { KM: 'km', METER: 'm', MILE_UK: 'mi', MILE_US: 'mi', YARD: 'yd', FEET: 'ft' };
const UNIT_M = { km: 1000, m: 1, mi: 1609.344, yd: 0.9144, ft: 0.3048 };

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : typeof v === 'number' && isFinite(v) ? String(v) : null);

/*
 * The enums that decide an arrow, from the car's catalog (navigation.GuidingTypes, CommonTypes.DistanceUnit):
 * index = the number a firmware might send instead of the name. A value that is neither a name nor one of these
 * numbers gives no direction (the "follow the route" dot), never a guessed arrow.
 */
const ENUMS = {
    TurnDirection: ['NONE', 'STRAIGHT_ON', 'LEFT', 'SLIGHT_LEFT', 'HARD_LEFT', 'RIGHT', 'SLIGHT_RIGHT', 'HARD_RIGHT', 'UTURN_RIGHT', 'UTURN_LEFT'],
    BranchType: [null, 'BRANCH_LEFT', 'BRANCH_RIGHT', 'HIGHWAY_IN_LEFT', 'HIGHWAY_IN_RIGHT', 'HIGHWAY_IN_STRAIGHT', 'HIGHWAY_OUT_LEFT', 'HIGHWAY_OUT_RIGHT',
        'HIGHWAY_OUT_STRAIGHT', 'FORK_LEFT', 'FORK_RIGHT', 'TRIPLE_FORK_LEFT', 'TRIPLE_FORK_RIGHT', 'TRIPLE_FORK_STRAIGHT', 'OVERPASS', 'UNDERPASS'],
    Side: [null, 'LEFT', 'RIGHT'],
    DestinationPosition: [null, 'LEFT', 'CENTER', 'RIGHT', 'NOT_DIGITIZED'],
    MainRoadDirection: ['LEFT', 'RIGHT'],
    VehicleTransportationType: ['FERRY', 'CAR_TRAIN'],
    AdditionalLaneInfo: ['NONE', 'ELLIPSIS', 'BUS', 'HOV', 'SCOOTER', 'BIKE', 'TOLL_ETC', 'TOLL_CASH', 'TOLL_ETC_CASH', 'BLOCKED'],
    LaneMarker: [null, 'SOLID', 'DASHED'],
    DistanceUnit: ['NONE', 'KM', 'MILE_UK', 'MILE_US', 'METER', 'YARD', 'FEET'],
    ProjectedModeGuidingProvider: ['NONE', 'CAR_PLAY', 'ANDROID_AUTO', 'CAR_LIFE', 'OTHER'],
    ManeuverGeometry: [null, 'TWO_WAY_FORK_TAKE_LEFT', 'TWO_WAY_FORK_TAKE_RIGHT', 'THREE_WAY_FORK_TAKE_LEFT', 'THREE_WAY_FORK_TAKE_CENTER',
        'THREE_WAY_FORK_TAKE_RIGHT', 'EXIT_LEFT_TAKE_LEFT', 'EXIT_LEFT_TAKE_RIGHT', 'EXIT_RIGHT_TAKE_LEFT', 'EXIT_RIGHT_TAKE_RIGHT',
        'EXIT_LEFT_TWO_WAY_FORK_TAKE_LEFT_LEFT', 'EXIT_LEFT_TWO_WAY_FORK_TAKE_LEFT_RIGHT', 'EXIT_RIGHT_TWO_WAY_FORK_TAKE_RIGHT_LEFT',
        'EXIT_RIGHT_TWO_WAY_FORK_TAKE_RIGHT_RIGHT', 'TWO_WAY_FORK_OVERPASS_LEFT_TAKE_LEFT', 'TWO_WAY_FORK_OVERPASS_LEFT_TAKE_RIGHT',
        'TWO_WAY_FORK_OVERPASS_RIGHT_TAKE_LEFT', 'TWO_WAY_FORK_OVERPASS_RIGHT_TAKE_RIGHT', 'TWO_WAY_FORK_UNDERPASS_LEFT_TAKE_LEFT',
        'TWO_WAY_FORK_UNDERPASS_LEFT_TAKE_RIGHT', 'TWO_WAY_FORK_UNDERPASS_RIGHT_TAKE_LEFT', 'TWO_WAY_FORK_UNDERPASS_RIGHT_TAKE_RIGHT',
        'TWO_WAY_FORK_OVERPASS_LEFT_UNDERPASS_RIGHT_TAKE_LEFT', 'TWO_WAY_FORK_OVERPASS_LEFT_UNDERPASS_RIGHT_TAKE_RIGHT',
        'TWO_WAY_FORK_UNDERPASS_LEFT_OVERPASS_RIGHT_TAKE_LEFT', 'TWO_WAY_FORK_UNDERPASS_LEFT_OVERPASS_RIGHT_TAKE_RIGHT',
        'THREE_WAY_FORK_OVERPASS_CENTER_TAKE_LEFT', 'THREE_WAY_FORK_OVERPASS_CENTER_TAKE_CENTER', 'THREE_WAY_FORK_OVERPASS_CENTER_TAKE_RIGHT',
        'THREE_WAY_FORK_UNDERPASS_CENTER_TAKE_LEFT', 'THREE_WAY_FORK_UNDERPASS_CENTER_TAKE_CENTER', 'THREE_WAY_FORK_UNDERPASS_CENTER_TAKE_RIGHT'],
};
/** An enum value as its catalog name, or null (not a name or number of that enum). */
function enumOf(type, v) {
    const names = ENUMS[type];
    if (typeof v === 'string') return names.indexOf(v) >= 0 ? v : null;
    if (typeof v === 'number' && v >= 0 && v < names.length && v === Math.floor(v)) return names[v];
    return null;
}

/** The union's kind and its body: { kind, body } for { intersection: {...} } (null / undefined members ignored). */
function unionOf(e) {
    if (!isObj(e)) return null;
    const keys = Object.keys(e).filter((k) => isObj(e[k]));
    if (keys.length !== 1) return null;
    return { kind: keys[0], body: e[keys[0]] };
}

function labelText(v) {
    return typeof v === 'string' ? safeLog(v.replace(/[\r\n\t]+/g, ' ').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')) : '';
}

/** Only this manoeuvre's description. BMW may send the route number as text inside a shield. */
function roadOf(b) {
    const els = b && b.description && Array.isArray(b.description.elements) ? b.description.elements : [];
    let road = '', slash = false, previous = '';
    for (const el of els) {
        if (!isObj(el)) continue;
        if (el.spacer === 'SLASH' || el.spacer === 4) slash = true;
        const part = labelText(el.text) || labelText(el.icon && el.icon.text);
        if (!part) continue;
        if (part !== previous) road += (road ? (slash ? ' / ' : ' ') : '') + part;
        previous = part;
        slash = false;
    }
    return road;
}

/** Text safe for one log line or the HUD's fonts: no control characters, any space as a plain one. */
function safeLog(t) { return String(t).replace(/[\u0000-\u001f\u007f]/g, '').replace(/[\s\u00a0\u2000-\u200b\u202f\u205f\u3000]+/g, ' ').trim(); }
const FRACTIONS = { '\u00bd': '.5', '\u00bc': '.25', '\u00be': '.75' };
/**
 * formattedDistance as the car gives it: { dist: '450', unit: 'm', uk }; unit NONE (or unknown): no distance.
 * The text made safe: control characters out, odd spaces plain, fractions (\u00bd mi) as decimals, a unit the car
 * put in the text too ("0 m") taken out. uk: UK miles and yards (the "then" gap in yards, not feet).
 */
function distOf(b) {
    const f = b && b.formattedDistance, unitName = f ? enumOf('DistanceUnit', f.unit) : null;
    let d = f ? str(f.distance) : null;
    const u = unitName ? UNITS[unitName] : null;
    if (d !== null) {
        d = safeLog(d).replace(/^(\d*)([\u00bd\u00bc\u00be])/, (x, n, fr) => (n || '0') + FRACTIONS[fr]);
        if (u) d = d.replace(new RegExp('\\s*' + u + '$', 'i'), '').trim();
    }
    if (!d || !u || !/\d/.test(d)) return { dist: null, unit: null, uk: false };
    return { dist: d, unit: u, uk: unitName === 'MILE_UK' || unitName === 'YARD' };
}

/** Metres reported by a numeric field, excluding absent values and sentinels. */
function distanceM(v) {
    if (typeof v === 'string' && /^\d+(?:\.\d+)?$/.test(v.trim())) v = Number(v);
    return Number.isFinite(v) && v >= 0 && v < 5e6 ? v : null;
}

/** Convert the displayed quantity with its declared unit. rawDistance is not a metre count. */
function metres(m) {
    if (!m || str(m.dist) === null || !Object.prototype.hasOwnProperty.call(UNIT_M, m.unit)) return null;
    let t = safeLog(m.dist);
    if (m.unit === 'km') t = t.replace(/\s*км$/i, '');
    if (m.unit === 'm') t = t.replace(/\s*м$/i, '');
    // Preserve the kit's thousands convention, but reject mixed text instead of parsing a numeric prefix.
    if (/^\d{1,3}([, ]\d{3})+$/.test(t)) t = t.replace(/[, ]/g, '');
    if (!/^\d+(?:[.,]\d+)?$/.test(t)) return null;
    return distanceM(Number(t.replace(',', '.')) * UNIT_M[m.unit]);
}

/*
 * Union members (GuidanceEventUnion, 22 in the car's catalog) that aren't a manoeuvre: skipped. Most aren't asked
 * for (eventQuery's includedTypes), but if one comes it mustn't hide the turn after it.
 */
const SKIP = { pointOfInterest: 1, laneGuiding: 1, trafficEvent: 1, trafficFlowItem: 1, routeSegmentItem: 1, placeholderElement: 1,
    tunnel: 1, border: 1, tollgate: 1, passiveManeuver: 1, speedLimitAssist: 1, speedLimit: 1, speedCamera: 1, speedSectionCamera: 1,
    dangerousCurve: 1, schoolZone: 1 };
/** detailedGeometry when it says something (not UNDEFINED / NONE / missing). */
function geomOf(b) { return enumOf('ManeuverGeometry', b.detailedGeometry); }


/**
 * One route event (an eventsInView item, or conclusiveDart.maneuver) as Redline's object, without t / src / lanes.
 * null for kinds that aren't a manoeuvre (lane rows, points of interest, empty).
 */
function decodeEvent(e, identify) {
    const u = unionOf(e);
    if (!u) return null;
    const b = u.body, d = distOf(b);
    if (SKIP[u.kind]) return null;
    const m = { kind: null, dir: null, geom: null, exit: null, exitAngle: null, side: null, flag: null, stop: null, dist: d.dist, unit: d.unit, uk: d.uk, road: roadOf(b), unreliable: b.unreliable === true,
        dtd: distanceM(b.distanceToDestination) };
    switch (u.kind) {
    case 'intersection':
        m.kind = 'turn'; m.dir = enumOf('TurnDirection', b.direction) || 'NONE'; m.geom = geomOf(b);
        break;
    case 'branch':
        m.kind = 'branch'; m.dir = enumOf('BranchType', b.branchType) || 'NONE'; m.geom = geomOf(b);
        break;
    case 'roundabout': {
        m.kind = 'roundabout';
        const n = Number(b.exitNumber), a = Number(b.exitAngle);
        // UInt8 / UInt16 in the catalog: 255 / 65535-like values are "unknown", not exit 255 or a 15 degree angle
        m.exit = isFinite(n) && n > 0 && n < 100 ? Math.round(n) : null;
        m.exitAngle = isFinite(a) && a >= -360 && a <= 720 ? ((a % 360) + 360) % 360 : null;
        // driveDirection: the traffic side (LEFT: drive on the left, clockwise roundabouts; seen: LEFT on the drive, in
        // Australia, with a lane for right turns and U-turns). exitAngle: degrees clockwise from straight on (hud-nav.js)
        // missing or unknown: left (the only side seen on a car yet; the arrow still points at the exit's angle)
        m.side = enumOf('Side', b.driveDirection) === 'RIGHT' ? 'right' : 'left';
        break;
    }
    case 'alongMainRoad':
        m.kind = 'keep'; m.dir = enumOf('MainRoadDirection', b.mainRoadDirection) || 'NONE';
        break;
    case 'laneChange':
        m.kind = 'lanechange'; m.dir = enumOf('Side', b.changeSide) || 'NONE';
        break;
    case 'destinationManeuver':
        m.kind = 'destination'; m.dir = enumOf('DestinationPosition', b.position) || 'CENTER';
        // a stopover on the way: isCheckeredFlag false (the drive's destination: true)
        m.flag = b.isCheckeredFlag !== false;
        m.stop = isFinite(Number(b.stopOverNumber)) && Number(b.stopOverNumber) > 0 ? Math.round(Number(b.stopOverNumber)) : null;
        break;
    case 'vehicleTransportation':
        m.kind = 'transport'; m.dir = enumOf('VehicleTransportationType', b.type) || 'FERRY';
        break;
    default:
        // a kind newer than the catalog: shown as "follow the route" (a dot) if it has a distance, logged by kind
        if (!b.formattedDistance) return null;
        m.kind = 'follow'; m.dir = u.kind;
    }
    if (identify) m.labelKey = labelKey(m, b);
    return m;
}

// The same UInt64 can be decoded as a number or a decimal string. Never round
// it for a match. The route generation scopes these IDs, which BMW can reuse.
function exactId(v) {
    if (Number.isSafeInteger(v) && v >= 0) return String(v);
    if (typeof v !== 'string' || !/^(0|[1-9]\d{0,19})$/.test(v)) return '';
    return v.length < 20 || v < '18446744073709551615' ? v : '';
}
function labelKey(m, b) {
    const uid = exactId(b.uid);
    if (!uid || uid === '0' || m.unreliable || m.dir === 'NONE' ||
        ['turn', 'branch', 'keep', 'roundabout'].indexOf(m.kind) < 0) return '';
    const src = b.sourceId;
    const id = src == null ? '-' : exactId(src.simpleId && src.simpleId.id);
    if (!id || (m.kind === 'roundabout' && !m.exit && m.exitAngle === null)) return '';
    return [uid, id, m.kind, m.dir, m.geom, m.exit, m.exitAngle, m.side].join('|');
}

/** A sign's associated event can supply text, never an arrow or distance. */
function signPost(v) {
    const view = v && v.viewContent;
    const type = view && view.type && view.type.contentType;
    if (type !== 4 && type !== 'SIGN_POST_INFO') return undefined;
    return decodeEvent(view.associatedEvent, true);
}

/**
 * A queryContent reply: { ok, error, events: [decoded...], raw: number of events }. ok false: an error reply or no
 * view (the turn isn't known; not the same as "no turns ahead").
 */
function decodeEvents(reply, identify) {
    const out = { ok: false, error: null, events: [], raw: 0, uids: [] };
    if (!isObj(reply)) { out.error = 'no reply'; return out; }
    const err = reply.GuidanceEventListError;
    if (err !== undefined && err !== 'NO_ERROR' && err !== 0) { out.error = String(err); return out; }
    const v = Array.isArray(reply.viewContent) ? reply.viewContent[0] : null;
    const evs = v && Array.isArray(v.eventsInView) ? v.eventsInView : null;
    if (!evs) { out.error = 'no view'; return out; }
    out.ok = true; out.raw = evs.length;
    evs.forEach((e) => {
        const body = e && isObj(e.maneuver) ? e.maneuver : e, m = decodeEvent(body, identify && !out.events.length);
        if (!m) return;
        // each event's uid (CarPlay numbers its turns 1, 2, 3...: an older turn has a smaller one), null without
        const u = unionOf(body), uid = u && u.body ? Number(u.body.uid) : NaN;
        out.events.push(m); out.uids.push(isFinite(uid) ? uid : null);
    });
    return out;
}

// Count at most once per view, even when several slots carry lane data.
// Never treat an embedded lane event as the current turn or splice it into another one.
function containsLane(events) {
    return events.some((event) => {
        const body = event && isObj(event.maneuver) ? event.maneuver : event;
        return isObj(body) && isObj(body.laneGuiding);
    });
}

/** The G05 catalogue describes ViewsUpdate.viewsContent as a map keyed by ViewID.
 * Ignore other screens. An empty cluster update explicitly clears its old turn. */
function clusterSlots(v) {
    const update = isObj(v) && isObj(v.content) ? v.content : v;
    const views = update && update.viewsContent, id = 'IC.RB.Main';
    let view;
    if (views instanceof Map) {
        if (!views.has(id)) return undefined;
        view = views.get(id);
    } else if (Array.isArray(views)) {
        const row = views.find((item) => Array.isArray(item) ? item[0] === id : isObj(item) && item.key === id);
        if (!row) return undefined;
        view = Array.isArray(row) ? row[1] : row.value;
    } else {
        if (!isObj(views) || !Object.prototype.hasOwnProperty.call(views, id)) return undefined;
        view = views[id];
    }
    return isObj(view) && Array.isArray(view.eventsInView) ? view.eventsInView : null;
}

function clusterView(v, metric) {
    const events = clusterSlots(v);
    if (!events) return events;
    if (metric && containsLane(events)) metric('laneCluster');
    // This is a fixed list of display slots. A blank first slot is never
    // permission to promote the second manoeuvre to the current one.
    const first = events[0];
    const m = decodeEvent(isObj(first) && isObj(first.maneuver) ? first.maneuver : first, true);
    return m && !m.unreliable && m.kind !== 'follow' ? m : null;
}

/** Some bindings deliver the active flag as a number or a string. */
function activeFlag(value) {
    return value === true || value === 1 || value === '1' || value === 'true';
}

function guidanceFlag(value) {
    if (activeFlag(value)) return true;
    return value === false || value === 0 || value === '0' || value === 'false' ? false : null;
}

/** Only BMW's explicit Off and Assisted Driving View settings indicate this restriction. */
function viewBlocked(v) {
    const type = v && v.statusNavigationDisplayType;
    return type === 0 || type === 3 || type === 'ANZEIGE_RADIOBUTTON_AUS_AKTIV' ||
        type === 'ANZEIGE_RADIOBUTTON_FAHRZEUGUMGEBUNG_AKTIV';
}

/** The kinds in a reply (the union keys), for the log. */
function kindsOf(reply) {
    const v = isObj(reply) && Array.isArray(reply.viewContent) ? reply.viewContent[0] : null;
    const evs = v && Array.isArray(v.eventsInView) ? v.eventsInView : [];
    return evs.map((e) => { const u = unionOf(e && isObj(e.maneuver) ? e.maneuver : e); return u ? u.kind : '?'; });
}

/** Guidance.conclusiveDart: its manoeuvre, or null (CarPlay leaves it at an empty pointOfInterest). */
function decodeDart(v) {
    return isObj(v) && isObj(v.maneuver) ? decodeEvent(v.maneuver) : null;
}

/**
 * currentLaneGuiding: { lanes: [{ follow, others, hi, info }], rec, markers } for the first row, or null (no rows).
 *   follow: the arrow to take in that lane (NONE: none, the lane isn't for this route), others: its other arrows,
 *   hi: highlighted (a lane to be in), info: additionalLaneInfo (NONE, bus, HOV...), rec: the recommended lane's
 *   index, markers: the lines between lanes (DASHED / SOLID), one more than lanes.
 */
function decodeLanes(v) {
    const row = isObj(v) && Array.isArray(v.rows) ? v.rows[0] : null;
    if (!isObj(row) || !Array.isArray(row.lanes) || !row.lanes.length) return null;
    // at most 16 (the HUD shows 6 of them, round the ones to take: hud-nav.js laneWindow)
    const lanes = row.lanes.slice(0, 16).map((l) => {
        l = isObj(l) ? l : {};
        // the arrows to take: directionsToFollow (a lane can be for straight on and right), else directionToFollow
        const list = (a) => (Array.isArray(a) ? a : []).map((x) => enumOf('TurnDirection', x)).filter((s) => s && s !== 'NONE');
        let follows = list(l.directionsToFollow);
        const one = enumOf('TurnDirection', l.directionToFollow) || 'NONE';
        if (one !== 'NONE' && follows.indexOf(one) < 0) follows = [one].concat(follows);
        const others = list(l.otherDirections).filter((s) => follows.indexOf(s) < 0);
        return { follow: follows[0] || 'NONE', follows: follows, others: others, hi: l.isHighlighted === true, info: enumOf('AdditionalLaneInfo', l.additionalLaneInfo) || 'NONE' };
    });
    const rec = Number(row.recommendedCarPositionLaneIndex);
    return {
        lanes: lanes,
        rec: isFinite(rec) && rec >= 0 && rec < lanes.length ? rec : null,
        markers: Array.isArray(row.laneMarkers) ? row.laneMarkers.map((x) => enumOf('LaneMarker', x)) : [],
    };
}

// Record every notification, including a row that was cleared before the next
// UI frame. Keep the two BMW sources distinct even when their rows coincide.
function laneUpdate(metric, src, value, decoded) {
    if (!metric || (src !== 'guidance' && src !== 'phone')) return;
    const key = src === 'guidance' ? 'laneGuidance' : 'laneProjected';
    metric(key);
    const rows = isObj(value) && value.rows, first = Array.isArray(rows) && rows[0];
    if (Array.isArray(rows) && (!rows.length || (isObj(first) && Array.isArray(first.lanes) && !first.lanes.length))) {
        metric(key + 'Empty');
        return;
    }
    // decodeLanes tolerates malformed cells by replacing them with defaults.
    // They alone are not evidence of a recognized lane message.
    const known = (l, i) => l && (l.follow !== 'NONE' || l.others.length || l.hi || l.info !== 'NONE' ||
        (isObj(first.lanes[i]) && enumOf('TurnDirection', first.lanes[i].directionToFollow) === 'NONE'));
    if (!decoded || !decoded.lanes.some(known)) {
        metric(key + 'Unknown');
        return;
    }
    metric(key + 'Decoded');
    const rec = first.recommendedCarPositionLaneIndex;
    const indexed = Number.isInteger(decoded.rec) && (typeof rec === 'number' ||
        (typeof rec === 'string' && /^\d+$/.test(rec))) && known(decoded.lanes[decoded.rec], decoded.rec);
    if (indexed || decoded.lanes.some((l) => l.hi)) metric(key + 'Recommended');
}

/** A route for certain: BMW's guidance active, or the phone's (CarPlay / Android Auto) guiding. */
function routeSure(r) { return r.state === 'ACTIVE' || r.state === 2 || r.carplay === true || r.aa === true; }
/**
 * Two phones and no telling whose turns these are: both say they're guiding, or BMW names one as the provider while
 * the other says it's guiding (the check jaimeen77's Cluster Redline makes: "navigation_provider_mismatch").
 * No arrow then (it could be the other phone's route), and no giving way either: the tach stays.
 */
function phonesMismatch(r) {
    if (r.carplay === true && r.aa === true) return true;
    return (r.provider === 'CAR_PLAY' && r.aa === true && r.carplay !== true) || (r.provider === 'ANDROID_AUTO' && r.carplay === true && r.aa !== true);
}
/** True while some navigation runs: BMW's own, or the phone's (CarPlay / Android Auto). */
function routingOf(r) {
    return r.state === 'ACTIVE' || r.state === 2 || r.carplay === true || r.aa === true ||
        (r.provider !== null && r.provider !== undefined && r.provider !== 'NONE' && r.provider !== 0);
}

/*
 * "Then": the turn after the next, when it comes close behind it (to be in the right lane for both: two lanes turn
 * right and the next turn is left: the left one of them). CarPlay sends a second turn only when Apple Maps shows
 * its own "Then" (the 2026-11-09 drive: a motorway exit then a right turn, straight on then right, a roundabout then
 * the destination), with no distance (unit NONE, rawDistance a fixed 500, the same distance to the destination):
 * shown as it comes. With a distance (BMW's own navigation lists every turn), shown only within THEN_M.
 */
const THEN_M = 150;          // 11 s at 50 km/h: time to pick the lane for both turns
/*
 * Two things the 2026-11-09 drive showed CarPlay doing (redline-nav-carplay-2026-11-09.txt), both seen on the HUD as
 * a "then" that made no sense (2026-11-10 drive: a roundabout straight on, "then" a left / right):
 *   - just after a turn, for one reply, the turn just made listed after the new one (07:27:33: straight on, "then"
 *     the right just taken). Its uid is older (smaller) than the new turn's: dropped (staleThen).
 *   - after a straight on, the turn after it however far it is (07:27:35: straight on, "then" a motorway exit 5.1 km
 *     on). The phone gives no gap (the second turn carries the first's distance to the destination). The two real
 *     "then"s of the drive came after a turn (an exit, then right 360 m on; a roundabout, then the destination
 *     250 m on). So with no gap known, no "then" after a straight on (a roundabout's straight-on exit included).
 */
const STRAIGHT_DEG = 30;     // a roundabout exit within this of straight on counts as straight on
/** Whether m goes straight on (no turn to make: its "then", with no gap, may be far away). */
function straightOn(m) {
    if (!m) return false;
    if (m.kind === 'turn') return m.dir === 'STRAIGHT_ON';
    if (m.kind === 'roundabout' && typeof m.exitAngle === 'number') return Math.min(m.exitAngle, 360 - m.exitAngle) <= STRAIGHT_DEG;
    return false;
}
/** Whether the second event is older than the first (the turn just made, still listed): uids from decodeEvents. */
function staleThen(uids) {
    return !!uids && typeof uids[0] === 'number' && typeof uids[1] === 'number' && uids[1] < uids[0];
}
/** The hint for the turn after a: { kind, dir, ..., gap: metres between them or null }, or null (none, or too far). */
function thenOf(a, b) {
    if (!a || !b || b.kind === 'follow') return null;
    const same = [a.kind, a.dir, a.geom, a.exit, a.road].join('|') === [b.kind, b.dir, b.geom, b.exit, b.road].join('|');
    // how far apart: shown only from the distances to the destination (exact); the turns' own texts are rounded
    // (300 m / 1.1 km), good enough to decide, not to print
    let gap = null, shown = false;
    if (a.dtd !== null && b.dtd !== null && a.dtd - b.dtd > 0) { gap = a.dtd - b.dtd; shown = true; }
    else if (metres(a) !== null && metres(b) !== null && metres(b) >= metres(a)) gap = metres(b) - metres(a);
    if (same && (gap === null || gap <= 0)) return null;           // the same turn listed twice
    // no distance at all: the phone decided it's close (it sends a second turn only then)
    if (gap === null) return b.dist === null && !straightOn(a) ? Object.assign({}, b, { gap: null }) : null;
    return gap <= THEN_M ? Object.assign({}, b, { gap: shown ? gap : null }) : null;
}

/** One short log line for a manoeuvre, without the street (its length only). */
function describe(m) {
    if (!m) return 'none';
    const kindOf = (x) => (x.kind === 'roundabout' ? 'roundabout exit ' + (x.exit || '?') + (x.exitAngle !== null && x.exitAngle !== undefined ? ' at ' + x.exitAngle : '') + ' (' + x.side + ')'
        : x.kind + ' ' + x.dir + (x.geom ? ' ' + x.geom : '') + (x.kind === 'destination' && x.flag === false ? ' stopover ' + (x.stop || '?') : ''));
    const what = kindOf(m);
    return what + ' ' + (m.dist ? safeLog(m.dist) + ' ' + m.unit : '-') + (m.road ? ' <' + m.road.length + ' chars>' : '') +
        (m.lanes ? ' lanes ' + m.lanes.lanes.map((l) => (l.hi ? '*' : '') + l.follow).join(',') : '') + (m.unreliable ? ' unreliable' : '') +
        (m.then ? ' then ' + kindOf(m.then) + (m.then.gap !== null ? ' after ' + Math.round(m.then.gap) + ' m' : '') : '');
}

/*
 * Giving way, and why it's rare and lasts for the route (2026-11-09 lifecycle review, cluster-render's README):
 * when Redline drops its layers the HUD slot stays mapped, empty and transparent for hud_linger_ms (3 s, after a
 * 250 ms fade): nothing shows, neither the tach nor BMW's card. Then BMW's card (parked behind Redline) is shown,
 * and Redline asking again is parked behind it until BMW unmaps it, at the route's end. So:
 *   - Redline gives way only after GIVE_WAY_MS with no readable turn on a route for certain, counted from the
 *     latest of the route's start, the last readable turn and the directions coming back on: short gaps (a slow or
 *     failed call, a reply without a turn, the shared native queue busy) show the tach without an arrow, never a
 *     stale one, and never blank the HUD.
 *   - Never for a guide whose turns it has read this drive (2026-11-10: a U-turn in a cul-de-sac, Apple Maps
 *     working out the new route for over 15 s, Redline gave way and BMW's card stuck on "Calculating Route" for the
 *     rest of the trip). Its turns will come again: the tach without an arrow until they do.
 *   - Once it has given way it stays out for the route (no flapping, no blank gaps): until the route ends, or no
 *     reply at all has come for BACK_MS (CarPlay unplugged with its "guiding" flag left on). Coming back while
 *     BMW's card is up only parks Redline behind it.
 */
const GIVE_WAY_MS = 15000;
const BACK_MS = 60000;
/** A clock that never jumps (the head unit's time is set from GPS, backwards or forwards): ms. */
function mono() { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; }

/**
 * The state behind the HUD's directions: fed the values as they come (with the time), asked for what to show.
 * now is a parameter everywhere so the tests can drive the clock.
 */
function Tracker(metric) {
    let generation = 0;
    const route = { state: null, provider: null, carplay: null, aa: null, since: null, sureSince: -Infinity, resetAt: -Infinity, sureSeen: false };
    let turn = null, turnAt = 0, dart = null, dartAt = 0, lanes = null, lanesAt = -Infinity, lastErr = null;
    let cluster = null, clusterAt = -Infinity;
    // Keep only text, never promote a secondary event to the current turn.
    // A blank response never changes the original caption timestamp.
    const labels = { events: null, cluster: null, sign: null };
    const remember = (src, m, now) => {
        const key = m && m.labelKey;
        if (!key || (labels[src] && labels[src].key !== key)) labels[src] = null;
        if (key && m.road) labels[src] = { key, road: m.road, at: now, confirmed: now, left: metres(m), dtd: m.dtd };
    };
    const positionAgrees = (hint, m) => hint.dtd === null || m.dtd === null ||
        Math.abs(hint.dtd - m.dtd) <= LABEL_POSITION_M;
    const fresh = (hint, now) => now >= hint.confirmed && now - hint.confirmed <= STALE_MS && now - hint.at <= LABEL_MAX_MS;
    // Only the primary list can confirm progress. A frozen display, repeated
    // empty descriptions or a gap in replies alone cannot renew a label.
    const advanceLabels = (m, now) => {
        if (!m || !m.labelKey || m.road) {
            labels.cluster = labels.sign = null;
            remember('events', m, now);
            return;
        }
        const left = metres(m);
        for (const src of ['events', 'cluster', 'sign']) {
            const hint = labels[src];
            if (!hint) continue;
            if (hint.key !== m.labelKey || !fresh(hint, now) || !positionAgrees(hint, m) ||
                (hint.left !== null && left !== null && left > hint.left)) {
                labels[src] = null;
            } else if (left !== null && left < hint.left) {
                hint.left = left;
                if (hint.dtd > 0 && m.dtd > 0 && left > 0) hint.confirmed = now;
            }
        }
    };
    const withLabel = (m, fields, now) => {
        const result = Object.assign({}, m, fields);
        delete result.labelKey;
        if (m.road || !m.labelKey) return result;
        let newest = -Infinity;
        for (const src of ['events', 'cluster', 'sign']) {
            const hint = labels[src];
            if (hint && hint.key === m.labelKey && hint.at > newest && fresh(hint, now) && positionAgrees(hint, m)) {
                result.road = hint.road;
                result.roadOrigin = src;
                newest = hint.at;
            }
        }
        return result;
    };
    // the last readable turn (giving way counts from it), the last reply of any kind, the current turn's identity
    let lastTurnAt = -Infinity, lastDataAt = -Infinity, turnKey = '', turnName = '';
    // given way for this route; when the directions were last asked for (coming back on after a pause restarts the count)
    let gaveWay = false, lastViewAt = -Infinity, resumedAt = -Infinity;
    // the guides whose turns Redline has read this drive (CAR_PLAY, ANDROID_AUTO, BMW): never given way to again
    const readable = {};
    // a phone left named as the provider after its route was cancelled, on a car that sends the phones' "guiding"
    // flags (sureSeen) with that flag off: it's BMW's own route now, not the phone's (2026-11-10 review: BMW's nav
    // started after a cancelled CarPlay route counted as CarPlay, read this drive, so Redline never gave way to it)
    const phoneOff = (p) => route.sureSeen && ((p === 'CAR_PLAY' && !route.carplay) || (p === 'ANDROID_AUTO' && !route.aa));
    const guide = () => {
        if (route.carplay) return 'CAR_PLAY';
        if (route.aa) return 'ANDROID_AUTO';
        const p = route.provider && route.provider !== 'NONE' && route.provider !== 0 ? String(route.provider) : 'BMW';
        return phoneOff(p) ? 'BMW' : p;
    };
    const keyOf = (m) => (m ? m.labelKey || [m.kind, m.dir, m.geom, m.exit, m.exitAngle, m.road].join('|') : '');
    const seen = (m, now) => {
        if (!m) return;
        readable[guide()] = true;
        const k = keyOf(m), before = lastTurnAt;
        lastTurnAt = now;
        if (k === turnKey && (!turnName || !m.road || turnName === m.road)) {
            if (m.road) turnName = m.road;
            return;
        }
        turnName = m.road;
        // a new turn (a reroute, or the last one passed): lanes from before the old turn was last confirmed were the
        // old turn's (2026-11-09 review: a reroute to a U-turn kept the old turn's lanes for 3 s)
        if (turnKey !== '' && lanesAt <= before) lanes = null;
        turnKey = k;
    };
    /** Showing needs a route: once CarPlay / Android Auto / BMW said for certain, that; else the provider will do. */
    const routing = () => {
        // The flag can arrive before the provider. A cancelled phone route must not be reactivated by its name.
        if (route.sureSeen || (route.provider === 'CAR_PLAY' && route.carplay === false) ||
            (route.provider === 'ANDROID_AUTO' && route.aa === false)) return routeSure(route);
        return routingOf(route);
    };
    const reset = (now) => {
        turn = null; dart = null; cluster = null; lanes = null; lastErr = null;
        labels.events = labels.cluster = labels.sign = null;
        turnKey = ''; turnName = ''; route.resetAt = now;
    };
    const self = {
        /** A field of one of the sources (navlog.js's names): guidance / phone / carplay / androidauto; 'available'. */
        field(src, name, v, now) {
            const was = routing(), wasSure = routeSure(route), oldProvider = route.provider;
            const mismatch = phonesMismatch(route), oldGuide = guide();
            if (src === 'sign') {
                if (name === 'available' && v === false) labels.sign = null;
                if (name !== 'viewContentChanged' || !was || mismatch) return;
                const m = signPost(v);
                if (m !== undefined) {
                    if (metric) metric(m && m.road ? 'signText' : 'signEmpty');
                    remember('sign', m, now);
                }
                return;
            }
            if (src === 'cluster') {
                if (name === 'available' && v === false) {
                    cluster = null;
                    labels.events = labels.cluster = null;
                }
                if (name !== 'viewsChanged') return;
                if (!was || mismatch) {
                    if (metric) metric('clusterIgnored');
                    return;
                }
                const next = clusterView(v, metric);
                if (next !== undefined) {
                    cluster = next; clusterAt = now;
                    remember('cluster', next, now);
                }
                if (metric) metric(next === undefined ? 'clusterOther' : next ? 'clusterDecoded' : 'clusterEmpty');
                return;
            }
            if (name === 'projectedGuidanceActive') {
                v = guidanceFlag(v);
                if (v === null) return;
            }
            if (name === 'available') {
                // a source gone: its route flags with it (the car may not send "not guiding" first)
                if (v !== false) return;
                if (src === 'carplay') route.carplay = false;
                else if (src === 'androidauto') route.aa = false;
                else if (src === 'guidance') { route.state = null; route.provider = null; dart = null; }
            } else if (src === 'carplay' && name === 'entryButtonSetup' && (v === 0 || v === '0')) route.carplay = false;
            else if (src === 'guidance' && name === 'guidanceState') route.state = v;
            // by name or number (the catalog's ProjectedModeGuidingProvider); something else kept as it came
            else if (src === 'guidance' && name === 'guidingProvider') route.provider = v === null || v === undefined ? null : enumOf('ProjectedModeGuidingProvider', v) || String(v);
            else if (name === 'projectedGuidanceActive') route[src === 'carplay' ? 'carplay' : 'aa'] = v === true;
            else if (name === 'conclusiveDart') { dart = decodeDart(v); dartAt = now; seen(dart, now); }
            else if (name === 'currentLaneGuiding') {
                lanes = decodeLanes(v); lanesAt = now;
                laneUpdate(metric, src, v, lanes);
            }
            if (routeSure(route)) route.sureSeen = true;
            // giving way counts from when the route became certain, not from the provider (it may be set long before)
            if (routeSure(route) && !wasSure) route.sureSince = now;
            const is = routing();
            if (is && !was) route.since = now;
            // the route ended (or stopped being certain: the provider may stay CAR_PLAY after a cancel) or changed
            // hands: nothing old comes back, nor a reply asked for before it; giving way is over
            const changed = (was && !is) || (wasSure && !routeSure(route)) || route.provider !== oldProvider ||
                (was && oldGuide !== guide()) || mismatch !== phonesMismatch(route);
            if (changed || (is && !was)) generation++;
            if (changed) {
                reset(now);
                // (sureSeen stays: a car that sends "guiding" flags always does, so the provider alone never counts again)
                if (!is) { route.since = null; gaveWay = false; }
                // another provider took the route (BMW to the phone, or back): its turns may be readable, so giving
                // way starts over and counts from now
                else if (route.provider !== oldProvider) { gaveWay = false; route.sureSince = now; }
            }
        },
        /**
         * A queryContent reply; askedAt: when it was asked. One asked before the route ended or changed hands
         * (a 900 ms query in flight) is dropped: it would put the old route's arrow back.
         */
        events(reply, now, askedAt) {
            if (!routing() || phonesMismatch(route) || (typeof askedAt === 'number' && askedAt <= route.resetAt)) return { ok: false, error: 'from before the route changed', events: [], raw: 0, stale: true };
            const r = decodeEvents(reply, true);
            if (!r.ok) { lastErr = r.error; return r; }
            if (metric && containsLane(reply.viewContent[0].eventsInView)) metric('laneQuery');
            lastErr = null; lastDataAt = now;
            turn = r.events[0] ? Object.assign({}, r.events[0], { then: staleThen(r.uids) ? null : thenOf(r.events[0], r.events[1]) }) : null; turnAt = now;
            if (turn) {
                delete r.events[0].labelKey;
                cluster = null;
            }
            advanceLabels(turn, now);
            seen(turn, now);
            return r;
        },
        /** The query failed (timeout, refused): the old turn just goes stale. */
        failed(err) { lastErr = String(err); },
        routing: routing,
        generation: () => generation,
        // A provider name alone can outlive a cancelled phone route.
        cameraRoute: (askedAt) => route.carplay === true && route.provider === 'CAR_PLAY' &&
            !phonesMismatch(route) && (askedAt === undefined || askedAt > route.resetAt) ? generation : null,
        /** The next turn, with its lanes, or null. Phone turns first, then BMW's own. */
        current(now) {
            // BMW's own turn is only sent when it changes (standing at the lights it doesn't): fresh while its
            // guidance is active
            const dartOk = dart && (now - dartAt <= STALE_MS || route.state === 'ACTIVE' || route.state === 2);
            const m = turn && now - turnAt <= STALE_MS ? turn : dartOk ? dart : null;
            if (!m && cluster && now - clusterAt <= STALE_MS) {
                // Never combine a fallback event with lanes from the previous manoeuvre.
                return withLabel(cluster, { t: clusterAt, src: 'cluster', lanes: null }, now);
            }
            if (!m) return null;
            // lanes stay with their turn (the car may send them only when they change); rows: [], the route ending or
            // a new turn clear them
            return withLabel(m, { lanes: lanes, t: m === turn ? turnAt : dartAt, src: m === turn ? 'events' : 'dart' }, now);
        },
        /**
         * What the HUD does: { show: object | null, giveWay }. mode: 'off' | 'route' | 'near'.
         * giveWay: Redline out of the way for BMW's card (see above).
         */
        view(mode, now) {
            // asked again after a pause (the HUD or its directions were off, Comfort hid it): the count starts again
            if (now - lastViewAt > 2000) resumedAt = now;
            lastViewAt = now;
            if (mode === 'off') return { show: null, giveWay: false };
            if (!routing()) { gaveWay = false; return { show: null, giveWay: false }; }
            if (phonesMismatch(route)) return { show: null, giveWay: false, mismatch: true };
            if (gaveWay) {
                // out for the route; back when nothing has answered for BACK_MS (a flag left on by a phone that's gone)
                if (now - Math.max(lastDataAt, route.sureSince, resumedAt) < BACK_MS) return { show: null, giveWay: true };
                gaveWay = false; resumedAt = now;
            }
            const m = self.current(now);
            if (!m) {
                // never for a phone's route (CarPlay, Android Auto): BMW's card for it is drawn from the same turns
                // Redline reads, so with none readable there's no card either, and stepping aside left the HUD empty
                // (2026-11-10, issue #91: Waze guiding, Cluster functions' map held off too). The tach stays, no arrow.
                const g = guide();
                if (g !== 'CAR_PLAY' && g !== 'ANDROID_AUTO' && routeSure(route) && !readable[g] && now - Math.max(route.sureSince, lastTurnAt, resumedAt) >= GIVE_WAY_MS) gaveWay = true;
                return { show: null, giveWay: gaveWay };
            }
            if (mode === 'near') {
                const d = metres(m);
                if (!m.lanes && (d === null || d >= NEAR_M)) return { show: null, giveWay: false };
            }
            return { show: m, giveWay: false };
        },
        error: () => lastErr,
    };
    return self;
}

/*
 * The probe (from Redline's navlog.js, without its log file): the subscriptions, passive, and the event list asked
 * while a route runs.
 */
const SOURCES = [
    { name: 'cluster', iface: 'de.bmw.infotainment.navigation.guiding.GuidanceEventList', inst: 'Main_Instance',
        fields: ['viewsChanged'] },
    { name: 'sign', iface: 'de.bmw.infotainment.navigation.guiding.GuidanceRenderedContent', inst: 'Main_Instance',
        fields: ['viewContentChanged'] },
    { name: 'guidance', iface: 'de.bmw.infotainment.navigation.guiding.Guidance', inst: 'Main_Instance',
        fields: ['guidanceState', 'guidingProvider', 'conclusiveDart', 'currentLaneGuiding'] },
    // where CarPlay / Android Auto hand BMW their lanes (read only; the car's catalog has a getter and a notifier)
    { name: 'phone', iface: 'de.bmw.infotainment.navigation.projectedmodeguiding.ProjectedModeGuiding', inst: 'Main_Instance',
        fields: ['currentLaneGuiding'] },
    // 0.8.17: entryButtonSetup = 15 with the phone connected, 0 without (av_semnale, 09.12.2026)
    { name: 'carplay', iface: 'de.bmw.infotainment.a4a.carplay.CarPlayManager', inst: 'CarPlayManagerInst1',
        fields: ['projectedGuidanceActive', 'entryButtonSetup'] },
    { name: 'androidauto', iface: 'de.bmw.infotainment.sdi.aap.androidautoprojectedmanager.AndroidAutoProjectedManager', inst: 'AndroidAutoProjectedManagerInst1',
        // 0.22.11: the user's unit has no entryButtonSetup here (0.22.10's catalog line); isVideoStreaming = connected
        fields: ['projectedGuidanceActive', 'isVideoStreaming', 'entryButtonVisibility'] },
];
/*
 * Phone navigation: CarPlay hands BMW its turns (ProjectedModeGuiding.updateEventsOnRoute) and they don't reach
 * Guidance.conclusiveDart (Redline's 2026-11-09 drive: provider CAR_PLAY, conclusiveDart still empty). BMW lists them
 * in GuidanceEventList, read with queryContent: the events from the car's position on, turns and lanes included.
 */
const EVENT_LIST = { iface: 'de.bmw.infotainment.navigation.guiding.GuidanceEventList', inst: 'Main_Instance', method: 'queryContent' };
// once a second: a turn shows for STALE_MS after its last reply. One failed call is tried again on the next tick;
// two in a row wait CALL_BACKOFF_MS; FAILS_RECONNECT in a row drop the connection, made again after PROXY_RETRY_MS
// (a provider gone for good holds the shared native queue)
const QUERY_MS = 1000, PROXY_RETRY_MS = 30000, CALL_BACKOFF_MS = 2000, FAILS_RECONNECT = 5;
/** Keep all six turn slots. A second view shares the same read-only query when cameras are enabled. */
function eventQuery(cameras) {
    const turns = {
        viewport: { startPoint: { anchorPoint: { standardReferencePoint: 'CCP' }, offsets: [] }, maxElementCount: 6, endPoints: [],
            includedTypes: ['INCLUDE_ACTIVE_MANEUVERS', 'INCLUDE_LANE_GUIDINGS', 'INCLUDE_ALONG_MAIN_ROAD', 'INCLUDE_DESTINATIONS'] },
        options: [], minimumUpdateIntervalMs: 1000, segmentItemRasterLength: 100,
    };
    const viewConfigs = [turns];
    if (cameras) viewConfigs.push(Object.assign({}, turns, {
        viewport: Object.assign({}, turns.viewport, { includedTypes: ['INCLUDE_SPEED_CAMERA'] }),
    }));
    return { viewConfigs: viewConfigs };
}

/**
 * probe(ctx, note, tap, opts): watches the sources and asks the event list; tap(source, field, value, askedAt) for
 * every value (tap('events', 'reply' | 'error', ...) for the event list). opts.wanted(): the directions are on and
 * shown; opts.routing(): a route runs. note(line): a line for the app log (connections, errors; each once).
 * Returns { stop() }.
 */
function probe(ctx, note, tap, opts) {
    const wanted = opts && typeof opts.wanted === 'function' ? opts.wanted : () => true;
    const routing = () => { try { return !!(opts && opts.routing && opts.routing()); } catch (e) { return false; } };
    const want = () => { try { return !!wanted(); } catch (e) { return false; } };
    const phoneSession = () => opts && opts.recoverPhone && opts.recoverPhone();
    const tapped = (src, field, v, askedAt) => { try { tap(src, field, v, askedAt); } catch (e) { note('tap error: ' + e); } };
    const subs = [];
    let stopped = false;
    // Keep initial availability separate from field delivery: existing consumers
    // only get an initial 'available' event when a source is absent.
    const initial = (src, value) => {
        if (!stopped && opts && typeof opts.onInitial === 'function') opts.onInitial(src, value);
    };
    if (!ctx.signals || !ctx.signals.watch) { note('no signals here'); return { stop() {} }; }
    SOURCES.forEach((S) => {
        const handlers = {};
        let revision = 0, connected = null;
        S.fields.forEach((f) => { handlers[f] = (v) => {
            if (S.name === 'carplay') {
                if (f === 'entryButtonSetup' && (v === 0 || v === '0' || Number(v) > 0)) connected = Number(v) > 0;
                if (f === 'projectedGuidanceActive' && connected === false && activeFlag(v)) return;
                revision++;
            }
            if (!stopped && ((S.name !== 'cluster' && S.name !== 'sign') || want())) tapped(S.name, f, v);
        }; });
        Promise.resolve().then(() => ctx.signals.watch(S.iface, S.inst, handlers, null)).then((res) => {
            if (stopped) { try { res.shutdown(); } catch (e) { /* gone */ } return; }
            subs.push(res);
            initial(S.name, res.error ? false : res.available);
            if (res.error) { note(S.name + ' not here: ' + String(res.error).slice(0, 200)); return; }
            note(S.name + ' connected' + (res.available ? ', available' : ', waiting for the provider'));
            // availability changes handed on (a source gone takes its route flags with it)
            let was = res.available, ticks = 0, reading = false;
            if (!was) tapped(S.name, 'available', false);
            const t = setInterval(() => {
                if (stopped) return;
                if (res.available !== was) {
                    was = res.available;
                    revision++;
                    if (!was) connected = false;
                    tapped(S.name, 'available', was);
                }
                if (S.name !== 'carplay' || !was || !want() || reading || !res.proxy ||
                    typeof res.proxy.getValue !== 'function') return;
                // The initial snapshot may have been taken before the iPhone connected.
                // Recheck the phone separately from guidance, on the same subscription.
                const session = !connected && phoneSession();
                if ((!connected && !session) || ++ticks % 3 !== 0) return;
                let before = revision;
                const current = () => !stopped && res.available && before === revision && want() &&
                    (!session || session === phoneSession());
                const read = async () => {
                    if (session) {
                        const setup = await res.proxy.getValue('entryButtonSetup', 2000);
                        if (!current() || !((Number.isInteger(setup) && setup > 0) ||
                            (typeof setup === 'string' && /^[1-9][0-9]*$/.test(setup)))) return;
                        handlers.entryButtonSetup(setup);
                        before = revision;
                    }
                    if (!connected || !current()) return;
                    const value = await res.proxy.getValue('projectedGuidanceActive', 2000);
                    if (current() && guidanceFlag(value) !== null) handlers.projectedGuidanceActive(value);
                };
                reading = true;
                read().catch(() => {}).then(() => { reading = false; });
            }, 2000);
            if (t.unref) t.unref();
            res.timer = t;
        }).catch((e) => { initial(S.name, false); note(S.name + ' error: ' + e); });
    });
    let elProxy = null, proxyFailedAt = -Infinity, callFailedAt = -Infinity, callFails = 0, asking = false, elErr = '';
    const ask = () => {
        const now = mono();
        if (stopped || asking || !routing() || !want() || !ctx.signals.proxy || !ctx.signals.call) return;
        if (callFails >= 2 && now - callFailedAt < CALL_BACKOFF_MS) return;
        if (!elProxy && now - proxyFailedAt < PROXY_RETRY_MS) return;
        asking = true;
        const askedAt = now;
        const camera = opts && opts.routeCamera;
        let requested = false;
        Promise.resolve().then(() => {
            if (elProxy) return elProxy;
            return ctx.signals.proxy(EVENT_LIST.iface, EVENT_LIST.inst).then((p) => { elProxy = p; note('events connected'); return p; },
                (e) => { proxyFailedAt = mono(); throw e; });
        }).then((p) => {
            if (stopped) return;
            requested = camera && camera.request(askedAt);
            return ctx.signals.call(p, EVENT_LIST.method, eventQuery(requested), 900);
        }).then((reply) => {
            if (stopped) return;
            elErr = ''; callFails = 0;
            tapped('events', 'reply', reply, askedAt);
            if (camera) camera.receive(reply, mono(), askedAt);
        }).catch((e) => {
            if (stopped) return;
            if (camera) camera.receive(null, mono(), askedAt);
            const m = String(e && e.message || e).slice(0, 200);
            if (elProxy) {
                callFailedAt = mono();
                // failing again and again: drop the connection, made again after PROXY_RETRY_MS
                if (++callFails >= FAILS_RECONNECT) { elProxy = null; callFails = 0; proxyFailedAt = mono(); }
            }
            tapped('events', 'error', m);
            if (m !== elErr) { elErr = m; note('events error: ' + m); }
        }).then(() => { asking = false; });
    };
    const elTimer = setInterval(ask, QUERY_MS);
    if (elTimer.unref) elTimer.unref();
    return {
        stop() {
            stopped = true;
            clearInterval(elTimer);
            subs.forEach((s) => { try { if (s.timer) clearInterval(s.timer); s.shutdown(); } catch (e) { /* gone */ } });
        },
    };
}

/**
 * start(ctx, log, opts): the tracker, fed by the probe. opts.wanted(): the directions are on and a nav widget is
 * shown (the event list is asked only then). opts.onMetric(code) receives only fixed outcome names.
 * health() returns a fresh snapshot of service availability and CarPlay guidance (-1 unknown, 0 off, 1 on)
 * and a provider category. No manoeuvre, distance, error text or raw provider is supplied to either.
 * The app log gets a line for each new kind of thing shown (the distance counting down isn't one), never a street.
 */
function start(ctx, log, opts) {
    const metric = (code) => {
        try {
            if (!opts || typeof opts.onMetric !== 'function') return;
            const result = opts.onMetric(code);
            if (result && typeof result.then === 'function') Promise.resolve(result).catch(() => {});
        } catch (e) { /* diagnostics must not interrupt guidance */ }
    };
    const T = Tracker(metric);
    const health = { cp: -1, provider: 'unknown', cluster: -1, carplay: -1, guidance: -1 };
    let projected = -1;
    const availability = (src, value) => {
        if (src === 'phone') {
            const state = value === true ? 1 : value === false ? 0 : -1;
            if (state !== projected && state !== -1) metric(state ? 'laneProjectedUp' : 'laneProjectedDown');
            projected = state;
            return;
        }
        if (src !== 'cluster' && src !== 'carplay' && src !== 'guidance') return;
        health[src] = value === true ? 1 : value === false ? 0 : -1;
        if (value === false && src === 'carplay') health.cp = -1;
        if (value === false && src === 'guidance') health.provider = 'unknown';
    };
    let lastLine = '', lastErrNote = null, cpConnected = null;
    const note = (s) => { try { if (log) log.info('directions: ' + s); } catch (e) { /* no log */ } };
    const tap = (src, name, v, askedAt) => {
        try {
            const now = mono();
            if (src === 'events') {
                if (name === 'reply') {
                    const r = T.events(v, now, askedAt);
                    if (r.stale) { metric('queryStale'); return; }
                    if (!r.ok) metric(r.error === 'no view' ? 'queryNoView' : 'queryError');
                    else if (!r.raw) metric('queryEmpty');
                    else metric(!r.events.length || r.events[0].kind === 'follow' ? 'queryUnknown' : 'queryDecoded');
                    if (!r.ok && r.error !== lastErrNote) { lastErrNote = r.error; note('event list ' + safeLog(r.error)); }
                } else if (name === 'error') { T.failed(v); metric('queryFailed'); }
                return;
            }
            // Count connection transitions separately from the recurrent
            // projectedGuidanceActive flag (also refreshed by the poll).
            if (src === 'carplay') {
                let connected = cpConnected;
                if (name === 'available' && v === false && cpConnected === true) connected = false;
                if (name === 'entryButtonSetup') {
                    if (v === 0 || v === '0') connected = false;
                    else if ((typeof v === 'number' || typeof v === 'string') && Number(v) > 0) connected = true;
                }
                if (connected !== cpConnected) {
                    cpConnected = connected;
                    metric(connected ? 'cpConnected' : 'cpDisconnected');
                }
            }
            if (name === 'available') availability(src, v);
            else if (src === 'carplay' && name === 'entryButtonSetup' && (v === 0 || v === '0')) health.cp = -1;
            else if (src === 'carplay' && name === 'projectedGuidanceActive') {
                const flag = guidanceFlag(v);
                health.cp = flag === null ? -1 : Number(flag);
                metric(flag === null ? 'cpUnknown' : flag ? 'cpActive' : 'cpInactive');
            } else if (src === 'guidance' && name === 'guidingProvider') {
                const p = enumOf('ProjectedModeGuidingProvider', v);
                health.provider = v == null ? 'unknown' : p === 'CAR_PLAY' ? 'cp' : p === 'ANDROID_AUTO' ? 'aa' : p === 'NONE' ? 'none' : 'other';
            }
            if (opts && typeof opts.onField === 'function' && src !== 'cluster' && src !== 'sign') opts.onField(src, name, v);
            T.field(src, name, v, now);
            if (src === 'cluster') {
                if (name === 'viewsChanged' && health.cluster !== 0) camera.cluster(clusterSlots(v), now);
                if (name === 'available' && v === false) camera.cluster(null, now);
            }
        } catch (e) { note('error ' + e); }
    };
    const camera = RouteCamera.create(opts && opts.cameras, T.cameraRoute, STALE_MS);
    const P = probe(ctx, note, tap, {
        wanted: opts && opts.wanted, routing: () => T.routing(), recoverPhone: opts && opts.recoverPhone,
        onInitial: availability, routeCamera: camera
    });
    return {
        tap: tap,
        view(mode) {
            try {
                const v = T.view(mode, mono());
                const line = v.show ? describe(v.show) : v.giveWay ? 'route without readable turns (Redline would give way to BMW\'s card here; HUD Widgets keeps its layout)' : v.mismatch ? 'two phones, no telling whose route: no arrow' : 'none';
                // the distance counting down isn't a new line: what changed apart from it
                const core = line.replace(/ [\d.,]+ (km|m|mi|yd|ft)\b/, '').replace(/ after \d+ m/, '');
                if (core !== lastLine) { lastLine = core; note(line); }
                return v;
            } catch (e) { return { show: null, giveWay: false }; }
        },
        routing: () => T.routing(),
        generation: () => T.generation(),
        camera: () => camera.current(mono()),
        cameraStats: camera.stats,
        cameraStatus: () => camera.status(mono()),
        health: () => Object.assign({}, health),
        projectedAvailable: () => projected,
        queryFailed: () => !!T.error(),
        stop() { camera.stop(); P.stop(); },
    };
}

module.exports = { start, probe, mono, Tracker, activeFlag, viewBlocked, decodeEvent, decodeEvents, decodeLanes, decodeDart, thenOf, staleThen, straightOn, distanceM, distOf, metres, describe, routingOf, STALE_MS, GIVE_WAY_MS, THEN_M };
