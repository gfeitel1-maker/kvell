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

const SLOT_MINUTES = 5;

/**
 * Every kind of problem planDay can report. docs/rules.md explains each in plain words, and a
 * check keeps the two lists equal; reporting a kind not listed here is a programming error.
 */
export const PROBLEM_KINDS = Object.freeze([
    'badCount',
    'badRepeat',
    'badWeekday',
    'coverDuringAbsence',
    'coverInClosedRoom',
    'coverNotNeeded',
    'coverOnClosedDay',
    'coverOverBreak',
    'doubleBooked',
    'duplicate',
    'endNotAfterStart',
    'inactiveRoom',
    'inactiveTeacher',
    'invalidRatio',
    'missingAgeGroup',
    'noAgeGroup',
    'notADate',
    'notATime',
    'notOnFiveMinutes',
    'nothingToChange',
    'outsideOpeningHours',
    'programNotRunning',
    'twoPlaces',
    'unclearNeed',
    'unknownProgram',
    'unknownTeacher',
    'untilBeforeFrom',
    'widensHours'
]);
const KNOWN_KINDS = new Set(PROBLEM_KINDS);
const SLOTS = (24 * 60) / SLOT_MINUTES;

// ---------- small helpers ----------
// The plain date and time helpers below are the rules' own; the screens use kvellDateTime's copy of them
// (kvellDateTime.test.js holds the two to the same answers), so nothing outside the doorway reaches here.

// Times already read: a day's plan reads the same few times thousands of times. At most 1,441 entries.
const MINUTES = new Map();

/** "HH:MM" to minutes after midnight. Throws on anything else. "24:00" is allowed as an end. */
export function toMinutes(time) {
    const known = MINUTES.get(time);
    if (known !== undefined) return known;
    const match = /^(\d{2}):(\d{2})$/.exec(time ?? '');
    if (!match) throw new Error(`Not a time: ${time}`);
    const minutes = Number(match[1]) * 60 + Number(match[2]);
    if (Number(match[2]) > 59 || minutes > 24 * 60) throw new Error(`Not a time: ${time}`);
    MINUTES.set(time, minutes);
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
    const when = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    // "2026-02-30" would quietly roll over to March; refuse it instead.
    if (when.getUTCMonth() !== Number(match[2]) - 1 || when.getUTCDate() !== Number(match[3])) throw new Error(`Not a date: ${date}`);
    const day = when.getUTCDay();
    return day === 0 ? 7 : day;
}

/** The date n days after (or before) a date, with no time zone involved. */
export function addDays(date, n) {
    weekdayOf(date); // refuses anything that isn't a real date
    const when = new Date(`${date}T00:00:00Z`);
    when.setUTCDate(when.getUTCDate() + n);
    return when.toISOString().slice(0, 10);
}

/**
 * Today's date at the center, from the moment it is now (nowMs, as Date.now() gives it) and the
 * center's time zone. The clock is passed in, so the rules never read it themselves.
 */
export function todayIn(timeZone, nowMs) {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timeZone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' })
        .formatToParts(new Date(nowMs));
    const part = (type) => parts.find((p) => p.type === type).value;
    return `${part('year')}-${part('month')}-${part('day')}`;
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

/**
 * R5 (D153): a teacher is active on a date unless marked inactive, or inactive from a day on or
 * before it (`inactiveFrom`, set for one not returning at a new school year). Missing "active" means
 * active. The one test every screen and the rules use.
 */
export function activeOn(teacher, date) {
    if (!teacher || teacher.active === false) return false;
    return !(isDate(teacher.inactiveFrom) && typeof date === 'string' && teacher.inactiveFrom <= date);
}

/**
 * R5: the records with each teacher inactive from their `inactiveFrom` on, as of `today`: for the
 * screens, which judge who is active by today. The same object when nobody's day has come, so
 * nothing is planned again needlessly; one kept per data set and day otherwise.
 */
const asOfCache = new WeakMap();
export function teachersAsOf(data, today) {
    if (!data?.teachers || !today || !data.teachers.some((t) => t?.active !== false && isDate(t?.inactiveFrom) && t.inactiveFrom <= today)) return data;
    const held = asOfCache.get(data);
    if (held?.today === today) return held.out;
    const out = { ...data, teachers: data.teachers.map((t) => (t?.active !== false && !activeOn(t, today) ? { ...t, active: false } : t)) };
    asOfCache.set(data, { today, out });
    return out;
}

/** A real calendar date written "YYYY-MM-DD" ("2026-02-30" is not one). */
export function isDate(value) {
    try {
        weekdayOf(value);
        return true;
    } catch {
        return false;
    }
}

// ---------- how a usual block repeats (R1, R36) ----------

/**
 * R36 (D154, D163): how a usual block repeats. 'weekly' (every week on its weekday, the default: a block
 * that says nothing repeats weekly) or 'dates' (on its chosen dates only; its weekday isn't read).
 * Nothing else: a usual schedule is the same every week (D163).
 */
export const REPEATS = Object.freeze(['weekly', 'dates']);

/**
 * R36 (D163): Kvell once let a block repeat every 2, 3 or 4 weeks (D154). One saved that way, or read
 * from an older Kvell file, is never turned into every week: it is a repeat Kvell doesn't know
 * (badRepeat), shown for the admin to change, and this says how many weeks it asked for so the screens
 * can say so in plain words: 2, 3 or 4, or null for any other block.
 */
export const RETIRED_REPEATS = Object.freeze({ every2: 2, every3: 3, every4: 4 });

export function everyFewWeeks(block) {
    // Its own entries only: a repeat named "constructor" or "toString" is no retired repeat.
    const repeat = repeatOf(block);
    return Object.hasOwn(RETIRED_REPEATS, repeat) ? RETIRED_REPEATS[repeat] : null;
}

/** A block's repeat: 'weekly' when it says none. */
export function repeatOf(block) {
    const r = block?.repeats;
    return r === undefined || r === null || r === '' ? 'weekly' : r;
}

/**
 * R36: a list of dates however it arrives: a list, or one text with the dates separated by commas,
 * semicolons, spaces or line breaks (the one splitter for every part: kvellRecords, the doors and
 * Apex's KvellDoor split the same way). An entry that isn't a date is kept, so the rules flag it.
 */
export function splitDates(value) {
    if (Array.isArray(value)) return value;
    return typeof value === 'string' ? value.split(/[\s,;]+/).filter(Boolean) : [];
}

/** A block's chosen dates as a list (splitDates). */
export function datesOf(block) {
    return splitDates(block?.dates);
}

/**
 * R1, R36: why a usual block can never apply, as a problem kind, or null when it can: a weekday that
 * isn't 1 to 7 (badWeekday; not read for chosen dates), an effective or chosen date that isn't a real
 * date (notADate), its last effective date before its first (untilBeforeFrom), or a repeat Kvell doesn't
 * know (every 2, 3 or 4 weeks included, D163) or chosen dates with none chosen (badRepeat).
 */
export function usualBlockRefusal(block) {
    const repeat = repeatOf(block);
    if (!REPEATS.includes(repeat)) return 'badRepeat';
    const weekday = wholeNumber(block.weekday);
    if (repeat !== 'dates' && !(Number.isInteger(weekday) && weekday >= 1 && weekday <= 7)) return 'badWeekday';
    if ([block.effectiveFrom, block.effectiveUntil].some((d) => d && !isDate(d))) return 'notADate';
    if (repeat === 'dates') {
        const dates = datesOf(block);
        if (!dates.length) return 'badRepeat';
        if (dates.some((d) => !isDate(d))) return 'notADate';
    }
    if (block.effectiveFrom && block.effectiveUntil && block.effectiveUntil < block.effectiveFrom) return 'untilBeforeFrom';
    return null;
}

/**
 * R1, R36: whether a usual block applies on a date: the one test every screen uses (the doors keep
 * their own, held to it: KvellDoor in Apex, and the door in memory, core/door/memoryDoor.js). It applies within its effective dates (both
 * ends included) and, by its repeat: every week on its weekday, or on its chosen dates only. A block
 * that can never apply (usualBlockRefusal) applies on no date. Its kind isn't read: whether it places
 * anyone is the caller's (availability never does, R37).
 */
export function blockAppliesOn(block, date) {
    if (!block || !isDate(date) || usualBlockRefusal(block)) return false;
    return repeatsOnto(block, date, weekdayOf(date));
}

/** blockAppliesOn for a block already known to be usable, with the date's weekday known. */
function repeatsOnto(block, date, weekday) {
    if (block.effectiveFrom && date < block.effectiveFrom) return false;
    if (block.effectiveUntil && date > block.effectiveUntil) return false;
    if (repeatOf(block) === 'dates') return datesOf(block).includes(date);
    return wholeNumber(block.weekday) === weekday;
}

/**
 * R36: how a block repeats, as the dates it lands on rather than as typed, so two blocks that land on
 * the same dates compare equal: 'weekly'; 'dates:' and its chosen dates, sorted, each once. A repeat
 * Kvell doesn't know is kept as typed.
 */
export function repeatLanding(block) {
    const repeat = repeatOf(block);
    if (repeat === 'dates') return `dates:${[...new Set(datesOf(block))].sort().join(',')}`;
    return repeat;
}

/**
 * R36: whether two usual blocks can ever fall on the same date (their times aside), for a screen that
 * refuses a block over another of the same layer: the same weekday within effective dates that meet,
 * or a chosen date both apply on.
 */
export function blocksMeet(a, b) {
    if (usualBlockRefusal(a) || usualBlockRefusal(b)) return false;
    const chosen = [a, b].find((x) => repeatOf(x) === 'dates');
    if (chosen) return datesOf(chosen).some((d) => blockAppliesOn(a, d) && blockAppliesOn(b, d));
    const day = wholeNumber(a.weekday);
    if (day !== wholeNumber(b.weekday)) return false;
    const starts = [a.effectiveFrom, b.effectiveFrom].filter(Boolean).sort();
    let date = starts.length ? starts[starts.length - 1] : '2001-01-01';
    date = addDays(date, (day - weekdayOf(date) + 7) % 7);
    return blockAppliesOn(a, date) && blockAppliesOn(b, date);
}

/** R37 (D154): a usual block of kind "available": when a teacher can be called in. It places nobody. */
export function isAvailability(block) {
    return block?.kind === 'available';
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
 * data: { center, ageGroups, rooms, teachers, usualBlocks, absences, covers, overrides },
 * as described in docs/data.md ("Rules input"). An override ({ id, roomId, date, start, end, by,
 * note }) is the admin marking a room fine for a time on its date (R20 to R22, D92).
 * A room may have its own openTime and closeTime (blank: the center's, R24). A special day may
 * repeat weekly until repeatUntil, except its skippedDates (R23).
 * Special programs (`programs`, `programDays`, D106) run on the dates they are placed on, each as
 * one more entry of plan.rooms after the rooms (kind 'program', R27 to R32); a cover names a room
 * (roomId) or a program (programId).
 * Absence reasons are never read here, so they can't reach any result (D25). A daily child count
 * (`dailyCounts`, once R6's) is never read: ratio is judged by each room's set child count (R26, D92).
 * Asking again for the same data set and date gives the same plan, worked out once.
 */
export function planDay(data, date) {
    const kept = keptFor(data);
    if (!kept.plans.has(date)) kept.plans.set(date, analyse(kept.plain, date).plan);
    return kept.plans.get(date);
}

// Per data set: a plain copy of it, the plans already worked out from it, the slot-by-slot working
// behind a day once Assign cover has asked about it (`work`), and each day's usual room blocks.
// Every screen that shows a day shares its one plan, so a reload (a new data set) plans each day at
// most once, and Assign cover asks about a day's stretches without planning it again (ACT-15). The
// working is kept only for the days Assign cover asks about (it holds every teacher's slots, too much
// to keep for every day a calendar shows). Records are never changed in place (a change makes a new
// data set), and nobody changes a plan, so what is kept stays right.
const keptByData = new WeakMap();

function keptFor(data) {
    if (!keptByData.has(data)) keptByData.set(data, { plain: plainCopy(data), plans: new Map(), work: new Map(), usual: new Map() });
    return keptByData.get(data);
}

/** The day's working (analyse's answer), worked out once per data set and date; its plan is planDay's. */
function workFor(data, date) {
    const kept = keptFor(data);
    if (!kept.work.has(date)) {
        const work = analyse(kept.plain, date);
        if (!kept.plans.has(date)) kept.plans.set(date, work.plan);
        kept.work.set(date, { ...work, plan: kept.plans.get(date) });
    }
    return kept.work.get(date);
}

/**
 * The data copied once into plain objects and lists. A screen's data arrives wrapped so it can't
 * be changed (and in Salesforce, watched by its security layer), which makes every read slow; a
 * day's plan reads each record many times. Values are kept exactly as they are (NaN included).
 */
function plainCopy(value) {
    if (Array.isArray(value)) return value.map(plainCopy);
    if (value === null || typeof value !== 'object') return value;
    const out = {};
    for (const key of Object.keys(value)) out[key] = plainCopy(value[key]);
    return out;
}

/** The day plan plus the slot-by-slot working behind it (for coverOptions). */
function analyse(data, date) {
    const ctx = prepare(data, date);
    const locations = new Map();
    for (const teacher of ctx.teachers) locations.set(teacher.id, locateTeacher(ctx, teacher));
    const tally = tallyRooms(ctx, locations);
    // R30: a closed day with a special program running holds only the programs; the rooms stay closed.
    const programsOnly = ctx.closed && ctx.running.length > 0;
    const realRooms = programsOnly ? [] : ctx.rooms.filter((r) => r.active).map((room) => assessRoom(ctx, room, tally.get(room.id)));
    // R27: each special program running that day comes after the rooms.
    const rooms = [...realRooms, ...ctx.running.map((entry) => assessProgram(ctx, entry, tally.get(entry.id)))];
    notNeededCovers(ctx, rooms, locations);
    const plan = {
        date,
        closed: ctx.closed,
        // R30: true when the center is closed but a special program runs (otherwise left out).
        ...(programsOnly ? { programsOnly: true } : {}),
        // The hours the center is open that day, widened to any room open earlier or later on its own hours (R25)
        // and to any special program running (R32); on a closed day, the programs' hours alone.
        hours: ctx.closed ? (programsOnly ? programSpan(ctx) : null) : dayHours(ctx),
        rooms: rooms.map((r) => publicRoom(r, ctx)),
        teachers: ctx.teachers.map((t) => ({
            teacherId: t.id,
            // Scheduled only when the usual plan really places them today: not when every room
            // they'd be in is closed or inactive (R2a), so they aren't counted as absent from nothing.
            scheduled: ctx.scheduled.has(t.id),
            homeRoomId: homeRoomOf(ctx, t),
            segments: segmentsOf(locations.get(t.id))
        })),
        problems: sortProblems(ctx.problems)
    };
    return { ctx, locations, rooms, plan };
}

function prepare(data, date) {
    const center = data.center ?? {};
    const weekday = weekdayOf(date);
    const usualOpen = toMinutes(center.openTime ?? '00:00');
    const usualClose = toMinutes(center.closeTime ?? '24:00');
    const problems = [];
    const seen = new Set();
    const early = { problems, seen };
    // R12: one record per id; a repeated id is kept once and shown. Missing "active" means active.
    // R5 (D153): one inactive from a day (not returning at a new school year) is inactive from that day on.
    const teachers = uniqueById(early, data.teachers, 'teacher').map((t) => ({ ...t, active: activeOn(t, date) }));
    const rooms = uniqueById(early, data.rooms, 'room').map((r) => ({ ...r, active: r.active !== false }));
    const ageGroups = uniqueById(early, data.ageGroups, 'ageGroup');
    const ctx = {
        center,
        date,
        weekday,
        // R2: a weekday the center isn't open (special days may close more, below).
        closed: !openWeekdays(center).includes(weekday),
        usualOpen,
        usualClose,
        // R13a: the lead check is off unless the center asks for it (D74).
        leadRequired: center.leadRequired === true,
        open: usualOpen,
        close: usualClose,
        roomHours: new Map(),
        ageGroups: new Map(ageGroups.map((g) => [g.id, g])),
        rooms,
        roomsById: new Map(rooms.map((r) => [r.id, r])),
        teachers,
        teachersById: new Map(teachers.map((t) => [t.id, t])),
        // Sorted by id so the result never depends on the order records arrive in. A weekday sent
        // as text ("1", as a picklist may send it) is read as the number.
        // R37: availability places nobody, so the blocks that place someone are kept apart (usualBlocks, below).
        allBlocks: sortRecords(data.usualBlocks ?? []).map((b) => ({ ...b, weekday: wholeNumber(b.weekday) })),
        blocksByTeacher: new Map(),
        absences: sortRecords((data.absences ?? []).filter((a) => a.date === date)),
        // R29: a cover names a room or a special program; inside the rules both are its place (roomId).
        covers: sortRecords((data.covers ?? []).filter((c) => c.date === date)).map(placeOfCover),
        overrides: sortRecords((data.overrides ?? []).filter((o) => o.date === date)),
        overridesByRoom: new Map(),
        problems,
        slotProblems: [],
        scheduled: new Set(),
        seen
    };
    ctx.usualBlocks = ctx.allBlocks.filter((b) => !isAvailability(b));
    // Each teacher's usual blocks, still in id order, so a teacher's day doesn't search every block.
    for (const b of ctx.usualBlocks) {
        if (!ctx.blocksByTeacher.has(b.teacherId)) ctx.blocksByTeacher.set(b.teacherId, []);
        ctx.blocksByTeacher.get(b.teacherId).push(b);
    }
    checkUsualBlocks(ctx);
    checkTeacherLinks(ctx);
    const hoursRefused = checkTimes(center.openTime ?? '00:00', center.closeTime ?? '24:00');
    if (hoursRefused) problem(ctx, { rule: 'R11', kind: hoursRefused, recordKind: 'center' });
    roomUsualHours(ctx);
    applySpecialDays(ctx, center.specialDays ?? []);
    prepareProgramDays(ctx, data);
    checkOverrides(ctx);
    return ctx;
}

/** R29: the place a cover staffs: its special program when it names one, else its room. */
export function coverPlaceId(cover) {
    return cover?.programId ? cover.programId : cover?.roomId;
}

/**
 * R27: where a special program is: its room's name when it names a room that is there with a name,
 * else the place typed; blank when neither. { text, roomId }: roomId is the room's when the text is
 * its name, else null, so the words around it can tell a room from a place typed.
 */
export function programWhere(data, program) {
    const room = program?.roomId ? (data?.rooms ?? []).find((r) => r.id === program.roomId) : null;
    const roomName = typeof room?.name === 'string' ? room.name.trim() : '';
    if (roomName) return { text: roomName, roomId: room.id };
    return { text: typeof program?.place === 'string' ? program.place.trim() : '', roomId: null };
}

// Names compared as a person reads them: "Room 2" before "Room 10", letter case aside.
const NAMES = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** R35: two names in the order a person reads them ("Room 2" before "Room 10"). */
export function compareNames(a, b) {
    return NAMES.compare(a ?? '', b ?? '');
}

/** R29: a cover's place inside the rules: its program when it names one, else its room (coverPlaceId). */
function placeOfCover(c) {
    if (!c.programId) return c;
    return { ...c, roomId: coverPlaceId(c), program: true, twoPlaces: Boolean(c.roomId) };
}

/**
 * R27, R31: the special programs running on the date planned: each active program with a day placed
 * on that date (its own date, or a weekly repeat until its last date, except the days taken off, as
 * R23 for special days). Its hours are the day's own, else the program's usual hours. A day naming a
 * program that isn't there, times that can't be used, or a second day of one program on one date are
 * shown; an inactive program runs nowhere. Ordered by start time, then name, then id.
 */
function prepareProgramDays(ctx, data) {
    const programs = uniqueById(ctx, data.programs, 'program').map((p) => ({ ...p, active: p.active !== false }));
    ctx.programsById = new Map(programs.map((p) => [p.id, p]));
    ctx.running = [];
    ctx.runningById = new Map();
    const days = sortRecords(data.programDays ?? []);
    for (const d of days.filter((x) => x.date === ctx.date && x.repeatUntil)) {
        if (!isDate(d.repeatUntil)) problem(ctx, { rule: 'R31', kind: 'notADate', recordKind: 'programDay', recordId: d.id });
        else if (d.repeatUntil < d.date) problem(ctx, { rule: 'R31', kind: 'untilBeforeFrom', recordKind: 'programDay', recordId: d.id });
    }
    for (const d of days.filter((x) => specialDayOccurs(x, ctx.date))) {
        const program = ctx.programsById.get(d.programId);
        if (!program) {
            problem(ctx, { rule: 'R31', kind: 'unknownProgram', recordKind: 'programDay', recordId: d.id });
            continue;
        }
        if (!program.active) continue;
        if (ctx.runningById.has(program.id)) {
            problem(ctx, { rule: 'R31', kind: 'duplicate', recordKind: 'programDay', recordId: d.id, programId: program.id });
            continue;
        }
        const start = d.start || program.start;
        const end = d.end || program.end;
        const refused = checkTimes(start, end);
        if (refused) {
            const own = Boolean(d.start || d.end);
            problem(ctx, { rule: 'R31', kind: refused, recordKind: own ? 'programDay' : 'program', recordId: own ? d.id : program.id, programId: program.id });
            continue;
        }
        const entry = {
            id: program.id,
            programDayId: d.id,
            program,
            name: program.name,
            place: programWhere(data, program).text,
            open: toMinutes(start),
            close: toMinutes(end)
        };
        ctx.running.push(entry);
        ctx.runningById.set(program.id, entry);
        ctx.roomHours.set(program.id, { closed: false, open: entry.open, close: entry.close, usualOpen: entry.open, usualClose: entry.close });
    }
    // R35: names compared as the places' order compares them ("Club 2" before "Club 10").
    ctx.running.sort((a, b) => a.open - b.open || compareNames(a.name, b.name) || byKey(a.id, b.id));
}

/**
 * R22: an override is used only when its times are usable (on 5-minute marks, end after start) and
 * its room is active; otherwise it changes nothing and is shown. Only those of the date planned
 * reach here, so one can never reach past its date.
 */
function checkOverrides(ctx) {
    for (const o of ctx.overrides) {
        const refused = checkTimes(o.start, o.end);
        if (refused) {
            problem(ctx, { rule: 'R22', kind: refused, recordKind: 'override', recordId: o.id });
            continue;
        }
        if (!ctx.roomsById.get(o.roomId)?.active) {
            problem(ctx, { rule: 'R22', kind: 'inactiveRoom', recordKind: 'override', recordId: o.id, roomId: o.roomId });
            continue;
        }
        if (!ctx.overridesByRoom.has(o.roomId)) ctx.overridesByRoom.set(o.roomId, []);
        ctx.overridesByRoom.get(o.roomId).push(o);
    }
}

/** Records sorted by id, keeping the first of any repeated id and flagging the repeat (R12). */
function uniqueById(ctx, records, recordKind) {
    const kept = new Map();
    for (const record of sortRecords(records ?? [])) {
        if (kept.has(record.id)) problem(ctx, { rule: 'R12', kind: 'duplicate', recordKind, recordId: record.id });
        else kept.set(record.id, record);
    }
    return [...kept.values()];
}

/**
 * R6, R12: a room's child count is a whole number, zero or more. Blank means "not given" (needs
 * nobody); anything else (text, negative, endless) can't be judged and is flagged. Returns a number,
 * undefined or null.
 */
function readCount(value) {
    if (value === undefined || value === null || Number.isNaN(value)) return undefined;
    if (typeof value === 'string' && !value.trim()) return undefined;
    const n = wholeNumber(value);
    return typeof n === 'number' && Number.isInteger(n) && n >= 0 ? n : null;
}

/** Digits sent as text ("4", " 4 ") become the number; anything else ("1e3", "0x10", true) is left as is to be refused. */
function wholeNumber(value) {
    return typeof value === 'string' && /^\s*\d+\s*$/.test(value) ? Number(value) : value;
}

/**
 * R1, R12, R36: a usual block's weekday is 1 to 7 (unless it is on chosen dates), its dates are real
 * dates in order and its repeat is one Kvell knows (usualBlockRefusal); otherwise it can never apply,
 * so it's shown, availability too (R37). Flagged under R36 when it repeats other than weekly, else R1.
 * R10: identical breaks, planning or on-shift blocks for one teacher on one day count once and are
 * flagged (identical room blocks are caught by slot); availability is never a duplicate.
 */
function checkUsualBlocks(ctx) {
    const today = new Map();
    for (const b of ctx.allBlocks) {
        const refused = usualBlockRefusal(b);
        if (refused) {
            const rule = refused === 'badRepeat' || repeatOf(b) !== 'weekly' ? 'R36' : 'R1';
            problem(ctx, { rule, kind: refused, recordKind: 'usualBlock', recordId: b.id });
            b.neverApplies = true;
        }
        // Blocks of a teacher who is inactive or unknown are ignored and flagged once (R5, R12), not also as duplicates.
        if (b.kind === 'room' || isAvailability(b) || !blockApplies(b, ctx) || !ctx.teachersById.get(b.teacherId)?.active) continue;
        const key = `${b.teacherId}|${b.kind}|${b.start}|${b.end}`;
        if (today.has(key)) {
            problem(ctx, { rule: 'R10', kind: 'duplicate', teacherId: b.teacherId, recordKind: 'usualBlock', recordIds: [today.get(key), b.id], start: b.start, end: b.end });
        } else {
            today.set(key, b.id);
        }
    }
}

/** R12: a usual block, absence or cover naming a teacher who isn't on the list is shown, not dropped quietly. */
function checkTeacherLinks(ctx) {
    const lists = [['usualBlock', ctx.allBlocks], ['absence', ctx.absences], ['cover', ctx.covers]];
    for (const [recordKind, records] of lists) {
        for (const r of records) {
            if (!ctx.teachersById.has(r.teacherId)) problem(ctx, { rule: 'R12', kind: 'unknownTeacher', recordKind, recordId: r.id });
        }
    }
}

// ---------- the day's status (R34) ----------

const ALL_WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];

/**
 * R34: the center's open weekdays, 1 (Monday) to 7 (Sunday), in order, each once: Monday to Friday
 * when the center sets none; a weekday sent as text ("1") is read as the number, and anything that
 * isn't a weekday is left out. A list with no usable weekday opens on none, as planDay plans it.
 */
export function openWeekdays(center) {
    const listed = Array.isArray(center?.openWeekdays) ? center.openWeekdays : [1, 2, 3, 4, 5];
    return ALL_WEEKDAYS.filter((n) => listed.some((v) => wholeNumber(v) === n));
}

/**
 * R34, R30: a day's status from its plan: 'open', 'closed', or 'programsOnly' (the center closed,
 * with special programs running).
 */
export function dayStatus(plan) {
    if (!plan.closed) return 'open';
    return plan.programsOnly ? 'programsOnly' : 'closed';
}

/**
 * R34: why the center is closed on a date, from its records alone: { specialDays, weekday }, where
 * specialDays are the names of the special days closing the whole center that day (each once, a
 * blank name left out) and weekday is the date's weekday when the center never opens on it (else
 * null); null when neither closes it. A screen says the names first, else the weekday (D104).
 * Special days that only narrow the hours, yet together leave none, close the plan's day (R11) but
 * aren't a reason here.
 */
export function whyClosed(center, date) {
    const weekday = weekdayOf(date);
    const closing = specialDaysOn(center?.specialDays, date).filter((d) => d.closed && !(d.roomIds ?? []).length);
    const closedWeekday = !openWeekdays(center).includes(weekday);
    if (!closing.length && !closedWeekday) return null;
    const names = closing.map((d) => (typeof d.label === 'string' ? d.label.trim() : '')).filter(Boolean);
    return { specialDays: [...new Set(names)], weekday: closedWeekday ? weekday : null };
}

/** R34: whether the center opens on a date: an open weekday no special day closes for everyone (whyClosed). */
export function isOpenOn(center, date) {
    return whyClosed(center, date) === null;
}

/**
 * R34: the first day after `date` the center opens, as the rules plan it, looking up to a year
 * ahead; null when none does. Whether the center opens depends only on its open weekdays and its
 * special days, which are held whatever dates the other records are held for, so the search is not
 * stopped at the records held: a long break still finds its first day back.
 */
export function nextOpenDay(data, date) {
    for (let n = 1; n <= 366; n++) {
        const next = addDays(date, n);
        if (isOpenOn(data?.center, next) && !planDay(data, next).closed) return next;
    }
    return null;
}

/**
 * R23: whether a special day applies on a date: its own date, and when it repeats, every week on
 * that weekday up to and including its repeat-until date, except the dates skipped (a single day
 * taken off a repeat). A repeat-until that isn't a real date after its first date repeats nothing.
 * Exported only so R23's tests can prove a repeat date by date.
 */
export function specialDayOccurs(d, date) {
    if ((d.skippedDates ?? []).includes(date)) return false;
    if (d.date === date) return true;
    if (!isDate(d.date) || !isDate(d.repeatUntil) || !isDate(date)) return false;
    return date > d.date && date <= d.repeatUntil && weekdayOf(date) === weekdayOf(d.date);
}

/** R23: the special days that apply on a date, repeats included (each as itself). */
export function specialDaysOn(specialDays, date) {
    return (specialDays ?? []).filter((d) => specialDayOccurs(d, date));
}

/** R23: every date from `from` to `to` (both included) a special day applies on, repeats included. */
export function specialDayDates(d, from, to) {
    if (!isDate(d.date)) return [];
    const last = isDate(d.repeatUntil) && d.repeatUntil > d.date ? d.repeatUntil : d.date;
    const out = [];
    for (let date = d.date; date <= last && date <= to; date = addDays(date, 7)) {
        if (date >= from && specialDayOccurs(d, date)) out.push(date);
    }
    return out;
}

// A program day repeats as a special day does (R23), so these two only hand on to specialDay*. They
// stay as names of their own because four screens (the Calendar, the school year, the Calendar's rules
// and the messages) ask about program days, and a reader there shouldn't have to know the repeat is shared.

/** R27: whether a special program's day falls on a date: its own date or a weekly repeat, as R23. */
export function programDayOccurs(programDay, date) {
    return specialDayOccurs(programDay, date);
}

/** R27: every date from `from` to `to` (both included) a special program's day falls on, repeats included. */
export function programDayDates(programDay, from, to) {
    return specialDayDates(programDay, from, to);
}

/**
 * R24: a room's own usual hours, in minutes: its opening and closing time, a blank one being the
 * center's. Null when it has neither (the center's hours apply); { refused } when they can't be used.
 */
function ownHours(center, room) {
    if (!room.openTime && !room.closeTime) return null;
    const open = room.openTime || center.openTime || '00:00';
    const close = room.closeTime || center.closeTime || '24:00';
    const refused = checkTimes(open, close);
    return refused ? { refused } : { open: toMinutes(open), close: toMinutes(close) };
}

/**
 * R24: each room's usual hours, before special days: its own, else the center's. Hours that can't be
 * used (off the 5-minute marks, closing not after opening) are shown and the center's are used. The
 * usual span is the center's hours widened to every active room's (R25).
 */
function roomUsualHours(ctx) {
    ctx.roomUsual = new Map();
    let open = ctx.usualOpen;
    let close = ctx.usualClose;
    for (const room of ctx.rooms.filter((r) => r.active)) {
        const own = ownHours(ctx.center, room);
        if (own?.refused) problem(ctx, { rule: 'R24', kind: own.refused, recordKind: 'room', recordId: room.id });
        const hours = own && !own.refused ? own : { open: ctx.usualOpen, close: ctx.usualClose };
        ctx.roomUsual.set(room.id, hours);
        open = Math.min(open, hours.open);
        close = Math.max(close, hours.close);
    }
    ctx.span = { open, close };
}

/** R24: a room's usual hours (the center's for a room that isn't active or known). */
function usualOf(ctx, roomId) {
    return ctx.roomUsual.get(roomId) ?? { open: ctx.usualOpen, close: ctx.usualClose };
}

/**
 * R2a: special days close the whole day, or open late or close early, for the whole center or for
 * chosen rooms (like Shoresh's half-day groups, D51). R24: they narrow each room's own hours.
 */
function applySpecialDays(ctx, specialDays) {
    // R23: a repeat-until that can't be used is shown on the special day's own date; it repeats nothing.
    for (const d of specialDays.filter((x) => x.date === ctx.date && x.repeatUntil)) {
        if (!isDate(d.repeatUntil)) problem(ctx, { rule: 'R23', kind: 'notADate', recordKind: 'specialDay', recordId: d.id });
        else if (d.repeatUntil < d.date) problem(ctx, { rule: 'R23', kind: 'untilBeforeFrom', recordKind: 'specialDay', recordId: d.id });
    }
    const today = specialDaysOn(specialDays, ctx.date).sort((a, b) => byKey(a.id, b.id));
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
            ...hours,
            open: d.openTime ? Math.max(hours.open, toMinutes(d.openTime)) : hours.open,
            close: d.closeTime ? Math.min(hours.close, toMinutes(d.closeTime)) : hours.close
        };
    };
    // Special days that are each fine alone can together leave no hours: the day (or room) closes,
    // and the special day that emptied it is shown, so the closing never goes unexplained. One that
    // emptied the center's own hours is said once, not again for each room.
    const emptiedDay = new Set();
    const narrowAll = (start, days, roomId) => {
        let hours = start;
        for (const d of days) {
            const next = narrow(hours, d);
            if (!next.closed && next.close <= next.open) {
                next.closed = true;
                if (!roomId) emptiedDay.add(d.id);
                if (!roomId || !emptiedDay.has(d.id)) problem(ctx, { rule: 'R11', kind: 'endNotAfterStart', recordKind: 'specialDay', recordId: d.id, ...(roomId ? { roomId } : {}) });
            }
            hours = next;
        }
        return hours;
    };
    const wholeCenter = usable.filter((x) => !(x.roomIds ?? []).length);
    const day = narrowAll({ closed: ctx.closed, open: ctx.usualOpen, close: ctx.usualClose, usualOpen: ctx.usualOpen, usualClose: ctx.usualClose }, wholeCenter);
    ctx.closed = day.closed;
    ctx.open = day.open;
    ctx.close = day.close;
    for (const room of ctx.rooms) {
        // R24: each room starts from its own usual hours; the center's special days, then its own, narrow them.
        const usual = usualOf(ctx, room.id);
        const start = { closed: day.closed, open: usual.open, close: usual.close, usualOpen: usual.open, usualClose: usual.close };
        const mine = usable.filter((x) => (x.roomIds ?? []).includes(room.id));
        ctx.roomHours.set(room.id, narrowAll(start, [...wholeCenter, ...mine], room.id));
    }
}

/**
 * R25: the usual hours a special day is judged against: those of the rooms it names (their own, or
 * the center's), or for the whole center, the center's hours widened to every room's.
 */
function specialSpan(d, ctx) {
    const named = (d.roomIds ?? []).filter((id) => ctx.roomsById.get(id)?.active);
    if (!named.length) return ctx.span;
    const hours = named.map((id) => usualOf(ctx, id));
    return { open: Math.min(...hours.map((h) => h.open)), close: Math.max(...hours.map((h) => h.close)) };
}

function specialTimesRefused(d, ctx) {
    const refused = d.openTime && d.closeTime
        ? checkTimes(d.openTime, d.closeTime)
        : !(d.openTime || d.closeTime)
            ? 'nothingToChange'
            : checkTimes(d.openTime ?? '00:00', d.closeTime ?? '24:00');
    if (refused) return refused;
    const span = specialSpan(d, ctx);
    // D51 narrows the day (close a day, open late, close early); it never widens it.
    if ((d.openTime && toMinutes(d.openTime) < span.open) || (d.closeTime && toMinutes(d.closeTime) > span.close)) {
        return 'widensHours';
    }
    // Opening at 7 PM on a day that closes at 6 PM leaves no hours: refused, not a quiet closed day.
    const open = d.openTime ? toMinutes(d.openTime) : span.open;
    const close = d.closeTime ? toMinutes(d.closeTime) : span.close;
    if (close <= open) return 'endNotAfterStart';
    return null;
}

/** R25, R32: the day's hours: the center's after its special days, widened to every open room's own and every program running. */
function dayHours(ctx) {
    let open = ctx.open;
    let close = ctx.close;
    for (const room of ctx.rooms) {
        const h = ctx.roomHours.get(room.id);
        if (!room.active || h.closed) continue;
        open = Math.min(open, h.open);
        close = Math.max(close, h.close);
    }
    for (const entry of ctx.running) {
        open = Math.min(open, entry.open);
        close = Math.max(close, entry.close);
    }
    return { open: toTime(open), close: toTime(close) };
}

/** R30, R32: on a closed day, the hours from the earliest program running to the latest. */
function programSpan(ctx) {
    return {
        open: toTime(Math.min(...ctx.running.map((e) => e.open))),
        close: toTime(Math.max(...ctx.running.map((e) => e.close)))
    };
}

/**
 * The hours a teacher works on a special day: those of the rooms their usual schedule puts them in
 * that day, so their breaks and planning end when their room closes. A teacher with no room that
 * day (a float) keeps the center's hours. On-shift (float) time isn't tied to any room, so it keeps
 * the center's hours itself (see shrinkHours), without widening the teacher's own.
 */
function teacherHours(ctx, blocks) {
    const rooms = [...new Set(blocks.filter((b) => b.kind === 'room').map((b) => b.roomId))]
        .filter((id) => ctx.roomsById.get(id)?.active)
        .map((id) => hoursFor(ctx, id));
    if (rooms.length === 0) return hoursFor(ctx);
    const open = rooms.filter((h) => !h.closed);
    if (open.length === 0) return { ...hoursFor(ctx), closed: true };
    const least = (key) => Math.min(...open.map((h) => h[key]));
    const most = (key) => Math.max(...open.map((h) => h[key]));
    return { closed: false, open: least('open'), close: most('close'), usualOpen: least('usualOpen'), usualClose: most('usualClose') };
}

/**
 * The hours a usual block shrinks to on a special day (R2a): a room block to its room's, on-shift
 * time to the center's, and a break or planning to the teacher's own (their rooms'), unless it
 * falls in their on-shift time, which keeps the center's hours.
 */
function shrinkHours(ctx, block, blocks, ownHours) {
    if (block.kind === 'room') return hoursFor(ctx, block.roomId);
    const inOnShift = (b) => b.kind === 'onShift' && !checkTimes(b.start, b.end) && toMinutes(b.start) < toMinutes(block.end) && toMinutes(block.start) < toMinutes(b.end);
    if (block.kind === 'onShift' || blocks.some(inOnShift)) return hoursFor(ctx);
    return ownHours;
}

/** A room's hours that day (R24), or the center's: { closed, open, close, usualOpen, usualClose } in minutes. */
function hoursFor(ctx, roomId) {
    return ctx.roomHours.get(roomId) ?? { closed: ctx.closed, open: ctx.open, close: ctx.close, usualOpen: ctx.usualOpen, usualClose: ctx.usualClose };
}

/**
 * The part of a usual block left after a special day narrows the hours (from the room's own usual
 * hours, R24). Null when nothing is left.
 */
function clipToSpecialHours(ctx, block, hours) {
    if (hours.closed) return null;
    let from = toMinutes(block.start);
    let to = toMinutes(block.end);
    if (hours.open > hours.usualOpen) from = Math.max(from, hours.open);
    if (hours.close < hours.usualClose) to = Math.min(to, hours.close);
    return to > from ? [from / SLOT_MINUTES, to / SLOT_MINUTES] : null;
}

function problem(ctx, entry) {
    // Can't happen from outside: it stops a new kind being added without listing (and explaining) it.
    /* istanbul ignore next */
    if (!KNOWN_KINDS.has(entry.kind)) throw new Error(`Unlisted problem kind: ${entry.kind}`);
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
    // so a special day doesn't flag every teacher's weekly schedule (as with D50); R25: a room block
    // against its room's own hours, and other blocks against the center's widened to every room's.
    if (toMinutes(record.start) < hours.open || toMinutes(record.end) > hours.close) {
        problem(ctx, { rule: 'R11', kind: 'outsideOpeningHours', recordKind, recordId: record.id });
    }
    return true;
}

/** R1, R36: a usual block applies on the day planned when it repeats onto it (as blockAppliesOn). */
function blockApplies(block, ctx) {
    if (block.neverApplies) return false;
    return repeatsOnto(block, ctx.date, ctx.weekday);
}

/**
 * The room a teacher's usual plan puts them in for longest today, whatever absences or covers do to
 * it: the room whose column shows their day, breaks and time out included. Ties go to the first room
 * by id. Each room counts only its hours left after special days (R2a), and a room closed for the
 * day doesn't count. Null on a closed day, for an inactive teacher, or
 * with no usual room block in an open room today.
 */
function homeRoomOf(ctx, teacher) {
    if (ctx.closed || !teacher.active) return null;
    const minutes = new Map();
    for (const b of ctx.blocksByTeacher.get(teacher.id) ?? []) {
        if (b.kind !== 'room' || !blockApplies(b, ctx) || checkTimes(b.start, b.end)) continue;
        if (!ctx.roomsById.get(b.roomId)?.active) continue;
        const range = clipToSpecialHours(ctx, b, hoursFor(ctx, b.roomId));
        if (!range) continue;
        minutes.set(b.roomId, (minutes.get(b.roomId) ?? 0) + (range[1] - range[0]) * SLOT_MINUTES);
    }
    let home = null;
    for (const [roomId, m] of [...minutes].sort((a, b) => byKey(a[0], b[0]))) if (home === null || m > minutes.get(home)) home = roomId;
    return home;
}

/**
 * Read-only: the usual room blocks that apply on a date, as { teacherId, roomId, start, end }, by
 * the same test homeRoomOf uses (R1's weekday and effective dates, usable times, an active teacher
 * in an active room that isn't closed that day). Empty on a closed day. For screens that need to
 * know who is usually in a room at a time, not just each teacher's longest room. Worked out once per
 * data set and date (ACT-15), so the list and its entries are frozen: they are shared.
 */
export function usualRoomBlocks(data, date) {
    const kept = keptFor(data);
    if (!kept.usual.has(date)) kept.usual.set(date, findUsualRoomBlocks(prepare(kept.plain, date)));
    return kept.usual.get(date);
}

/**
 * Read-only, for a screen looking days ahead without planning their coverage (SHOW-148): whether the
 * center opens on a date, its hours that day (as the plan's, R25, R32) and the teachers its usual
 * plan schedules (R1: an active teacher with a usual block for that weekday and its effective dates,
 * a room block only in an active room open that day, R2a). { hours: { open, close }, scheduled: [teacher ids] }
 * or null on a closed day (R2, R34). Worked out from the day's records alone, once per data set and
 * date (ACT-15), so it is shared and frozen.
 */
export function usualDay(data, date) {
    const kept = keptFor(data);
    if (!kept.usualDay) kept.usualDay = new Map();
    if (!kept.usualDay.has(date)) kept.usualDay.set(date, findUsualDay(prepare(kept.plain, date)));
    return kept.usualDay.get(date);
}

function findUsualDay(ctx) {
    if (ctx.closed) return null;
    const scheduled = [];
    for (const teacher of ctx.teachers.filter((t) => t.active)) {
        const blocks = (ctx.blocksByTeacher.get(teacher.id) ?? []).filter((b) => blockApplies(b, ctx));
        const ownHours = teacherHours(ctx, blocks);
        if (blocks.some((b) => usualRange(ctx, b, blocks, ownHours))) scheduled.push(teacher.id);
    }
    // Frozen all through, so no screen can change the answer the others share.
    return Object.freeze({ hours: Object.freeze(dayHours(ctx)), scheduled: Object.freeze(scheduled) });
}

/**
 * R1, R2a, R11: the slots a usual block places its teacher in that day, as the plan places them: none
 * for times that can't be read or a room that isn't there or isn't active, and only what is left
 * after a special day's hours (null when nothing is). The plan (teacherSlots) and usualDay both ask it.
 */
function usualRange(ctx, block, blocks, ownHours) {
    if (checkTimes(block.start, block.end)) return null;
    if (block.kind === 'room' && !ctx.roomsById.get(block.roomId)?.active) return null;
    return clipToSpecialHours(ctx, block, shrinkHours(ctx, block, blocks, ownHours));
}

function findUsualRoomBlocks(ctx) {
    if (ctx.closed) return Object.freeze([]);
    return Object.freeze(
        ctx.usualBlocks
            .filter((b) => b.kind === 'room' && blockApplies(b, ctx) && !checkTimes(b.start, b.end))
            .filter((b) => ctx.teachersById.get(b.teacherId)?.active && ctx.roomsById.get(b.roomId)?.active && !hoursFor(ctx, b.roomId).closed)
            .map((b) => Object.freeze({ teacherId: b.teacherId, roomId: b.roomId, start: b.start, end: b.end }))
    );
}

/**
 * One teacher's place in every slot of the day:
 * { type: 'none' | 'absent' | 'break' | 'planning' | 'onShift' | 'room' | 'conflict', roomId?, coverId? }
 */
function locateTeacher(ctx, teacher) {
    const slots = Array.from({ length: SLOTS }, () => ({ type: 'none' }));
    let covers = ctx.covers.filter((c) => c.teacherId === teacher.id);

    if (ctx.closed) {
        // R2, R12: nobody is planned; a cover on a closed day can't apply. R30: except a cover to a
        // special program, which runs on a closed day too.
        for (const cover of covers.filter((c) => !c.program)) problem(ctx, { rule: 'R12', kind: 'coverOnClosedDay', coverId: cover.id });
        covers = covers.filter((c) => c.program);
        if (!covers.length) return slots;
    }

    // R1 and R5: usual blocks, ignored for an inactive teacher (and on a closed day, R30).
    const blocks = ctx.closed ? [] : (ctx.blocksByTeacher.get(teacher.id) ?? []).filter((b) => blockApplies(b, ctx));
    if (!teacher.active && blocks.length > 0) {
        problem(ctx, { rule: 'R12', kind: 'inactiveTeacher', teacherId: teacher.id });
    }
    const usual = new Array(SLOTS); // the blocks in each slot, made only where there are any
    const ownHours = teacherHours(ctx, blocks);
    if (teacher.active) {
        for (const block of blocks) {
            if (!validRecord(ctx, block, 'usualBlock', block.kind === 'room' && ctx.roomsById.get(block.roomId)?.active ? usualOf(ctx, block.roomId) : ctx.span)) continue;
            if (block.kind === 'room') {
                const room = ctx.roomsById.get(block.roomId);
                if (!room || !room.active) {
                    problem(ctx, { rule: 'R12', kind: 'inactiveRoom', recordKind: 'usualBlock', recordId: block.id });
                    continue;
                }
            }
            // R2a: on a special day, usual blocks shrink to the day's (or the room's) hours.
            const range = usualRange(ctx, block, blocks, ownHours);
            if (!range) continue;
            for (let i = range[0]; i < range[1]; i++) (usual[i] ??= []).push(block);
            ctx.scheduled.add(teacher.id);
        }
    }
    for (let i = 0; i < SLOTS; i++) slots[i] = usualPlace(ctx, teacher, usual[i] ?? [], i);

    // R4: a cover moves its teacher. R5: an inactive teacher's covers count for nothing.
    const coverSlots = new Array(SLOTS); // the covers in each slot, made only where there are any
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
        if (cover.program) {
            // R29: a cover names a room or a special program, never both; it staffs a program only on a day it runs.
            if (cover.twoPlaces) {
                problem(ctx, { rule: 'R29', kind: 'twoPlaces', recordKind: 'cover', recordId: cover.id });
                continue;
            }
            if (!ctx.runningById.has(cover.roomId)) {
                problem(ctx, { rule: 'R29', kind: 'programNotRunning', coverId: cover.id, programId: cover.roomId });
                continue;
            }
            validRecord(ctx, cover, 'cover', hoursFor(ctx, cover.roomId));
            const [from, to] = slotRange(cover.start, cover.end);
            for (let i = from; i < to; i++) (coverSlots[i] ??= []).push(cover);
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
        for (let i = from; i < to; i++) (coverSlots[i] ??= []).push(cover);
    }
    for (let i = 0; i < SLOTS; i++) {
        const here = coverSlots[i];
        if (!here) continue;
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
    if (records.length === 1) return { type: 'room', roomId: records[0].roomId }; // the usual case, kept quick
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
    // A break lost to an absence isn't lost to the cover, so that slot isn't a cover-over-break.
    const fromBreaks = ctx.problems.filter((p) => p.kind === 'coverOverBreak' && p.teacherId === teacher.id && slots[p.slot].type !== 'absent');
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

/**
 * Children in a room: its set child count (D28), never a daily count (R26, D92: a day with fewer
 * children is the admin's override, R20). Null when it can't be judged.
 */
function childrenIn(ctx, room) {
    const limit = readCount(room.childCount);
    if (limit === null) problem(ctx, { rule: 'R12', kind: 'badCount', recordKind: 'room', roomId: room.id });
    return limit ?? (limit === null ? null : 0);
}

/**
 * R6 and R9: teachers a room needs at a minute. Children ÷ children per teacher, rounded up (D32);
 * the nap figure during the room's own nap window (D33); with several age groups, the one needing
 * the most teachers wins (D40). Returns null when the room has no usable age group.
 * Exported only so R6 and R9's tests can prove the need formula on its own, apart from a day's plan.
 */
export function requiredTeachers(room, ageGroups, children, minute) {
    const groups = (room.ageGroupIds ?? []).map((id) => ageGroups.get(id)).filter(Boolean);
    const usable = groups.filter((g) => isUsableRatio(g.childrenPerTeacher));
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

/** How many teachers, and how many leads, each room has in every slot: one pass over everyone's day. */
function tallyRooms(ctx, locations) {
    const ids = [...ctx.rooms.map((r) => r.id), ...ctx.running.map((e) => e.id)];
    const tally = new Map(ids.map((id) => [id, { present: Array(SLOTS).fill(0), leads: Array(SLOTS).fill(0) }]));
    for (const teacher of ctx.teachers) {
        const slots = locations.get(teacher.id);
        for (let i = 0; i < SLOTS; i++) {
            const place = slots[i];
            const counted = place.type === 'room' && tally.get(place.roomId);
            if (!counted) continue;
            counted.present[i]++;
            if (teacher.role === 'lead') counted.leads[i]++;
        }
    }
    return tally;
}

function assessRoom(ctx, room, { present, leads }) {
    const ageGroupIds = room.ageGroupIds ?? [];
    const groups = ageGroupIds.map((id) => ctx.ageGroups.get(id));
    if (groups.some((g) => g && !isUsableRatio(g.childrenPerTeacher))) {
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
    let noAgeGroup = false;
    for (let i = 0; i < SLOTS; i++) {
        const minute = i * SLOT_MINUTES;
        const isOpen = !hours.closed && minute >= hours.open && minute < hours.close;
        const rule = isOpen ? requiredTeachers(room, ctx.ageGroups, children ?? 0, minute) : 0;
        if (rule === null) noAgeGroup = true;
        // A count that can't be judged leaves the need unknown ("?"), never "needs nobody".
        const need = isOpen && children === null ? null : rule;
        required.push(need);
    }
    // R6, R12: a room with no age group has no requirement; it shows "?" and is a problem.
    if (noAgeGroup) problem(ctx, { rule: 'R12', kind: 'noAgeGroup', roomId: room.id });
    // R6, R12: why the need is unknown, the first thing to fix: the child count, then the age groups.
    let needUnknown = null;
    if (required.includes(null)) {
        if (children === null) needUnknown = 'badCount';
        else if (ageGroupIds.length === 0) needUnknown = 'noAgeGroup';
        else if (groups.some((g) => !g)) needUnknown = 'missingAgeGroup';
        else needUnknown = 'invalidRatio';
    }
    return { room, children, required, present, leads, needUnknown };
}

/**
 * Every reason a plan entry's need can be unknown (its `needUnknown`), each a problem kind but badStaffCount.
 * Exported as the list docs/rules.md names, so kvellGrid's test can prove each reason is worded.
 */
export const NEED_UNKNOWN_REASONS = Object.freeze(['badCount', 'badStaffCount', 'noAgeGroup', 'missingAgeGroup', 'invalidRatio', 'unclearNeed']);

/** R6, R12, R28: an age group's children per teacher can be used: a finite number, one or more. */
export function isUsableRatio(childrenPerTeacher) {
    return Number.isFinite(childrenPerTeacher) && childrenPerTeacher >= 1;
}

/**
 * R28: what a special program needs while it runs: the staff it says it needs, or its age group's
 * ratio for its children (rounded up, as R6; no nap figure). It names one or the other: both, neither,
 * a count that isn't a whole number, or an age group missing or with an unusable ratio leaves its need
 * unknown ("?") and is shown. It needs nobody outside its hours. R29: only covers staff it.
 */
function assessProgram(ctx, entry, { present, leads }) {
    const p = entry.program;
    const staff = readCount(p.staffNeeded);
    const hasStaff = staff !== undefined;
    const hasGroup = Boolean(p.ageGroupId);
    const about = { recordKind: 'program', recordId: p.id, programId: p.id };
    // A program without an age group has no child count: null, as a room's unknown count is.
    let children = null;
    let need = null;
    // Why the need is unknown, as the problem flagged says it (badStaffCount: the staff it needs, R28).
    let needUnknown = null;
    const unknown = (kind, why = kind) => {
        problem(ctx, { rule: 'R28', kind, ...about });
        needUnknown = why;
    };
    if (hasStaff === hasGroup) {
        unknown('unclearNeed');
    } else if (hasStaff) {
        if (staff === null) unknown('badCount', 'badStaffCount');
        else need = staff;
    } else {
        const group = ctx.ageGroups.get(p.ageGroupId);
        const count = readCount(p.childCount);
        children = count === null ? null : count ?? 0;
        if (!group) unknown('missingAgeGroup');
        else if (!isUsableRatio(group.childrenPerTeacher)) unknown('invalidRatio');
        else if (count === null) unknown('badCount');
        else need = requiredTeachers({ ageGroupIds: [p.ageGroupId] }, ctx.ageGroups, children, 0);
    }
    const required = [];
    for (let i = 0; i < SLOTS; i++) {
        const minute = i * SLOT_MINUTES;
        required.push(minute >= entry.open && minute < entry.close ? need : 0);
    }
    return { room: { id: entry.id }, entry, children, required, present, leads, needUnknown };
}

/**
 * R13: the parts of a cover its room doesn't need: without it the room isn't under and still has a
 * lead, or the teacher would be in that room anyway. Only during opening hours (D49).
 */
function notNeededCovers(ctx, rooms, locations) {
    const byRoom = new Map(rooms.map((r) => [r.room.id, r]));
    // Covers already called not needed are counted as gone, so two covers that are only needed
    // together aren't both flagged (judged in teacher order, which is fixed).
    const gone = new Map(rooms.map((r) => [r.room.id, { count: Array(SLOTS).fill(0), leads: Array(SLOTS).fill(0) }]));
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
            const g = gone.get(place.roomId);
            const isLead = teacher.role === 'lead';
            const othersLead = r.leads[i] - g.leads[i] - (isLead ? 1 : 0) > 0;
            // R33: the lead check never applies to a special program.
            const leadOk = !ctx.leadRequired || Boolean(r.entry) || need === 0 || !isLead || othersLead;
            const spare = r.present[i] - g.count[i] - 1 >= need && leadOk;
            if (anyway || spare) {
                if (!marks.has(place.coverId)) marks.set(place.coverId, Array(SLOTS).fill(false));
                marks.get(place.coverId)[i] = true;
                if (!anyway) {
                    g.count[i]++;
                    if (isLead) g.leads[i]++;
                }
            }
        }
        for (const [coverId, m] of marks) {
            for (const s of stretches(m, () => 1, (v) => v)) {
                problem(ctx, { rule: 'R13', kind: 'coverNotNeeded', coverId, start: s.start, end: s.end });
            }
        }
    }
}

/**
 * R20: which override, if any, marks each slot of a room fine, within the room's open hours. Where
 * two overlap, the one that lasts longer is said ("fine until" its end), then the first by id.
 */
function fineSlots(ctx, room, hours) {
    const fine = Array(SLOTS).fill(null);
    if (hours.closed) return fine;
    for (const o of ctx.overridesByRoom.get(room.id) ?? []) {
        const [from, to] = slotRange(o.start, o.end);
        for (let i = Math.max(from, hours.open / SLOT_MINUTES); i < Math.min(to, hours.close / SLOT_MINUTES); i++) {
            if (!fine[i] || toMinutes(o.end) > toMinutes(fine[i].end)) fine[i] = o;
        }
    }
    return fine;
}

function publicRoom({ room, entry, children, required, present, leads, needUnknown }, ctx) {
    const hours = hoursFor(ctx, room.id);
    const fine = fineSlots(ctx, room, hours);
    // A slot is marked fine only where the room would otherwise be under: elsewhere it is judged as usual.
    const slots = required.map((need, i) => ({ need, have: present[i], lead: leads[i] > 0, fine: need !== null && present[i] < need ? fine[i]?.id ?? null : null }));
    const ownEnd = new Map((ctx.overridesByRoom.get(room.id) ?? []).map((o) => [o.id, o.end]));
    // R27: a special program's entry says what it is: its name, where it is, and what it needs.
    const program = entry
        ? {
            kind: 'program',
            programId: entry.id,
            programDayId: entry.programDayId,
            name: entry.name,
            place: entry.place,
            staffNeeded: readCount(entry.program.staffNeeded) ?? null,
            ageGroupId: entry.program.ageGroupId || null
        }
        : { kind: 'room' };
    return {
        roomId: room.id,
        ...program,
        hours: hours.closed ? null : { open: toTime(hours.open), close: toTime(hours.close) },
        children,
        // R6, R12, R28: why the need is "?" when it is: badCount (the child count), badStaffCount (the staff a
        // program needs), noAgeGroup, missingAgeGroup, invalidRatio or unclearNeed; null when it is known.
        needUnknown,
        // R6: what the room needs through the day ("?" shows as need: null).
        required: stretches(slots, (s) => String(s.need), () => true).map((s) => ({
            need: s.need,
            start: s.start,
            end: s.end
        })),
        // R7, R8: teachers present against required, through the open part of the day.
        // R20: a stretch the admin marked fine (where it would be under) names its override (overrideId); its counts stay as they are.
        staffing: stretches(
            slots,
            (s) => `${s.need}|${s.have}|${s.fine ?? ''}`,
            (s) => s.need !== 0 || s.have > 0 || s.fine !== null
        ).map((s) => ({ need: s.need, have: s.have, start: s.start, end: s.end, ...(s.fine !== null ? { overrideId: s.fine } : {}) })),
        // R8: under when fewer present than required; consecutive equal shortfalls are one stretch.
        // R20: never while the admin has marked the room fine; after the override ends it is judged again.
        under: stretches(
            slots,
            (s) => String(s.need - s.have),
            (s) => s.need !== null && s.have < s.need && s.fine === null
        ).map((s) => ({ short: s.need - s.have, start: s.start, end: s.end })),
        // R21: the room's overrides as they apply today (within its open hours), with who marked it and why.
        overrides: stretches(fine, (o) => o.id, (o) => o !== null).map((s) => ({
            overrideId: s.id,
            start: s.start,
            end: s.end,
            // Fine until the override ends, or the room closes if that comes first.
            until: toTime(Math.min(toMinutes(ownEnd.get(s.id)), hours.close)),
            by: typeof s.by === 'string' ? s.by : '',
            note: typeof s.note === 'string' ? s.note : ''
        })),
        // R13a: needs a teacher but no lead is present, only when the center asks (D74); never a special program (R33).
        noLead: stretches(slots, () => 1, (s) => ctx.leadRequired && !entry && s.need !== null && s.need >= 1 && !s.lead).map((s) => ({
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

// ---------- what a problem is about ----------

const RECORD_LISTS = { usualBlock: 'usualBlocks', absence: 'absences', cover: 'covers', override: 'overrides' };

/**
 * The teachers and rooms a problem is about, whatever fields it names them by: a teacher, a room,
 * a cover, or a record (usual block, absence, cover, room, teacher, age group, special day). Screens use this to show a teacher's or a room's problems. `data` is what planDay was given.
 * Returns { teacherIds, roomIds }, each sorted, with no repeats.
 */
export function problemSubjects(problem, data) {
    const teacherIds = new Set();
    const roomIds = new Set();
    const find = (list, id) => (data[list] ?? []).find((r) => r.id === id);
    const fromRecord = (recordKind, id) => {
        switch (recordKind) {
            case 'usualBlock':
            case 'absence':
            case 'cover':
            case 'override': {
                const record = find(RECORD_LISTS[recordKind], id);
                if (record?.teacherId) teacherIds.add(record.teacherId);
                if (record?.roomId) roomIds.add(record.roomId);
                break;
            }
            case 'teacher':
                teacherIds.add(id);
                break;
            case 'room':
                roomIds.add(id);
                break;
            case 'ageGroup':
                for (const room of data.rooms ?? []) if ((room.ageGroupIds ?? []).includes(id)) roomIds.add(room.id);
                break;
            case 'specialDay':
                for (const roomId of (data.center?.specialDays ?? []).find((d) => d.id === id)?.roomIds ?? []) roomIds.add(roomId);
                break;
            default: // the center is about no one in particular
        }
    };
    if (problem.teacherId) teacherIds.add(problem.teacherId);
    if (problem.roomId) roomIds.add(problem.roomId);
    if (problem.coverId) fromRecord('cover', problem.coverId);
    if (problem.recordKind && problem.recordId !== undefined) fromRecord(problem.recordKind, problem.recordId);
    for (const id of problem.recordIds ?? []) fromRecord(problem.recordKind, id);
    return { teacherIds: [...teacherIds].sort(byKey), roomIds: [...roomIds].sort(byKey) };
}

// ---------- finding cover ----------


/**
 * R14: everyone who could be chosen to cover a room for a time, alphabetically. Kvell never ranks,
 * recommends or pre-selects (D23). For each teacher: plain facts about where they are in that
 * window, and what choosing them would do to other rooms (D36). No absence reasons (D25).
 * The day's working is kept per data set and date, so asking about several stretches of one day
 * plans it once (ACT-15). A request the rules refuse (coverRefusal) throws a CoverRefused; ask
 * coverRefusal first to get the refusal as a value.
 */
export function coverOptions(data, date, roomId, start, end) {
    const refused = coverRefusal(data, date, roomId, start, end);
    if (refused) throw new CoverRefused(refused);
    const work = workFor(data, date);
    const teachers = work.ctx.teachers
        .filter((t) => t.active)
        .sort((a, b) => compareNames(a.name, b.name) || byKey(a.id, b.id));
    return teachers.map((teacher) => ({
        teacherId: teacher.id,
        name: teacher.name,
        facts: factsInWindow(work.plan, teacher.id, roomId, start, end),
        effects: effectsOf(work, teacher, roomId, start, end),
        available: availableTimes(work.ctx, teacher.id)
    }));
}

/**
 * R14, R11: cover for a stretch in one call (the doorway's cover question): { refused, options }, where
 * refused is coverRefusal's answer (null when the rules answer) and options coverOptions' (none when
 * refused). A refused stretch is said here, never thrown.
 */
export function coverFor(data, date, placeId, start, end) {
    const refused = coverRefusal(data, date, placeId, start, end);
    return { refused, options: refused ? [] : coverOptions(data, date, placeId, start, end) };
}

/**
 * R37 (D154): when a teacher is available that day, from their "available" blocks that repeat onto
 * it, as [{ start, end }] in time order, overlapping or touching times joined, less any time they are
 * absent (R3: a whole-day absence leaves none); [] when none. A plain fact for Assign cover: it never moves anyone between groups, nor orders, filters or marks anyone (D23).
 */
function availableTimes(ctx, teacherId) {
    const joined = availableBlocks(ctx, teacherId);
    return joined === null ? [] : withoutAbsences(ctx, teacherId, joined).map(([from, to]) => ({ start: toTime(from), end: toTime(to) }));
}

/** R37: a teacher's "available" blocks that repeat onto the day, in minutes, joined where they overlap or touch; null when they marked none. */
function availableBlocks(ctx, teacherId) {
    const times = ctx.allBlocks
        .filter((b) => b.teacherId === teacherId && isAvailability(b) && blockApplies(b, ctx) && !checkTimes(b.start, b.end))
        .map((b) => [toMinutes(b.start), toMinutes(b.end)])
        .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    if (!times.length) return null;
    const joined = [];
    for (const [from, to] of times) {
        const last = joined[joined.length - 1];
        if (last && from <= last[1]) last[1] = Math.max(last[1], to);
        else joined.push([from, to]);
    }
    return joined;
}

/** Stretches in minutes, less any time the teacher is absent that day (R3: a whole-day absence leaves none). */
function withoutAbsences(ctx, teacherId, stretches) {
    let left = stretches.map(([from, to]) => [from, to]);
    for (const a of ctx.absences.filter((x) => x.teacherId === teacherId)) {
        if (!a.start && !a.end) return [];
        if (checkTimes(a.start, a.end)) continue;
        const [out, back] = [toMinutes(a.start), toMinutes(a.end)];
        left = left.flatMap(([from, to]) => [[from, Math.min(to, out)], [Math.max(from, back), to]].filter(([s, e]) => e > s));
    }
    return left;
}

// ---------- a whole-day stand-in (R38, D163) ----------

/** R38: the teacher has an absence on the date with no times: away the whole day (R3). */
export function absentAllDay(data, date, teacherId) {
    return (data?.absences ?? []).some((a) => a.teacherId === teacherId && a.date === date && !a.start && !a.end);
}

/**
 * R38 (D163): the covers that put someone in an absent teacher's place on a date (each names them in
 * `standsInFor`), in time order. One stand-in is one person: [] when there is none.
 */
export function standInCovers(data, date, teacherId) {
    return (data?.covers ?? [])
        .filter((c) => c.date === date && c.standsInFor && c.standsInFor === teacherId)
        .sort((a, b) => byKey(String(a.start), String(b.start)) || byKey(String(a.id), String(b.id)));
}

/**
 * R38 (D163): an absent teacher's day as Kvell shows it without their absence, as the pieces a
 * stand-in takes: each stretch they would be in a room or special program (their usual blocks and their
 * own covers), the same rooms and times, joined where one place runs on; [{ roomId } or { programId },
 * start, end] in time order. Their break and planning time, time on shift in no room, and any time they
 * would be double-booked are left out: those stay as they are, so the break cover around them is
 * unchanged. [] on a closed day or when they are in no room that day.
 */
export function standInPieces(data, date, teacherId) {
    const plain = keptFor(data).plain;
    const without = { ...plain, absences: (plain.absences ?? []).filter((a) => !(a.teacherId === teacherId && a.date === date)) };
    const { ctx, plan } = analyse(without, date);
    const mine = plan.teachers.find((t) => t.teacherId === teacherId);
    const pieces = [];
    for (const seg of mine?.segments ?? []) {
        if (seg.place !== 'room') continue;
        const last = pieces[pieces.length - 1];
        if (last && last.placeId === seg.roomId && last.end === seg.start) last.end = seg.end;
        else pieces.push({ placeId: seg.roomId, start: seg.start, end: seg.end });
    }
    return pieces.map(({ placeId, start, end }) => (ctx.runningById.has(placeId) ? { programId: placeId, start, end } : { roomId: placeId, start, end }));
}

/**
 * R38 (D163): everything about putting one person in an absent teacher's place on a date, in one call
 * (the doorway's stand-in question): { allDay (absentAllDay), covers (standInCovers), pieces
 * (standInPieces), blockIds (standInBlockIds), options (standInOptions' options) }. Asked again for the
 * same data set, date and teacher it is the same answer, shared: nobody changes it. The day's pieces,
 * block ids and options are worked out the first time they are read, so a screen that only asks who is
 * in their place plans nothing more.
 */
export function standInFor(data, date, teacherId) {
    const kept = keptFor(data);
    if (!kept.standIns) kept.standIns = new Map();
    const key = JSON.stringify([date, teacherId]);
    if (!kept.standIns.has(key)) {
        const later = (work) => {
            let value;
            let done = false;
            // Kept only once worked out: a day the rules can't plan throws again on every read.
            return {
                enumerable: true,
                get: () => {
                    if (!done) {
                        value = work();
                        done = true;
                    }
                    return value;
                }
            };
        };
        const answer = { allDay: absentAllDay(data, date, teacherId), covers: standInCovers(data, date, teacherId) };
        Object.defineProperties(answer, {
            pieces: later(() => standInPieces(data, date, teacherId)),
            blockIds: later(() => standInBlockIds(data, date, teacherId)),
            options: later(() => standInOptionsFrom(data, date, teacherId, answer.pieces))
        });
        kept.standIns.set(key, answer);
    }
    return kept.standIns.get(key);
}

/**
 * R38, ACT-78 (D163): the ids of a teacher's usual blocks that apply on a date (any kind), sorted: the
 * day a stand-in's pieces were worked out from, sent with the change so the door can tell when one of
 * them was removed since.
 */
export function standInBlockIds(data, date, teacherId) {
    return (data?.usualBlocks ?? []).filter((b) => b.teacherId === teacherId && blockAppliesOn(b, date)).map((b) => b.id).sort();
}

/**
 * R38 (D163), R14, D23: who could stand in for an absent teacher on a date, with the plain facts for
 * each, never ranked or suggested: every active teacher (any role) but the one absent and anyone absent
 * the whole day, alphabetical, as Assign cover lists them (groupStandInOptions groups them).
 * For each: their role, the facts for each piece's times, each naming the piece's place (`placeId`;
 * where they'd be taken from, R4: a stand-in leaves their own room as any cover does), when they are
 * available (R37), and the part of the day they can take (`takes`: the pieces less any time they are
 * absent or, when they said when they are available that day, outside it) and the part they can't
 * (`misses`: [{ roomId or programId, start, end, why: 'absent' | 'notAvailable' }]), which stays
 * uncovered when they are put in; `out` is their absences that day with times. What choosing them
 * would do to other rooms is for the part they take. { pieces, options }; no options when there are
 * no pieces.
 */
export function standInOptions(data, date, teacherId) {
    const pieces = standInPieces(data, date, teacherId);
    return { pieces, options: standInOptionsFrom(data, date, teacherId, pieces) };
}

/** standInOptions' options for the pieces already worked out (standInPieces). */
function standInOptionsFrom(data, date, teacherId, pieces) {
    if (!pieces.length) return [];
    const work = workFor(data, date);
    const teachers = work.ctx.teachers
        .filter((t) => t.active && t.id !== teacherId && !absentAllDay(work.ctx, date, t.id))
        .sort((a, b) => compareNames(a.name, b.name) || byKey(a.id, b.id));
    return teachers.map((teacher) => {
        const { takes, misses } = standInParts(work.ctx, teacher.id, pieces);
        return {
            teacherId: teacher.id,
            name: teacher.name,
            role: teacher.role,
            facts: pieces.flatMap((p) => factsInWindow(work.plan, teacher.id, coverPlaceId(p), p.start, p.end).map((f) => ({ ...f, placeId: coverPlaceId(p) }))),
            effects: takes.flatMap((p) => effectsOf(work, teacher, coverPlaceId(p), p.start, p.end)),
            available: availableTimes(work.ctx, teacher.id),
            out: work.ctx.absences
                .filter((a) => a.teacherId === teacher.id && a.start && a.end && !checkTimes(a.start, a.end))
                .map((a) => ({ start: a.start, end: a.end }))
                .sort((a, b) => byKey(a.start, b.start)),
            takes,
            misses
        };
    });
}

/**
 * R38: the pieces of an absent teacher's day one person can take, and the rest. They can be there
 * except while absent, and, when they said when they are available that day (R37), only then.
 */
function standInParts(ctx, teacherId, pieces) {
    const said = availableBlocks(ctx, teacherId);
    const free = withoutAbsences(ctx, teacherId, [[0, 24 * 60]]);
    const can = said === null ? free : withoutAbsences(ctx, teacherId, said);
    const place = (p) => (p.programId ? { programId: p.programId } : { roomId: p.roomId });
    const takes = [];
    const misses = [];
    for (const p of pieces) {
        const [s, e] = [toMinutes(p.start), toMinutes(p.end)];
        let cursor = s;
        const gap = (from, to) => {
            // Time they'd be absent is said so; the rest of a gap is outside when they are available.
            for (let m = from; m < to;) {
                const absent = !free.some(([a, b]) => a <= m && m < b);
                let next = m + SLOT_MINUTES;
                while (next < to && !free.some(([a, b]) => a <= next && next < b) === absent) next += SLOT_MINUTES;
                misses.push({ ...place(p), start: toTime(m), end: toTime(Math.min(next, to)), why: absent ? 'absent' : 'notAvailable' });
                m = Math.min(next, to);
            }
        };
        for (const [a, b] of can) {
            const from = Math.max(s, a);
            const to = Math.min(e, b);
            if (to <= from) continue;
            if (from > cursor) gap(cursor, from);
            takes.push({ ...place(p), start: toTime(from), end: toTime(to) });
            cursor = to;
        }
        if (cursor < e) gap(cursor, e);
    }
    return { takes, misses };
}

/**
 * R11, R14: why the rules refuse to list who could cover a stretch, as a value: the times' refusal
 * (notATime, notOnFiveMinutes, endNotAfterStart), or noSuchRoom when the place is neither an active
 * room nor a special program running that day (R29); null when coverOptions answers.
 */
export function coverRefusal(data, date, roomId, start, end) {
    const refused = checkTimes(start, end);
    if (refused) return refused;
    const { ctx } = workFor(data, date);
    return ctx.roomsById.get(roomId)?.active || ctx.runningById.has(roomId) ? null : 'noSuchRoom';
}

/** What coverOptions throws for a request the rules refuse; `kind` is coverRefusal's answer. */
export class CoverRefused extends Error {
    constructor(kind) {
        super(`Refused: ${kind}`);
        this.name = 'CoverRefused';
        this.kind = kind;
    }
}

/**
 * R14, D98, SHOW-100, SHOW-101: Assign cover's groups. Who could cover a stretch, grouped by the
 * facts for that stretch, alphabetical within each group; nobody is ranked, scored or dropped (D23):
 * every option comes back in exactly one group. Assign cover and the connector both list them so.
 *
 * The groups, in their order:
 *   free      on shift and in no room for the whole stretch
 *   away      on their break or planning time (choosing them takes it)
 *   elsewhere in another room (or covering one, or double-booked)
 *   off       not scheduled (substitutes and anyone off)
 *   here      already in this room (choosing them adds no one)
 *   absent    absent (choosing them fills nothing), always last
 *
 * A teacher whose facts are all of one kind for the whole stretch goes in that kind's group. One
 * who is in more than one kind of place during the stretch (a partial fit, such as free until 11:00
 * and then in Threes 2) goes in the first of these that any part of the stretch has: elsewhere,
 * absent, away, here, off; and is marked `partial`, so the row can say each part.
 */
export const COVER_GROUPS = Object.freeze(['free', 'away', 'elsewhere', 'off', 'here', 'absent']);

/** Where a partial fit goes: the first of these that any part of their stretch has. */
const PARTIAL_ORDER = ['elsewhere', 'absent', 'away', 'here', 'off', 'free'];

/** Where a partial fit goes in the stand-in list (R38): already in the absent teacher's room comes ahead of a break. */
const STAND_IN_ORDER = ['elsewhere', 'absent', 'here', 'away', 'off', 'free'];

/** The group one fact's status belongs to. */
function coverGroupKind(status) {
    switch (status) {
        case 'onShift':
            return 'free';
        case 'break':
        case 'planning':
            return 'away';
        case 'notScheduled':
            return 'off';
        case 'inThisRoom':
            return 'here';
        case 'absent':
            return 'absent';
        default:
            return 'elsewhere'; // in another room, covering one, double-booked
    }
}

/** { group, partial } for one teacher's facts for the stretch. No facts reads as not scheduled. */
export function coverGroupOf(facts, order = PARTIAL_ORDER) {
    const kinds = new Set((facts ?? []).map((f) => coverGroupKind(f.status)));
    if (kinds.size === 0) return { group: 'off', partial: false };
    if (kinds.size === 1) return { group: [...kinds][0], partial: false };
    return { group: order.find((k) => kinds.has(k)), partial: true };
}

/**
 * coverOptions' answer in its groups: [{ key, options }] in COVER_GROUPS' order, each group
 * alphabetical by name (letter case and spaces aside), then by id, with groups that hold nobody left
 * out. Each option comes back with `partial` set.
 */
export function groupCoverOptions(options, order = PARTIAL_ORDER) {
    const byGroup = new Map(COVER_GROUPS.map((k) => [k, []]));
    for (const option of options ?? []) {
        const { group, partial } = coverGroupOf(option.facts, order);
        byGroup.get(group).push({ ...option, partial });
    }
    const name = (o) => (typeof o.name === 'string' ? o.name.trim() : '');
    return COVER_GROUPS.filter((k) => byGroup.get(k).length > 0).map((key) => ({
        key,
        options: byGroup.get(key).sort((a, b) => compareNames(name(a), name(b)) || String(a.teacherId).localeCompare(String(b.teacherId)))
    }));
}

/**
 * R38, SHOW-161: the stand-in list's groups, as Assign cover's, except that someone already in one of
 * the absent teacher's rooms for part of the day goes under "already in" ahead of their break or
 * planning time: for that part, putting them in adds no one.
 */
export function groupStandInOptions(options) {
    return groupCoverOptions(options, STAND_IN_ORDER);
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
    // A cover that couldn't apply changes nothing (closed day or closed room). coverOptions has
    // already refused a missing or inactive room.
    // R30: on a closed day only a special program running can be covered.
    if ((ctx.closed && !ctx.runningById.has(chosenRoomId)) || hoursFor(ctx, chosenRoomId).closed || !teacher.active) return [];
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
        // R33: taking a lead out of a special program loses nothing: the lead check never applies to one.
        if (ctx.leadRequired && !r.entry && teacher.role === 'lead' && need >= 1 && r.leads[i] === 1) {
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
