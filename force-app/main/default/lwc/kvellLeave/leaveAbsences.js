import { addDays, planDay, dayStatus } from 'c/coverageRules';
import { NO_NAME, daySummary } from 'c/kvellGrid';
import { compareNames } from 'c/coveragePlaces';
import { word, Word, aWord, count } from 'c/kvellWords';
import { isDate } from 'c/kvellDateTime';
import { alreadyAbsent, shortDate, timesText, timesPhrase, timeErrors } from 'c/kvellAcceptPlan';
import { errorsOf, teacherName, activeTeachers, errorView, heldView } from './leaveShared';

/**
 * Time off's absence records part (D25, D37, LEAVE-16, LEAVE-22, LEAVE-60): the list held, Earlier
 * and Later, Record absence's form and checks, and what a saved absence does to its day. Plain
 * functions of what they are given; the screen (kvellLeave) holds the state, sends and says.
 */

// Whatever holds the records loads them from a week before a date to 31 days after it
// (kvellSalesforceApp's BEFORE and AFTER): Earlier and Later ask for the dates just outside those held.
const HOLD_BEFORE = 7;
const HOLD_AFTER = 31;

/** The date to ask for so a load around it ends the day before the dates held. */
export function earlierDate(range) {
    return addDays(range.from, -(HOLD_AFTER + 1));
}

/** The date to ask for so a load around it starts the day after the dates held. */
export function laterDate(range) {
    return addDays(range.to, HOLD_BEFORE + 1);
}

export function emptyForm(today) {
    return { teacherId: '', search: '', date: today ?? '', wholeDay: true, start: '', end: '', reason: '' };
}

export function recordKey(id) {
    return `leave:absence:${id ?? 'new'}`;
}

/** An absence as Record absence's form has it. */
export function absenceValues(a, reasons) {
    return {
        teacherId: a.teacherId ?? '',
        date: a.date ?? '',
        wholeDay: !a.start && !a.end,
        start: a.start ?? '',
        end: a.end ?? '',
        reason: reasons.includes(a.reason) ? a.reason : ''
    };
}

/** "Ben Sample's absence on Mon, Dec 7", for the status line. */
export function absenceName(f, teachers, words) {
    const absence = word('absence', words);
    const day = isDate(f.date) ? ` on ${shortDate(f.date)}` : '';
    return f.teacherId ? `${teacherName(teachers, f.teacherId)}'s ${absence}${day}` : `The ${absence}${day}`;
}

/** "Ben Sample, Mon, Dec 7, whole day": what a save says it saved. */
export function absenceWhat(f, teachers) {
    return `${teacherName(teachers, f.teacherId)}, ${shortDate(f.date)}, ${timesPhrase(f.wholeDay ? null : f.start, f.wholeDay ? null : f.end)}`;
}

/**
 * Record absence's checks (D37: no preview): an active teacher (an absence being changed may keep
 * the one it has), a date, times, the day's records held (LEAVE-22) and no clash. Returns the
 * absence to save, or the problems. A day not held is asked for (`need(date)`), and checked then.
 */
export function recordCheck(f, editing, { data, words, isHeld, need }) {
    const teachers = data?.teachers ?? [];
    const errors = [];
    const add = (field, text) => errors.push({ field, text });
    const keeps = Boolean(editing) && (data?.absences ?? []).some((a) => a.id === editing && a.teacherId === f.teacherId);
    if (!keeps && !activeTeachers(teachers).some((t) => t.id === f.teacherId)) add('teacherId', `Choose who is ${word('absent', words)}.`);
    if (!isDate(f.date)) add('date', 'Enter the date.');
    if (!f.wholeDay) timeErrors(f.start, f.end).forEach((text) => add('times', text));
    const record = { ...(editing ? { id: editing } : {}), teacherId: f.teacherId, date: f.date, start: f.wholeDay ? null : f.start, end: f.wholeDay ? null : f.end, reason: f.reason || null };
    if (!errors.length && !isHeld(f.date)) {
        // Its day's records aren't held, so a clash couldn't be seen: ask for them, and check then.
        need(f.date);
        add(null, `Kvell is loading the ${word('absence', words)} records for ${shortDate(f.date)} to check it against what is already recorded. It saves once they are here.`);
    }
    if (!errors.length && alreadyAbsent(data?.absences, record, editing)) {
        add('date', `${teacherName(teachers, f.teacherId)} is already ${word('absent', words)} at that time on ${shortDate(f.date)}.`);
    }
    return errors.length ? { errors: errorsOf(errors), record: null } : { errors: {}, record };
}

/** What a day now looks like, in rooms under (D83), from the records held. */
export function dayEffect(data, date, words) {
    const w = (k) => word(k, words);
    const on = shortDate(date);
    const plan = planDay(data, date);
    if (dayStatus(plan) !== 'open') return `The center is closed on ${on}.`;
    const n = daySummary(plan).roomsUnder;
    if (!n) return `Every ${w('room')} is covered on ${on}.`;
    return `${count(n, 'room', words)} ${n === 1 ? 'is' : 'are'} ${w('under')} on ${on}.`;
}

/** The teachers the absences filter offers: those with absences held, and the one chosen even with none. */
export function teacherFilterOptions(absences, teachers, teacherFilter) {
    const ids = new Set(absences.map((a) => a.teacherId));
    // The teacher chosen stays in the list even with nothing recorded in these dates.
    if (teacherFilter) ids.add(teacherFilter);
    return teachers
        .filter((t) => ids.has(t.id))
        .map((t) => ({ id: t.id, name: t.name?.trim() || NO_NAME }))
        .sort((a, b) => compareNames(a.name, b.name));
}

/** Absences held, newest first, with their reason (the only place it shows, D25). */
export function absenceRows(absences, teachers, { teacherFilter, editingId, words }) {
    const inactive = new Set(teachers.filter((t) => t.active === false).map((t) => t.id));
    return absences
        .filter((a) => !teacherFilter || a.teacherId === teacherFilter)
        .map((a) => ({ a, name: teacherName(teachers, a.teacherId) }))
        .sort((x, y) => String(y.a.date ?? '').localeCompare(String(x.a.date ?? '')) || compareNames(x.name, y.name) || String(x.a.start ?? '').localeCompare(String(y.a.start ?? '')))
        .map(({ a, name }) => {
            const when = shortDate(a.date);
            return {
                id: a.id,
                date: when,
                teacher: inactive.has(a.teacherId) ? `${name} (inactive)` : name,
                times: timesText(a.start, a.end),
                reason: a.reason?.trim() || '—',
                changeLabel: `Change ${name}'s ${word('absence', words)} on ${when}`,
                editing: String(editingId === a.id),
                className: editingId === a.id ? 'kv-selected' : ''
            };
        });
}

export function absenceHeads(words, shown) {
    return {
        teacher: Word('teacher', words),
        reason: Word('reason', words),
        // The list's head (U8): its name and how many it shows; the table's caption for screen readers (U24).
        title: `${Word('absence', words)} records · ${shown}`,
        caption: `${Word('absence', words)} records, latest date first`,
        filterLabel: `Show ${word('absence', words)} records for`,
        choose: `Choose ${aWord('absence', words)} to change it, or record one.`
    };
}

export function absencesEmpty(teacherFilter, words) {
    return teacherFilter ? `No ${word('absence', words)} records for this ${word('teacher', words)} in these dates.` : `No ${word('absence', words)} records in these dates.`;
}

export function rangeText(range, rangeAsked, words) {
    if (!range?.from || !range?.to) return '';
    if (rangeAsked) return `Loading the ${word('absence', words)} records ${rangeAsked.earlier ? `before ${shortDate(range.from)}` : `after ${shortDate(range.to)}`}…`;
    return `Showing what is held from ${shortDate(range.from)} to ${shortDate(range.to)}.`;
}

/** Earlier and Later move the dates held (every absence can be reached, not only this month's). */
export function rangeMoves(range, words) {
    if (!isDate(range?.from) || !isDate(range?.to)) return null;
    const absence = word('absence', words);
    return {
        earlierLabel: `Show the ${absence} records before ${shortDate(range.from)}`,
        laterLabel: `Show the ${absence} records after ${shortDate(range.to)}`
    };
}

export function removeLabel(a, teachers, words) {
    return a ? `Remove ${teacherName(teachers, a.teacherId)}'s ${word('absence', words)} on ${shortDate(a.date)}` : '';
}

/**
 * The editor's head (U7): a new one is "Record absence"; one being changed is named by its
 * teacher, with what it is and its date on the kind line, as it is saved (not as being typed).
 */
export function recordHead(a, teachers, words) {
    const absence = word('absence', words);
    if (!a) return { title: `Record ${absence}`, kindLine: '', closeLabel: `Close Record ${absence}` };
    const name = teacherName(teachers, a.teacherId);
    return { title: name, kindLine: `Change ${absence} · ${shortDate(a.date)}`, closeLabel: `Close ${name}'s ${absence}` };
}

/** What Record absence's teacher box shows: what is typed, or the teacher chosen (an inactive one said so). */
export function recordSearchShown(recordSearch, id, editingId, teachers) {
    if (recordSearch !== null) return recordSearch;
    // An absence held with no teacher shows as such, rather than as an empty box.
    if (!id) return editingId ? teacherName(teachers, id) : '';
    const inactive = teachers.some((t) => t.id === id && t.active === false);
    return `${teacherName(teachers, id)}${inactive ? ' (inactive)' : ''}`;
}

/** Record absence's form: `f` as the admin has it, `rec` its editor, `teacher` its teacher field (comboSource). */
export function recordFormView(f, rec, { reasons, words, teacher, editingId }) {
    return {
        teacherLabel: `${Word('teacher', words)} (required)`,
        listLabel: Word('teacher', words),
        teacherHint: 'Type part of a name, then choose from the list.',
        teacher,
        noMatchesText: `No active ${word('teacher', words)} is called that.`,
        reasonLabel: Word('reason', words),
        reasonOptions: reasons.map((r) => ({ key: r, label: r, selected: r === f.reason })),
        noReasonSelected: !f.reason,
        noReasons: reasons.length === 0,
        noReasonsText: `No ${word('reason', words)} list is set up yet; it is kept in Setup.`,
        ...errorView(rec.errors, ['teacherId', 'date', 'times']),
        timesWrong: Boolean(rec.errors?.times),
        status: rec.status,
        ...heldView(rec),
        // A new absence not made yet keeps Save, for a form filled in for the admin (from Today or a teacher's week).
        showSave: !editingId
    };
}

export function filterNoMatches(words) {
    return `No ${word('teacher', words)} with ${aWord('absence', words)} here is called that.`;
}
