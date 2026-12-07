/**
 * What the printed daily plan holds, apart from how it is drawn (kvellPrintPlan draws it): which rooms
 * changed today (SETUP-75) and the day on one page (SETUP-76). Today's plan on the home offers the
 * choices from `changedRooms`; nothing here is Today's own view.
 *
 * Plain JavaScript with no Salesforce code, over the coverage rules, so the Windows version and the
 * connector reuse it unchanged.
 */

import { toMinutes, toTime, dayStatus, usualRoomBlocks } from 'c/coverageRules';
import { heldDay } from 'c/coverageHeld';
import { word } from 'c/kvellWords';
import { NO_NAME, spoken, problemStretches, needsText, closedDayText, programsRunText, underLine } from 'c/kvellGrid';
import { placesById, placeName, inPlaceOrder } from 'c/coveragePlaces';

const byName = new Intl.Collator('en', { numeric: true }).compare;
const changedByData = new WeakMap();

/**
 * SETUP-75: the rooms whose day differs from the usual one, in display order: a cover placed in it, a
 * teacher missing from it (absent, or gone to cover elsewhere), a time marked fine (D92), or a stretch
 * under, so nothing the admin must see is left off the paper. A missing teacher's room is the room of
 * their usual block in force today over the time they are absent or covering, so the day is planned
 * only once (ACT-15). None while today isn't held (ACT-2). Plain JavaScript, kept per data set.
 */
export function changedRooms(data, today) {
    if (!data || !today) return [];
    if (!changedByData.has(data)) changedByData.set(data, new Map());
    const kept = changedByData.get(data);
    if (!kept.has(today)) kept.set(today, findChanged(data, today));
    return kept.get(today);
}

function findChanged(data, today) {
    const { plan } = heldDay(data, today);
    if (!plan || dayStatus(plan) === 'closed') return [];
    const day = { start: toMinutes(plan.hours.open), end: toMinutes(plan.hours.close) };
    const covered = new Set(plan.teachers.flatMap((t) => t.segments.filter((s) => s.coverId).map((s) => s.roomId)));
    const left = new Set(awayFrom(data, today, plan, true).keys());
    const fine = new Set((data.overrides ?? []).filter((o) => o.date === today).map((o) => o.roomId));
    // R35: rooms, then special programs, in the order every screen shows them.
    return inPlaceOrder(plan.rooms, placesById(data))
        .filter((r) => covered.has(r.roomId) || left.has(r.roomId) || fine.has(r.roomId) || problemStretches(r, day).some((s) => s.short > 0))
        .map((r) => r.roomId);
}

/**
 * Who is missing from which room today: room id → the ids of teachers whose usual room block in force
 * today puts them there while they are absent (or, with `covering`, also covering another room).
 */
function awayFrom(data, today, plan, covering) {
    // The rules' own test of which usual room blocks apply today (R1), so a block they refuse never marks a room.
    const usual = new Map();
    for (const b of usualRoomBlocks(data, today)) usual.set(b.teacherId, [...(usual.get(b.teacherId) ?? []), b]);
    const overlaps = (a, b) => toMinutes(a.start) < toMinutes(b.end) && toMinutes(b.start) < toMinutes(a.end);
    const away = new Map();
    for (const t of plan.teachers) {
        for (const s of t.segments.filter((x) => x.place === 'absent' || (covering && x.coverId))) {
            for (const b of usual.get(t.teacherId) ?? []) {
                if (b.roomId !== s.roomId && overlaps(b, s)) away.set(b.roomId, new Set([...(away.get(b.roomId) ?? []), t.teacherId]));
            }
        }
    }
    return away;
}

/**
 * SETUP-76: the day on one page, for the front desk or a wall: who is out (names only, never a reason,
 * D25), each cover placed, each room under with its stretches (as the home says them), and every room
 * in display order with what it needs and its day in a few words. null while the day isn't held (ACT-2).
 */
export function daySheet(data, today) {
    const { plan } = heldDay(data, today);
    if (!plan) return null;
    const words = data.words;
    const w = (k) => word(k, words);
    const status = dayStatus(plan);
    if (status === 'closed') return { closed: true, out: [], covers: [], under: [], rooms: [] };
    const roomsById = placesById(data); // rooms, and special programs after them (R27)
    const teachersById = new Map((data.teachers ?? []).map((t) => [t.id, t]));
    const roomName = (id) => placeName(data, id);
    const teacherName = (id) => teachersById.get(id)?.name?.trim() || NO_NAME;
    const day = { start: toMinutes(plan.hours.open), end: toMinutes(plan.hours.close) };
    const clip = (s) => spoken(toTime(Math.max(toMinutes(s.start), day.start)), toTime(Math.min(toMinutes(s.end), day.end)));
    const out = plan.teachers.filter((t) => t.scheduled && t.segments.some((s) => s.place === 'absent')).map((t) => teacherName(t.teacherId)).sort(byName);
    const away = awayFrom(data, today, plan, false);
    const covers = plan.teachers
        .flatMap((t) => t.segments.filter((s) => s.coverId).map((s) => ({ who: teacherName(t.teacherId), roomId: s.roomId, start: s.start, text: `${teacherName(t.teacherId)} in ${roomName(s.roomId)}, ${clip(s)}` })))
        .sort((a, b) => byName(a.who, b.who) || a.start.localeCompare(b.start));
    const rooms = inPlaceOrder(plan.rooms, roomsById)
        .map((planned) => {
            const name = roomName(planned.roomId);
            if (!planned.hours) return { id: planned.roomId, name, needs: 'Closed today', today: 'Closed today', under: '', problem: false };
            const stretches = problemStretches(planned, day);
            const short = stretches.filter((s) => s.short > 0);
            const unknown = stretches.some((s) => s.unknown);
            const by = [...new Set(covers.filter((c) => c.roomId === planned.roomId).map((c) => c.who))];
            const covering = by.length ? `; ${w('covering')}: ${by.join(', ')}` : '';
            const missing = [...(away.get(planned.roomId) ?? [])].map(teacherName).sort(byName);
            const outHere = missing.length ? `; ${w('absent')}: ${missing.join(', ')}` : '';
            const under = short.length ? underLine(short, planned, words) : '';
            const said = under || (unknown ? "Need can't be worked out" : 'Fully staffed');
            return { id: planned.roomId, name, needs: needsText(planned, words, roomsById.get(planned.roomId)), today: `${said}${outHere}${covering}`, under, problem: Boolean(under) || unknown };
        });
    return {
        closed: false,
        // SHOW-123: on a closed day with a special program running, the closed-day sentence and the programs.
        ...(status === 'programsOnly' ? { note: `${closedDayText(data, today)} ${programsRunText(data, plan)}` } : {}),
        out,
        covers: covers.map((c, i) => ({ key: `c${i}`, text: c.text })),
        under: rooms.filter((r) => r.under).map((r) => ({ key: r.id, text: `${r.name}: ${r.under}` })),
        rooms
    };
}
