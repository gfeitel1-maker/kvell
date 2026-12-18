// @ts-check
/**
 * Meetings (D195, R44, SETUP-182): on the Calendar, the center's meetings, each with its name, when it
 * is (one day, or every week on a weekday), its times and the people in it. A meeting takes its people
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
 * @typedef {{ key: string, name: string, when: 'day' | 'week', date: DateText, weekday: string, start: TimeText, end: TimeText, people: Id[] }} Form
 * @typedef {{ key: string, name: string, repeats: string, weekday: number | null, dates: DateText[], start: TimeText, end: TimeText, records: Meeting[] }} Group
 */
import { LightningElement, api } from 'lwc';
import { activeOn } from 'c/kvellRules';
import { spoken } from 'c/kvellGrid';
import { word, Word, aWord, Plural, plural, count } from 'c/kvellWords';
import { longDate, checkTimes, isDate, toMinutes } from 'c/kvellDateTime';
import { nameList } from 'c/kvellCalendarRules';
import { NO_SAVES, send as track, settle } from 'c/kvellSaveTracker';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const NO_NAME = 'Someone with no name';

/**
 * The center's meetings, one per key, earliest first then by name: each person's record sharing a key
 * is one meeting (DATA-49). A record with no key is a meeting of its own.
 * @param {Records | null | undefined} data
 * @returns {Group[]}
 */
export function meetingGroups(data) {
    /** @type {Map<string, Group>} */
    const groups = new Map();
    for (const m of /** @type {Meeting[]} */ (data?.meetings ?? [])) {
        const key = m.key?.trim() || `record:${m.id}`;
        if (!groups.has(key)) {
            groups.set(key, {
                key, name: m.name?.trim() || Word('meeting', data?.words), repeats: m.repeats === 'dates' ? 'dates' : 'weekly',
                weekday: m.weekday ?? null, dates: [...(m.dates ?? [])], start: m.start, end: m.end, records: []
            });
        }
        /** @type {Group} */ (groups.get(key)).records.push(m);
    }
    const first = (/** @type {Group} */ g) => (g.repeats === 'dates' ? g.dates[0] ?? '' : `0${g.weekday ?? 9}`);
    return [...groups.values()].sort((a, b) => first(a).localeCompare(first(b)) || toMinutes(a.start) - toMinutes(b.start) || a.name.localeCompare(b.name));
}

/**
 * When a meeting is, in words: "Every Monday" or "Mon, Dec 7" (several dates listed).
 * @param {Group} g
 * @returns {string}
 */
export function meetingWhen(g) {
    if (g.repeats === 'dates') return g.dates.map((d) => longDate(d)).join(', ') || 'No date';
    return g.weekday ? `Every ${WEEKDAYS[g.weekday - 1]}` : 'No day';
}

/**
 * The records a form asks for, against those the meeting holds: one per person chosen, the same fields on
 * each; a person no longer chosen is removed.
 * @param {Form} form
 * @param {Meeting[]} held
 * @returns {object[]}
 */
export function meetingChanges(form, held) {
    const fields = {
        name: form.name.trim(), key: form.key, start: form.start, end: form.end,
        ...(form.when === 'day' ? { repeats: 'dates', dates: [form.date], weekday: null } : { repeats: 'weekly', dates: [], weekday: WEEKDAYS.indexOf(form.weekday) + 1 })
    };
    /** @type {object[]} */
    const out = [];
    for (const teacherId of form.people) {
        const was = held.find((m) => m.teacherId === teacherId);
        out.push({ type: 'saveRecord', kind: 'meeting', record: { ...(was ? { id: was.id } : {}), teacherId, ...fields } });
    }
    for (const m of held) {
        if (!form.people.includes(m.teacherId)) out.push({ type: 'removeRecord', kind: 'meeting', id: m.id });
    }
    return out;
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
    const refused = !form.start || !form.end ? 'notATime' : checkTimes(form.start, form.end);
    if (refused) return refused === 'notOnFiveMinutes' ? 'Use times on 5-minute marks.' : refused === 'endNotAfterStart' ? 'The end must be after the start.' : 'Enter a start and an end.';
    if (!form.people.length) return 'Choose who is in it.';
    return '';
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
        return `No ${plural('meeting', this.words)} yet. People in ${aWord('meeting', this.words)} are out of their rooms for its time.`;
    }

    get names() {
        return new Map((this.data?.teachers ?? []).map((t) => [t.id, t.name?.trim() || NO_NAME]));
    }

    get rows() {
        const names = this.names;
        return meetingGroups(this.data).map((g) => {
            const people = g.records.map((m) => names.get(m.teacherId) ?? NO_NAME).sort((a, b) => a.localeCompare(b));
            return {
                key: g.key,
                name: g.name,
                facts: `${meetingWhen(g)} · ${spoken(g.start, g.end)}`,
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

    get weekdayOptions() {
        return WEEKDAYS.map((d) => ({ value: d, label: d, selected: this.form?.weekday === d }));
    }

    /** Everyone active on the meeting's day (or today, for a weekly one), A to Z, each ticked when in it. */
    get peopleOptions() {
        const form = this.form;
        if (!form) return [];
        const on = form.when === 'day' && isDate(form.date) ? form.date : this.today;
        return (this.data?.teachers ?? [])
            .filter((t) => activeOn(t, on) || form.people.includes(t.id))
            .map((t) => ({ id: t.id, name: t.name?.trim() || NO_NAME, checked: form.people.includes(t.id) }))
            .sort((a, b) => a.name.localeCompare(b.name));
    }

    get saveLabel() {
        return this.editing ? 'Save changes' : `Save the ${word('meeting', this.words)}`;
    }

    get removeQuestion() {
        return `Remove "${this.form?.name.trim() || Word('meeting', this.words)}"? Its people are back in their rooms at that time.`;
    }

    /** The name field points at the error only when there is one. */
    get errorId() {
        return this.error ? 'meeting-error' : null;
    }

    get sending() {
        return this.saves.waiting.length > 0;
    }

    add() {
        this.status = '';
        this.error = '';
        this.editing = '';
        this.removing = false;
        this.form = { key: newKey(), name: '', when: 'day', date: this.today, weekday: 'Monday', start: '', end: '', people: [] };
        this.focusNext = '[data-meeting-field="name"]';
    }

    /** @param {{ currentTarget: { dataset: { key: string } } }} event */
    open(event) {
        const g = meetingGroups(this.data).find((x) => x.key === event.currentTarget.dataset.key);
        if (!g) return;
        this.status = '';
        this.error = '';
        this.removing = false;
        this.editing = g.key;
        this.form = {
            key: g.key.startsWith('record:') ? newKey() : g.key, name: g.name, when: g.repeats === 'dates' ? 'day' : 'week',
            date: g.dates[0] ?? this.today, weekday: g.weekday ? WEEKDAYS[g.weekday - 1] : 'Monday', start: g.start, end: g.end,
            people: g.records.map((m) => m.teacherId)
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
     * @param {{ target: { dataset: { meetingField: string, teacherId?: Id }, value: string, checked: boolean } }} event
     */
    edit(event) {
        const form = /** @type {Form} */ (this.form);
        const { meetingField, teacherId } = event.target.dataset;
        this.error = '';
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
        return meetingGroups(this.data).find((g) => g.key === this.editing)?.records ?? [];
    }

    save() {
        const form = /** @type {Form} */ (this.form);
        const error = meetingError(form);
        if (error) {
            this.error = error;
            this.focusNext = '[data-meeting-field="name"]';
            return;
        }
        const changes = meetingChanges(form, this.held);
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
        const changes = this.held.map((m) => ({ type: 'removeRecord', kind: 'meeting', id: m.id }));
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
