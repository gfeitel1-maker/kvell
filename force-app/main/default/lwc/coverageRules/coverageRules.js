/**
 * Kvell coverage rules.
 *
 * Plain JavaScript with no Salesforce code, so the Windows version can reuse it unchanged.
 * Same input, same output: nothing here reads the clock, the time zone or random numbers.
 * Every rule is numbered as in the spec (wiki/product/spec.md) and in docs/rules.md, and each
 * number is pinned by at least one test that cites it.
 *
 * Times are "HH:MM" wall-clock strings in the center's own time zone; dates are "YYYY-MM-DD".
 * The day is worked out in 5-minute slots.
 */

export const SLOT_MINUTES = 5;
const SLOTS = (24 * 60) / SLOT_MINUTES;

// ---------- small helpers ----------

/** "HH:MM" to minutes after midnight. Throws on anything else. "24:00" is allowed as an end. */
export function toMinutes(time) {
    const match = /^(\d{2}):(\d{2})$/.exec(time ?? '');
    if (!match) throw new Error(`Not a time: ${time}`);
    const minutes = Number(match[1]) * 60 + Number(match[2]);
    if (Number(match[2]) > 59 || minutes > 24 * 60) throw new Error(`Not a time: ${time}`);
    return minutes;
}

/** Minutes after midnight to "HH:MM". */
export function toTime(minutes) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** ISO weekday (1 = Monday ... 7 = Sunday) of a calendar date, with no time zone involved. */
export function weekdayOf(date) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? '');
    if (!match) throw new Error(`Not a date: ${date}`);
    const day = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))).getUTCDay();
    return day === 0 ? 7 : day;
}

/**
 * R11: times are on 5-minute marks and an end is after its start. Returns null when fine, or the
 * reason it's refused.
 */
export function checkTimes(start, end) {
    let s;
    let e;
    try {
        s = toMinutes(start);
        e = toMinutes(end);
    } catch {
        return 'notATime';
    }
    if (s % SLOT_MINUTES || e % SLOT_MINUTES) return 'notOnFiveMinutes';
    return e > s ? null : 'endNotAfterStart';
}

function slotRange(start, end) {
    return [Math.floor(toMinutes(start) / SLOT_MINUTES), Math.ceil(toMinutes(end) / SLOT_MINUTES)];
}

function byKey(a, b) {
    return a < b ? -1 : a > b ? 1 : 0;
}

/** Records in a fixed order: by id, then by their whole content, so a missing id can't reorder. */
function sortRecords(records) {
    return [...records]
        .map((r) => ({ r, key: `${r.id ?? ''}\u0000${JSON.stringify(r)}` }))
        .sort((a, b) => byKey(a.key, b.key))
        .map((x) => x.r);
}

/** Merge consecutive slots with an equal value (by key) into stretches. */
function stretches(values, keyOf, include) {
    const out = [];
    let current = null;
    for (let i = 0; i <= values.length; i++) {
        const value = i < values.length ? values[i] : undefined;
        const keep = value !== undefined && include(value);
        const key = keep ? keyOf(value) : null;
        if (current && (!keep || key !== current.key)) {
            out.push({ ...current.value, start: toTime(current.from * SLOT_MINUTES), end: toTime(i * SLOT_MINUTES) });
            current = null;
        }
        if (keep && !current) current = { key, from: i, value };
    }
    return out;
}

// ---------- the day plan ----------

const BREAKISH = new Set(['break', 'planning']);

/**
 * Work out one date: where each teacher is, what each room needs, which rooms are under, and the
 * problems a person should see. Returns plain data; never changes its input.
 *
 * data: { center, ageGroups, rooms, dailyCounts, teachers, usualBlocks, absences, covers }
 * Absence reasons are never read here, so they can't reach any result (D25).
 */
export function planDay(data, date) {
    return analyse(data, date).plan;
}

/** The day plan plus the slot-by-slot working behind it (for coverOptions). */
function analyse(data, date) {
    const ctx = prepare(data, date);
    const locations = new Map();
    for (const teacher of ctx.teachers) locations.set(teacher.id, locateTeacher(ctx, teacher));
    const rooms = ctx.rooms.filter((r) => r.active).map((room) => assessRoom(ctx, room, locations));
    notNeededCovers(ctx, rooms, locations);
    const plan = {
        date,
        closed: ctx.closed,
        hours: ctx.closed ? null : { open: toTime(ctx.open), close: toTime(ctx.close) },
        rooms: rooms.map((r) => publicRoom(r, ctx)),
        teachers: ctx.teachers.map((t) => ({ teacherId: t.id, segments: segmentsOf(locations.get(t.id)) })),
        problems: sortProblems(ctx.problems)
    };
    return { ctx, locations, rooms, plan };
}

function prepare(data, date) {
    const center = data.center ?? {};
    const weekday = weekdayOf(date);
    const openWeekdays = new Set(center.openWeekdays ?? [1, 2, 3, 4, 5]);
    const usualOpen = toMinutes(center.openTime ?? '00:00');
    const usualClose = toMinutes(center.closeTime ?? '24:00');
    const ctx = {
        date,
        weekday,
        // R2: a weekday the center isn't open (special days may close more, below).
        closed: !openWeekdays.has(weekday),
        usualOpen,
        usualClose,
        open: usualOpen,
        close: usualClose,
        roomHours: new Map(),
        ageGroups: new Map((data.ageGroups ?? []).map((g) => [g.id, g])),
        rooms: [...(data.rooms ?? [])].sort((a, b) => byKey(a.id, b.id)),
        roomsById: new Map((data.rooms ?? []).map((r) => [r.id, r])),
        teachers: [...(data.teachers ?? [])].sort((a, b) => byKey(a.id, b.id)),
        teachersById: new Map((data.teachers ?? []).map((t) => [t.id, t])),
        dailyCounts: new Map(
            (data.dailyCounts ?? []).filter((c) => c.date === date).map((c) => [c.roomId, c.count])
        ),
        // Sorted by id so the result never depends on the order records arrive in.
        usualBlocks: sortRecords(data.usualBlocks ?? []),
        absences: sortRecords((data.absences ?? []).filter((a) => a.date === date)),
        covers: sortRecords((data.covers ?? []).filter((c) => c.date === date)),
        problems: [],
        slotProblems: [],
        seen: new Set()
    };
    const hoursRefused = checkTimes(center.openTime ?? '00:00', center.closeTime ?? '24:00');
    if (hoursRefused) problem(ctx, { rule: 'R11', kind: hoursRefused, recordKind: 'center' });
    applySpecialDays(ctx, center.specialDays ?? []);
    return ctx;
}

/**
 * R2a: special days close the whole day, or open late or close early, for the whole center or for
 * chosen rooms (like Shoresh's half-day groups, D51).
 */
function applySpecialDays(ctx, specialDays) {
    const today = specialDays.filter((d) => d.date === ctx.date).sort((a, b) => byKey(a.id, b.id));
    const usable = today.filter((d) => {
        const refused = d.closed ? null : specialTimesRefused(d, ctx);
        if (refused) problem(ctx, { rule: 'R11', kind: refused, recordKind: 'specialDay', recordId: d.id });
        for (const roomId of d.roomIds ?? []) {
            const room = ctx.roomsById.get(roomId);
            if (!room || !room.active) {
                problem(ctx, { rule: 'R12', kind: 'inactiveRoom', recordKind: 'specialDay', recordId: d.id, roomId });
            }
        }
        return !refused;
    });
    const narrow = (hours, d) => {
        if (d.closed) return { ...hours, closed: true };
        return {
            closed: hours.closed,
            open: d.openTime ? Math.max(hours.open, toMinutes(d.openTime)) : hours.open,
            close: d.closeTime ? Math.min(hours.close, toMinutes(d.closeTime)) : hours.close
        };
    };
    let day = { closed: ctx.closed, open: ctx.open, close: ctx.close };
    for (const d of usable.filter((x) => !(x.roomIds ?? []).length)) day = narrow(day, d);
    if (day.close <= day.open) day.closed = true;
    ctx.closed = day.closed;
    ctx.open = day.open;
    ctx.close = day.close;
    for (const room of ctx.rooms) {
        let hours = { ...day };
        for (const d of usable.filter((x) => (x.roomIds ?? []).includes(room.id))) hours = narrow(hours, d);
        if (hours.close <= hours.open) hours.closed = true;
        ctx.roomHours.set(room.id, hours);
    }
}

function specialTimesRefused(d, ctx) {
    const refused = d.openTime && d.closeTime
        ? checkTimes(d.openTime, d.closeTime)
        : !(d.openTime || d.closeTime)
            ? 'nothingToChange'
            : checkTimes(d.openTime ?? '00:00', d.closeTime ?? '24:00');
    if (refused) return refused;
    // D51 narrows the day (close a day, open late, close early); it never widens it.
    if ((d.openTime && toMinutes(d.openTime) < ctx.usualOpen) || (d.closeTime && toMinutes(d.closeTime) > ctx.usualClose)) {
        return 'widensHours';
    }
    return null;
}

/**
 * The hours a teacher works on a special day: those of the rooms their usual schedule puts them in
 * that day, so their breaks and planning end when their room closes. A teacher with no room that
 * day (a float) keeps the center's hours.
 */
function teacherHours(ctx, blocks) {
    const rooms = [...new Set(blocks.filter((b) => b.kind === 'room').map((b) => b.roomId))]
        .filter((id) => ctx.roomsById.get(id)?.active)
        .map((id) => hoursFor(ctx, id));
    if (rooms.length === 0) return hoursFor(ctx);
    const open = rooms.filter((h) => !h.closed);
    if (open.length === 0) return { closed: true, open: ctx.open, close: ctx.close };
    return { closed: false, open: Math.min(...open.map((h) => h.open)), close: Math.max(...open.map((h) => h.close)) };
}

function hoursFor(ctx, roomId) {
    return ctx.roomHours.get(roomId) ?? { closed: ctx.closed, open: ctx.open, close: ctx.close };
}

/** The part of a usual block left after a special day narrows the hours. Null when nothing is left. */
function clipToSpecialHours(ctx, block, hours) {
    if (hours.closed) return null;
    let from = toMinutes(block.start);
    let to = toMinutes(block.end);
    if (hours.open > ctx.usualOpen) from = Math.max(from, hours.open);
    if (hours.close < ctx.usualClose) to = Math.min(to, hours.close);
    return to > from ? [from / SLOT_MINUTES, to / SLOT_MINUTES] : null;
}

function problem(ctx, entry) {
    const key = JSON.stringify(entry);
    if (ctx.seen.has(key)) return;
    ctx.seen.add(key);
    ctx.problems.push(entry);
}

function validRecord(ctx, record, recordKind, hours) {
    const reason = checkTimes(record.start, record.end);
    if (reason) {
        problem(ctx, { rule: 'R11', kind: reason, recordKind, recordId: record.id });
        return false;
    }
    // R11: allowed outside opening hours, but shown. Usual blocks are judged against the usual hours,
    // so a special day doesn't flag every teacher's weekly schedule (as with D50).
    if (toMinutes(record.start) < hours.open || toMinutes(record.end) > hours.close) {
        problem(ctx, { rule: 'R11', kind: 'outsideOpeningHours', recordKind, recordId: record.id });
    }
    return true;
}

/** R1: a usual block applies when its weekday matches and the date is within its effective dates. */
function blockApplies(block, ctx) {
    if (block.weekday !== ctx.weekday) return false;
    if (block.effectiveFrom && ctx.date < block.effectiveFrom) return false;
    if (block.effectiveUntil && ctx.date > block.effectiveUntil) return false;
    return true;
}

/**
 * One teacher's place in every slot of the day:
 * { type: 'none' | 'absent' | 'break' | 'planning' | 'onShift' | 'room' | 'conflict', roomId?, coverId? }
 */
function locateTeacher(ctx, teacher) {
    const slots = Array.from({ length: SLOTS }, () => ({ type: 'none' }));
    const covers = ctx.covers.filter((c) => c.teacherId === teacher.id);

    if (ctx.closed) {
        // R2, R12: nobody is planned; a cover on a closed day can't apply.
        for (const cover of covers) problem(ctx, { rule: 'R12', kind: 'coverOnClosedDay', coverId: cover.id });
        return slots;
    }

    // R1 and R5: usual blocks, ignored for an inactive teacher.
    const blocks = ctx.usualBlocks.filter((b) => b.teacherId === teacher.id && blockApplies(b, ctx));
    if (!teacher.active && blocks.length > 0) {
        problem(ctx, { rule: 'R12', kind: 'inactiveTeacher', teacherId: teacher.id });
    }
    const usual = Array.from({ length: SLOTS }, () => []);
    const ownHours = teacherHours(ctx, blocks);
    if (teacher.active) {
        for (const block of blocks) {
            if (!validRecord(ctx, block, 'usualBlock', { open: ctx.usualOpen, close: ctx.usualClose })) continue;
            if (block.kind === 'room') {
                const room = ctx.roomsById.get(block.roomId);
                if (!room || !room.active) {
                    problem(ctx, { rule: 'R12', kind: 'inactiveRoom', recordKind: 'usualBlock', recordId: block.id });
                    continue;
                }
            }
            // R2a: on a special day, usual blocks shrink to the day's (or the room's) hours.
            const range = clipToSpecialHours(ctx, block, block.kind === 'room' ? hoursFor(ctx, block.roomId) : ownHours);
            if (!range) continue;
            for (let i = range[0]; i < range[1]; i++) usual[i].push(block);
        }
    }
    for (let i = 0; i < SLOTS; i++) slots[i] = usualPlace(ctx, teacher, usual[i], i);

    // R4: a cover moves its teacher. R5: an inactive teacher's covers count for nothing.
    const coverSlots = Array.from({ length: SLOTS }, () => []);
    for (const cover of covers) {
        const room = ctx.roomsById.get(cover.roomId);
        if (checkTimes(cover.start, cover.end)) {
            problem(ctx, { rule: 'R11', kind: checkTimes(cover.start, cover.end), recordKind: 'cover', recordId: cover.id });
            continue;
        }
        if (!teacher.active) {
            problem(ctx, { rule: 'R12', kind: 'inactiveTeacher', teacherId: teacher.id, coverId: cover.id });
            continue;
        }
        if (!room || !room.active) {
            problem(ctx, { rule: 'R12', kind: 'inactiveRoom', recordKind: 'cover', recordId: cover.id });
            continue;
        }
        if (hoursFor(ctx, cover.roomId).closed) {
            // R2a, R12: a cover in a room closed for the day can't apply.
            problem(ctx, { rule: 'R12', kind: 'coverInClosedRoom', coverId: cover.id });
            continue;
        }
        validRecord(ctx, cover, 'cover', hoursFor(ctx, cover.roomId));
        const [from, to] = slotRange(cover.start, cover.end);
        for (let i = from; i < to; i++) coverSlots[i].push(cover);
    }
    for (let i = 0; i < SLOTS; i++) {
        const here = coverSlots[i];
        if (here.length === 0) continue;
        if (BREAKISH.has(slots[i].type)) {
            // R4, R10: covering over a break or planning time loses it.
            problem(ctx, { rule: 'R10', kind: 'coverOverBreak', teacherId: teacher.id, coverId: here[0].id, slot: i });
        }
        slots[i] = placeFromCovers(ctx, teacher, here, i, slots[i]);
    }

    // R3: an absence removes the teacher from everything for its time.
    for (const absence of ctx.absences.filter((a) => a.teacherId === teacher.id)) {
        let from = 0;
        let to = SLOTS;
        if (absence.start || absence.end) {
            const refused = checkTimes(absence.start, absence.end);
            if (refused) {
                problem(ctx, { rule: 'R11', kind: refused, recordKind: 'absence', recordId: absence.id });
                continue;
            }
            [from, to] = slotRange(absence.start, absence.end);
        }
        for (let i = from; i < to; i++) {
            for (const coverId of slots[i].coverIds ?? []) {
                problem(ctx, { rule: 'R3', kind: 'coverDuringAbsence', teacherId: teacher.id, coverId });
            }
            slots[i] = { type: 'absent' };
        }
    }
    return mergeSlotProblems(ctx, teacher, slots);
}

function usualPlace(ctx, teacher, blocks, slot) {
    if (blocks.length === 0) return { type: 'none' };
    // Breaks and planning are slices cut out of room time; they win where they overlap.
    const breakish = blocks.find((b) => BREAKISH.has(b.kind));
    if (breakish) return { type: breakish.kind };
    const roomBlocks = blocks.filter((b) => b.kind === 'room');
    if (roomBlocks.length === 0) return { type: 'onShift' };
    return roomPlace(ctx, teacher, roomBlocks, slot, 'usualBlock');
}

function placeFromCovers(ctx, teacher, covers, slot, usual) {
    const place = roomPlace(ctx, teacher, covers, slot, 'cover');
    place.coverIds = covers.map((c) => c.id);
    if (place.type === 'room') place.coverId = place.coverIds[0];
    place.usual = usual; // where the teacher would be without the cover (R13)
    return place;
}

/**
 * R10: in two rooms at once is double-booked and counts in neither room, so the shortfall shows.
 * The same room twice counts once and is flagged as a duplicate.
 */
function roomPlace(ctx, teacher, records, slot, recordKind) {
    const roomIds = [...new Set(records.map((r) => r.roomId))];
    const ids = records.map((r) => r.id).sort(byKey);
    if (roomIds.length > 1) {
        ctx.slotProblems.push({ rule: 'R10', kind: 'doubleBooked', teacherId: teacher.id, recordKind, recordIds: ids, slot });
        return { type: 'conflict', roomIds: roomIds.sort(byKey) };
    }
    if (records.length > 1) {
        ctx.slotProblems.push({ rule: 'R10', kind: 'duplicate', teacherId: teacher.id, recordKind, recordIds: ids, slot });
    }
    return { type: 'room', roomId: roomIds[0] };
}

/** Slot-level problems for one teacher become stretches with start and end times. */
function mergeSlotProblems(ctx, teacher, slots) {
    const mine = ctx.slotProblems.filter((p) => p.teacherId === teacher.id);
    ctx.slotProblems = ctx.slotProblems.filter((p) => p.teacherId !== teacher.id);
    const fromBreaks = ctx.problems.filter((p) => p.kind === 'coverOverBreak' && p.teacherId === teacher.id);
    ctx.problems = ctx.problems.filter((p) => !(p.kind === 'coverOverBreak' && p.teacherId === teacher.id));
    for (const group of groupBy([...mine, ...fromBreaks], (p) => JSON.stringify({ ...p, slot: undefined }))) {
        const marks = Array(SLOTS).fill(false);
        for (const p of group) marks[p.slot] = true;
        const base = { ...group[0] };
        delete base.slot;
        for (const s of stretches(marks, () => 1, (v) => v)) {
            problem(ctx, { ...base, start: s.start, end: s.end });
        }
    }
    return slots;
}

function groupBy(items, keyOf) {
    const groups = new Map();
    for (const item of items) {
        const key = keyOf(item);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(item);
    }
    return [...groups.values()];
}

// ---------- rooms ----------

function childrenIn(ctx, room) {
    const daily = ctx.dailyCounts.get(room.id);
    if (daily !== undefined && daily !== null) {
        // R6, R12: a daily count above the upper limit is used as given, and flagged (D34).
        if (daily > room.childCount) problem(ctx, { rule: 'R12', kind: 'countOverLimit', roomId: room.id });
        return daily;
    }
    return room.childCount ?? 0;
}

/**
 * R6 and R9: teachers a room needs at a minute. Children ÷ children per teacher, rounded up (D32);
 * the nap figure during the room's own nap window (D33); with several age groups, the one needing
 * the most teachers wins (D40). Returns null when the room has no usable age group.
 */
export function requiredTeachers(room, ageGroups, children, minute) {
    const groups = (room.ageGroupIds ?? []).map((id) => ageGroups.get(id)).filter(Boolean);
    const usable = groups.filter((g) => Number.isFinite(g.childrenPerTeacher) && g.childrenPerTeacher >= 1);
    if (usable.length === 0) return null;
    if (!children) return 0;
    const napping =
        room.napStart &&
        room.napEnd &&
        checkTimes(room.napStart, room.napEnd) === null &&
        minute >= toMinutes(room.napStart) &&
        minute < toMinutes(room.napEnd);
    return Math.max(
        ...usable.map((g) => {
            const nap = Number.isFinite(g.napChildrenPerTeacher) && g.napChildrenPerTeacher >= 1;
            const perTeacher = napping && nap ? g.napChildrenPerTeacher : g.childrenPerTeacher;
            return Math.ceil(children / perTeacher);
        })
    );
}

function assessRoom(ctx, room, locations) {
    const ageGroupIds = room.ageGroupIds ?? [];
    const groups = ageGroupIds.map((id) => ctx.ageGroups.get(id));
    if (groups.some((g) => g && !(Number.isFinite(g.childrenPerTeacher) && g.childrenPerTeacher >= 1))) {
        problem(ctx, { rule: 'R12', kind: 'invalidRatio', roomId: room.id });
    }
    if (groups.some((g) => !g)) problem(ctx, { rule: 'R12', kind: 'missingAgeGroup', roomId: room.id });
    if ((room.napStart || room.napEnd) && checkTimes(room.napStart, room.napEnd)) {
        // R11: a nap window that can't be used is ignored, and shown.
        problem(ctx, { rule: 'R11', kind: checkTimes(room.napStart, room.napEnd), recordKind: 'room', recordId: room.id });
    }
    const hours = hoursFor(ctx, room.id);
    const children = hours.closed ? 0 : childrenIn(ctx, room);
    const required = [];
    const present = [];
    const leads = [];
    let noAgeGroup = false;
    for (let i = 0; i < SLOTS; i++) {
        const minute = i * SLOT_MINUTES;
        const isOpen = !hours.closed && minute >= hours.open && minute < hours.close;
        const need = isOpen ? requiredTeachers(room, ctx.ageGroups, children, minute) : 0;
        if (need === null) noAgeGroup = true;
        required.push(need);
        let count = 0;
        let lead = 0;
        for (const teacher of ctx.teachers) {
            const place = locations.get(teacher.id)[i];
            if (place.type === 'room' && place.roomId === room.id) {
                count++;
                if (teacher.role === 'lead') lead++;
            }
        }
        present.push(count);
        leads.push(lead); // how many leads are present
    }
    // R6, R12: a room with no age group has no requirement; it shows "?" and is a problem.
    if (noAgeGroup) problem(ctx, { rule: 'R12', kind: 'noAgeGroup', roomId: room.id });
    return { room, children, required, present, leads };
}

/**
 * R13: the parts of a cover its room doesn't need: without it the room isn't under and still has a
 * lead, or the teacher would be in that room anyway. Only during opening hours (D49).
 */
function notNeededCovers(ctx, rooms, locations) {
    const byRoom = new Map(rooms.map((r) => [r.room.id, r]));
    for (const teacher of ctx.teachers) {
        const slots = locations.get(teacher.id);
        const marks = new Map();
        for (let i = 0; i < SLOTS; i++) {
            const place = slots[i];
            if (!place.coverId) continue;
            const r = byRoom.get(place.roomId);
            const need = r.required[i];
            const minute = i * SLOT_MINUTES;
            const hours = hoursFor(ctx, place.roomId);
            if (need === null || minute < hours.open || minute >= hours.close) continue;
            const anyway = place.usual?.type === 'room' && place.usual.roomId === place.roomId;
            const othersLead = ctx.teachers.some(
                (t) =>
                    t.id !== teacher.id &&
                    t.role === 'lead' &&
                    locations.get(t.id)[i].type === 'room' &&
                    locations.get(t.id)[i].roomId === place.roomId
            );
            const leadOk = need === 0 || teacher.role !== 'lead' || othersLead;
            if (anyway || (r.present[i] - 1 >= need && leadOk)) {
                if (!marks.has(place.coverId)) marks.set(place.coverId, Array(SLOTS).fill(false));
                marks.get(place.coverId)[i] = true;
            }
        }
        for (const [coverId, m] of marks) {
            for (const s of stretches(m, () => 1, (v) => v)) {
                problem(ctx, { rule: 'R13', kind: 'coverNotNeeded', coverId, start: s.start, end: s.end });
            }
        }
    }
}

function publicRoom({ room, children, required, present, leads }, ctx) {
    const slots = required.map((need, i) => ({ need, have: present[i], lead: leads[i] > 0 }));
    const hours = hoursFor(ctx, room.id);
    return {
        roomId: room.id,
        hours: hours.closed ? null : { open: toTime(hours.open), close: toTime(hours.close) },
        children,
        // R6: what the room needs through the day ("?" shows as need: null).
        required: stretches(slots, (s) => String(s.need), () => true).map((s) => ({
            need: s.need,
            start: s.start,
            end: s.end
        })),
        // R7, R8: teachers present against required, through the open part of the day.
        staffing: stretches(
            slots,
            (s) => `${s.need}|${s.have}`,
            (s) => s.need !== 0 || s.have > 0
        ).map((s) => ({ need: s.need, have: s.have, start: s.start, end: s.end })),
        // R8: under when fewer present than required; consecutive equal shortfalls are one stretch.
        under: stretches(
            slots,
            (s) => String(s.need - s.have),
            (s) => s.need !== null && s.have < s.need
        ).map((s) => ({ short: s.need - s.have, start: s.start, end: s.end })),
        // R13a: needs a teacher but no lead is present (D35).
        noLead: stretches(slots, () => 1, (s) => s.need !== null && s.need >= 1 && !s.lead).map((s) => ({
            start: s.start,
            end: s.end
        }))
    };
}

function segmentsOf(slots) {
    return stretches(
        slots,
        (p) => `${p.type}|${p.roomId ?? ''}|${p.coverId ?? ''}|${(p.roomIds ?? []).join(',')}`,
        (p) => p.type !== 'none'
    ).map((s) => {
        const seg = { place: s.type, start: s.start, end: s.end };
        if (s.roomId) seg.roomId = s.roomId;
        if (s.coverId) seg.coverId = s.coverId;
        if (s.type === 'conflict') seg.roomIds = s.roomIds;
        return seg;
    });
}

function sortProblems(problems) {
    return problems
        .map((p) => ({ p, key: `${p.rule}|${p.kind}|${JSON.stringify(p)}` }))
        .sort((a, b) => byKey(a.key, b.key))
        .map((x) => x.p);
}

// ---------- finding cover ----------

const COLLATOR = new Intl.Collator('en', { sensitivity: 'base' });

/**
 * R14: everyone who could be chosen to cover a room for a time, alphabetically. Kvell never ranks,
 * recommends or pre-selects (D23). For each teacher: plain facts about where they are in that
 * window, and what choosing them would do to other rooms (D36). No absence reasons (D25).
 */
export function coverOptions(data, date, roomId, start, end) {
    const refused = checkTimes(start, end);
    if (refused) throw new Error(`Refused: ${refused}`);
    const work = analyse(data, date);
    const teachers = [...(data.teachers ?? [])]
        .filter((t) => t.active)
        .sort((a, b) => COLLATOR.compare(a.name, b.name) || byKey(a.id, b.id));
    return teachers.map((teacher) => ({
        teacherId: teacher.id,
        name: teacher.name,
        facts: factsInWindow(work.plan, teacher.id, roomId, start, end),
        effects: effectsOf(work, teacher, roomId, start, end)
    }));
}

function factsInWindow(plan, teacherId, roomId, start, end) {
    const s = toMinutes(start);
    const e = toMinutes(end);
    const segments = plan.teachers.find((t) => t.teacherId === teacherId).segments;
    const facts = [];
    let cursor = s;
    for (const seg of segments) {
        const from = Math.max(s, toMinutes(seg.start));
        const to = Math.min(e, toMinutes(seg.end));
        if (to <= from) continue;
        if (from > cursor) facts.push({ status: 'notScheduled', start: toTime(cursor), end: toTime(from) });
        const fact = { status: statusOf(seg, roomId), start: toTime(from), end: toTime(to) };
        if (seg.roomId && seg.roomId !== roomId) fact.roomId = seg.roomId;
        facts.push(fact);
        cursor = to;
    }
    if (cursor < e) facts.push({ status: 'notScheduled', start: toTime(cursor), end: toTime(e) });
    return facts;
}

function statusOf(segment, roomId) {
    switch (segment.place) {
        case 'room':
            if (segment.roomId === roomId) return 'inThisRoom';
            return segment.coverId ? 'covering' : 'inRoom';
        case 'onShift':
            return 'onShift';
        case 'conflict':
            return 'doubleBooked';
        default:
            return segment.place; // absent, break, planning
    }
}

/**
 * What changes for other rooms if this teacher covers the chosen room for the window: new or deeper
 * shortfalls, and rooms newly without a lead. Worked out from the day's working rather than by
 * planning the whole day again for each teacher; a test checks it gives the same answer.
 */
function effectsOf(work, teacher, chosenRoomId, start, end) {
    const { ctx, locations, rooms } = work;
    const chosen = ctx.roomsById.get(chosenRoomId);
    // A cover that couldn't apply changes nothing (closed day, missing, inactive or closed room).
    if (ctx.closed || !chosen?.active || hoursFor(ctx, chosenRoomId).closed || !teacher.active) return [];
    const byRoom = new Map(rooms.map((r) => [r.room.id, r]));
    const slots = locations.get(teacher.id);
    const worse = new Map();
    const lost = new Map();
    const [from, to] = slotRange(start, end);
    for (let i = from; i < to; i++) {
        const place = slots[i];
        // Only a teacher counted in another room leaves it short; absent, on break or
        // double-booked teachers aren't counted anywhere now.
        if (place.type !== 'room' || place.roomId === chosenRoomId) continue;
        const r = byRoom.get(place.roomId);
        const need = r.required[i];
        if (need === null) continue;
        const before = Math.max(0, need - r.present[i]);
        const after = Math.max(0, need - (r.present[i] - 1));
        if (after > before) {
            if (!worse.has(r.room.id)) worse.set(r.room.id, Array(SLOTS).fill(0));
            worse.get(r.room.id)[i] = after;
        }
        if (teacher.role === 'lead' && need >= 1 && r.leads[i] === 1) {
            if (!lost.has(r.room.id)) lost.set(r.room.id, Array(SLOTS).fill(false));
            lost.get(r.room.id)[i] = true;
        }
    }
    const effects = [];
    for (const [id, values] of worse) {
        for (const s of stretches(values, (v) => String(v), (v) => v > 0)) {
            effects.push({ roomId: id, kind: 'under', short: values[toMinutes(s.start) / SLOT_MINUTES], start: s.start, end: s.end });
        }
    }
    for (const [id, marks] of lost) {
        for (const s of stretches(marks, () => 1, (v) => v)) effects.push({ roomId: id, kind: 'noLead', start: s.start, end: s.end });
    }
    const order = { under: 0, noLead: 1 };
    return effects.sort((a, b) => byKey(`${a.roomId}|${a.start}|${order[a.kind]}`, `${b.roomId}|${b.start}|${order[b.kind]}`));
}
