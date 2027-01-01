'use strict';

// GuidancePanel.formattedDistance is the displayed distance to THIS event.
// rawDistance, distanceToDestination and a section's averageSpeed are not substitutes.
function metres(f) {
    if (!f || typeof f.distance !== 'string') return null;
    const text = f.distance.trim();
    let m;
    if ((f.unit === 'METER' || f.unit === 4) && /^\d{1,4}$/.test(text)) m = Number(text);
    else if ((f.unit === 'KM' || f.unit === 1) && /^\d(?:[.,]\d{1,3})?$/.test(text))
        m = Math.round(Number(text.replace(',', '.')) * 1000);
    return m >= 1 && m <= 2000 ? m : null;
}

/** Read the closest reliable camera in the dedicated route view, keeping turns separate. */
function nearest(events) {
    const obj = (v) => v && typeof v === 'object' && !Array.isArray(v);
    let closest = null;
    for (const event of events) {
        if (!obj(event)) continue;
        const u = obj(event.maneuver) ? event.maneuver : event;
        const keys = Object.keys(u).filter((k) => obj(u[k]));
        if (keys.length !== 1) continue;
        const section = keys[0] === 'speedSectionCamera';
        if (!section && keys[0] !== 'speedCamera') continue;
        const b = u[keys[0]];
        if (b.unreliable !== false) continue;
        // The catalogue does not say the distance switches to the end of the section.
        if (section && b.isInsideEvent === true) return { kind: 'inside', metres: null };
        if (section && b.isInsideEvent !== false) continue;
        const m = metres(b.formattedDistance);
        if (m !== null && (!closest || m < closest.metres)) closest = { kind: section ? 'section' : 'point', metres: m };
    }
    return closest;
}

/** A single pending query, scoped to one confirmed CarPlay route. Counts contain no route details. */
function create(enabled, route, ttl) {
    const counts = { requests: 0, replies: 0, populated: 0, points: 0, sections: 0, errors: 0, fallback: false };
    let generation = null, pending = null, value = null, at = 0, stopped = false;
    function active() {
        const next = route();
        if (generation !== next) {
            generation = next;
            counts.fallback = false;
            pending = value = null;
        }
        try { if (!stopped && next !== null && enabled && enabled() === true) return true; }
        catch (e) { /* unavailable settings must not affect guidance */ }
        pending = value = null;
        return false;
    }
    const fresh = (now) => now >= at && now - at < ttl;
    return {
        request(askedAt) {
            if (!active() || counts.fallback || route(askedAt) !== generation) return false;
            pending = askedAt;
            counts.requests++;
            return true;
        },
        receive(reply, now) {
            if (!active() || pending === null) return;
            at = pending;
            pending = value = null;
            const views = reply && reply.viewContent;
            if (!Array.isArray(views) || views.length !== 2 || !views[0] || !views[1] ||
                (reply.GuidanceEventListError !== 0 && reply.GuidanceEventListError !== 'NO_ERROR') ||
                !views.every((v) => v && Array.isArray(v.eventsInView))) {
                // Unsupported filter or transport failure: restore the stock query next tick.
                counts.errors++;
                counts.fallback = true;
                return;
            }
            if (!fresh(now)) return;
            counts.replies++;
            if (views[1].eventsInView.length) counts.populated++;
            value = nearest(views[1].eventsInView);
            if (value) counts[value.kind === 'point' ? 'points' : 'sections']++;
        },
        current(now) {
            if (!active() || !fresh(now)) value = null;
            return value && Object.assign({}, value);
        },
        stats() { active(); return Object.assign({}, counts); },
        stop() { stopped = true; pending = value = null; },
    };
}

module.exports = { create };
