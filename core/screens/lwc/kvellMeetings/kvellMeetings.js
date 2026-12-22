// @ts-check
/**
 * Meetings (D195, R44, SETUP-182): on the Calendar, the center's meetings, each with its name, when it
 * is (one day, or every week on a weekday, in certain weeks of a center's cycle, R45), its times and the people in it. A meeting takes its people
 * out of their rooms for its time, so a room may go under and need cover the usual way; Kvell never
 * suggests who (D23). It is not an absence: it has no reason and isn't on Time off.
 *
 * A meeting is kept as one record a person, sharing a key (DATA-49), so adding a meeting, changing it or
 * removing it is one change that one Undo takes back.
 *
 * Inputs: `data` (the center's records), `today`, `saved` { token, ok, error } (the answer to a change
 * sent). Sends `save` { change }.
 * Plain JavaScript and LWC.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @import { Records, Id, DateText, TimeText, Meeting } from 'kvell/types'
 * @import { Saves, Answer, Settled } from 'c/kvellSaveTracker'
 * @typedef {{ key: string, name: string, when: 'day' | 'week', date: DateText, dates: DateText[], weekday: string, start: TimeText, end: TimeText, people: Id[], weeks: string }} Form a meeting's form; `dates` its chosen dates from today on when it has several, kept as they are; `weeks` (R45) the weeks ticked, "1,3" ('' every week, 'none' none)
 * @typedef {{ key: string, name: string, repeats: string, weekday: number | null, dates: DateText[], weeks: number[], start: TimeText, end: TimeText, records: Meeting[] }} Group
 */
import { LightningElement, api } from 'lwc';
import { activeOn, choosable, cycleWeeks } from 'c/kvellRules';
import { spoken } from 'c/kvellGrid';
import { NO_NAME } from 'c/coveragePlaces';
import { word, Word, aWord, Plural, plural, count } from 'c/kvellWords';
import { longDate, checkTimes, isDate, toMinutes, addDays } from 'c/kvellDateTime';
import { nameList } from 'c/kvellCalendarRules';
import { NO_SAVES, send as track, settle } from 'c/kvellSaveTracker';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/**
 * R45: a meeting's weeks of the cycle, as whole numbers in order, each once; none is every week.
 * @param {{ weeks?: readonly (number | string)[] | string | null }} m
 * @returns {number[]}
 */
export function meetingWeeks(m) {
    const list = Array.isArray(m.weeks) ? m.weeks : typeof m.weeks === 'string' ? m.weeks.split(/[\s,;]+/) : [];
    return [...new Set(list.map((w) => Number(String(w).trim())).filter((w) => Number.isInteger(w) && w > 0))].sort((a, b) => a - b);
}

/**
 * True when a meeting record still counts on `today` or later: not ended before it, and, on chosen dates,
 * with a date from today on. With no `today`, every record.
 * @param {Meeting} m
 * @param {DateText | undefined} today
 */
function current(m, today) {
    if (!today) return true;
    if (m.effectiveUntil && m.effectiveUntil < today) return false;
    return m.repeats !== 'dates' || (m.dates ?? []).some((d) => d >= today);
}

/**
 * TEACH-9 for meetings: true when a record already counted before today, so changing or removing it must
 * end it yesterday rather than rewrite those days.
 * @param {Meeting} m
 * @param {DateText} today
 */
export function meetingStarted(m, today) {
    if (m.effectiveFrom && m.effectiveFrom >= today) return false;
    return m.repeats === 'dates' ? (m.dates ?? []).some((d) => d < today) : true;
}

/**
 * The center's meetings still to come or under way, one per key, earliest first then by name: each person's
 * record sharing a key is one meeting (DATA-49). A record with no key is a meeting of its own. On chosen
 * dates, only the dates from today on.
 * @param {Records | null | undefined} data
 * @param {DateText} [today]
 * @returns {Group[]}
 */
export function meetingGroups(data, today) {
    /** @type {Map<string, Group>} */
    const groups = new Map();
    for (const m of /** @type {Meeting[]} */ (data?.meetings ?? [])) {
        if (!current(m, today)) continue;
        const key = m.key?.trim() || `record:${m.id}`;
        if (!groups.has(key)) {
            const dates = [...(m.dates ?? [])].filter((d) => !today || d >= today).sort();
            groups.set(key, {
                key, name: m.name?.trim() || Word('meeting', data?.words), repeats: m.repeats === 'dates' ? 'dates' : 'weekly',
                weekday: m.weekday ?? null, dates, weeks: m.repeats === 'dates' ? [] : meetingWeeks(m), start: m.start, end: m.end, records: []
            });
        }
        /** @type {Group} */ (groups.get(key)).records.push(m);
    }
    const first = (/** @type {Group} */ g) => (g.repeats === 'dates' ? g.dates[0] ?? '' : `0${g.weekday ?? 9}`);
    return [...groups.values()].sort((a, b) => first(a).localeCompare(first(b)) || toMinutes(a.start) - toMinutes(b.start) || a.name.localeCompare(b.name));
}

/**
 * When a meeting is, in words: "Every Monday", "Every Monday in weeks 1 and 3" (R45, while the center's
 * schedules repeat over several weeks), or its dates ("Wed, Dec 9 and Thu, Dec 10").
 * @param {{ repeats: string, weekday: number | null, dates: DateText[], weeks?: number[] }} g
 * @param {Records | null | undefined} [data]
 * @returns {string}
 */
export function meetingWhen(g, data) {
    if (g.repeats === 'dates') return nameList(g.dates.map((d) => longDate(d))) || 'No date';
    if (!g.weekday) return 'No day';
    const weeks = cycleWeeks(data?.center) > 1 ? g.weeks ?? [] : [];
    const which = !weeks.length ? '' : weeks.length === 1 ? ` in week ${weeks[0]}` : ` in weeks ${nameList(weeks.map(String))}`;
    return `Every ${WEEKDAYS[g.weekday - 1]}${which}`;
}

/**
 * The records a form asks for, against those the meeting holds: one per person chosen, the same fields on
 * each; a person no longer chosen is taken out. A record that already counted before today is never
 * rewritten (TEACH-9): it ends yesterday, and one with the new fields starts today.
 * @param {Form} form
 * @param {Meeting[]} held
 * @param {DateText} today
 * @returns {object[]}
 */
export function meetingChanges(form, held, today) {
    const day = form.when === 'day';
    const fields = {
        name: form.name.trim(), key: form.key, start: form.start, end: form.end,
        ...(day ? { repeats: 'dates', dates: form.dates.length > 1 ? form.dates : [form.date], weekday: null, weeks: [] }
            : { repeats: 'weekly', dates: [], weekday: WEEKDAYS.indexOf(form.weekday) + 1, weeks: meetingWeeks(form) })
    };
    // A weekly meeting starts counting from today; one on chosen dates counts on them.
    const from = day ? {} : { effectiveFrom: today };
    /** @type {object[]} */
    const out = [];
    for (const teacherId of form.people) {
        const was = held.find((m) => m.teacherId === teacherId);
        if (!was) out.push({ type: 'saveRecord', kind: 'meeting', record: { teacherId, ...fields, ...from } });
        else if (sameMeeting(was, fields)) continue;
        else if (meetingStarted(was, today)) out.push(endOf(was, today), { type: 'saveRecord', kind: 'meeting', record: { teacherId, ...fields, ...from } });
        else out.push({ type: 'saveRecord', kind: 'meeting', record: { id: was.id, teacherId, ...fields } });
    }
    for (const m of held) {
        if (!form.people.includes(m.teacherId)) out.push(takeOut(m, today));
    }
    return out;
}

/**
 * A record already as the form asks.
 * @param {Meeting} m
 * @param {{ name: string, key: string, start: TimeText, end: TimeText, repeats: string, dates: DateText[], weekday: number | null, weeks: number[] }} f
 */
function sameMeeting(m, f) {
    const repeats = m.repeats === 'dates' ? 'dates' : 'weekly';
    return (m.name ?? '').trim() === f.name && m.key === f.key && m.start === f.start && m.end === f.end && repeats === f.repeats
        && (repeats === 'dates' ? [...(m.dates ?? [])].sort().join() === [...f.dates].sort().join()
            : (m.weekday ?? null) === f.weekday && meetingWeeks(m).join() === f.weeks.join());
}

/**
 * A record ended yesterday (TEACH-9).
 * @param {Meeting} m
 * @param {DateText} today
 */
function endOf(m, today) {
    return { type: 'saveRecord', kind: 'meeting', record: { id: m.id, effectiveUntil: addDays(today, -1) } };
}

/**
 * One person taken out of a meeting, or a meeting removed: ended yesterday when it already counted, so
 * the days before stay as they were; otherwise removed.
 * @param {Meeting} m
 * @param {DateText} today
 */
export function takeOut(m, today) {
    return meetingStarted(m, today) ? endOf(m, today) : { type: 'removeRecord', kind: 'meeting', id: m.id };
}

/**
 * What is wrong with a form, in plain words, or '' (R11 for its times).
 * @param {Form} form
 * @returns {string}
 */
export function meetingError(form) {
    if (!form.name.trim()) return 'Give it a name.';
    if (form.when === 'day' && !isDate(form.date)) return 'Choose its day.';
    if (form.when === 'week' && !WEEKDAYS.includes(form.weekday)) return 'Choose its weekday.';
    if (form.when === 'week' && form.weeks === 'none') return 'Tick at least one week.';
    const refused = !form.start || !form.end ? 'notATime' : checkTimes(form.start, form.end);
    if (refused) return refused === 'notOnFiveMinutes' ? 'Use times on 5-minute marks.' : refused === 'endNotAfterStart' ? 'The end must be after the start.' : 'Enter a start and an end.';
    if (!form.people.length) return 'Choose who is in it.';
    return '';
}

/**
 * The field an error from meetingError is about.
 * @param {string} error
 * @returns {string}
 */
function fieldOf(error) {
    if (error.startsWith('Give')) return 'name';
    if (error === 'Choose its day.') return 'date';
    if (error === 'Choose its weekday.') return 'weekday';
    if (error === 'Tick at least one week.') return 'week';
    if (error === 'Choose who is in it.') return 'person';
    return 'start';
}

/** A new meeting's key, Kvell's own: what joins its people's records. */
function newKey() {
    return `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export default class KvellMeetings extends LightningElement {
    /** @type {Records | null | undefined} */
    @api data;
    /** @type {DateText} */
    @api today = '';

    /** @type {Form | null} */
    form = null;
    /** The meeting being changed, or '' for a new one. */
    editing = '';
    error = '';
    /** The field the error is about: name, date, weekday, start or person. */
    errorField = '';
    status = '';
    removing = false;
    /** @type {Saves} */
    saves = NO_SAVES;
    /** @type {string | null} */
    focusNext = null;
    /** @type {Answer | undefined} */
    _saved;

    @api
    get saved() {
        return this._saved;
    }
    /** @param {Answer | undefined} value */
    set saved(value) {
        this._saved = value;
        const { saves, settled } = /** @type {{ saves: Saves, settled: Settled | null }} */ (settle(this.saves, value));
        if (!settled) return;
        this.saves = saves;
        // The Calendar's saved line says what was done, or why not (D200); a refusal keeps the form.
        if (/** @type {Answer} */ (value).ok) {
            this.form = null;
            this.removing = false;
            this.focusNext = '[data-action="meeting-add"]';
        }
    }

    renderedCallback() {
        if (!this.focusNext) return;
        // The template is this component's shadow root; focusNext names its fields and buttons.
        const el = /** @type {HTMLElement | null} */ (/** @type {ParentNode} */ (/** @type {unknown} */ (this.template)).querySelector(this.focusNext));
        this.focusNext = null;
        el?.focus();
    }

    get words() {
        return this.data?.words;
    }

    get title() {
        return Plural('meeting', this.words);
    }

    get addLabel() {
        return `Add ${aWord('meeting', this.words)}`;
    }

    get emptyText() {
        return `No ${plural('meeting', this.words)} yet. People in ${aWord('meeting', this.words)} are out of their ${plural('room', this.words)} for its time.`;
    }

    get names() {
        return new Map((this.data?.teachers ?? []).map((t) => [t.id, t.name?.trim() || NO_NAME]));
    }

    get rows() {
        const names = this.names;
        return meetingGroups(this.data, this.today).map((g) => {
            // Someone no longer active isn't said to be in it (their meetings end with them, planNotReturning).
            const teachers = this.data?.teachers ?? [];
            const people = g.records
                .filter((m) => activeOn(teachers.find((t) => t.id === m.teacherId), this.today))
                .map((m) => names.get(m.teacherId) ?? NO_NAME)
                .sort((a, b) => a.localeCompare(b));
            return {
                key: g.key,
                name: g.name,
                facts: `${meetingWhen(g, this.data)} · ${spoken(g.start, g.end)}`,
                people: people.length > 3 ? `${people.slice(0, 3).join(', ')} and ${people.length - 3} more` : nameList(people)
            };
        });
    }

    get hasRows() {
        return this.rows.length > 0;
    }

    get formTitle() {
        return this.editing ? `Change "${this.form?.name.trim() || Word('meeting', this.words)}"` : this.addLabel;
    }

    get dayChosen() {
        return this.form?.when === 'day';
    }

    get weekChosen() {
        return this.form?.when === 'week';
    }

    /** R45: how many weeks the center's schedules repeat over. */
    get cycle() {
        return cycleWeeks(this.data?.center);
    }

    /** R45: a weekly meeting's weeks, one tick a week of the cycle, shown while the cycle is longer than a week. */
    get showWeeks() {
        return this.form?.when === 'week' && this.cycle > 1;
    }

    get weekTicks() {
        const form = this.form;
        if (!form) return [];
        const ticked = form.weeks === 'none' ? [] : form.weeks ? meetingWeeks(form) : null;
        return Array.from({ length: this.cycle }, (_, i) => ({ key: `week-${i + 1}`, value: String(i + 1), label: `Week ${i + 1}`, checked: ticked === null || ticked.includes(i + 1) }));
    }

    get weeksError() {
        return this.describedBy('week');
    }

    get weekdayOptions() {
        return WEEKDAYS.map((d) => ({ value: d, label: d, selected: this.form?.weekday === d }));
    }

    /** Everyone active on the meeting's day (or today, for a weekly one), A to Z, each ticked when in it. */
    get peopleOptions() {
        const form = this.form;
        if (!form) return [];
        const on = form.when === 'day' && isDate(form.date) ? form.date : this.today;
        return (this.data?.teachers ?? [])
            .filter((t) => choosable(t, on) || form.people.includes(t.id))
            .map((t) => ({ id: t.id, name: t.name?.trim() || NO_NAME, checked: form.people.includes(t.id) }))
            .sort((a, b) => a.name.localeCompare(b.name));
    }

    get saveLabel() {
        return this.editing ? 'Save changes' : `Save the ${word('meeting', this.words)}`;
    }

    get removeQuestion() {
        return `Remove "${this.form?.name.trim() || Word('meeting', this.words)}"? Its people are back in their ${plural('room', this.words)} at that time.`;
    }

    /** The field that is wrong points at the error; the others at nothing. */
    describedBy(/** @type {string} */ field) {
        return this.error && this.errorField === field ? 'meeting-error' : null;
    }

    get nameError() {
        return this.describedBy('name');
    }

    get dateError() {
        return this.describedBy('date');
    }

    get weekdayError() {
        return this.describedBy('weekday');
    }

    get startError() {
        return this.describedBy('start');
    }

    get peopleError() {
        return this.describedBy('person');
    }

    /** A meeting on several dates keeps them; they are said, not typed. */
    get severalDates() {
        return this.form?.when === 'day' && this.form.dates.length > 1;
    }

    get oneDate() {
        return this.form?.when === 'day' && this.form.dates.length <= 1;
    }

    get datesText() {
        const form = this.form;
        return form ? `On ${meetingWhen({ repeats: 'dates', weekday: null, dates: form.dates })}` : '';
    }

    get sending() {
        return this.saves.waiting.length > 0;
    }

    add() {
        this.status = '';
        this.error = '';
        this.editing = '';
        this.removing = false;
        this.form = { key: newKey(), name: '', when: 'day', date: this.today, dates: [], weekday: 'Monday', start: '', end: '', people: [], weeks: '' };
        this.focusNext = '[data-meeting-field="name"]';
    }

    /**
     * R45: a meeting's weeks as the form holds them: only the weeks the cycle has, so a week it no longer
     * has (the cycle shortened) is never kept hidden; none left is none ticked, for the admin to choose.
     * While the center repeats every week no ticks are shown, and the meeting is every week.
     * @param {number[]} weeks
     * @returns {string}
     */
    formWeeks(weeks) {
        if (this.cycle <= 1) return '';
        const kept = weeks.filter((w) => w <= this.cycle);
        return weeks.length && !kept.length ? 'none' : kept.join(',');
    }

    /** @param {{ currentTarget: { dataset: { key: string } } }} event */
    open(event) {
        const g = meetingGroups(this.data, this.today).find((x) => x.key === event.currentTarget.dataset.key);
        if (!g) return;
        this.status = '';
        this.error = '';
        this.removing = false;
        this.editing = g.key;
        this.form = {
            key: g.key.startsWith('record:') ? newKey() : g.key, name: g.name, when: g.repeats === 'dates' ? 'day' : 'week',
            date: g.dates[0] ?? this.today, dates: g.dates.length > 1 ? g.dates : [], weekday: g.weekday ? WEEKDAYS[g.weekday - 1] : 'Monday', start: g.start, end: g.end,
            people: g.records.map((m) => m.teacherId), weeks: this.formWeeks(g.weeks)
        };
        this.focusNext = '[data-meeting-field="name"]';
    }

    cancel() {
        this.form = null;
        this.removing = false;
        this.focusNext = '[data-action="meeting-add"]';
    }

    /** @param {KeyboardEvent} event */
    key(event) {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        // SHOW-181: Escape answers "Remove?" as Keep; otherwise it closes the form.
        if (this.removing) this.keep();
        else this.cancel();
    }

    /**
     * A field typed or chosen.
     * @param {{ target: { dataset: { meetingField: string, teacherId?: Id, week?: string }, value: string, checked: boolean } }} event
     */
    edit(event) {
        const form = /** @type {Form} */ (this.form);
        const { meetingField, teacherId } = event.target.dataset;
        this.error = '';
        this.errorField = '';
        if (meetingField === 'week') {
            // TEACH-68's ticks: every week when all are ticked, 'none' when none is.
            const all = Array.from({ length: this.cycle }, (_, i) => i + 1);
            const was = form.weeks === '' ? all : form.weeks === 'none' ? [] : meetingWeeks(form);
            const week = Number(event.target.dataset.week);
            const ticked = new Set(event.target.checked ? [...was, week] : was.filter((w) => w !== week));
            this.form = { ...form, weeks: ticked.size === 0 ? 'none' : all.every((w) => ticked.has(w)) ? '' : [...ticked].sort((a, b) => a - b).join(',') };
            return;
        }
        if (meetingField === 'person') {
            const id = /** @type {Id} */ (teacherId);
            const people = event.target.checked ? [...form.people.filter((p) => p !== id), id] : form.people.filter((p) => p !== id);
            this.form = { ...form, people };
            return;
        }
        this.form = { ...form, [meetingField]: event.target.value };
    }

    /** Its records held: the group being changed, by its key. */
    get held() {
        return meetingGroups(this.data, this.today).find((g) => g.key === this.editing)?.records ?? [];
    }

    save() {
        const form = /** @type {Form} */ (this.form);
        const error = meetingError(form);
        if (error) {
            this.error = error;
            this.errorField = fieldOf(error);
            this.focusNext = `[data-meeting-field="${this.errorField}"]`;
            return;
        }
        const changes = meetingChanges(form, this.held, this.today);
        if (!changes.length) {
            this.error = 'Nothing changed.';
            this.errorField = 'name';
            return;
        }
        this.send({ type: 'saveRecords', how: this.editing ? 'meetingChanged' : 'meetingAdded', name: form.name.trim(), people: form.people.length, changes });
    }

    askRemove() {
        this.removing = true;
        this.focusNext = '[data-action="meeting-keep"]';
    }

    keep() {
        this.removing = false;
        this.focusNext = '[data-action="meeting-remove"]';
    }

    remove() {
        const form = /** @type {Form} */ (this.form);
        const changes = this.held.map((m) => takeOut(m, this.today));
        this.send({ type: 'saveRecords', how: 'meetingRemoved', name: form.name.trim(), people: changes.length, changes });
    }

    /** @param {object} change */
    send(change) {
        const out = track(this.saves, change, {}, 'meetings');
        this.saves = out.saves;
        this.dispatchEvent(new CustomEvent('save', { detail: { change: out.change } }));
    }

    get peopleCount() {
        return count(this.form?.people.length ?? 0, 'teacher', this.words);
    }
}
