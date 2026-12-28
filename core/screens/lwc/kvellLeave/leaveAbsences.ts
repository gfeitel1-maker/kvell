import { planDay, dayStatus, hasLeft, startsOn } from 'c/kvellRules';
import { daySummary } from 'c/kvellGrid';
import { compareNames } from 'c/coveragePlaces';
import { plain } from 'c/kvellSearch';
import { word, Word, aWord, count } from 'c/kvellWords';
import { isDate, addDays, monthDay } from 'c/kvellDateTime';
import { alreadyAbsent, shortDate, timesText, timesPhrase, timeErrors, oneTimeWords, countedTimes } from 'c/kvellAcceptPlan';
import { errorsOf, teacherName, activeTeachers, errorView, heldView } from './leaveShared';
import type { Records, Teacher, Absence, Id, DateText, TimeText, DateRange } from 'kvell/types';
import type { CenterWords } from 'c/kvellWords';
import type { Refusal } from './leaveShared';
import type { Held } from 'c/kvellAutosave';

/** Record absence's form as the admin has it: '' for a field not filled in */
export type AbsenceForm = { teacherId: Id, search?: string, date: DateText, wholeDay: boolean, start: TimeText, end: TimeText, reason: string };
/** Record absence's editor (kvellAutosave), the parts read here: its errors by field ('note' is about no field) */
export type RecordEditor = { errors?: Readonly<{ teacherId?: string, date?: string, times?: string, note?: string }> | null, status?: string, held?: Held };

/**
 * Time off's absence records part (D25, D37, LEAVE-16, LEAVE-22, LEAVE-60): the list held, Earlier
 * and Later, Record absence's form and checks, and what a saved absence does to its day. Plain
 * functions of what they are given; the screen (kvellLeave) holds the state, sends and says.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */

// Whatever holds the records loads them from a week before a date to 31 days after it
// (kvellSalesforceApp's BEFORE and AFTER): Earlier and Later ask for the dates just outside those held.
const HOLD_BEFORE = 7;
const HOLD_AFTER = 31;

/** The date to ask for so a load around it ends the day before the dates held. */
export function earlierDate(range: DateRange): DateText {
    return addDays(range.from, -(HOLD_AFTER + 1));
}

/** The date to ask for so a load around it starts the day after the dates held. */
export function laterDate(range: DateRange): DateText {
    return addDays(range.to, HOLD_BEFORE + 1);
}

export function emptyForm(today: DateText | null | undefined): AbsenceForm {
    return { teacherId: '', search: '', date: today ?? '', wholeDay: true, start: '', end: '', reason: '' };
}

export function recordKey(id: Id | null | undefined): string {
    return `leave:absence:${id ?? 'new'}`;
}

/** An absence as Record absence's form has it. */
export function absenceValues(a: Absence, reasons: readonly string[]): AbsenceForm {
    return {
        teacherId: a.teacherId ?? '',
        date: a.date ?? '',
        wholeDay: !a.start && !a.end,
        start: a.start ?? '',
        end: a.end ?? '',
        // An absence with no reason isn't in the list, so includes says no and it reads ''.
        reason: reasons.includes(a.reason as string) ? (a.reason as string) : ''
    };
}

/** "Ben Sample's absence on Mon, Dec 7", for the status line. */
export function absenceName(f: Pick<AbsenceForm, 'teacherId' | 'date'>, teachers: readonly Teacher[], words: CenterWords): string {
    const absence = word('absence', words);
    const day = isDate(f.date) ? ` on ${shortDate(f.date)}` : '';
    return f.teacherId ? `${teacherName(teachers, f.teacherId)}'s ${absence}${day}` : `The ${absence}${day}`;
}

/** "Ben Sample, Mon, Dec 7, whole day": what a save says it saved. */
export function absenceWhat(f: AbsenceForm, teachers: readonly Teacher[]): string {
    return `${teacherName(teachers, f.teacherId)}, ${shortDate(f.date)}, ${timesPhrase(f.wholeDay ? null : f.start, f.wholeDay ? null : f.end)}`;
}

/**
 * Record absence's checks (D37: no preview): an active teacher (an absence being changed may keep
 * the one it has), a date, times, the day's records held (LEAVE-22) and no clash. Returns the
 * absence to save, or the problems. A day not held is asked for (`need(date)`), and checked then.
 * @param editing the absence being changed, or none for a new one
 */
export function recordCheck(f: AbsenceForm, editing: Id | null | undefined, { data, words, isHeld, need }: { data: Records | null | undefined, words: CenterWords, isHeld: (date: DateText) => boolean, need: (date: DateText) => void }) {
    const teachers = data?.teachers ?? [];
    const errors: Refusal[] = [];
    const add = (field: string | null, text: string) => errors.push({ field, text });
    const keeps = Boolean(editing) && (data?.absences ?? []).some((a) => a.id === editing && a.teacherId === f.teacherId);
    if (!keeps && !activeTeachers(teachers, f.date).some((t) => t.id === f.teacherId)) {
        // DATA-68: someone who hasn't started by then is said so, as Accept does; the date is what to change.
        const starts = startsOn(teachers.find((t) => t.id === f.teacherId), f.date);
        if (starts) add('date', `${teacherName(teachers, f.teacherId)} starts ${shortDate(starts)}. Enter that day or a later one.`);
        else add('teacherId', `Choose who is ${word('absent', words)}.`);
    }
    if (!isDate(f.date)) add('date', 'Enter the date.');
    if (!f.wholeDay) timeErrors(f.start, f.end).forEach((text) => add('times', text));
    const record = { ...(editing ? { id: editing } : {}), teacherId: f.teacherId, date: f.date, start: f.wholeDay ? null : f.start, end: f.wholeDay ? null : f.end, reason: f.reason || null };
    if (!errors.length && !isHeld(f.date)) {
        // Its day's records aren't held, so a clash couldn't be seen: ask for them, and check then.
        need(f.date);
        add(null, `Checking ${shortDate(f.date)} before saving…`);
    }
    if (!errors.length && alreadyAbsent(data?.absences, record, editing, data)) {
        add('date', `${teacherName(teachers, f.teacherId)} is already ${word('absent', words)} at that time on ${shortDate(f.date)}.`);
    }
    return errors.length ? { errors: errorsOf(errors), record: null } : { errors: {}, record };
}

/** What a day now looks like, in rooms under (D83), from the records held. */
export function dayEffect(data: Records, date: DateText, words: CenterWords): string {
    const w = (k: string) => word(k, words);
    const on = shortDate(date);
    const plan = planDay(data, date);
    if (dayStatus(plan) !== 'open') return `The ${w('center')} is closed on ${on}.`;
    const n = daySummary(plan).roomsUnder;
    if (!n) return `Every ${w('room')} is covered on ${on}.`;
    return `${count(n, 'room', words)} ${n === 1 ? 'is' : 'are'} ${w('under')} on ${on}.`;
}

/**
 * Absences held, newest first, with their reason (the only place it shows, D25). One with only one of
 * its two times says how Kvell counts it and asks for the times (R39, LEAVE-78), from `data`.
 * @param options query: D221, what is typed in the top bar's search, only the teachers whose name holds it; personId: the one
 *   teacher chosen from its matches (LEAVE-15), only theirs
 */
export function absenceRows(absences: readonly Absence[], teachers: readonly Teacher[], { query = '', personId = null, editingId, words, data = null }: { query?: string, personId?: Id | null, editingId: Id | null | undefined, words: CenterWords, data?: Records | null }) {
    const typed = plain(query.trim());
    // R5: "(inactive)" as of the absence's own day (D153).
    const inactiveOn = (id: Id, date: DateText) => teachers.some((t) => t.id === id && hasLeft(t, date));
    // TEACH-670 (HIST-29): an erased person's absences are read, never opened to change.
    const erased = new Set(teachers.filter((t) => t.erased).map((t) => t.id));
    return absences
        .map((a) => ({ a, name: teacherName(teachers, a.teacherId) }))
        .filter(({ a, name }) => (personId ? a.teacherId === personId : !typed || plain(name).includes(typed)))
        .sort((x, y) => String(y.a.date ?? '').localeCompare(String(x.a.date ?? '')) || compareNames(x.name, y.name) || String(x.a.start ?? '').localeCompare(String(y.a.start ?? '')))
        .map(({ a, name }) => {
            const when = shortDate(a.date);
            const counted = countedTimes(data, a);
            const check = counted?.oneTime ? `${oneTimeWords({ ...counted, oneTime: counted.oneTime }, `This ${word('absence', words)}`)} Choose it to confirm or fix the times: enter both and save.` : '';
            return {
                id: a.id,
                date: when,
                teacher: inactiveOn(a.teacherId, a.date) ? `${name} (inactive)` : name,
                times: timesText(a.start, a.end),
                check,
                timesClass: check ? 'times' : 'kv-nowrap',
                reason: a.reason?.trim() || '—',
                changeLabel: `Change ${name}'s ${word('absence', words)} on ${when}`,
                locked: erased.has(a.teacherId as Id),
                editing: String(editingId === a.id),
                className: editingId === a.id ? 'kv-selected' : ''
            };
        });
}

export function absenceHeads(words: CenterWords, shown: number) {
    return {
        teacher: Word('teacher', words),
        reason: Word('reason', words),
        // The list's head (U8): its name and how many it shows; the table's caption for screen readers (U24).
        title: `${Word('absence', words)} records · ${shown}`,
        caption: `${Word('absence', words)} records, latest date first`,
        choose: `Choose ${aWord('absence', words)}.`
    };
}

/**
 * @param query D221: what is typed in the top bar's search
 * @param person the one teacher chosen from the search's matches, by name (LEAVE-15)
 */
export function absencesEmpty(query: string, words: CenterWords, person: string = ''): string {
    if (person) return `No ${word('absence', words)} records for ${person} in these dates.`;
    return query.trim() ? `No ${word('absence', words)} records for "${query.trim()}" in these dates.` : `No ${word('absence', words)} records in these dates.`;
}

/**
 * The dates held, between the top bar's arrows: "Dec 1 to Jan 20", no weekdays (D275), so the bar keeps one row.
 * @param rangeAsked the dates held when Earlier or Later was pressed, or null
 */
export function rangeText(range: DateRange | null | undefined, rangeAsked: unknown): string {
    if (!range?.from || !range?.to) return '';
    if (rangeAsked) return 'Loading…';
    return `${monthDay(range.from)} to ${monthDay(range.to)}`;
}

/**
 * D220: the top bar's arrows move the dates held (every absence can be reached, not only this month's),
 * and its today mark, while the dates held leave out today, goes back to the dates around it.
 */
export function rangeMoves(range: DateRange | null | undefined, words: CenterWords, today?: DateText | null | undefined) {
    if (!isDate(range?.from) || !isDate(range?.to)) return null;
    const absence = word('absence', words);
    // isDate has just said both are there.
    const { from, to } = range as DateRange;
    return {
        earlierLabel: `Show the ${absence} records before ${shortDate(from)}`,
        laterLabel: `Show the ${absence} records after ${shortDate(to)}`,
        todayLabel: `Show the ${absence} records around today`,
        away: Boolean(today) && ((today as string) < from || (today as string) > to)
    };
}

export function removeLabel(a: Absence | null | undefined, teachers: readonly Teacher[], words: CenterWords): string {
    return a ? `Remove ${teacherName(teachers, a.teacherId)}'s ${word('absence', words)} on ${shortDate(a.date)}` : '';
}

/**
 * The editor's head (U7): a new one is "Record absence"; one being changed is named by its
 * teacher, with what it is and its date on the kind line, as it is saved (not as being typed).
 */
export function recordHead(a: Absence | null | undefined, teachers: readonly Teacher[], words: CenterWords): { title: string, kindLine: string, closeLabel: string } {
    const absence = word('absence', words);
    if (!a) return { title: `Record ${absence}`, kindLine: '', closeLabel: `Close Record ${absence}` };
    const name = teacherName(teachers, a.teacherId);
    return { title: name, kindLine: `Change ${absence} · ${shortDate(a.date)}`, closeLabel: `Close ${name}'s ${absence}` };
}

/** What Record absence's teacher box shows: what is typed, or the teacher chosen (an inactive one said so). */
export function recordSearchShown(recordSearch: string | null, id: Id, editingId: Id | null | undefined, teachers: readonly Teacher[], date: DateText): string {
    if (recordSearch !== null) return recordSearch;
    // An absence held with no teacher shows as such, rather than as an empty box.
    if (!id) return editingId ? teacherName(teachers, id) : '';
    const inactive = teachers.some((t) => t.id === id && hasLeft(t, date));
    return `${teacherName(teachers, id)}${inactive ? ' (inactive)' : ''}`;
}

/** Record absence's form: `f` as the admin has it, `rec` its editor, `teacher` its teacher field (comboSource). */
export function recordFormView(f: AbsenceForm, rec: RecordEditor, { reasons, words, teacher, editingId }: { reasons: readonly string[], words: CenterWords, teacher: unknown, editingId: Id | null | undefined }) {
    return {
        teacherLabel: `${Word('teacher', words)} (required)`,
        listLabel: Word('teacher', words),
        teacher,
        noMatchesText: `No active ${word('teachers', words)} match.`,
        reasonLabel: Word('reason', words),
        reasonOptions: reasons.map((r) => ({ key: r, label: r, selected: r === f.reason })),
        noReasonSelected: !f.reason,
        noReasons: reasons.length === 0,
        noReasonsText: `You can add ${word('reasons', words)} in Setup.`,
        ...errorView(rec.errors, ['teacherId', 'date', 'times']),
        timesWrong: Boolean(rec.errors?.times),
        status: rec.status,
        ...heldView(rec),
        // A new absence not made yet keeps Save, for a form filled in for the admin (from Today or a teacher's week).
        showSave: !editingId
    };
}
