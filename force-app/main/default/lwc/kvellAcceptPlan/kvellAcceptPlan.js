import { addDays, checkTimes, isOpenOn } from 'c/coverageRules';
import { isHeld } from 'c/coverageHeld';
import { NO_NAME, spoken } from 'c/kvellGrid';
import { word } from 'c/kvellWords';
import { requestReason } from 'c/kvellDates';
import { isDate, shortDate as dateShown, timeWords } from 'c/kvellDateTime';

/**
 * Accepting a time-off request, worked out in plain JavaScript (no Salesforce imports), so the
 * Time off screen (kvellLeave) and the AI connector (connect/tools.js) plan it the same way: what
 * Accept, or Cancel the earlier request, will send, what it refuses and why in words, what it says
 * once done, and which dates must be loaded before it can be checked (LEAVE-10, LEAVE-11, LEAVE-22,
 * LEAVE-27, LEAVE-28, LEAVE-73). Nothing here sends, loads or changes anything.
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
export function shortDate(date, today) {
    return isDate(date) ? dateShown(date, today) : date || 'No date';
}

/** Times as said aloud ("9:00 AM to 11:00 AM"), "Whole day", or as stored when they can't be read. */
export function timesText(start, end) {
    if (!start && !end) return 'Whole day';
    if (checkTimes(start, end) === 'notATime') return `${start || '?'} to ${end || '?'}`;
    return spoken(start, end);
}

/** The same inside a sentence: "whole day", or the times as they are. */
export function timesPhrase(start, end) {
    return !start && !end ? 'whole day' : timesText(start, end);
}

export function datesText(startDate, endDate) {
    if (!startDate) return endDate ? `First day not given, until ${shortDate(endDate)}` : 'No dates yet';
    return endDate && endDate !== startDate ? `${shortDate(startDate)} to ${shortDate(endDate)}` : shortDate(startDate);
}

const nameOf = (data, id) => (data?.teachers ?? []).find((t) => t.id === id)?.name?.trim() || NO_NAME;

// ---------- absences ----------

/** Two stretches of one day overlap; a whole day overlaps everything. */
export function overlaps(a, b) {
    if ((!a.start && !a.end) || (!b.start && !b.end)) return true;
    return a.start < b.end && b.start < a.end;
}

/**
 * The stretches already held cover the whole of the one wanted, together if need be (1-3pm and
 * 3-5pm cover 1-5pm): a whole day only by a whole day.
 */
export function covers(held, wanted) {
    if (held.some((h) => !h.start && !h.end)) return true;
    if (!wanted.start && !wanted.end) return false;
    let reached = wanted.start;
    for (const h of [...held].sort((a, b) => String(a.start).localeCompare(String(b.start)))) {
        if (h.start <= reached && h.end > reached) reached = h.end;
    }
    return reached >= wanted.end;
}

/** An absence held for that teacher on that day at an overlapping time (never `exceptId`, the one being changed): LEAVE-16. */
export function alreadyAbsent(absences, record, exceptId = null) {
    return (absences ?? []).some((a) => (exceptId == null || a.id !== exceptId) && a.teacherId === record.teacherId && a.date === record.date && overlaps(a, record));
}

// Is this date inside the records held: coverageHeld's one answer (LEAVE-22), handed on for the Time off screen.
export { isHeld };

const DONE = ['setAside', 'accepted', 'replaced'];

/**
 * A request still to process: new, or with a status Kvell doesn't know (blank or odd values pass
 * through from the records, DATA-2). The home, the list of screens and the Time off screen's New
 * filter all count with this, so their numbers agree.
 */
export function isNew(request) {
    return !DONE.includes(request?.status);
}

// ---------- a request's form ----------

/** Times refused in words, as Record absence and a request's form say them; none when they are fine. */
export function timeErrors(start, end) {
    if (!start || !end) return ['Enter a start and an end time, or choose whole day.'];
    const refused = timeWords(checkTimes(start, end));
    return refused ? [refused] : [];
}

/**
 * A request as its form starts: { teacherId, reason, startDate, endDate, wholeDay, start, end }, the
 * reason the closest of the center's own (LEAVE-71).
 */
export function draftOf(request, reasons) {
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
export function checkDraft(draft, { forAccept, words }) {
    const d = draft;
    const errors = [];
    const add = (field, text) => errors.push({ field, text });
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

/** The request record a form saves, with its status, marked checked (D85). */
export function draftRecord(id, draft, status) {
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
function unheldProblem(unheld, startDate, last, words) {
    if (!unheld.length) return { errors: [], need: null };
    const absence = word('absence', words);
    const reach = addDays(startDate, HOLD_AFTER);
    if (last > reach) {
        return {
            errors: [
                `Kvell can't hold all of these days at once to check them against the ${absence} records (it can hold ${shortDate(startDate)} to ${shortDate(reach)}). Shorten this request to those dates and accept it, then add the rest as a request of its own.`
            ],
            need: null
        };
    }
    const span = datesText(unheld[0], unheld.at(-1) === unheld[0] ? null : unheld.at(-1));
    return {
        errors: [`Kvell is loading the ${absence} records for ${span} to check them against what is already recorded. Press Accept again in a moment.`],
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
export function acceptPlan(data, request, draft, { cancel = false, requests = data?.requests ?? [] } = {}) {
    const words = data?.words;
    const errors = cancel ? [] : checkDraft(draft, { forAccept: true, words });
    const id = request?.id ?? null;
    const record = draftRecord(id, draft, 'accepted');
    const absence = word('absence', words);
    const held = (date) => isHeld(data?.range, date);
    const days = [];
    const partly = [];
    const unheld = [];
    let need = null;
    let closed = 0;
    let already = 0;
    const earlierId = request?.replacesId;
    const earlier = earlierId ? requests.find((r) => r.id === earlierId) ?? null : null;
    // A general problem is about the request's days as a whole, not one field: it shows in the summary.
    const general = (text) => errors.push({ field: null, text });
    if (earlierId && !earlier) general("Kvell can't find the earlier request this changes in the records held. Choose It's a separate request to accept this one on its own.");
    const teacher = (data?.teachers ?? []).find((t) => t.id === record.teacherId);
    if (!cancel && !errors.length && teacher?.active === false) {
        errors.push({ field: 'teacherId', text: `${nameOf(data, record.teacherId)} is no longer an active ${word('teacher', words)}. Choose who it is from.` });
    }
    let removed = [];
    if (!errors.length) {
        const last = record.endDate ?? record.startDate;
        let first = record.startDate;
        let end = last;
        // The earlier request's own absences are found by the request that recorded them; its days must be held to see them.
        if (earlier) {
            const from = earlier.startDate || earlier.endDate;
            const to = earlier.endDate || earlier.startDate;
            if (isDate(from) && isDate(to) && to >= from && to <= addDays(from, MAX_DAYS)) {
                for (let date = from; date <= to; date = addDays(date, 1)) if (!held(date)) unheld.push(date);
                first = !first || from < first ? from : first;
                end = !end || to > end ? to : end;
            }
            const linked = (data?.absences ?? []).filter((a) => a.requestId === earlier.id);
            // A change keeps an earlier absence only on a day it still asks for, with the same times.
            const same = (a) => !cancel && a.date >= record.startDate && a.date <= last && (a.start ?? null) === (record.start ?? null) && (a.end ?? null) === (record.end ?? null);
            removed = linked.filter((a) => !same(a)).sort((a, b) => String(a.date).localeCompare(String(b.date)));
        }
        const gone = new Set(removed.map((a) => a.id));
        const theirs = (data?.absences ?? []).filter((a) => a.teacherId === record.teacherId && !gone.has(a.id));
        for (let date = cancel ? null : record.startDate; date && date <= last; date = addDays(date, 1)) {
            const clashes = theirs.filter((a) => a.date === date && overlaps(a, record));
            if (!isOpenOn(data?.center, date)) closed++; // R34
            else if (!held(date)) unheld.push(date);
            else if (covers(clashes, record)) already++;
            else if (clashes.length) partly.push({ date, held: clashes[0] });
            else days.push(date);
        }
        const outside = unheldProblem([...new Set(unheld)].sort(), first, end, words);
        outside.errors.forEach(general);
        need = outside.need;
        // Names the row it clashes with, as the absence records list it, where Change and Remove are (U9).
        for (const p of partly) {
            general(
                `${shortDate(p.date)}: part of this is already recorded (${nameOf(data, p.held.teacherId)}, ${timesPhrase(p.held.start, p.held.end)}). Change or remove that row in the ${absence} records first, or change the times here.`
            );
        }
        // Every open day already recorded (an Accept whose request alone failed, say): only the request is marked accepted.
        if (!cancel && !errors.length && !days.length && !already) general('The center is closed on every one of these days.');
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
        already ? `${already} ${already === 1 ? 'day' : 'days'} already recorded` : ''
    ].filter(Boolean);
    const recorded = days.length ? `Recorded for ${name} on ${count} (${datesText(days[0], days.at(-1))})` : `Nothing new to record for ${name}`;
    const removedDays = removed.map((a) => (a.start || a.end ? `${shortDate(a.date)} (${timesText(a.start, a.end)})` : shortDate(a.date))).join('; ');
    const removedCount = `${removed.length} ${removed.length === 1 ? 'day' : 'days'}`;
    let done = `Accepted. ${recorded}${skipped.length ? `; ${skipped.join(', ')}` : ''}.`;
    if (earlier && cancel) done = `Cancelled ${name}'s earlier request. ${removed.length ? `Removed ${removedCount} (${removedDays})` : 'Nothing recorded for it needed removing'}.`;
    else if (earlier) done = `${done.slice(0, -1)}${removed.length ? `; removed ${removedCount} from the earlier request` : ''}. The earlier request is marked replaced.`;
    const lines = earlier
        ? [
              ...(cancel ? [] : [days.length ? `Record ${count}: ${datesText(days[0], days.at(-1))}${skipped.length ? ` (${skipped.join(', ')})` : ''}.` : 'Nothing new to record.']),
              removed.length
                  ? `Remove the ${absence} records from the earlier request that ${cancel ? 'it no longer needs' : 'the new dates no longer cover'}: ${removedDays}.`
                  : 'Nothing recorded from the earlier request needs removing.',
              `Mark the earlier request (${datesText(earlier.startDate, earlier.endDate)}) as replaced.`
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
        heading: cancel ? `Cancelling ${name}'s earlier request will:` : `Accepting this changes ${name}'s earlier request. It will:`,
        yesLabel: cancel ? 'Yes, cancel it' : 'Accept and update',
        done,
        saying: days.length ? `Saving ${count} for ${name}…` : 'Saving…',
        date: days[0] ?? null
    };
}
