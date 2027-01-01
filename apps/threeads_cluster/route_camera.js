'use strict';

// GuidancePanel.formattedDistance belongs to this event. A localized suffix
// must agree with the declared unit. Never parse a bare prefix, rawDistance,
// distanceToDestination or the section's averageSpeed as distance to a camera.
function metres(f) {
    if (!f || typeof f.distance !== 'string') return null;
    const text = f.distance.trim().replace(/[\u00a0\u2000-\u200a\u202f]/g, ' ');
    if (f.unit === 'METER' || f.unit === 4) {
        const m = /^(\d{1,4}|\d \d{3})(?: +[мm])?$/i.exec(text);
        return m ? Number(m[1].replace(' ', '')) : null;
    }
    if (f.unit === 'KM' || f.unit === 1) {
        const km = /^(\d(?:[.,]\d{1,3})?)(?: +(?:км|km))?$/i.exec(text);
        return km ? Math.round(Number(km[1].replace(',', '.')) * 1000) : null;
    }
    return null;
}

const obj = v => v && typeof v === 'object' && !Array.isArray(v);

/** Inspect typed camera unions only. No turn, generic alert or icon implies a camera. */
function scan(events) {
    let value = null, reason = '';
    for (const event of events) {
        if (!obj(event)) continue;
        const u = obj(event.maneuver) ? event.maneuver : event;
        if (!obj(u.speedCamera) && !obj(u.speedSectionCamera)) continue;
        reason = 'данные ненадёжны';
        const keys = Object.keys(u).filter(k => obj(u[k]));
        if (keys.length !== 1) continue;
        const section = keys[0] === 'speedSectionCamera';
        if (!section && keys[0] !== 'speedCamera') continue;
        const b = u[keys[0]];
        if (b.unreliable !== false) continue;
        if (section && b.isInsideEvent === true) return { value: { kind: 'inside', metres: null } };
        if (section && b.isInsideEvent !== false) continue;
        const m = metres(b.formattedDistance);
        if (m === null || m < 1) reason = 'нет дистанции';
        else if (m > 2000) reason = 'дальше 2 км';
        else if (!value || m < value.metres) value = { kind: section ? 'section' : 'point', metres: m };
    }
    return { value, reason };
}

/** A single pending query, scoped to one confirmed CarPlay route. Counts contain no route details. */
function create(enabled, route, ttl) {
    const counts = { requests: 0, replies: 0, populated: 0, points: 0, sections: 0, errors: 0, fallback: false };
    let generation = null, pending = null, value = null, at = 0, stopped = false;
    let retryAt = 0, delay = 5000, failure = '', reason = '', source = '';
    function reset() {
        pending = value = null;
        source = reason = failure = '';
        counts.fallback = false;
        retryAt = 0;
        delay = 5000;
    }
    function active() {
        const next = route();
        if (generation !== next) {
            generation = next;
            reset();
        }
        try { if (!stopped && next !== null && enabled && enabled() === true) return true; }
        catch (e) { /* unavailable settings must not affect guidance */ }
        reset();
        return false;
    }
    const fresh = (now, start) => now >= start && now - start < ttl;
    function update(result, when, origin) {
        at = when;
        value = result.value;
        source = origin;
        reason = result.reason || 'нет событий';
        if (value) counts[value.kind === 'point' ? 'points' : 'sections']++;
    }
    function current(now) {
        if (!active()) return null;
        if (value && !fresh(now, at)) {
            value = null;
            reason = 'данные устарели';
        }
        return value && Object.assign({}, value);
    }
    return {
        request(askedAt) {
            if (!active() || route(askedAt) !== generation) return false;
            const dual = !counts.fallback || askedAt >= retryAt;
            pending = { askedAt, dual, newer: false };
            if (dual) counts.requests++;
            return dual;
        },
        receive(reply, now, askedAt) {
            if (!active() || !pending || (askedAt !== undefined && askedAt !== pending.askedAt)) return;
            const q = pending;
            pending = null;
            const views = reply && reply.viewContent, error = reply && reply.GuidanceEventListError;
            const ok = error === 0 || error === 'NO_ERROR' || error === undefined;
            const first = ok && Array.isArray(views) && views[0] && views[0].eventsInView;
            const second = q.dual && Array.isArray(first) && views.length === 2 && views[1] && views[1].eventsInView;
            const dual = Array.isArray(second);
            if (q.dual && !dual) {
                // Retry the extra filter sparingly. In between, leave the six
                // stock turn slots and the existing 1 Hz request rate alone.
                counts.errors++;
                counts.fallback = true;
                retryAt = now + delay;
                delay = Math.min(60000, delay * 2);
                failure = !reply ? 'нет ответа' : !ok ? 'отказ MGU' : 'нет второго списка';
            }
            if (!fresh(now, q.askedAt)) return;
            if (dual) {
                counts.fallback = false;
                failure = '';
                delay = 5000;
                counts.replies++;
                if (second.length) counts.populated++;
            }
            // A newer cluster notification (including a clear) wins against
            // replies to an earlier request. A stock turns-only response is
            // not a withdrawal of a camera supplied by the cluster.
            if (q.newer) return;
            const dedicated = dual && scan(second);
            if (dedicated && (dedicated.value || dedicated.reason)) {
                update(dedicated, q.askedAt, 'filter');
                return;
            }
            const stock = Array.isArray(first) && scan(first);
            if (stock && (stock.value || stock.reason)) update(stock, q.askedAt, 'turns');
            else if (dual || source !== 'cluster') update({ value: null }, q.askedAt, '');
        },
        // Only the live IC.RB.Main notification is admitted, never a saved view.
        cluster(events, now) {
            if (!active() || events === undefined) return;
            const message = Array.isArray(events) ? scan(events) : { value: null };
            if (!message.value && !message.reason && source !== 'cluster') return;
            if (pending) pending.newer = true;
            update(message, now, 'cluster');
        },
        current,
        status(now) {
            const result = current(now);
            const label = generation === null ? 'маршрут не подтверждён' : !active() ? 'выкл.' :
                result ? 'получено' : source ? reason : failure || reason || 'ожидание данных';
            return 'Камера · ' + label;
        },
        stats() { active(); return Object.assign({}, counts); },
        stop() { stopped = true; reset(); },
    };
}

module.exports = { create };
