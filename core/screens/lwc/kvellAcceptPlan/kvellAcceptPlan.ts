import { isOpenOn, activeOn, choosable, startsOn, planDay } from 'c/kvellRules';
import { isHeld } from 'c/coverageHeld';
import { NO_NAME, spoken } from 'c/kvellGrid';
import { word, aWord } from 'c/kvellWords';
import { requestReason } from 'c/kvellDates';
import { isDate, shortDate as dateShown, timeWords, addDays, checkTimes, checkKeptTimes, clock } from 'c/kvellDateTime';
import type { Records, Absence, AbsenceTimes, LeaveRequest, Problem, Teacher, Id, DateText, TimeText } from 'kvell/types';
import type { CenterWords } from 'c/kvellWords';

/** a stretch of one day: both blank, the whole day */
export type Times = { start?: TimeText | null, end?: TimeText | null };
/** a request's form as the admin has it: '' for a field not filled in */
export type RequestDraft = { teacherId: Id, reason: string, startDate: DateText, endDate: DateText, wholeDay: boolean, start: TimeText, end: TimeText };
/** a refusal in words; field null for one about no field */
export type Refusal = { field: string | null, text: string };

/**
 * Accepting a time-off request, worked out in plain TypeScript (no Salesforce imports), so the
 * Time off screen (kvellLeave) and the AI connector (salesforce/connect/tools.ts) plan it the same way: what
 * Accept, or Cancel the earlier request, will send, what it refuses and why in words, what it says
 * once done, and which dates must be loaded before it can be checked (LEAVE-10, LEAVE-11, LEAVE-22,
 * LEAVE-27, LEAVE-28, LEAVE-73). Nothing here sends, loads or changes anything.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */

export const MAX_DAYS = 60; // a request of more than 60 days is refused
// Whatever holds the records loads them from a week before a date to 31 days after it
// (kvellSalesforceApp's BEFORE and AFTER), so one load holds a request's days only up to its first day + 31.
export const HOLD_AFTER = 31;

// ---------- words ----------

/**
 * "Wed, Dec 9" (with the year when `today` is given and it isn't this year), or the value as it came
 * when it isn't a date ("No date" when there is none).
 */
export function shortDate(date: DateText | null | undefined, today?: DateText): string {
    return isDate(date) ? dateShown(date, today) : date || 'No date';
}

/** Times as said aloud ("9:00 AM to 11:00 AM"), "Whole day", or as stored when they can't be read. */
export function timesText(start: TimeText | null | undefined, end: TimeText | null | undefined): string {
    if (!start && !end) return 'Whole day';
    if (checkTimes(start, end) === 'notATime') return `${start || '?'} to ${end || '?'}`;
    return spoken(start, end);
}

/** The same inside a sentence: "whole day", or the times as they are. */
export function timesPhrase(start: TimeText | null | undefined, end: TimeText | null | undefined): string {
    return !start && !end ? 'whole day' : timesText(start, end);
}

export function datesText(startDate: DateText | null | undefined, endDate: DateText | null | undefined): string {
    if (!startDate) return endDate ? `First day not given, until ${shortDate(endDate)}` : 'No dates yet';
    return endDate && endDate !== startDate ? `${shortDate(startDate)} to ${shortDate(endDate)}` : shortDate(startDate);
}

const nameOf: (data: Records | null | undefined, id: Id | null | undefined) => string = (data, id) => (data?.teachers ?? []).find((t) => t.id === id)?.name?.trim() || NO_NAME;

// ---------- absences ----------

/** Two stretches of one day overlap; a whole day overlaps everything. */
export function overlaps(a: Times, b: Times): boolean {
    if ((!a.start && !a.end) || (!b.start && !b.end)) return true;
    // Past the whole-day check, both times are there for what Kvell saves (timeErrors refuses one alone,
    // as Salesforce's Times_Both_Or_Neither does). One alone can still come from the door on one computer
    // or Cloudflare or from before that rule: callers comparing absences read it as it counts first
    // (asCounted, R39). One whose time can't be read compares false. The checker can't see this, hence the casts.
    return (a.start as TimeText) < (b.end as TimeText) && (b.start as TimeText) < (a.end as TimeText);
}

/**
 * The stretches already held cover the whole of the one wanted, together if need be (1-3pm and
 * 3-5pm cover 1-5pm): a whole day only by a whole day.
 */
export function covers(held: readonly Times[], wanted: Times): boolean {
    if (held.some((h) => !h.start && !h.end)) return true;
    if (!wanted.start && !wanted.end) return false;
    // Past the whole-day checks both times are there, as in overlaps; one alone (see there) compares false, so it covers nothing.
    let reached = wanted.start as TimeText;
    for (const h of [...held].sort((a, b) => String(a.start).localeCompare(String(b.start)))) {
        if ((h.start as TimeText) <= reached && (h.end as TimeText) > reached) reached = h.end as TimeText;
    }
    return reached >= (wanted.end as TimeText);
}

/** One time and not the other (R39): an absence Kvell's own screens never save, counted as a shift. */
export function hasOneTime(absence: Pick<Absence, 'start' | 'end'>): boolean {
    return Boolean(absence.start) !== Boolean(absence.end);
}

/**
 * R39 (D174): how an absence with only one of its two times counts on its day, as the day's plan says it
 * (its `oneTimeAbsence` problem): the whole shift its time falls in, or, with no shift that way, to the
 * day's end ("24:00") or from its start ("00:00"). Null for any other absence, and for one the plan
 * counts for nothing or can't say: a time that can't be read (R11), a closed day, a teacher not on the
 * list, or the rules not ready.
 */
export function countedTimes(data: Records | null | undefined, a: Absence): AbsenceTimes | null {
    if (!data || !hasOneTime(a) || !isDate(a.date)) return null;
    let problem;
    try {
        problem = planDay(data, a.date as DateText).problems.find((p) => p.kind === 'oneTimeAbsence' && p['recordId'] === a.id);
    } catch {
        return null;
    }
    if (!problem) return null;
    return {
        start: problem['start'] as TimeText,
        end: problem['end'] as TimeText,
        oneTime: { given: problem['given'] === 'end' ? 'end' : 'start', shift: problem['shift'] === true, cover: problem['cover'] === true }
    };
}

/**
 * R39 (D174): an absence's times as they count, for comparing it: one with only one of its two times as
 * the whole shift that time falls in (countedTimes); any other as it is, and so is one the plan counts
 * for nothing.
 */
export function asCounted<A extends Absence>(data: Records | null | undefined, a: A): A {
    const counted = countedTimes(data, a);
    return counted ? { ...a, start: counted.start, end: counted.end } : a;
}

/**
 * R39 (D174): what Kvell says of an absence with only one of its two times, as it counts it: the whole
 * shift that time falls in (for a teacher with no usual block that day, their cover holding it), or, with
 * no shift that way, to the day's end or from its start. `subject`
 * names it ("This absence", "Their absence"), in the center's words. Without `times`, a shift's times are
 * left out, for a row that already shows them (Today's).
 */
export function oneTimeWords({ start, end, oneTime }: Pick<AbsenceTimes, 'start' | 'end'> & { oneTime: NonNullable<AbsenceTimes['oneTime']> }, subject: string, { times = true }: { times?: boolean } = {}): string {
    const startGiven = oneTime.given === 'start';
    // A teacher with no usual block that day is counted by their cover holding the time, not a shift.
    if (oneTime.shift) return `${subject} has only ${startGiven ? 'a start' : 'an end'} time, so Kvell counts ${oneTime.cover ? 'their cover' : 'their whole shift'}${times ? `, ${spoken(start, end)}` : ''}.`;
    return startGiven
        ? `${subject} has only a start time, ${clock(start)}, and no shift of theirs is then or after, so Kvell counts from then to the end of the day.`
        : `${subject} has only an end time, ${clock(end)}, and no shift of theirs is then or before, so Kvell counts from the start of the day until then.`;
}

/** R39: the same, from the rules' `oneTimeAbsence` problem, for the day it counts on. */
export function oneTimeAbsenceText(p: Problem, words: CenterWords, options?: { times?: boolean }): string {
    const counted: AbsenceTimes = { start: p['start'] as TimeText, end: p['end'] as TimeText, oneTime: { given: p['given'] === 'end' ? 'end' : 'start', shift: p['shift'] === true, cover: p['cover'] === true } };
    return oneTimeWords({ ...counted, oneTime: counted.oneTime as NonNullable<AbsenceTimes['oneTime']> }, `Their ${word('absence', words)}`, options);
}

/**
 * An absence held for that teacher on that day at an overlapping time (never `exceptId`, the one being
 * changed): LEAVE-16. One held with only one of its two times counts as its shift (R39), from `data`.
 */
export function alreadyAbsent(absences: readonly Absence[] | null | undefined, record: Times & { teacherId: Id | null, date: DateText | null }, exceptId: Id | null = null, data: Records | null = null): boolean {
    return (absences ?? []).some((a) => (exceptId == null || a.id !== exceptId) && a.teacherId === record.teacherId && a.date === record.date && overlaps(asCounted(data, a), record));
}

/**
 * A request with no status (missing or null) is none of them, so new.
 */
const DONE: readonly (string | null | undefined)[] = ['setAside', 'accepted', 'replaced', 'notApproved'];

/**
 * A request still to process: new, or with a status Kvell doesn't know (blank or odd values pass
 * through from the records, DATA-2). The home, the list of screens and the Time off screen's New
 * filter all count with this, so their numbers agree.
 */
export function isNew(request: Pick<LeaveRequest, 'status'> | null | undefined): boolean {
    return !DONE.includes(request?.status);
}

// ---------- a request's form ----------

/** Times refused in words, as Record absence and a request's form say them; none when they are fine. */
export function timeErrors(start: TimeText | null | undefined, end: TimeText | null | undefined): string[] {
    if (!start || !end) return ['Enter a start and an end time, or choose whole day.'];
    const refused = timeWords(checkKeptTimes(start, end));
    return refused ? [refused] : [];
}

/**
 * A request as its form starts: { teacherId, reason, startDate, endDate, wholeDay, start, end }, the
 * reason the closest of the center's own (LEAVE-71).
 */
export function draftOf(request: LeaveRequest | null | undefined, reasons: readonly string[]): RequestDraft | null {
    if (!request) return null;
    return {
        teacherId: request.teacherId ?? '',
        reason: requestReason(request, reasons).reason,
        startDate: request.startDate ?? '',
        endDate: request.endDate ?? '',
        wholeDay: !request.start && !request.end,
        start: request.start ?? '',
        end: request.end ?? ''
    };
}

/** The problems with a request's form, each { field, text } (field: the control it is about). */
export function checkDraft(draft: RequestDraft, { forAccept, words }: { forAccept: boolean, words: CenterWords }): Refusal[] {
    const d = draft;
    const errors: Refusal[] = [];
    const add = (field: string, text: string) => errors.push({ field, text });
    if (forAccept && !d.teacherId) add('teacherId', `Choose the ${word('teacher', words)} it is from.`);
    if (forAccept && !d.startDate) add('startDate', 'Enter the first day.');
    if (d.startDate && !isDate(d.startDate)) add('startDate', 'The first day is not a date.');
    if (d.endDate && !isDate(d.endDate)) add('endDate', 'The last day is not a date.');
    if (isDate(d.startDate) && isDate(d.endDate) && d.endDate < d.startDate) add('endDate', 'The last day is before the first day.');
    if (isDate(d.startDate) && isDate(d.endDate) && d.endDate > addDays(d.startDate, MAX_DAYS - 1)) {
        add('endDate', `That is more than ${MAX_DAYS} days. Check the dates.`);
    }
    if (!d.wholeDay) timeErrors(d.start, d.end).forEach((text) => add('times', text));
    return errors;
}

/**
 * The request record a form saves, with its status, marked checked (D85).
 * @param status null from Time off's own save, which then takes it out (requestCheck)
 */
export function draftRecord(id: Id | null, draft: RequestDraft, status: string | null) {
    const d = draft;
    return {
        id,
        teacherId: d.teacherId || null,
        reason: d.reason || null,
        startDate: d.startDate || null,
        endDate: d.endDate && d.endDate !== d.startDate ? d.endDate : null,
        start: d.wholeDay ? null : d.start,
        end: d.wholeDay ? null : d.end,
        status,
        checked: true
    };
}

// ---------- the plan ----------

/**
 * Days outside the records held can't be checked against absences already recorded: the records
 * from the first day to the last are needed (one load holds them when the last is at most 31 days
 * after the first), and Accept is refused in words until then.
 */
function unheldProblem(unheld: DateText[], startDate: DateText, last: DateText): { errors: string[], need: { date: DateText, to: DateText } | null } {
    if (!unheld.length) return { errors: [], need: null };
    const reach = addDays(startDate, HOLD_AFTER);
    if (last > reach) {
        return {
            errors: [
                `This is too many days to accept at once. Shorten it to ${shortDate(startDate)} to ${shortDate(reach)}, then add the rest as another request.`
            ],
            need: null
        };
    }
    const span = datesText(unheld[0], unheld.at(-1) === unheld[0] ? null : unheld.at(-1));
    return {
        errors: [`Still loading ${span}. Please try again in a moment.`],
        need: { date: startDate, to: last }
    };
}

/**
 * What Accept (or, with `cancel`, Cancel the earlier request) will do for a request.
 *
 * - `data`: the records held (docs/data.md): teachers, absences, center, words, and `range`, the dates held.
 * - `request`: the request as held ({ id, replacesId }); `replacesId` names the earlier request it changes.
 * - `draft`: its form as the admin has it (`draftOf(request, reasons)` when nothing was corrected).
 * - `options.cancel`: Cancel the earlier request (LEAVE-28); `options.requests`: where to find the
 *   earlier request (the screen's requests as it shows them; `data.requests` by default).
 *
 * Returns { id, cancel, errors, need, changes, earlier, record, lines, heading, yesLabel, done, saying, date }:
 * `errors` the refusals ({ field, text }, field null for one about the days as a whole; nothing is
 * to be sent while there are any); `need` the dates to load before it can be checked ({ date, to })
 * or null; `changes` the steps to send as one saveRecords change, in order; `earlier` the request it
 * replaces (a plan with one is shown first, with `heading`, `lines` and `yesLabel`, LEAVE-27); `done`
 * what to say once saved; `saying` what to say while it saves; `date` the first day recorded or null.
 */
export function acceptPlan(data: Records | null | undefined, request: LeaveRequest | null | undefined, draft: RequestDraft, { cancel = false, requests = data?.requests ?? [] }: { cancel?: boolean, requests?: readonly LeaveRequest[] } = {}) {
    const words = data?.words;
    const errors = cancel ? [] : checkDraft(draft, { forAccept: true, words });
    const id = request?.id ?? null;
    const record = draftRecord(id, draft, 'accepted');
    const held = (date: DateText) => isHeld(data?.range, date);
    const days: DateText[] = [];
    const partly: { date: DateText, held: Absence, counted: Absence }[] = [];
    const unheld: DateText[] = [];
    let need: { date: DateText, to: DateText } | null = null;
    let closed = 0;
    let already = 0;
    const earlierId = request?.replacesId;
    const earlier = earlierId ? requests.find((r) => r.id === earlierId) ?? null : null;
    // A general problem is about the request's days as a whole, not one field: it shows in the summary.
    const general = (text: string) => errors.push({ field: null, text });
    if (earlierId && !earlier) general("The earlier request can't be found. To accept this one on its own, choose It's a separate request.");
    const teacher = (data?.teachers ?? []).find((t) => t.id === record.teacherId);
    // R5: judged on the request's first day (one inactive from a later day can still be away before it, D153);
    // the days from that day on are skipped below and said.
    // checkDraft has refused an Accept with no first day, and there are no errors here.
    if (!cancel && !errors.length && teacher && !choosable(teacher, record.startDate as DateText)) {
        // DATA-68: someone who hasn't started by then is said so; their days from their first one can be recorded.
        const starts = startsOn(teacher, record.startDate);
        errors.push(starts
            ? { field: 'startDate', text: `${nameOf(data, record.teacherId)} starts ${shortDate(starts)}. Enter that day or a later one as the first day.` }
            : { field: 'teacherId', text: `${nameOf(data, record.teacherId)} is no longer an active ${word('teacher', words)}. Choose who it is from.` });
    }
    let removed: Absence[] = [];
    let inactiveDays = 0; // R5 (D153): days on or after the day the teacher is inactive from, never recorded
    if (!errors.length) {
        const last = record.endDate ?? record.startDate;
        let first = record.startDate;
        let end = last;
        // The earlier request's own absences are found by the request that recorded them; its days must be held to see them.
        if (earlier) {
            const from = earlier.startDate || earlier.endDate;
            const to = earlier.endDate || earlier.startDate;
            // isDate says both are dates before they are compared, which the checker can't see (it answers a plain
            // true or false, so it doesn't narrow).
            if (isDate(from) && isDate(to) && (to as DateText) >= (from as DateText) && (to as DateText) <= addDays(from as DateText, MAX_DAYS)) {
                for (let date = from as DateText; date <= (to as DateText); date = addDays(date, 1)) if (!held(date)) unheld.push(date);
                first = !first || (from as DateText) < first ? (from as DateText) : first;
                end = !end || (to as DateText) > end ? (to as DateText) : end;
            }
            const linked = (data?.absences ?? []).filter((a) => a.requestId === earlier.id);
            // A change keeps an earlier absence only on a day it still asks for, with the same times.
            // Read only for an Accept (the !cancel comes first), whose first day checkDraft has made sure of; last is that day or later.
            const same = (a: Absence) => !cancel && a.date >= (record.startDate as DateText) && a.date <= (last as DateText) && (a.start ?? null) === (record.start ?? null) && (a.end ?? null) === (record.end ?? null);
            removed = linked.filter((a) => !same(a)).sort((a, b) => String(a.date).localeCompare(String(b.date)));
        }
        const gone = new Set(removed.map((a) => a.id));
        const theirs = (data?.absences ?? []).filter((a) => a.teacherId === record.teacherId && !gone.has(a.id));
        // Only an Accept loops (a cancel starts at null), and checkDraft has made it give a first day, so a last one.
        for (let date = cancel ? null : record.startDate; date && date <= (last as DateText); date = addDays(date, 1)) {
            // R39: one held with only one of its two times clashes as the shift it counts as.
            const clashes = theirs.filter((a) => a.date === date && overlaps(asCounted(data, a), record));
            if (!isOpenOn(data?.center, date)) closed++; // R34, counted as closed first
            else if (teacher && !activeOn(teacher, date)) inactiveDays++;
            else if (!held(date)) unheld.push(date);
            else if (covers(clashes.map((a) => asCounted(data, a)), record)) already++;
            else if (clashes.length) partly.push({ date, held: clashes[0], counted: asCounted(data, clashes[0]) });
            else days.push(date);
        }
        // With no day unheld these go unused; a day unheld has set them (the request's own days, or the earlier one's).
        const outside = unheldProblem([...new Set(unheld)].sort(), first as DateText, end as DateText);
        outside.errors.forEach(general);
        need = outside.need;
        // Names the row it clashes with, as the absence records list it, where Change and Remove are (U9).
        for (const p of partly) {
            general(
                `${shortDate(p.date)}: ${nameOf(data, p.held.teacherId)} already has ${aWord('absence', words)} recorded (${timesPhrase(p.counted.start, p.counted.end)}${p.counted === p.held ? '' : ', as Kvell counts its one time'}). Please change that one, or the times here.`
            );
        }
        // Every open day already recorded (an Accept whose request alone failed, say): only the request is marked accepted.
        if (!cancel && !errors.length && !days.length && !already && !inactiveDays) general(`The ${word('center', words)} is closed on every one of these days.`);
    }
    // LEAVE-73 (D99): exactly the request's reason, as chosen (or none given), with no mapping.
    const reason = record.reason;
    const changes = [
        ...removed.map((a) => ({ type: 'removeRecord', kind: 'absence', id: a.id })),
        ...days.map((date) => ({ type: 'saveRecord', kind: 'absence', record: { teacherId: record.teacherId, date, start: record.start, end: record.end, reason, requestId: id } })),
        ...(earlier ? [{ type: 'saveRecord', kind: 'request', record: { id: earlier.id, status: 'replaced' } }] : []),
        { type: 'saveRecord', kind: 'request', record }
    ];
    const name = nameOf(data, record.teacherId);
    const count = `${days.length} ${days.length === 1 ? 'day' : 'days'}`;
    const skipped = [
        closed ? `${closed} closed ${closed === 1 ? 'day' : 'days'} skipped` : '',
        already ? `${already} ${already === 1 ? 'day' : 'days'} already recorded` : '',
        // Days are counted inactive only with a teacher.
        inactiveDays ? `${inactiveDays} ${inactiveDays === 1 ? 'day' : 'days'} from ${shortDate((teacher as Teacher).inactiveFrom)} skipped: ${name} is inactive from then` : ''
    ].filter(Boolean);
    // LEAVE-22, SHOW-790: the saved line says it was accepted and how many were recorded; this says only which days, and what was skipped.
    const recorded = days.length ? `Time off: ${datesText(days[0], days.at(-1))}` : `Nothing new to record for ${name}`;
    const removedDays = removed.map((a) => (a.start || a.end ? `${shortDate(a.date)} (${timesText(a.start, a.end)})` : shortDate(a.date))).join('; ');
    const removedCount = `${removed.length} ${removed.length === 1 ? 'day' : 'days'}`;
    let done = `${recorded}${skipped.length ? `; ${skipped.join(', ')}` : ''}.`;
    if (earlier && cancel) done = `Canceled ${name}'s earlier request.${removed.length ? ` Removed ${removedCount} (${removedDays}).` : ''}`;
    else if (earlier) done = `${done.slice(0, -1)}${removed.length ? `; removed ${removedCount} from the earlier request` : ''}.`;
    const lines = earlier
        ? [
              ...(days.length ? [`Add ${count}: ${datesText(days[0], days.at(-1))}${skipped.length ? ` (${skipped.join(', ')})` : ''}.`] : []),
              ...(removed.length ? [`Remove ${removedCount}: ${removedDays}.`] : [])
          ].map((text, i) => ({ key: String(i), text }))
        : [];
    return {
        id,
        cancel,
        errors,
        need,
        changes,
        earlier,
        record,
        lines,
        heading: cancel ? `Cancel ${name}'s earlier request?` : `Accept this change to ${name}'s request?`,
        yesLabel: cancel ? 'Yes, cancel it' : 'Accept',
        done,
        saying: days.length ? `Saving ${count} for ${name}…` : 'Saving…',
        date: days[0] ?? null
    };
}
