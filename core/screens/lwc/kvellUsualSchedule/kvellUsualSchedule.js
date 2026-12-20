// @ts-check
/** @import { Records, Id, DateText, TimeText, UsualBlock, Room, Teacher } from 'kvell/types' */
/** @import { CenterWords } from 'c/kvellWords' */
import { openWeekdays, REPEATS, repeatOf, datesOf, blocksMeet, repeatLanding, everyFewWeeks, activeOn, cycleWeeks } from 'c/kvellRules';
import { spoken, weekDays } from 'c/kvellGrid';
import { NO_NAME } from 'c/coveragePlaces';
import { monthDay, shortDate, timeWords, addDays, checkTimes, checkKeptTimes, toMinutes, isDate } from 'c/kvellDateTime';
import { word, Word, count } from 'c/kvellWords';
import { takeOut } from 'c/kvellMeetings';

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
 * - { action: 'copyFirstDay', teacherId }: the first shown weekday's blocks replacing every other's;
 * - { action: 'copyWeek', teacherId, week }: TEACH-69 (D197), week `week` of the center's cycle made every week's.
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
 * R45, TEACH-68 (D197): where the center's schedules repeat over several weeks, a weekly block may be in
 * certain weeks of the cycle only (`weeks`, a list or "1,3"; none is every week), checked against the
 * cycle and kept by every change to the block.
 *
 * A block that already applied before today is never edited (TEACH-9): it ends the day before today
 * and the change starts today as a new block, sent as one change with the new block first, so a
 * refusal leaves the old one standing.
 *
 * `realToday` (TEACH-58, D153): the center's today, when `today` is instead the first day of a new
 * school year being prepared; every rule above then reads that day as today, and the words name it
 * ("from Sep 1" rather than "from today on").
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ id?: Id | null, weekday?: number | string | null, kind?: string, roomId?: Id | null, start?: TimeText, end?: TimeText, repeats?: string, dates?: DateText[] | string, weeks?: (number | string)[] | string }} FormBlock
 *   a block form's fields as a screen sends them: the weekday as the form's text or a number, the dates a list or text separated by commas
 * @typedef {{ weekday: number | string, start: TimeText, end: TimeText }} Where where Move… or Copy… puts a block
 * @typedef {{ action: 'save', teacherId: Id, block: FormBlock } | { action: 'move' | 'copy', blockId: Id, to: Where } | { action: 'remove', blockId: Id } | { action: 'copyFirstDay', teacherId: Id } | { action: 'copyWeek', teacherId: Id, week: number }} Intent
 * @typedef {{ type: string, [field: string]: unknown }} Change a change for Kvell's door
 * @typedef {{ weekday?: string, kind?: string, roomId?: string, times?: string, repeats?: string, dates?: string, weeks?: string }} Errors each form field's refusal, in words
 * @typedef {{ id?: Id, teacherId?: Id, kind?: string, roomId?: Id | null, weekday?: number | string | null, start?: TimeText, end?: TimeText,
 *   effectiveFrom?: DateText, effectiveUntil?: DateText | null, repeats?: string, dates?: DateText[], weeks?: number[] }} Fields a block's fields, as saved or as they will stand
 * @typedef {{ ok: false, why: string, errors: Errors }} Refused
 * @typedef {{ ok: true, change: Change | null, said: string, done?: string, failed?: string, lands?: Fields }} Planned
 *   what to send (`change` null: nothing), with `done`, `failed` and `lands` for save, move and copy
 * @typedef {(Refused | Planned) & { source?: number, targets?: number[] }} Plan planChange's answer; copyFirstDay's also names its weekdays
 * @typedef {{ type: 'saveRecords', changes: Change[], how: 'notReturning', startDate: DateText, teacherIds: Id[] }} NotReturningChange
 * @typedef {{ ok: true, change: NotReturningChange, said: string, inactiveNow: boolean, changed: Id[], unchanged: Id[], covers: { teacherId: Id, count: number }[], coversTo: DateText }
 *   | { ok: false, why: string, unchanged: Id[] }} NotReturning planNotReturning's answer
 * @param {Records | null | undefined} data
 * @param {DateText} today
 * @param {Intent} intent
 * @param {DateText} [realToday]
 * @returns {Plan}
 */
export function planChange(data, today, intent, realToday = today) {
    // TEACH-58: while a new school year is prepared, `today` is its first day and the words say so.
    const when = onWords(today, realToday);
    switch (intent.action) {
        case 'save':
            return planSave(data, today, intent.teacherId, intent.block, when);
        case 'move':
        case 'copy':
            // Both screens end a drag when a reload drops its block (TEACH-40, TEACH-44). Teachers draws Move…,
            // Copy… and Remove in the block's own row: its Move…/Copy… form closes on such a reload, or, while its
            // own change waits (when its button sends nothing), isn't drawn and closes on that change's answer.
            // A teacher's week closes its Move…/Copy… menu then. So one is there (the casts, here and below).
            return planMove(data, today, /** @type {UsualBlock} */ (blockOf(data, intent.blockId)), intent.to, intent.action === 'copy', when);
        case 'remove':
            return planRemove(today, /** @type {UsualBlock} */ (blockOf(data, intent.blockId)), when);
        case 'copyFirstDay':
            return planCopyFirstDay(data, today, intent.teacherId, when);
        case 'copyWeek':
            return planCopyWeek(data, today, intent.teacherId, intent.week, when);
        default:
            // Every action Kvell's screens send is above; any other is said by name (the cast).
            throw new Error(`Unknown usual-schedule action: ${/** @type {{ action: string }} */ (intent).action}`);
    }
}

const DAY_NAMES = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const KINDS = ['room', 'break', 'planning', 'onShift', 'available'];
// A break or planning time lies over a room or on-shift block (the spec's slices of a day); two of the same layer clash.
// Availability (R37) is a layer of its own: it clashes with no assignment, only with other availability.
const AWAY = ['break', 'planning'];
/** @type {(kind: string) => string} */
const layerOf = (kind) => (AWAY.includes(kind) ? 'away' : kind === 'available' ? 'available' : 'work');
/** @type {Planned} */
const NOTHING = Object.freeze({ ok: true, change: null, said: 'Nothing changed.' });
// What a block's repeat is cleared to when it goes back to every week.
const WEEKLY = Object.freeze({ repeats: 'weekly', dates: [] });

/** @type {(record: Fields) => Change} */
const save = (record) => ({ type: 'saveRecord', kind: 'usualBlock', record });

/**
 * TEACH-58: "from today on", or "from Sep 1" while a new school year is prepared.
 * @param {DateText | null | undefined} on
 * @param {DateText | null | undefined} [realToday]
 */
export function onWords(on, realToday = on) {
    return !on || on === realToday ? 'from today on' : `from ${monthDay(on)}`;
}

/**
 * A block's chosen dates, each once, in order.
 * @type {(b: UsualBlock | FormBlock) => DateText[]}
 */
const chosenDates = (b) => [...new Set(datesOf(b))].sort();

/**
 * R45: a block's weeks of the cycle, as numbers, each once, in order; an entry that isn't a whole number
 * is kept as typed, so the check refuses it. None is every week.
 * @param {{ weeks?: readonly (number | string)[] | string | null }} b
 * @returns {(number | string)[]}
 */
export function weeksOf(b) {
    const list = Array.isArray(b.weeks) ? b.weeks : typeof b.weeks === 'string' ? b.weeks.split(/[\s,;]+/).filter(Boolean) : [];
    const read = list.map((w) => (typeof w === 'string' && /^\d+$/.test(w.trim()) ? Number(w.trim()) : w));
    return [...new Set(read)].sort((x, y) => (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))));
}

/**
 * TEACH-68: a block's weeks in words, for its row: '' when it is in every week (or the center repeats
 * every week), else "Weeks 1 and 3" or "Week 2".
 * @param {UsualBlock} b
 * @param {Records | null | undefined} data
 */
export function weekWords(b, data) {
    const weeks = weeksOf(b);
    if (cycleWeeks(data?.center) <= 1 || repeatOf(b) !== 'weekly' || !weeks.length) return '';
    return weeks.length === 1 ? `Week ${weeks[0]}` : `Weeks ${weeks.slice(0, -1).join(', ')} and ${weeks[weeks.length - 1]}`;
}

/**
 * R36, TEACH-56: what a block's repeat writes. Nothing for every week, so a weekly block is saved as
 * before; chosen dates' repeat and dates; any other repeat as it is (blockErrors refuses it first).
 * R45: a weekly block in certain weeks writes them.
 * @param {UsualBlock | FormBlock} b
 * @returns {Fields}
 */
function repeatFields(b) {
    const repeat = repeatOf(b);
    // Checked whole numbers (blockErrors) by the time a change is planned (the cast).
    if (repeat === 'weekly') return weeksOf(b).length ? { weeks: /** @type {number[]} */ (weeksOf(b)) } : {};
    if (repeat === 'dates') return { repeats: 'dates', dates: chosenDates(b) };
    return { repeats: repeat };
}

/**
 * TEACH-56: how a block repeats, in words, for its row: '' every week, or "On Tue, Sep 8 and Tue, Sep 22".
 * Dates already past are left out of the list. TEACH-62 (D163): a block once set to every 2, 3 or 4
 * weeks says what is wrong and what to do (OLD_REPEAT_WORDS); any other repeat Kvell doesn't know, as written.
 * @param {UsualBlock} b
 * @param {DateText | null | undefined} today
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

/**
 * Blocks still on the schedule today or later (the rest are history and stay as they were); everyone's with `anyone`.
 * @param {Records | null | undefined} data
 * @param {Id | null | undefined} teacherId
 * @param {DateText} today
 * @param {boolean} [anyone]
 * @returns {UsualBlock[]}
 */
export function currentBlocks(data, teacherId, today, anyone = false) {
    return (data?.usualBlocks ?? []).filter((b) => (anyone || b.teacherId === teacherId) && (!b.effectiveUntil || b.effectiveUntil >= today));
}

/**
 * True when a block already applied before today, so changing it must not rewrite those days (TEACH-9).
 * @param {{ effectiveFrom?: DateText | null }} block
 * @param {DateText} today
 */
export function startedBefore(block, today) {
    return !block.effectiveFrom || block.effectiveFrom < today;
}

/**
 * TEACH-62 (D163): a block once set to repeat every 2, 3 or 4 weeks, which Kvell no longer does, in plain
 * words: what it is, that it counts on no day, and what to do. Never turned into every week by Kvell.
 * @param {UsualBlock} b
 */
export function oldRepeatWords(b) {
    return `Every ${everyFewWeeks(b)} weeks, which Kvell no longer does, so it isn't counted. Change it to every week or chosen dates.`;
}

/**
 * A block that can be moved or copied: still on the schedule today or later, a kind Kvell knows, on a
 * weekday (every week, a repeat Kvell knows; not on chosen dates), with times it can read.
 * @param {UsualBlock} b
 * @param {DateText} today
 */
export function canMove(b, today) {
    return (!b.effectiveUntil || b.effectiveUntil >= today) && KINDS.includes(b.kind) && isWeekday(weekdayNumber(b.weekday)) && !checkTimes(b.start, b.end)
        && REPEATS.includes(repeatOf(b)) && repeatOf(b) !== 'dates';
}

/**
 * What a block is, in the center's words: its room's name, or its kind.
 * @param {{ kind?: string, roomId?: Id | null }} b
 * @param {Records | null | undefined} data
 */
export function blockWhat(b, data) {
    if (b.kind !== 'room') return kindLabel(b.kind, data?.words);
    return b.roomId ? nameOf((data?.rooms ?? []).find((r) => r.id === b.roomId)) : `No ${word('room', data?.words)} chosen`;
}

/**
 * @param {string | null | undefined} kind
 * @param {CenterWords | undefined} words
 */
export function kindLabel(kind, words) {
    if (kind === 'onShift') return 'On shift';
    if (kind === 'available') return 'Available';
    // includes compares by value, so a missing kind is simply not one of them (the casts).
    if (KINDS.includes(/** @type {string} */ (kind))) return Word(/** @type {string} */ (kind), words);
    return kind ? String(kind) : 'No kind';
}

/**
 * Move… or Copy…'s form (TEACH-43, TEACH-44): named by the block, Save named by what it does, and
 * the days the center is open (with the block's own day, should the center no longer open then).
 * @param {{ kind?: string, roomId?: Id | null, weekday?: number | string | null, mode?: string }} block
 * @param {Records | null | undefined} data
 * @param {readonly number[]} open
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

/**
 * TEACH-8, TEACH-9: a block form's save.
 * @param {Records | null | undefined} data
 * @param {DateText} today
 * @param {Id} teacherId
 * @param {FormBlock} b
 * @param {string} [when]
 * @returns {Plan}
 */
function planSave(data, today, teacherId, b, when = 'from today on') {
    const errors = blockErrors(b, data?.words, data?.center);
    if (Object.keys(errors).length) return refusal(errors);
    const onDates = repeatOf(b) === 'dates';
    // R36: a block on chosen dates has no weekday.
    const fields = { kind: b.kind, roomId: b.kind === 'room' ? b.roomId : null, weekday: onDates ? null : Number(b.weekday), start: b.start, end: b.end, ...repeatFields(b) };
    const original = b.id ? blockOf(data, b.id) : null;
    if (!original) {
        // Not on chosen dates, so the weekday is a number (just above; the cast).
        const said = onDates ? 'Adding it on the dates chosen.' : `Adding to ${DAY_NAMES[/** @type {number} */ (fields.weekday)]}.`;
        return sending(save({ teacherId, ...fields, effectiveFrom: today }), said, said, "The new block wasn't added", fields);
    }
    if (sameBlock(original, fields)) return NOTHING;
    const failed = "Your change to the block wasn't saved";
    // A block that repeated other than weekly, or in certain weeks, has what it no longer needs cleared.
    const cleared = { ...(repeatOf(original) === 'weekly' ? {} : WEEKLY), ...(weeksOf(original).length && !fields.weeks ? { weeks: [] } : {}) };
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
 * @param {Records | null | undefined} data
 * @param {DateText} today
 * @param {UsualBlock} b
 * @param {Where} to
 * @param {boolean} copy
 * @param {string} [onToday]
 * @returns {Plan}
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

/**
 * TEACH-9: taken off the schedule from today on: removed if it never applied yet, otherwise ended yesterday.
 * @param {DateText} today
 * @param {UsualBlock} b
 * @param {string} [when]
 * @returns {Plan}
 */
function planRemove(today, b, when = 'from today on') {
    const said = startedBefore(b, today) ? `Removing it ${when}.` : 'Removing it.';
    return { ok: true, change: retireOf(b, today), said };
}

/**
 * The first shown weekday's blocks replace every other shown weekday's, from today on, in one save:
 * every copy first, then the old blocks taken off, so a refusal part way never leaves a day emptied.
 * Refused, with nothing sent, when the first day has no block, one Salesforce would refuse, or one
 * in a room the coverage rules skip (which would spread that problem to every other day).
 * @param {Records | null | undefined} data
 * @param {DateText} today
 * @param {Id} teacherId
 * @param {string} [when]
 * @returns {Plan}
 */
function planCopyFirstDay(data, today, teacherId, when = 'from today on') {
    const words = data?.words;
    const roomsById = new Map((data?.rooms ?? []).map((r) => [r.id, r]));
    const shown = weekDays(data?.center);
    const source = shown[0];
    const targets = shown.slice(1);
    const mine = currentBlocks(data, teacherId, today);
    const from = mine.filter((b) => repeatOf(b) !== 'dates' && weekdayNumber(b.weekday) === source);
    const broken = from.map((b) => Object.values(blockErrors(b, words, data?.center))[0]).find(Boolean);
    // A Map answers false for a missing room id, and gives a room for one it has (the casts, here and below).
    const skipped = from.find((b) => b.kind === 'room' && (!roomsById.has(/** @type {Id} */ (b.roomId)) || /** @type {Room} */ (roomsById.get(/** @type {Id} */ (b.roomId))).active === false));
    let why = '';
    if (!from.length) why = `Add a block to ${DAY_NAMES[source]} first.`;
    else if (broken) why = `${DAY_NAMES[source]} has a block that needs fixing first: ${broken}`;
    else if (skipped) why = roomsById.has(/** @type {Id} */ (skipped.roomId))
        ? `${nameOf(roomsById.get(/** @type {Id} */ (skipped.roomId)))} is inactive. Please change ${DAY_NAMES[source]}'s block first.`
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

/**
 * TEACH-69 (D197): "Copy week 2 to the other weeks": every week of the center's cycle becomes what week
 * `week` is, from today on, in one save. A block in that week and others (not every week) becomes every
 * week; a block only in other weeks is taken off; a block every week, or on chosen dates, is left as it is.
 * By TEACH-9, a block already in use ends the day before today and a new one starts today. Refused, with
 * nothing sent, when the center repeats every week or the week isn't one of its cycle; "Nothing changed."
 * when every block is already every week's.
 * @param {Records | null | undefined} data
 * @param {DateText} today
 * @param {Id} teacherId
 * @param {number} week
 * @param {string} [when]
 * @returns {Plan}
 */
function planCopyWeek(data, today, teacherId, week, when = 'from today on') {
    const cycle = cycleWeeks(data?.center);
    if (cycle <= 1 || !(Number.isInteger(week) && week >= 1 && week <= cycle)) return { ok: false, why: 'Choose a week of the cycle first.', errors: {} };
    // A block naming every week of the cycle is already every week's.
    const everyWeek = (/** @type {UsualBlock} */ b) => Array.from({ length: cycle }, (_, i) => i + 1).every((w) => weeksOf(b).includes(w));
    const some = currentBlocks(data, teacherId, today).filter((b) => repeatOf(b) === 'weekly' && weeksOf(b).length && !everyWeek(b));
    if (!some.length) return NOTHING;
    const created = [];
    const changed = [];
    for (const b of some) {
        if (!weeksOf(b).includes(week)) {
            changed.push(retireOf(b, today));
        } else if (startedBefore(b, today)) {
            const kept = { teacherId: b.teacherId, kind: b.kind, roomId: b.kind === 'room' ? b.roomId : null, weekday: b.weekday, start: b.start, end: b.end };
            created.push(save(withUntil({ ...kept, weeks: [], effectiveFrom: today }, b.effectiveUntil)));
            changed.push(retireOf(b, today));
        } else {
            changed.push(save({ id: b.id, weeks: [] }));
        }
    }
    return { ok: true, change: { type: 'saveRecords', changes: [...created, ...changed] }, said: `Copying week ${week} to the other weeks ${when}.` };
}

// ---------- the pieces ----------

/**
 * @param {Change} change
 * @param {string} said
 * @param {string} done
 * @param {string} failed
 * @param {Fields} lands
 * @returns {Planned}
 */
function sending(change, said, done, failed, lands) {
    return { ok: true, change, said, done, failed, lands };
}

/**
 * @param {Errors} errors
 * @returns {Refused}
 */
function refusal(errors) {
    return { ok: false, why: Object.values(errors)[0], errors };
}

/**
 * TEACH-41: why block `b` can't go to `to`, with the form field it belongs to; null when it can.
 * @param {Records | null | undefined} data
 * @param {UsualBlock} b
 * @param {Where} to
 * @param {boolean} copy
 * @param {DateText} today
 * @returns {{ field: string, text: string } | null}
 */
function moveRefusal(data, b, to, copy, today) {
    const words = data?.words;
    const errors = blockErrors({ ...b, weekday: to.weekday, start: to.start, end: to.end }, words, data?.center);
    if (errors.weekday) return { field: 'weekday', text: errors.weekday };
    if (errors.times) return { field: 'times', text: errors.times };
    const day = Number(to.weekday);
    if (!openWeekdays(data?.center).includes(day)) return { field: 'weekday', text: `The ${word('center', words)} is closed on ${DAY_NAMES[day]}.` };
    const start = toMinutes(to.start);
    const end = toMinutes(to.end);
    const { openTime, closeTime } = data?.center ?? {};
    // checkTimes has just read both as times (the casts).
    if (!checkTimes(openTime, closeTime) && (start < toMinutes(/** @type {TimeText} */ (openTime)) || end > toMinutes(/** @type {TimeText} */ (closeTime)))) {
        return { field: 'times', text: `That's outside the ${word('center', words)}'s hours, ${spoken(openTime, closeTime)}.` };
    }
    // Another of the same layer at those times on a date both fall on (R36: a block on chosen dates only clashes on the dates it shares).
    const moved = { ...b, weekday: day, effectiveFrom: b.effectiveFrom && b.effectiveFrom > today ? b.effectiveFrom : today };
    const clash = currentBlocks(data, b.teacherId, today)
        .filter((o) => (copy || o.id !== b.id) && !checkTimes(o.start, o.end) && layerOf(o.kind) === layerOf(b.kind))
        .filter((o) => toMinutes(o.start) < end && start < toMinutes(o.end) && blocksMeet(o, moved, data?.center))
        .sort((x, y) => x.start.localeCompare(y.start))[0];
    if (clash) return { field: 'times', text: `That overlaps ${blockWhat(clash, data)}, ${spoken(clash.start, clash.end)}, on ${DAY_NAMES[day]}.` };
    return null;
}

/**
 * TEACH-8: a block's fields refused in words (R11, and a room only and always for kind "room").
 * TEACH-56: how it repeats, under `repeats`: every week or on chosen dates (TEACH-62: a block once every
 * 2, 3 or 4 weeks is asked to choose one), and at least one chosen date, each a real date; a block on
 * chosen dates needs no day.
 * R45, TEACH-68: in a center whose schedules repeat over several weeks, a weekly block's weeks, under
 * `weeks`: at least one, each a week of the cycle.
 * @param {UsualBlock | FormBlock} b
 * @param {CenterWords | undefined} words
 * @param {import('kvell/types').Center | null | undefined} [center]
 * @returns {Errors}
 */
function blockErrors(b, words, center) {
    /** @type {Errors} */
    const errors = {};
    const repeat = repeatOf(b);
    if (repeat !== 'dates' && !isWeekday(weekdayNumber(b.weekday))) errors.weekday = 'Choose a day.';
    // includes compares by value, so a missing kind is simply not one of them (the cast).
    if (!KINDS.includes(/** @type {string} */ (b.kind))) errors.kind = 'Choose what this block is.';
    if (b.kind === 'room' && !b.roomId) errors.roomId = `Choose the ${word('room', words)}.`;
    if (!b.start || !b.end) {
        errors.times = 'Give a start and an end time.';
    } else {
        const refused = checkKeptTimes(b.start, b.end);
        // timeWords has words for every refusal checkTimes gives (the cast).
        if (refused) errors.times = /** @type {string} */ (timeWords(refused));
    }
    if (everyFewWeeks(b)) errors.repeats = `Kvell no longer repeats a block every ${everyFewWeeks(b)} weeks. Choose Every week or On chosen dates.`;
    else if (!REPEATS.includes(repeat)) errors.repeats = 'Choose how it repeats.';
    else if (repeat === 'dates' && !datesOf(b).length) errors.dates = 'Choose at least one date.';
    else if (repeat === 'dates' && datesOf(b).some((d) => !isDate(d))) errors.dates = `"${datesOf(b).find((d) => !isDate(d))}" isn't a date.`;
    const cycle = cycleWeeks(center);
    if (repeat === 'weekly' && cycle > 1) {
        const weeks = weeksOf(b);
        if (weeks.includes('none')) errors.weeks = 'Tick at least one week.';
        else if (weeks.some((w) => !(Number.isInteger(w) && /** @type {number} */ (w) >= 1 && /** @type {number} */ (w) <= cycle))) errors.weeks = `Weeks go from 1 to ${cycle}.`;
    }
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
 * @param {Records | null | undefined} data
 * @param {DateText} today
 * @param {DateText | ''} from
 * @param {readonly Id[] | null | undefined} teacherIds
 * @returns {NotReturning}
 */
export function planNotReturning(data, today, from, teacherIds) {
    const teachers = data?.teachers ?? [];
    const words = data?.words;
    const byId = (/** @type {Id} */ id) => teachers.find((t) => t.id === id);
    const ids = [...new Set(teacherIds ?? [])].filter((id) => activeOn(byId(id), today));
    if (!ids.length) return { ok: false, why: `Tick each ${word('teacher', words)} who isn't returning first.`, unchanged: [] };
    const on = isDate(from) && from > today ? from : today;
    const inactiveNow = on === today;
    const changes = [];
    const changed = [];
    const unchanged = [];
    for (const id of ids) {
        // Only a teacher there passes activeOn above (a missing one is not active; the cast).
        const t = /** @type {Teacher} */ (byId(id));
        const ends = currentBlocks(data, id, on).map((b) => retireOf(b, on));
        // R44: their meetings from that day on end with their usual week, the days before kept (TEACH-9).
        for (const m of data?.meetings ?? []) {
            const ahead = m.repeats !== 'dates' || (m.dates ?? []).some((d) => d >= on);
            if (m.teacherId === id && (!m.effectiveUntil || m.effectiveUntil >= on) && ahead) ends.push(takeOut(m, on));
        }
        // Already inactive from that day or before: nothing more to say about them.
        // isDate checked it is a date (it answers a plain true or false, so it doesn't narrow; the cast).
        const stop = inactiveNow ? { active: false } : isDate(t.inactiveFrom) && /** @type {DateText} */ (t.inactiveFrom) <= on ? null : { inactiveFrom: on };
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

/**
 * ["a", "b", "c"] as "a, b and c".
 * @param {readonly string[]} list
 */
function andNames(list) {
    return list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : list[0] ?? '';
}

/**
 * Taking a block off the schedule from today on: removed if it never applied yet, otherwise ended yesterday.
 * @param {UsualBlock} b
 * @param {DateText} today
 * @returns {Change}
 */
function retireOf(b, today) {
    if (startedBefore(b, today)) return save({ id: b.id, effectiveUntil: addDays(today, -1) });
    return { type: 'removeRecord', kind: 'usualBlock', id: b.id };
}

/**
 * Two blocks the same: what, where, when and how they repeat (R36).
 * @param {UsualBlock} original
 * @param {Fields} fields
 */
export function sameBlock(original, fields) {
    // By the dates it lands on, not as typed (repeatLanding): chosen dates in any order are the same.
    const repeat = (/** @type {UsualBlock | Fields} */ x) => repeatLanding(x);
    const day = (/** @type {UsualBlock | Fields} */ x) => (repeatOf(x) === 'dates' ? null : weekdayNumber(x.weekday));
    return original.kind === fields.kind && (original.roomId ?? null) === (fields.roomId ?? null) && day(original) === day(fields)
        && original.start === fields.start && original.end === fields.end && repeat(original) === repeat(fields);
}

/**
 * @param {Fields} record
 * @param {DateText | null | undefined} until
 * @returns {Fields}
 */
function withUntil(record, until) {
    return until ? { ...record, effectiveUntil: until } : record;
}

/**
 * @param {Records | null | undefined} data
 * @param {Id} id
 */
function blockOf(data, id) {
    return (data?.usualBlocks ?? []).find((b) => b.id === id);
}

/** @param {unknown} value */
function weekdayNumber(value) {
    return typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
}

/** @param {unknown} n */
function isWeekday(n) {
    // Number.isInteger answered true, so it is a number (the casts).
    return Number.isInteger(n) && /** @type {number} */ (n) >= 1 && /** @type {number} */ (n) <= 7;
}

/** @param {{ name?: string } | undefined} record */
function nameOf(record) {
    return record?.name?.trim() || NO_NAME;
}
