import { addDays, checkTimes, toMinutes, openWeekdays, isDate, REPEATS, repeatOf, datesOf, blocksMeet, repeatLanding, everyFewWeeks, activeOn } from 'c/coverageRules';
import { spoken, weekDays } from 'c/kvellGrid';
import { NO_NAME } from 'c/coveragePlaces';
import { monthDay, shortDate, timeWords } from 'c/kvellDateTime';
import { word, Word, count } from 'c/kvellWords';

/**
 * The usual-schedule rules (TEACH-8, TEACH-9, TEACH-40 to TEACH-44): given the records, today and
 * what the admin wants done to a teacher's usual blocks, the one change to send through Kvell's
 * door and its words, or why it is refused, in words. Plain JavaScript with no Salesforce code, so
 * the Teachers screen, one teacher's week and the Windows version share it; the screens only show
 * what it says and send what it returns.
 *
 * `planChange(data, today, intent)`, where intent is one of
 * - { action: 'save', teacherId, block: { id?, weekday, kind, roomId, start, end, repeats?, dates? } }:
 *   a block form's save, a new block (no id) or a change to one; how it repeats (R36, TEACH-56) as the
 *   rules read it, every week or on chosen dates, `dates` a list or dates separated by commas;
 * - { action: 'move' | 'copy', blockId, to: { weekday, start, end } }: Move… / Copy… or a drop;
 * - { action: 'remove', blockId }: taking a block off the schedule;
 * - { action: 'copyFirstDay', teacherId }: the first shown weekday's blocks replacing every other's.
 *
 * It answers
 * - refused: { ok: false, why, errors }: `errors` by form field (weekday, kind, roomId, times, repeats), `why`
 *   the first of them in a sentence (for a drag or the status line); nothing may be sent;
 * - nothing to do: { ok: true, change: null, said: 'Nothing changed.' };
 * - to send: { ok: true, change, said, done, failed, lands }: `change` for the door (without a token:
 *   the screen adds its own) and `said` while it is sent; for save, move and copy, which a screen
 *   settles by its token's answer, also `done` and `failed` (with no closing full stop: Salesforce's
 *   words follow it) and `lands`, the block's fields as they will stand. Remove and copyFirstDay
 *   answer only `change` and `said`.
 * copyFirstDay also always answers `source` and `targets`, the weekdays it copies from and to.
 *
 * A block that already applied before today is never edited (TEACH-9): it ends the day before today
 * and the change starts today as a new block, sent as one change with the new block first, so a
 * refusal leaves the old one standing.
 *
 * `realToday` (TEACH-58, D153): the center's today, when `today` is instead the first day of a new
 * school year being prepared; every rule above then reads that day as today, and the words name it
 * ("from Sep 1" rather than "from today on").
 */
export function planChange(data, today, intent, realToday = today) {
    // TEACH-58: while a new school year is prepared, `today` is its first day and the words say so.
    const when = onWords(today, realToday);
    switch (intent.action) {
        case 'save':
            return planSave(data, today, intent.teacherId, intent.block, when);
        case 'move':
        case 'copy':
            return planMove(data, today, blockOf(data, intent.blockId), intent.to, intent.action === 'copy', when);
        case 'remove':
            return planRemove(today, blockOf(data, intent.blockId), when);
        case 'copyFirstDay':
            return planCopyFirstDay(data, today, intent.teacherId, when);
        default:
            throw new Error(`Unknown usual-schedule action: ${intent.action}`);
    }
}

const DAY_NAMES = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const KINDS = ['room', 'break', 'planning', 'onShift', 'available'];
// A break or planning time lies over a room or on-shift block (the spec's slices of a day); two of the same layer clash.
// Availability (R37) is a layer of its own: it clashes with no assignment, only with other availability.
const AWAY = ['break', 'planning'];
const layerOf = (kind) => (AWAY.includes(kind) ? 'away' : kind === 'available' ? 'available' : 'work');
const NOTHING = Object.freeze({ ok: true, change: null, said: 'Nothing changed.' });
// What a block's repeat is cleared to when it goes back to every week.
const WEEKLY = Object.freeze({ repeats: 'weekly', dates: [] });

const save = (record) => ({ type: 'saveRecord', kind: 'usualBlock', record });

/** TEACH-58: "from today on", or "from Sep 1" while a new school year is prepared. */
export function onWords(on, realToday = on) {
    return !on || on === realToday ? 'from today on' : `from ${monthDay(on)}`;
}

/** A block's chosen dates, each once, in order. */
const chosenDates = (b) => [...new Set(datesOf(b))].sort();

/**
 * R36, TEACH-56: what a block's repeat writes. Nothing for every week, so a weekly block is saved as
 * before; chosen dates' repeat and dates; any other repeat as it is (blockErrors refuses it first).
 */
function repeatFields(b) {
    const repeat = repeatOf(b);
    if (repeat === 'weekly') return {};
    if (repeat === 'dates') return { repeats: 'dates', dates: chosenDates(b) };
    return { repeats: repeat };
}

/**
 * TEACH-56: how a block repeats, in words, for its row: '' every week, or "On Tue, Sep 8 and Tue, Sep 22".
 * Dates already past are left out of the list. TEACH-62 (D163): a block once set to every 2, 3 or 4
 * weeks says what is wrong and what to do (OLD_REPEAT_WORDS); any other repeat Kvell doesn't know, as written.
 */
export function repeatWords(b, today) {
    const repeat = repeatOf(b);
    if (repeat === 'weekly') return '';
    if (everyFewWeeks(b)) return oldRepeatWords(b);
    if (repeat !== 'dates') return `Repeats "${repeat}"`;
    const dates = chosenDates(b).filter((d) => isDate(d) && (!today || d >= today)).map((d) => shortDate(d, today));
    if (!dates.length) return 'No dates to come';
    return `On ${dates.length > 1 ? `${dates.slice(0, -1).join(', ')} and ${dates[dates.length - 1]}` : dates[0]}`;
}

/** Blocks still on the schedule today or later (the rest are history and stay as they were); everyone's with `anyone`. */
export function currentBlocks(data, teacherId, today, anyone = false) {
    return (data?.usualBlocks ?? []).filter((b) => (anyone || b.teacherId === teacherId) && (!b.effectiveUntil || b.effectiveUntil >= today));
}

/** True when a block already applied before today, so changing it must not rewrite those days (TEACH-9). */
export function startedBefore(block, today) {
    return !block.effectiveFrom || block.effectiveFrom < today;
}

/**
 * TEACH-62 (D163): a block once set to repeat every 2, 3 or 4 weeks, which Kvell no longer does, in plain
 * words: what it is, that it counts on no day, and what to do. Never turned into every week by Kvell.
 */
export function oldRepeatWords(b) {
    return `Every ${everyFewWeeks(b)} weeks, which Kvell no longer does, so it isn't counted. Change it to every week or chosen dates.`;
}

/**
 * A block that can be moved or copied: still on the schedule today or later, a kind Kvell knows, on a
 * weekday (every week, a repeat Kvell knows; not on chosen dates), with times it can read.
 */
export function canMove(b, today) {
    return (!b.effectiveUntil || b.effectiveUntil >= today) && KINDS.includes(b.kind) && isWeekday(weekdayNumber(b.weekday)) && !checkTimes(b.start, b.end)
        && REPEATS.includes(repeatOf(b)) && repeatOf(b) !== 'dates';
}

/** What a block is, in the center's words: its room's name, or its kind. */
export function blockWhat(b, data) {
    if (b.kind !== 'room') return kindLabel(b.kind, data?.words);
    return b.roomId ? nameOf((data?.rooms ?? []).find((r) => r.id === b.roomId)) : `No ${word('room', data?.words)} chosen`;
}

export function kindLabel(kind, words) {
    if (kind === 'onShift') return 'On shift';
    if (kind === 'available') return 'Available';
    if (KINDS.includes(kind)) return Word(kind, words);
    return kind ? String(kind) : 'No kind';
}

/**
 * Move… or Copy…'s form (TEACH-43, TEACH-44): named by the block, Save named by what it does, and
 * the days the center is open (with the block's own day, should the center no longer open then).
 */
export function moveForm(block, data, open) {
    const what = blockWhat(block, data);
    const days = [...new Set([...open, Number(block.weekday)])].sort((a, b) => a - b);
    return {
        title: `${block.mode === 'copy' ? 'Copy' : 'Move'} ${what}`,
        saveLabel: block.mode === 'copy' ? 'Copy the block' : 'Move the block',
        weekdays: days.map((d) => ({ key: String(d), value: String(d), label: DAY_NAMES[d], selected: String(d) === String(block.weekday) }))
    };
}

// ---------- the plans ----------

/** TEACH-8, TEACH-9: a block form's save. */
function planSave(data, today, teacherId, b, when = 'from today on') {
    const errors = blockErrors(b, data?.words);
    if (Object.keys(errors).length) return refusal(errors);
    const onDates = repeatOf(b) === 'dates';
    // R36: a block on chosen dates has no weekday.
    const fields = { kind: b.kind, roomId: b.kind === 'room' ? b.roomId : null, weekday: onDates ? null : Number(b.weekday), start: b.start, end: b.end, ...repeatFields(b) };
    const original = b.id ? blockOf(data, b.id) : null;
    if (!original) {
        const said = onDates ? 'Adding it on the dates chosen.' : `Adding to ${DAY_NAMES[fields.weekday]}.`;
        return sending(save({ teacherId, ...fields, effectiveFrom: today }), said, said, "The new block wasn't added", fields);
    }
    if (sameBlock(original, fields)) return NOTHING;
    const failed = "Your change to the block wasn't saved";
    // A block that repeated other than weekly has what it no longer needs cleared.
    const cleared = repeatOf(original) === 'weekly' ? {} : WEEKLY;
    if (!startedBefore(original, today)) return sending(save({ id: original.id, ...cleared, ...fields }), 'Changing it.', 'Changing it.', failed, fields);
    // One save: the new block first, so if it is refused the old one still stands.
    const created = save(withUntil({ teacherId, ...fields, effectiveFrom: today }, original.effectiveUntil));
    const said = `Changing it ${when}.`;
    return sending({ type: 'saveRecords', changes: [created, retireOf(original, today)] }, said, said, failed, fields);
}

/**
 * TEACH-41, TEACH-42: block `b` moved or copied to `to`. Refused in words, by the form field it
 * belongs to: a time TEACH-8 refuses, a day the center is closed, time outside the center's usual
 * hours (a usual block is weekly, so a special day doesn't count, R2a), and another of the teacher's
 * blocks then, except a break or planning time over a room or on-shift block. Otherwise, by TEACH-9's
 * rules: a block already in use ends the day before today and the new one starts today; one not
 * started yet moves in place; a copy is a new block from today (or the block's own later start),
 * keeping its end date. A move to where the block already is sends nothing.
 */
function planMove(data, today, b, to, copy, onToday = 'from today on') {
    const refused = moveRefusal(data, b, to, copy, today);
    if (refused) return refusal({ [refused.field]: refused.text });
    const fields = { weekday: Number(to.weekday), start: to.start, end: to.end };
    if (!copy && sameBlock(b, { kind: b.kind, roomId: b.roomId ?? null, ...fields, ...repeatFields(b) })) return NOTHING;
    const kept = { teacherId: b.teacherId, kind: b.kind, roomId: b.kind === 'room' ? b.roomId : null, ...fields, ...repeatFields(b) };
    let change;
    let from = null;
    if (copy) {
        from = b.effectiveFrom && b.effectiveFrom > today ? b.effectiveFrom : today;
        change = save(withUntil({ ...kept, effectiveFrom: from }, b.effectiveUntil));
    } else if (!startedBefore(b, today)) {
        change = save({ id: b.id, ...fields });
    } else {
        from = today;
        change = { type: 'saveRecords', changes: [save(withUntil({ ...kept, effectiveFrom: today }, b.effectiveUntil)), retireOf(b, today)] };
    }
    const what = blockWhat(b, data);
    const when = from === null ? '' : from === today ? `, ${onToday}` : `, from ${monthDay(from)}`;
    const place = `${DAY_NAMES[fields.weekday]}, ${spoken(fields.start, fields.end)}${when}`;
    const lands = { kind: b.kind, roomId: b.kind === 'room' ? b.roomId : null, ...fields, ...repeatFields(b) };
    return sending(change, `${copy ? 'Copying' : 'Moving'} ${what} to ${place}.`, `${copy ? 'Copied' : 'Moved'} ${what} to ${place}.`, `${what} wasn't ${copy ? 'copied' : 'moved'}`, lands);
}

/** TEACH-9: taken off the schedule from today on: removed if it never applied yet, otherwise ended yesterday. */
function planRemove(today, b, when = 'from today on') {
    const said = startedBefore(b, today) ? `Removing it ${when}.` : 'Removing it.';
    return { ok: true, change: retireOf(b, today), said };
}

/**
 * The first shown weekday's blocks replace every other shown weekday's, from today on, in one save:
 * every copy first, then the old blocks taken off, so a refusal part way never leaves a day emptied.
 * Refused, with nothing sent, when the first day has no block, one Salesforce would refuse, or one
 * in a room the coverage rules skip (which would spread that problem to every other day).
 */
function planCopyFirstDay(data, today, teacherId, when = 'from today on') {
    const words = data?.words;
    const roomsById = new Map((data?.rooms ?? []).map((r) => [r.id, r]));
    const shown = weekDays(data?.center);
    const source = shown[0];
    const targets = shown.slice(1);
    const mine = currentBlocks(data, teacherId, today);
    const from = mine.filter((b) => repeatOf(b) !== 'dates' && weekdayNumber(b.weekday) === source);
    const broken = from.map((b) => Object.values(blockErrors(b, words))[0]).find(Boolean);
    const skipped = from.find((b) => b.kind === 'room' && (!roomsById.has(b.roomId) || roomsById.get(b.roomId).active === false));
    let why = '';
    if (!from.length) why = `Add a block to ${DAY_NAMES[source]} first.`;
    else if (broken) why = `${DAY_NAMES[source]} has a block that needs fixing first: ${broken}`;
    else if (skipped) why = roomsById.has(skipped.roomId)
        ? `${nameOf(roomsById.get(skipped.roomId))} is inactive. Please change ${DAY_NAMES[source]}'s block first.`
        : `${DAY_NAMES[source]} has a block with a missing ${word('room', words)}. Please change it first.`;
    if (why) return { ok: false, why, errors: {}, source, targets };
    const created = [];
    const retired = [];
    for (const target of targets) {
        for (const b of mine.filter((x) => weekdayNumber(x.weekday) === target)) retired.push(retireOf(b, today));
        for (const b of from) {
            const record = { teacherId, kind: b.kind, roomId: b.kind === 'room' ? b.roomId : null, weekday: target, start: b.start, end: b.end, ...repeatFields(b) };
            record.effectiveFrom = b.effectiveFrom && b.effectiveFrom > today ? b.effectiveFrom : today;
            created.push(save(withUntil(record, b.effectiveUntil)));
        }
    }
    const said = `Copying ${DAY_NAMES[source]} to the other weekdays ${when}.`;
    return { ok: true, change: { type: 'saveRecords', changes: [...created, ...retired] }, said, source, targets };
}

// ---------- the pieces ----------

function sending(change, said, done, failed, lands) {
    return { ok: true, change, said, done, failed, lands };
}

function refusal(errors) {
    return { ok: false, why: Object.values(errors)[0], errors };
}

/** TEACH-41: why block `b` can't go to `to`, with the form field it belongs to; null when it can. */
function moveRefusal(data, b, to, copy, today) {
    const words = data?.words;
    const errors = blockErrors({ ...b, weekday: to.weekday, start: to.start, end: to.end }, words);
    if (errors.weekday) return { field: 'weekday', text: errors.weekday };
    if (errors.times) return { field: 'times', text: errors.times };
    const day = Number(to.weekday);
    if (!openWeekdays(data?.center).includes(day)) return { field: 'weekday', text: `The center is closed on ${DAY_NAMES[day]}.` };
    const start = toMinutes(to.start);
    const end = toMinutes(to.end);
    const { openTime, closeTime } = data?.center ?? {};
    if (!checkTimes(openTime, closeTime) && (start < toMinutes(openTime) || end > toMinutes(closeTime))) {
        return { field: 'times', text: `That's outside the center's hours, ${spoken(openTime, closeTime)}.` };
    }
    // Another of the same layer at those times on a date both fall on (R36: a block on chosen dates only clashes on the dates it shares).
    const moved = { ...b, weekday: day, effectiveFrom: b.effectiveFrom && b.effectiveFrom > today ? b.effectiveFrom : today };
    const clash = currentBlocks(data, b.teacherId, today)
        .filter((o) => (copy || o.id !== b.id) && !checkTimes(o.start, o.end) && layerOf(o.kind) === layerOf(b.kind))
        .filter((o) => toMinutes(o.start) < end && start < toMinutes(o.end) && blocksMeet(o, moved))
        .sort((x, y) => x.start.localeCompare(y.start))[0];
    if (clash) return { field: 'times', text: `That overlaps ${blockWhat(clash, data)}, ${spoken(clash.start, clash.end)}, on ${DAY_NAMES[day]}.` };
    return null;
}

/**
 * TEACH-8: a block's fields refused in words (R11, and a room only and always for kind "room").
 * TEACH-56: how it repeats, under `repeats`: every week or on chosen dates (TEACH-62: a block once every
 * 2, 3 or 4 weeks is asked to choose one), and at least one chosen date, each a real date; a block on
 * chosen dates needs no day.
 */
function blockErrors(b, words) {
    const errors = {};
    const repeat = repeatOf(b);
    if (repeat !== 'dates' && !isWeekday(weekdayNumber(b.weekday))) errors.weekday = 'Choose a day.';
    if (!KINDS.includes(b.kind)) errors.kind = 'Choose what this block is.';
    if (b.kind === 'room' && !b.roomId) errors.roomId = `Choose the ${word('room', words)}.`;
    if (!b.start || !b.end) {
        errors.times = 'Give a start and an end time.';
    } else {
        const refused = checkTimes(b.start, b.end);
        if (refused) errors.times = timeWords(refused);
    }
    if (everyFewWeeks(b)) errors.repeats = `Kvell no longer repeats a block every ${everyFewWeeks(b)} weeks. Choose Every week or On chosen dates.`;
    else if (!REPEATS.includes(repeat)) errors.repeats = 'Choose how it repeats.';
    else if (repeat === 'dates' && !datesOf(b).length) errors.dates = 'Choose at least one date.';
    else if (repeat === 'dates' && datesOf(b).some((d) => !isDate(d))) errors.dates = `"${datesOf(b).find((d) => !isDate(d))}" isn't a date.`;
    return errors;
}

/**
 * SETUP-110 (D153): the teachers who aren't returning for a new school year whose first day is `from`
 * (today or later), as one change: every usual block of theirs still on the schedule that day ends the
 * day before it (or is removed, if it would only start on or after it), so nothing before that day
 * changes, and they are inactive from it (R5): from a later day by `inactiveFrom`, from today by
 * Active. Nobody is ever deleted (ACCESS-3), and their covers are left as they are (the admin's call).
 * A teacher with nothing to change is left out of the change (`unchanged`); when nobody has anything,
 * nothing is sent.
 * Answers { ok: true, change, said, inactiveNow, changed, unchanged, covers, coversTo } or { ok: false,
 * why, unchanged }; `covers` is [{ teacherId, count }]: each one's covers from the first day to
 * `coversTo`, the month read for it (DATA-43: covers further ahead aren't read).
 */
export function planNotReturning(data, today, from, teacherIds) {
    const teachers = data?.teachers ?? [];
    const words = data?.words;
    const byId = (id) => teachers.find((t) => t.id === id);
    const ids = [...new Set(teacherIds ?? [])].filter((id) => activeOn(byId(id), today));
    if (!ids.length) return { ok: false, why: `Tick each ${word('teacher', words)} who isn't returning first.`, unchanged: [] };
    const on = isDate(from) && from > today ? from : today;
    const inactiveNow = on === today;
    const changes = [];
    const changed = [];
    const unchanged = [];
    for (const id of ids) {
        const t = byId(id);
        const ends = currentBlocks(data, id, on).map((b) => retireOf(b, on));
        // Already inactive from that day or before: nothing more to say about them.
        const stop = inactiveNow ? { active: false } : isDate(t.inactiveFrom) && t.inactiveFrom <= on ? null : { inactiveFrom: on };
        if (!ends.length && !stop) {
            unchanged.push(id);
            continue;
        }
        changes.push(...ends);
        if (stop) changes.push({ type: 'saveRecord', kind: 'teacher', record: { id, ...stop } });
        changed.push(id);
    }
    const coversTo = addDays(on, FIRST_DAY_COVERS);
    const covers = changed
        .map((id) => ({ teacherId: id, count: (data?.covers ?? []).filter((c) => c.teacherId === id && typeof c.date === 'string' && c.date >= on && c.date <= coversTo).length }))
        .filter((c) => c.count > 0);
    if (!changed.length) return { ok: false, why: `Nothing needed changing: ${andNames(unchanged.map((id) => nameOf(byId(id))))} ${unchanged.length === 1 ? 'is' : 'are'} already on no ${word('usualSchedule', words)} and inactive from ${monthDay(on)}.`, unchanged };
    const who = count(changed.length, 'teacher', words);
    const said = inactiveNow ? `Making ${who} inactive from today.` : `Saving ${who} not returning from ${monthDay(on)}.`;
    return { ok: true, change: { type: 'saveRecords', changes, how: 'notReturning', startDate: on, teacherIds: changed }, said, inactiveNow, changed, unchanged, covers, coversTo };
}

/** DATA-43: the days after a new school year's first day whose covers are read with it (as KvellController's FIRST_DAY_COVERS). */
export const FIRST_DAY_COVERS = 31;

/** ["a", "b", "c"] as "a, b and c". */
function andNames(list) {
    return list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : list[0] ?? '';
}

/** Taking a block off the schedule from today on: removed if it never applied yet, otherwise ended yesterday. */
function retireOf(b, today) {
    if (startedBefore(b, today)) return save({ id: b.id, effectiveUntil: addDays(today, -1) });
    return { type: 'removeRecord', kind: 'usualBlock', id: b.id };
}

/** Two blocks the same: what, where, when and how they repeat (R36). */
export function sameBlock(original, fields) {
    // By the dates it lands on, not as typed (repeatLanding): chosen dates in any order are the same.
    const repeat = (x) => repeatLanding(x);
    const day = (x) => (repeatOf(x) === 'dates' ? null : weekdayNumber(x.weekday));
    return original.kind === fields.kind && (original.roomId ?? null) === (fields.roomId ?? null) && day(original) === day(fields)
        && original.start === fields.start && original.end === fields.end && repeat(original) === repeat(fields);
}

function withUntil(record, until) {
    return until ? { ...record, effectiveUntil: until } : record;
}

function blockOf(data, id) {
    return (data?.usualBlocks ?? []).find((b) => b.id === id);
}

function weekdayNumber(value) {
    return typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
}

function isWeekday(n) {
    return Number.isInteger(n) && n >= 1 && n <= 7;
}

function nameOf(record) {
    return record?.name?.trim() || NO_NAME;
}
